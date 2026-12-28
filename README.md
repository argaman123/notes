<div align="center">

<img src="frontend/public/icon-192.png" width="96" alt="Notes icon">

# Notes

![React 19](https://img.shields.io/badge/React-19-2BC4C4?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-181D23?logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-SQLite-181D23?logo=fastapi&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-works%20offline-181D23?logo=pwa&logoColor=white)
![License](https://img.shields.io/badge/license-GPL--3.0-181D23)

**Your notes, on your phone and your computer, from your own server.**

<img src="docs/images/v43/notes.png" width="860" alt="Notes on a computer and on a phone">

</div>

## Features

- **Works offline.** Notes open from the device at once and sync when there's a connection.
- **Keeps both.** Change the same note on two devices at once and you get both versions.
- **Hebrew and English together.** Every line and every list takes its own direction.
- **Checklists, headings that fold, highlights.** Drag any item to reorder it.
- **Folders with a colour.** An open folder colours its notes, down to the cursor.
- **Forgiving search.** Any words in any order, and one wrong letter is fine.
- **Locked notes and folders.** Open them with Face ID, Touch ID, Windows Hello or your password.
- **Made for each screen.** Swipes and long presses on the phone; shortcuts, right-click and drag and drop on the computer.

<div align="center">

| <img src="docs/images/v43/open.gif" width="260" alt="A note growing out of its card and closing back into it"> | <img src="docs/images/v43/folders.png" width="260" alt="The folders drawer"> | <img src="docs/images/v43/search.png" width="260" alt="Search with the matches marked"> |
|:---:|:---:|:---:|
| A note grows out of its card | Folders | Search |

<img src="docs/images/v43/window.png" width="860" alt="A note open on the computer, in Hebrew and English">

</div>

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

## Privacy

Your notes stay on your server and your devices, and nothing is sent anywhere else. They aren't encrypted on disk: a lock hides a note in the app, but someone with access to the server can still read it.

<details>
<summary><b>Keyboard shortcuts</b></summary>

| Key | What it does |
| --- | --- |
| <kbd>N</kbd> | New note |
| <kbd>/</kbd> or <kbd>Ctrl</kbd> <kbd>K</kbd> | Search |
| <kbd>Ctrl</kbd> click, <kbd>Shift</kbd> click | Select notes, or a range |
| <kbd>Ctrl</kbd> <kbd>A</kbd> | Select all |
| <kbd>Delete</kbd> | Move the selection to Trash |
| <kbd>Esc</kbd> | Close the note, or clear the selection |

On a Mac, use <kbd>⌘</kbd> instead of <kbd>Ctrl</kbd>.

</details>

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
- **Animations** use only transform, opacity and clip-path, handed to the browser, so they can turn around midway and follow a finger.

</details>

## License

Free software under the [GNU General Public License v3.0](LICENSE).
