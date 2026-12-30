# Host-Api

Self-hosted API that deploys WhatsApp, Telegram, Discord and other bots from public GitHub repos into Docker containers.

## Requirements
- A Linux VPS (Ubuntu 24.04 recommended), 2 GB RAM or more
- A domain or subdomain pointing to the VPS
- Node.js 22+, Git, Docker

## Install
1. Install Git, Docker and Node.js 22 using their official instructions.
2. Run `sudo systemctl enable --now docker`.
3. `git clone https://github.com/tpRaider/hostAPI && cd hostAPI`
4. `npm ci`
5. `cp .env.example .env` and set `ALLOWED_ORIGIN` to your frontend's address.
6. `npm start`, then read your credentials with `cat credentials.json`.

## Run 24/7
Create `/etc/systemd/system/host-api.service` (change user and paths):

```ini
[Unit]
After=docker.service
Requires=docker.service

[Service]
User=deploy
WorkingDirectory=/home/deploy/Host-Api
ExecStart=/usr/bin/npm start
Restart=always

[Install]
WantedBy=multi-user.target
```

The user must be in the `docker` group (this is root-level access, so protect it).
Then: `sudo systemctl enable --now host-api`

## HTTPS
Install Caddy and put this in `/etc/caddy/Caddyfile`, then `sudo systemctl reload caddy`:

```
api.yourdomain.com {
    reverse_proxy 127.0.0.1:3000
}
```

## Connect a frontend
**Admin dashboard (browser):** ask for the API address and admin password, then use the token (valid 12 hours).

```js
const API = 'https://api.yourdomain.com';
const { token } = await fetch(`${API}/api/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password })
}).then((r) => r.json());

const bots = await fetch(`${API}/api/bots`, {
  headers: { Authorization: `Bearer ${token}` }
}).then((r) => r.json());
```

**Customer websites:** your own server sends `x-api-key: <key>`. Never put the key or admin password in browser code. Your server must check which customer owns each bot (use the `owner` field).

## Endpoints
| Method | Path | Purpose |
|---|---|---|
| GET | /api/health | Check the API is up |
| POST | /api/login | Get an admin token |
| GET | /api/bots?owner= | List bots |
| POST | /api/bots | Deploy a bot |
| GET | /api/bots/:id | Status and restart count |
| GET | /api/bots/:id/logs | Build and runtime logs |
| POST | /api/bots/:id/start, stop, restart, redeploy | Control a bot |
| PATCH | /api/bots/:id | Change env or expiresAt |
| DELETE | /api/bots/:id | Remove bot and its data |

Deploy body Example:

```json
{
  "name": "My Bot",
  "repo": "https://github.com/user/repo",
  "runtime": "node",
  "start": "npm start",
  "persist": "session",
  "env": { "BOT_TOKEN": "value" },
  "owner": "customer-1",
  "expiresAt": "2027-03-31T23:59:00Z"
}
```

- `runtime`: see Languages below
- `persist`: folder inside the bot that survives redeploys, such as a WhatsApp session folder. It starts empty.
- `expiresAt`: the bot stops at this time. Send `null` for no expiry.

## Supported languages
<p>
  <img src="https://skillicons.dev/icons?i=nodejs,python,go,php,dotnet" alt="Node.js, Python, Go, PHP, .NET" />
</p>

**Until January 2027, Node.js, Python, Go, PHP and .NET are the only supported languages.**

| runtime | Needs in repo | Example start |
|---|---|---|
| node | package.json | `npm start` |
| python | requirements.txt | `python bot.py` |
| go | go.mod, main package at root | `./bot` |
| php | composer.json if it has packages | `php bot.php` |
| dotnet | one project or solution | `dotnet out/Bot.dll` |

Replace `bot` in the examples with your own file or project name. `GET /api/runtimes` lists the options.

## Behaviour
Crashed bots restart automatically, also after a server reboot. Stopped bots stay stopped.

## Limits
Public GitHub repos only. No disk quota per bot. Docker isolation is not perfect, so host only users you can hold to your rules. Keep the server's security updates on and back up `credentials.json` and `data/`.
