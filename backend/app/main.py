"""The Notes server: the API under /api, and the built app for every other path."""
import json
import os
import secrets
import uuid
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field
from webauthn import (
    generate_authentication_options, generate_registration_options, options_to_json,
    verify_authentication_response, verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria, PublicKeyCredentialDescriptor, ResidentKeyRequirement, UserVerificationRequirement,
)

from . import auth
from .db import Db
from .engine.sync import resolve_folder, resolve_note

APP_VERSION = os.environ.get("APP_VERSION", "dev")
STATIC_DIR = Path(__file__).parent / "static"
NO_CACHE = {"index.html", "sw.js", "registerSW.js", "manifest.webmanifest"}


# ---------------------------------------------------------------- shapes
class NoteBase(BaseModel):
    """The server's copy a change was made from, without its text."""
    updatedAt: int
    folderId: str | None = None
    pinned: bool
    trashedAt: int | None = None
    locked: bool = False


class NoteIn(BaseModel):
    id: str = Field(max_length=64)
    folderId: str | None = Field(default=None, max_length=64)
    doc: Any
    title: str
    preview: str
    pinned: bool
    createdAt: int
    updatedAt: int
    deleted: bool
    trashedAt: int | None = None
    # Opens only with Face ID or the password. None (an app from before note locks): stays as it is.
    locked: bool | None = None
    baseRev: int = 0
    base: NoteBase | None = None  # None: an app from before it was sent


class FolderIn(BaseModel):
    id: str = Field(max_length=64)
    name: str = Field(max_length=200)
    icon: str = Field(max_length=40)
    color: str | None = Field(default=None, max_length=20)
    sort: float
    updatedAt: int
    deleted: bool
    locked: bool = False
    baseRev: int = 0


class SyncIn(BaseModel):
    cursor: int = 0
    notes: list[NoteIn] = Field(default_factory=list, max_length=5000)
    folders: list[FolderIn] = Field(default_factory=list, max_length=1000)


class PasswordIn(BaseModel):
    password: str = Field(min_length=1, max_length=200)


class PasskeyIn(BaseModel):
    credential: dict
    label: str | None = Field(default=None, max_length=100)


# ---------------------------------------------------------------- rows <-> records
def note_out(r) -> dict:
    return {"id": r["id"], "rev": r["rev"], "folderId": r["folder_id"], "doc": json.loads(r["doc"]), "title": r["title"],
            "preview": r["preview"], "pinned": bool(r["pinned"]), "createdAt": r["created_at"],
            "updatedAt": r["updated_at"], "deleted": bool(r["deleted"]), "trashedAt": r["trashed_at"],
            "locked": bool(r["locked"])}


def folder_out(r) -> dict:
    return {"id": r["id"], "rev": r["rev"], "name": r["name"], "icon": r["icon"], "color": r["color"], "sort": r["sort"],
            "updatedAt": r["updated_at"], "deleted": bool(r["deleted"]), "locked": bool(r["locked"])}


def create_app(data_dir: Path | None = None, static_dir: Path | None = None,
               clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc)) -> FastAPI:
    data = Path(data_dir or os.environ.get("DATA_DIR", "./data"))
    static = Path(static_dir or os.environ.get("STATIC_DIR") or STATIC_DIR).resolve()
    db = Db(data / "notes.db")
    limiter = auth.LoginLimiter()
    challenges: dict[str, tuple[bytes, datetime]] = {}  # passkey challenges, a few minutes each
    app = FastAPI(title="Notes", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.db = db

    def client_ip(request: Request) -> str:
        return request.client.host if request.client else ""

    def secure(request: Request) -> bool:
        return request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"

    def signed_in(request: Request, response: Response, label: str | None) -> dict:
        token = auth.create_session(db, clock(), label)
        response.set_cookie(auth.COOKIE, token, max_age=auth.SESSION_DAYS * 86400, httponly=True,
                            secure=secure(request), samesite="lax", path="/")
        return {"ok": True}

    def require_auth(request: Request) -> None:
        if not auth.session_ok(db, request.cookies.get(auth.COOKIE), clock()):
            raise HTTPException(401, "Not signed in")

    def relying_party(request: Request) -> tuple[str, str]:
        """Passkeys belong to the site's own name; the page asking must be on that same name."""
        origin = request.headers.get("origin") or ""
        host = urlparse(origin).hostname
        served_as = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(":")[0]
        if not host or host != served_as:
            raise HTTPException(400, "Bad origin")
        return host, origin

    def new_challenge(response: Response) -> bytes:
        now = clock()
        for k in [k for k, (_, exp) in challenges.items() if exp < now]:
            del challenges[k]
        cid, ch = secrets.token_urlsafe(16), secrets.token_bytes(32)
        challenges[cid] = (ch, now + timedelta(minutes=5))
        response.set_cookie("notes_chal", cid, max_age=300, httponly=True, samesite="strict", path="/api/auth/passkey")
        return ch

    def take_challenge(request: Request) -> bytes:
        item = challenges.pop(request.cookies.get("notes_chal", ""), None)
        if not item or item[1] < clock():
            raise HTTPException(400, "Expired, try again")
        return item[0]

    # ------------------------------------------------------------ health
    @app.get("/api/health")
    def health():
        return {"ok": True, "version": APP_VERSION}

    # ------------------------------------------------------------ sign-in
    @app.get("/api/auth/state")
    def state(request: Request):
        has_pw = db.get_meta("password") is not None
        return {"authed": auth.session_ok(db, request.cookies.get(auth.COOKIE), clock()), "hasPassword": has_pw,
                "canSetup": not has_pw and auth.setup_allowed_from(client_ip(request)),
                "passkeys": len(db.query("SELECT id FROM passkeys"))}

    @app.post("/api/auth/setup")
    def setup(body: PasswordIn, request: Request, response: Response):
        if db.get_meta("password") is not None:
            raise HTTPException(409, "Already set up")
        if not auth.setup_allowed_from(client_ip(request)):
            raise HTTPException(403, "Set up from home or over Tailscale")
        if len(body.password) < 4:
            raise HTTPException(400, "Too short")
        db.set_meta("password", auth.hash_password(body.password))
        return signed_in(request, response, request.headers.get("user-agent"))

    @app.post("/api/auth/login")
    def login(body: PasswordIn, request: Request, response: Response):
        ip, now = client_ip(request), clock()
        if limiter.blocked(ip, now):
            raise HTTPException(429, "Too many tries, wait a few minutes")
        if not auth.verify_password(body.password, db.get_meta("password")):
            limiter.fail(ip, now)
            raise HTTPException(401, "Wrong password")
        return signed_in(request, response, request.headers.get("user-agent"))

    @app.post("/api/auth/check", dependencies=[Depends(require_auth)])
    def check_password(body: PasswordIn, request: Request):
        """Confirms the password without a new sign-in (to open a locked folder on a device without Face ID)."""
        ip, now = client_ip(request), clock()
        if limiter.blocked(ip, now):
            raise HTTPException(429, "Too many tries, wait a few minutes")
        if not auth.verify_password(body.password, db.get_meta("password")):
            limiter.fail(ip, now)
            raise HTTPException(401, "Wrong password")
        return {"ok": True}

    @app.post("/api/auth/logout")
    def logout(request: Request, response: Response):
        auth.end_session(db, request.cookies.get(auth.COOKIE))
        response.delete_cookie(auth.COOKIE, path="/")
        return {"ok": True}

    # ------------------------------------------------------------ passkeys (Face ID)
    @app.post("/api/auth/passkey/register/options", dependencies=[Depends(require_auth)])
    def passkey_register_options(request: Request, response: Response):
        rp_id, _ = relying_party(request)
        existing = [PublicKeyCredentialDescriptor(id=base64url_to_bytes(r["id"])) for r in db.query("SELECT id FROM passkeys")]
        opts = generate_registration_options(
            rp_id=rp_id, rp_name="Notes", user_id=b"notes-owner", user_name="Notes", user_display_name="Notes",
            challenge=new_challenge(response), exclude_credentials=existing,
            authenticator_selection=AuthenticatorSelectionCriteria(
                resident_key=ResidentKeyRequirement.PREFERRED, user_verification=UserVerificationRequirement.REQUIRED))
        return JSONResponse(json.loads(options_to_json(opts)), headers=dict(response.headers))

    @app.post("/api/auth/passkey/register/verify", dependencies=[Depends(require_auth)])
    def passkey_register_verify(body: PasskeyIn, request: Request):
        rp_id, origin = relying_party(request)
        try:
            v = verify_registration_response(credential=body.credential, expected_challenge=take_challenge(request),
                                             expected_rp_id=rp_id, expected_origin=origin, require_user_verification=True)
        except HTTPException:
            raise
        except Exception as e:  # the library raises its own errors for any bad response
            raise HTTPException(400, f"Face ID not set up: {e}") from e
        with db.tx() as c:
            c.execute("INSERT OR REPLACE INTO passkeys(id, public_key, sign_count, label, created_at) VALUES (?, ?, ?, ?, ?)",
                      (bytes_to_base64url(v.credential_id), v.credential_public_key, v.sign_count,
                       body.label or request.headers.get("user-agent"), clock().isoformat(timespec="seconds")))
        return {"ok": True}

    @app.post("/api/auth/passkey/login/options")
    def passkey_login_options(request: Request, response: Response):
        rp_id, _ = relying_party(request)
        creds = [PublicKeyCredentialDescriptor(id=base64url_to_bytes(r["id"])) for r in db.query("SELECT id FROM passkeys")]
        if not creds:
            raise HTTPException(404, "No Face ID set up")
        opts = generate_authentication_options(rp_id=rp_id, challenge=new_challenge(response), allow_credentials=creds,
                                               user_verification=UserVerificationRequirement.REQUIRED)
        return JSONResponse(json.loads(options_to_json(opts)), headers=dict(response.headers))

    @app.post("/api/auth/passkey/login/verify")
    def passkey_login_verify(body: PasskeyIn, request: Request, response: Response):
        rp_id, origin = relying_party(request)
        cred_id = str(body.credential.get("id", ""))
        rows = db.query("SELECT public_key, sign_count FROM passkeys WHERE id = ?", (cred_id,))
        if not rows:
            raise HTTPException(401, "Unknown Face ID")
        try:
            v = verify_authentication_response(
                credential=body.credential, expected_challenge=take_challenge(request), expected_rp_id=rp_id,
                expected_origin=origin, credential_public_key=rows[0]["public_key"],
                credential_current_sign_count=rows[0]["sign_count"], require_user_verification=True)
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(401, f"Face ID didn't match: {e}") from e
        with db.tx() as c:
            c.execute("UPDATE passkeys SET sign_count = ? WHERE id = ?", (v.new_sign_count, cred_id))
        return signed_in(request, response, request.headers.get("user-agent"))

    @app.delete("/api/auth/passkeys", dependencies=[Depends(require_auth)])
    def passkeys_off():
        with db.tx() as c:
            c.execute("DELETE FROM passkeys")
        return {"ok": True}

    # ------------------------------------------------------------ sync
    @app.post("/api/sync", dependencies=[Depends(require_auth)])
    def sync(body: SyncIn):
        """Takes the client's changes, returns everything changed since its cursor plus the server's copy
        of every record it sent (so it learns new revs and conflict outcomes)."""
        with db.tx() as c:
            rev = int((c.execute("SELECT v FROM meta WHERE k = 'rev'").fetchone() or ["0"])[0])
            for n in body.notes:
                row = c.execute("SELECT * FROM notes WHERE id = ?", (n.id,)).fetchone()
                incoming = n.model_dump(exclude={"baseRev", "base"})
                if incoming["locked"] is None:
                    incoming["locked"] = bool(row["locked"]) if row else False
                for w in resolve_note(note_out(row) if row else None, incoming, n.baseRev, lambda: str(uuid.uuid4()),
                                      n.base.model_dump() if n.base else None):
                    rev += 1
                    c.execute(
                        "INSERT INTO notes(id, rev, folder_id, doc, title, preview, pinned, created_at, updated_at, deleted, trashed_at, locked)"
                        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET rev = excluded.rev,"
                        " folder_id = excluded.folder_id, doc = excluded.doc, title = excluded.title, preview = excluded.preview,"
                        " pinned = excluded.pinned, created_at = excluded.created_at, updated_at = excluded.updated_at,"
                        " deleted = excluded.deleted, trashed_at = excluded.trashed_at, locked = excluded.locked",
                        (w["id"], rev, w["folderId"], json.dumps(w["doc"], ensure_ascii=False), w["title"], w["preview"],
                         int(w["pinned"]), w["createdAt"], w["updatedAt"], int(w["deleted"]), w.get("trashedAt"), int(bool(w.get("locked")))))
            for f in body.folders:
                row = c.execute("SELECT * FROM folders WHERE id = ?", (f.id,)).fetchone()
                for w in resolve_folder(folder_out(row) if row else None, f.model_dump(exclude={"baseRev"}), f.baseRev):
                    rev += 1
                    c.execute(
                        "INSERT INTO folders(id, rev, name, icon, color, sort, updated_at, deleted, locked) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
                        " ON CONFLICT(id) DO UPDATE SET rev = excluded.rev, name = excluded.name, icon = excluded.icon,"
                        " color = excluded.color, sort = excluded.sort, updated_at = excluded.updated_at, deleted = excluded.deleted,"
                        " locked = excluded.locked",
                        (w["id"], rev, w["name"], w["icon"], w["color"], w["sort"], w["updatedAt"], int(w["deleted"]), int(w.get("locked", False))))
            c.execute("INSERT INTO meta(k, v) VALUES ('rev', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", (str(rev),))
            sent_n, sent_f = [n.id for n in body.notes], [f.id for f in body.folders]
            notes = c.execute(f"SELECT * FROM notes WHERE rev > ? OR id IN ({','.join('?' * len(sent_n)) or 'NULL'})",
                              (body.cursor, *sent_n)).fetchall()
            folders = c.execute(f"SELECT * FROM folders WHERE rev > ? OR id IN ({','.join('?' * len(sent_f)) or 'NULL'})",
                                (body.cursor, *sent_f)).fetchall()
        return {"cursor": rev, "notes": [note_out(r) for r in notes], "folders": [folder_out(r) for r in folders]}

    # ------------------------------------------------------------ the app itself
    @app.get("/api/{rest:path}")
    def api_404(rest: str):
        raise HTTPException(404, "Not found")

    @app.get("/{path:path}")
    def spa(path: str):
        target = (static / path).resolve()
        if path and target.is_file() and static in target.parents:
            immutable = "/assets/" in f"/{path}" or target.name.startswith("workbox-")
            return FileResponse(target, headers={"Cache-Control": "public, max-age=31536000, immutable" if immutable and
                                                 target.name not in NO_CACHE else "no-cache"})
        index = static / "index.html"
        if index.is_file():
            return FileResponse(index, headers={"Cache-Control": "no-cache"})
        raise HTTPException(404, "Not built")

    return app


app = create_app()
