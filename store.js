import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

export const DATA = new URL('./data/', import.meta.url).pathname;
mkdirSync(DATA + 'bots', { recursive: true, mode: 0o700 });

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, value) => {
  writeFileSync(file + '.tmp', JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(file + '.tmp', file);
};

const CREDENTIALS = new URL('./credentials.json', import.meta.url).pathname;
if (!existsSync(CREDENTIALS)) {
  write(CREDENTIALS, {
    name: process.env.HOST_NAME || 'Prisma Host',
    apiDetails: {
      name: 'host-' + randomBytes(3).toString('hex'),
      key: randomBytes(32).toString('hex'),
      password: randomBytes(18).toString('base64url')
    }
  });
  console.log('New credentials saved to credentials.json');
}
export const credentials = read(CREDENTIALS);

const DB = DATA + 'bots.json';
export const bots = existsSync(DB) ? read(DB) : {};
export const save = () => write(DB, bots);
