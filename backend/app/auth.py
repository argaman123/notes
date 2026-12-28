"""One owner. A password (scrypt), long sessions in an HttpOnly cookie, and passkeys (Face ID / Touch ID /
Windows Hello) through WebAuthn."""
import hashlib
import hmac
import ipaddress
import secrets
from datetime import datetime, timedelta

from .db import Db

SESSION_DAYS = 365
COOKIE = "notes_session"


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(password.encode(), salt=salt, n=2 ** 14, r=8, p=1)
    return f"scrypt${salt.hex()}${h.hex()}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:
        return False
    try:
        _, salt, digest = stored.split("$")
    except ValueError:
        return False
    h = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2 ** 14, r=8, p=1)
    return hmac.compare_digest(h.hex(), digest)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(db: Db, now: datetime, label: str | None = None) -> str:
    token = secrets.token_urlsafe(32)
    with db.tx() as c:
        c.execute("INSERT INTO sessions(token_hash, created_at, expires_at, label) VALUES (?, ?, ?, ?)",
                  (_token_hash(token), now.isoformat(timespec="seconds"),
                   (now + timedelta(days=SESSION_DAYS)).isoformat(timespec="seconds"), label))
    return token


def session_ok(db: Db, token: str | None, now: datetime) -> bool:
    if not token:
        return False
    rows = db.query("SELECT expires_at FROM sessions WHERE token_hash = ?", (_token_hash(token),))
    return bool(rows) and rows[0]["expires_at"] > now.isoformat(timespec="seconds")


def end_session(db: Db, token: str | None) -> None:
    if token:
        with db.tx() as c:
            c.execute("DELETE FROM sessions WHERE token_hash = ?", (_token_hash(token),))


TRUSTED_NETS = [ipaddress.ip_network(n) for n in ("127.0.0.0/8", "::1/128", "10.0.0.0/8", "172.16.0.0/12",
                                                  "192.168.0.0/16", "100.64.0.0/10", "fd7a:115c:a1e0::/48")]


def setup_allowed_from(ip: str | None) -> bool:
    """The very first password can only be chosen from home or over Tailscale, never from the open
    internet (otherwise whoever finds the site first would own it)."""
    try:
        addr = ipaddress.ip_address(ip or "")
    except ValueError:
        return False
    return any(addr in n for n in TRUSTED_NETS)


class LoginLimiter:
    """At most `limit` wrong passwords per address per `window`."""

    def __init__(self, limit: int = 10, window: timedelta = timedelta(minutes=10)):
        self.limit, self.window, self.fails = limit, window, {}

    def blocked(self, ip: str, now: datetime) -> bool:
        recent = [t for t in self.fails.get(ip, []) if now - t < self.window]
        self.fails[ip] = recent
        return len(recent) >= self.limit

    def fail(self, ip: str, now: datetime) -> None:
        self.fails.setdefault(ip, []).append(now)
