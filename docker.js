import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

export function run(cmd, args, { log, timeout = 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    let out = '';
    const file = log && createWriteStream(log, { flags: 'a' });
    const collect = (d) => { out = (out + d).slice(-100_000); file?.write(d); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', reject);
    child.on('close', (code) => {
      file?.end();
      code === 0 ? resolve(out) : reject(new Error(out.slice(-500) || `${cmd} failed`));
    });
  });
}

const docker = (args, opts) => run('docker', args, opts);
const name = (bot) => `prisma-${bot.id}`;
const NETWORK = 'prisma-bots';

const tools = 'git ffmpeg ca-certificates';
const image = (from, build = '', extra = '') => `FROM ${from}
USER root
RUN apt-get update && apt-get install -y ${tools} ${extra}
WORKDIR /app
COPY . .
${build && 'RUN ' + build}
`;

export const dockerfiles = {
  node: image('node:22-bookworm-slim', 'npm install && npm run build --if-present'),
  python: image('python:3.12-slim-bookworm', 'if [ -f requirements.txt ]; then pip install --no-cache-dir -r requirements.txt; fi'),
  go: image('golang:1-bookworm', 'go build -o bot .'),
  php: 'FROM composer:2 AS composer\n' +
    image('php:8.4-cli-bookworm', 'if [ -f composer.json ]; then composer install --no-dev --no-interaction; fi', 'unzip')
      .replace('USER root', 'USER root\nCOPY --from=composer /usr/bin/composer /usr/bin/composer'),
  dotnet: image('mcr.microsoft.com/dotnet/sdk:10.0', 'dotnet publish -c Release -o out')
};

export async function ensureNetwork() {
  try { await docker(['network', 'inspect', NETWORK]); }
  catch { await docker(['network', 'create', '-o', 'com.docker.network.bridge.enable_icc=false', NETWORK]); }
}

export async function deploy(bot, dir) {
  const app = path.join(dir, 'app');
  const log = path.join(dir, 'build.log');
  await writeFile(log, '');
  await rm(app, { recursive: true, force: true });
  const branch = bot.branch ? ['--branch', bot.branch] : [];
  await run('git', ['clone', '--depth', '1', ...branch, '--', bot.repo, app], { log, timeout: 300_000 });

  const file = path.join(dir, 'Dockerfile');
  await writeFile(file, dockerfiles[bot.runtime]);
  await docker(['build', '-t', name(bot), '-f', file, app], { log, timeout: 900_000 });

  const envFile = path.join(dir, 'bot.env');
  await writeFile(envFile, Object.entries(bot.env).map(([k, v]) => `${k}=${v}`).join('\n'), { mode: 0o600 });

  await docker(['rm', '-f', name(bot)]).catch(() => {});
  await docker(['run', '-d', '--name', name(bot),
    '--restart', 'unless-stopped',
    '--network', NETWORK,
    '--memory', process.env.BOT_MEMORY || '512m',
    '--cpus', process.env.BOT_CPUS || '0.5',
    '--pids-limit', '200',
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--log-opt', 'max-size=10m', '--log-opt', 'max-file=3',
    '--env-file', envFile,
    '-v', `${name(bot)}-data:/app/${bot.persist}`,
    name(bot),
    ...(bot.start ? ['sh', '-c', bot.start] : [])
  ], { log });
  await docker(['image', 'prune', '-f']).catch(() => {});
}

export const start = (bot) => docker(['start', name(bot)]);
export const stop = (bot) => docker(['stop', name(bot)]);
export const restart = (bot) => docker(['restart', name(bot)]);
export const logs = (bot) => docker(['logs', '--tail', '200', name(bot)]);

export async function inspect(bot) {
  try {
    const out = await docker(['inspect', '-f', '{{.State.Status}} {{.RestartCount}}', name(bot)]);
    const [status, restarts] = out.trim().split(' ');
    return { status, restarts: Number(restarts) };
  } catch { return { status: 'missing', restarts: 0 }; }
}

export async function remove(bot) {
  await docker(['rm', '-f', name(bot)]).catch(() => {});
  await docker(['volume', 'rm', `${name(bot)}-data`]).catch(() => {});
  await docker(['image', 'rm', name(bot)]).catch(() => {});
}
