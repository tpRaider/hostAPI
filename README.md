<p align="center">
  <img width="100%" src="https://capsule-render.vercel.app/api?type=waving&color=0:7F00FF,100:00C6FF&height=200&section=header&text=hostAPI&fontSize=60&fontColor=ffffff&fontAlignY=38&desc=Self-hosted+bot+hosting+API&descAlignY=60" alt="hostAPI" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-22+-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js 22+" />
  <img src="https://img.shields.io/badge/Docker-Powered-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker" />
  <img src="https://img.shields.io/badge/Express-5-000000?style=for-the-badge&logo=express&logoColor=white" alt="Express 5" />
</p>

<p align="center">
  Deploy WhatsApp, Telegram, Discord and other bots from public GitHub repos into Docker containers.
</p>

<p align="center">
  <a href="#-installation">Installation</a> • <a href="#-connect-a-frontend">Connect a Frontend</a> • <a href="#-api-endpoints">API</a> • <a href="#-supported-languages">Languages</a>
</p>

---

## ✨ Features

| | |
|---|---|
| 🚀 **GitHub deploys** | Paste a repo link to deploy |
| 🔁 **Auto-restart** | Recovers from crashes and reboots |
| ⏳ **Expiry control** | Stops bots when their time ends |
| 🔑 **Unique credentials** | Generated on first start |
| 📜 **Logs** | Build and runtime logs through the API |

## 🧩 Supported Languages
<p align="center">
  <img src="https://skillicons.dev/icons?i=nodejs,python,go,php,dotnet" alt="Node.js, Python, Go, PHP, .NET" />
</p>

**Until March 2027, Node.js, Python, Go, PHP and .NET are the only supported languages.**

| runtime | Needs in repo | Example start |
|---|---|---|
| node | package.json | `npm start` |
| python | requirements.txt | `python bot.py` |
| go | go.mod, main package at root | `./bot` |
| php | composer.json if it has packages | `php bot.php` |
| dotnet | one project or solution | `dotnet out/Bot.dll` |

Replace `bot` in the examples with your own file or project name. `GET /api/runtimes` lists the options.

## 📋 Requirements
- A Linux VPS (Ubuntu 24.04 recommended), 2 GB RAM or more
- A domain or subdomain pointing to the VPS
- Node.js 22+, Git, Docker

## ⚙️ Installation
1. Install Git, Docker and Node.js 22 using their official instructions.
2. Run `sudo systemctl enable --now docker`.
3. `git clone https://github.com/tpRaider/hostAPI && cd hostAPI`
4. `npm ci`
5. `cp .env.example .env` and set `ALLOWED_ORIGIN` to your frontend's address.
6. `npm start`, then read your credentials with `cat credentials.json`.

## 🔁 Run 24/7
Create `/etc/systemd/system/host-api.service` (change user and paths):

```ini
[Unit]
After=docker.service
Requires=docker.service

[Service]
User=deploy
WorkingDirectory=/home/deploy/hostAPI
ExecStart=/usr/bin/npm start
Restart=always

[Install]
WantedBy=multi-user.target
```

The user must be in the `docker` group (this is root-level access, so protect it).
Then: `sudo systemctl enable --now host-api`

## 🔒 HTTPS
Install Caddy and put this in `/etc/caddy/Caddyfile`, then `sudo systemctl reload caddy`:

```
api.yourdomain.com {
    reverse_proxy 127.0.0.1:3000
}
```

## 🔌 Connect a Frontend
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

## 📡 API Endpoints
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

Deploy body:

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

- `runtime`: see [Supported languages](#-supported-languages)
- `persist`: folder inside the bot that survives redeploys, such as a WhatsApp session folder. It starts empty.
- `expiresAt`: the bot stops at this time. Send `null` for no expiry.

## 🛡️ Behaviour
Crashed bots restart automatically, also after a server reboot. Stopped bots stay stopped.

## ⚠️ Limits
Public GitHub repos only. No disk quota per bot. Docker isolation is not perfect, so host only users you can hold to your rules. Keep the server's security updates on and back up `credentials.json` and `data/`.

---

<p align="center"><b>© Trinity Prisma -Tech</b></p>
