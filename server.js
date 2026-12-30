import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { readFile, mkdir, rm } from 'node:fs/promises';
import { credentials, bots, save, DATA } from './store.js';
import * as docker from './docker.js';

const { PORT = 3000, HOST = '127.0.0.1', ALLOWED_ORIGIN } = process.env;
const app = express();
const sessions = new Map();
const busy = new Set();
const runtimes = Object.keys(docker.dockerfiles);

if (ALLOWED_ORIGIN) app.use(cors({ origin: ALLOWED_ORIGIN.split(',') }));
app.set('trust proxy', 'loopback');
app.use(express.json({ limit: '32kb' }));

const hash = (s) => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(hash(a), hash(b));
const fail = (status, message) => Object.assign(new Error(message), { status });
const dirOf = (bot) => DATA + 'bots/' + bot.id;
const expired = (bot) => bot.expiresAt !== null && Date.parse(bot.expiresAt) <= Date.now();

app.get('/api/health', (req, res) => res.json({ ok: true, name: credentials.name }));

app.post('/api/login', rateLimit({ windowMs: 15 * 60_000, limit: 10 }), (req, res) => {
  if (!same(req.body?.password, credentials.apiDetails.password)) throw fail(401, 'Wrong password');
  const token = randomBytes(32).toString('hex');
  sessions.set(token, Date.now() + 12 * 3600_000);
  res.json({ token });
});

app.use('/api', (req, res, next) => {
  const token = req.get('authorization')?.replace('Bearer ', '');
  const key = req.get('x-api-key');
  if ((key && same(key, credentials.apiDetails.key)) || sessions.get(token) > Date.now()) return next();
  throw fail(401, 'Unauthorized');
});

function cleanEnv(env = {}) {
  const ok = env && typeof env === 'object' && !Array.isArray(env) && Object.entries(env)
    .every(([k, v]) => /^[A-Za-z_]\w*$/.test(k) && typeof v === 'string' && !/[\r\n\0]/.test(v));
  if (!ok) throw fail(400, 'env must be an object of single-line text values');
  return env;
}

function expiry(value) {
  if (value === null || value === undefined) return null;
  if (Number.isNaN(Date.parse(value))) throw fail(400, 'expiresAt must be a date');
  return new Date(value).toISOString();
}

async function view({ env, ...bot }) {
  const live = await docker.inspect(bot);
  const status = bot.state === 'deploying' || bot.state === 'failed' ? bot.state : live.status;
  return { ...bot, envKeys: Object.keys(env), status, restarts: live.restarts, expired: expired(bot) };
}

// Runs one action at a time per bot
async function locked(bot, action) {
  if (busy.has(bot.id)) throw fail(409, 'This bot is busy');
  busy.add(bot.id);
  try { return await action(); } finally { busy.delete(bot.id); }
}

function deployInBackground(bot) {
  if (busy.has(bot.id)) throw fail(409, 'This bot is busy');
  bot.state = 'deploying';
  save();
  locked(bot, async () => {
    try {
      await docker.deploy(bot, dirOf(bot));
      bot.state = 'running';
      if (expired(bot)) { await docker.stop(bot); bot.state = 'stopped'; }
    } catch (err) {
      console.error(bot.id, err.message);
      bot.state = 'failed';
    }
    save();
  }).catch((err) => console.error(err.message));
}

app.get('/api/runtimes', (req, res) => res.json(runtimes));

app.get('/api/bots', async (req, res) => {
  const list = Object.values(bots).filter((b) => !req.query.owner || b.owner === req.query.owner);
  res.json(await Promise.all(list.map(view)));
});

app.post('/api/bots', async (req, res) => {
  const { name, repo, branch = '', runtime = 'node', start = '', persist = 'data', owner = '', env, expiresAt } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim() || name.length > 40) throw fail(400, 'name is required (max 40)');
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(repo)) throw fail(400, 'repo must be a public GitHub URL');
  if (branch && !/^\w[\w./-]*$/.test(branch)) throw fail(400, 'Invalid branch');
  if (!runtimes.includes(runtime)) throw fail(400, 'runtime: ' + runtimes.join(', '));
  if (typeof start !== 'string' || !start.trim()) throw fail(400, 'start command is required');
  if (!/^\w[\w-]*$/.test(persist)) throw fail(400, 'persist must be a folder name');

  const bot = {
    id: randomBytes(6).toString('hex'), name, repo, branch, runtime, start, persist,
    owner: String(owner), env: cleanEnv(env), expiresAt: expiry(expiresAt), createdAt: new Date().toISOString()
  };
  await mkdir(dirOf(bot), { recursive: true, mode: 0o700 });
  bots[bot.id] = bot;
  deployInBackground(bot);
  res.status(202).json({ id: bot.id, status: 'deploying' });
});

app.param('id', (req, res, next, id) => {
  if (!Object.hasOwn(bots, id)) return next(fail(404, 'Bot not found'));
  req.bot = bots[id];
  next();
});

app.get('/api/bots/:id', async (req, res) => res.json(await view(req.bot)));

app.get('/api/bots/:id/logs', async (req, res) => {
  const build = await readFile(dirOf(req.bot) + '/build.log', 'utf8').catch(() => '');
  res.json({ build: build.slice(-20_000), runtime: await docker.logs(req.bot).catch(() => '') });
});

app.post('/api/bots/:id/:action', async (req, res) => {
  const { bot } = req;
  const { action } = req.params;
  if (!['start', 'stop', 'restart', 'redeploy'].includes(action)) throw fail(404, 'Unknown action');
  if (action !== 'stop' && expired(bot)) throw fail(403, 'This bot has expired');
  if (action === 'redeploy') {
    deployInBackground(bot);
    return res.status(202).json({ status: 'deploying' });
  }
  await locked(bot, async () => {
    await docker[action](bot);
    bot.state = action === 'stop' ? 'stopped' : 'running';
    save();
  });
  res.json(await view(bot));
});

// env changes apply on the next redeploy
app.patch('/api/bots/:id', async (req, res) => {
  const { env, expiresAt } = req.body ?? {};
  if (env !== undefined) req.bot.env = cleanEnv(env);
  if (expiresAt !== undefined) req.bot.expiresAt = expiry(expiresAt);
  save();
  res.json(await view(req.bot));
});

app.delete('/api/bots/:id', async (req, res) => {
  await locked(req.bot, async () => {
    await docker.remove(req.bot);
    await rm(dirOf(req.bot), { recursive: true, force: true });
    delete bots[req.bot.id];
    save();
  });
  res.status(204).end();
});

app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status === 500) console.error(err.message);
  res.status(status).json({ error: status === 500 ? 'Server error' : err.message });
});

async function stopExpired() {
  for (const bot of Object.values(bots)) {
    if (!expired(bot) || busy.has(bot.id)) continue;
    const { status } = await docker.inspect(bot);
    if (status !== 'running' && status !== 'restarting') continue;
    await locked(bot, async () => {
      await docker.stop(bot);
      bot.state = 'stopped';
      save();
    }).catch((err) => console.error(bot.id, err.message));
  }
}

for (const bot of Object.values(bots)) if (bot.state === 'deploying') bot.state = 'failed';
save();
await docker.ensureNetwork();
await stopExpired();
setInterval(() => stopExpired().catch((e) => console.error(e.message)), 30_000);
app.listen(PORT, HOST, () => console.log(`${credentials.name} API on http://${HOST}:${PORT}`));

