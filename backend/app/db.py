"""SQLite storage: one connection, one writer (one container, one replica)."""
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, label TEXT
);
CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY, public_key BLOB NOT NULL, sign_count INTEGER NOT NULL, label TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY, rev INTEGER NOT NULL, folder_id TEXT, doc TEXT NOT NULL, title TEXT NOT NULL,
  preview TEXT NOT NULL, pinned INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_rev ON notes(rev);
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY, rev INTEGER NOT NULL, name TEXT NOT NULL, icon TEXT NOT NULL, color TEXT,
  sort REAL NOT NULL, updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS folders_rev ON folders(rev);
"""

# Schema changes after the first release: additive only, applied in order, once each.
MIGRATIONS: list[str] = [
    "ALTER TABLE notes ADD COLUMN trashed_at INTEGER",  # when it went to Trash (null: not in Trash)
    "ALTER TABLE folders ADD COLUMN locked INTEGER NOT NULL DEFAULT 0",  # opens only with Face ID / password
    "ALTER TABLE notes ADD COLUMN locked INTEGER NOT NULL DEFAULT 0",  # a single note that opens only with Face ID / password
]


class Db:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.conn = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=NORMAL")
        self.conn.executescript(SCHEMA)
        done = int(self.get_meta("migrations") or 0)
        for sql in MIGRATIONS[done:]:
            self.conn.execute(sql)
        self.set_meta("migrations", str(len(MIGRATIONS)))

    @contextmanager
    def tx(self):
        with self._lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                yield self.conn
            except BaseException:
                self.conn.execute("ROLLBACK")
                raise
            self.conn.execute("COMMIT")

    def query(self, sql: str, args: tuple = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self.conn.execute(sql, args).fetchall()

    def get_meta(self, k: str) -> str | None:
        rows = self.query("SELECT v FROM meta WHERE k = ?", (k,))
        return rows[0]["v"] if rows else None

    def set_meta(self, k: str, v: str) -> None:
        with self._lock:
            self.conn.execute("INSERT INTO meta(k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", (k, v))

    def del_meta(self, k: str) -> None:
        with self._lock:
            self.conn.execute("DELETE FROM meta WHERE k = ?", (k,))
