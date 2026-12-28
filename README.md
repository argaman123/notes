<div align="center">

<img src="frontend/public/icon-192.png" width="96" alt="Notes icon">

# Notes

![React 19](https://img.shields.io/badge/React-19-2BC4C4?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-181D23?logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-SQLite-181D23?logo=fastapi&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-works%20offline-181D23?logo=pwa&logoColor=white)
![License](https://img.shields.io/badge/license-GPL--3.0-181D23)

**A self-hosted, offline-first notes app that just works.**

<img src="docs/images/v43/notes.png" width="860" alt="Notes on a computer and on a phone">

</div>

## Features

- **Offline-first.** Every note is stored on the device and syncs through your server.
- **No lost edits.** If a note was changed on two devices, both versions are kept.
- **Mixed RTL and LTR.** Direction is set per line and per list, so Hebrew and English can share a note.
- **Locked notes and folders.** Opened with a passkey (Face ID, Touch ID, Windows Hello) or your password. The lock is in the app only; notes aren't encrypted on the server.
- **One container, one SQLite file.** A single user, and no other services.

## Get started

You need [Docker](https://docs.docker.com/get-docker/) on the computer that will keep your notes. A Raspberry Pi is enough.

### 1. Run it

```bash
git clone https://github.com/argaman123/notes.git
cd notes
mkdir data
docker compose up -d --build
```

Open `http://localhost:8185` and choose your password. Do it before you put the app on the internet: whoever sets the password owns the notes. There is one user, you.

On Linux, the app runs as user 1000 and needs to be able to write to `data`.

### 2. Give it an address

Installing the app, working offline and Face ID all need HTTPS. With [Caddy](https://caddyserver.com) that takes three lines:

```
notes.example.com {
    reverse_proxy localhost:8185
}
```

### 3. Install it

- **iPhone:** open the address in Safari, then **Share › Add to Home Screen**.
- **Android:** open it in Chrome, then **Install app** in the menu.
- **Computer:** click the install button in the address bar of Chrome or Edge.

### 4. Back it up

Everything is in `data/notes.db`. On Linux, `deploy/install-cron.sh` adds a nightly copy to `data/backups` and keeps the last 30.

<details>
<summary><b>Develop</b></summary>

You need Python 3.12 and Node 22.

```bash
cd backend
python3.12 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
DATA_DIR=.dev/data .venv/bin/uvicorn app.main:app --port 8765 --reload
```

```bash
cd frontend
npm install
npm run dev        # http://localhost:5180, or /?demo for sample notes
```

Tests: `.venv/bin/pytest -q` in `backend/`, and `npx vitest run` in `frontend/`.

</details>

<details>
<summary><b>How it works</b></summary>

- **The app** is React, with [TipTap](https://tiptap.dev) for the editor, [Base UI](https://base-ui.com) and [Tailwind CSS](https://tailwindcss.com) for the interface, and [Dexie](https://dexie.org) to keep every note on the device.
- **The server** is one [FastAPI](https://fastapi.tiangolo.com) container with a SQLite file. It serves the app and its [API](docs/api.md).
- **Sync** sends each change with the version it was based on. A pin or a move made on one device joins an edit made on another; two different edits of the same text become two notes.

</details>

## License

Free software under the [GNU General Public License v3.0](LICENSE).
