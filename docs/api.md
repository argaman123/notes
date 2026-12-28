# Notes API

Everything is under `/api`, JSON in and out, same origin as the app. Signed-in requests carry the
`notes_session` cookie (HttpOnly, a year long).

## Health
- `GET /api/health` → `{ ok, version }`

## Signing in
- `GET /api/auth/state` → `{ authed, hasPassword, canSetup, passkeys }`. `canSetup` is true only before a
  password exists and only from home or Tailscale addresses.
- `POST /api/auth/setup { password }` → sets the first password and signs in (403 from the open internet, 409 once set).
- `POST /api/auth/login { password }` → signs in (401 wrong, 429 after 10 wrong tries in 10 minutes from one address).
- `POST /api/auth/check { password }` (signed in) → confirms the password without a new sign-in, to open a locked folder.
- `POST /api/auth/logout`
- Face ID (WebAuthn passkeys; the site's host name is the relying party):
  - `POST /api/auth/passkey/register/options` (signed in) → creation options; then
    `POST /api/auth/passkey/register/verify { credential, label }`.
  - `POST /api/auth/passkey/login/options` → request options (404 when none set up); then
    `POST /api/auth/passkey/login/verify { credential }` → signs in.
  - `DELETE /api/auth/passkeys` (signed in) → turns Face ID off everywhere.

## Sync
`POST /api/sync { cursor, notes: [...], folders: [...] }` (signed in) →
`{ cursor, notes: [...], folders: [...] }`.

- Records are the app's own shapes: notes `{ id, folderId, doc, title, preview, pinned, createdAt, updatedAt,
  deleted, trashedAt, locked }` (`locked` may be left out by older apps; the note then keeps its lock as it is), folders `{ id, name, icon, color, sort, updatedAt, deleted, locked }`. Sent records add `baseRev`, the
  `rev` of the copy they were edited from (0 for new); returned ones carry their `rev`.
- The reply holds everything changed since `cursor`, plus the server's copy of every record that was sent.
- Notes also send `base` (`{ updatedAt, folderId, pinned, trashedAt, locked }` of the server copy they were edited
  from; older apps leave it out). With it, a pin, lock, move or trip to Trash joins an edit made elsewhere instead of
  making a second note, and an edit beats a trip to Trash.
- Conflicts (the server's `rev` moved past `baseRev`): notes keep both; the newer edit keeps the id and the
  other becomes a new note. An edit beats a delete. Folders: the newer edit wins. See `backend/app/engine/sync.py`.
- Deletes are records with `deleted: true` (kept so other devices learn of them).
