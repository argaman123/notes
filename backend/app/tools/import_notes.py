"""Import: reads notes and folders (JSON on stdin) and adds them as ordinary synced changes, so every device picks
them up. Folders are matched by name (an existing folder with the same name is reused). It doesn't skip duplicates:
notes that are already here go under "replace", by id.

    docker compose exec -T notes python -m app.tools.import_notes < import.json

Input: {"folders": [{"name", "icon"?, "color"?, "locked"?}], "notes": [{"folder"?, "doc", "title", "preview",
"pinned"?, "createdAt", "updatedAt"}], "replace"?: [{"id", "doc", "title", "preview", "createdAt", "updatedAt"}]}
with times in milliseconds. A replaced note keeps its folder, pin and Trash state.
"""
import json
import os
import sys
import uuid
from pathlib import Path

from app.db import Db


def run(data: dict, db: Db) -> dict:
    with db.tx() as c:
        rev = int((c.execute("SELECT v FROM meta WHERE k = 'rev'").fetchone() or ["0"])[0])
        by_name = {r["name"]: r["id"] for r in c.execute("SELECT id, name FROM folders WHERE deleted = 0")}
        sort = (c.execute("SELECT MAX(sort) FROM folders").fetchone()[0] or 0)
        made = 0
        for f in data.get("folders", []):
            if f["name"] in by_name:
                continue
            rev += 1; sort += 1; made += 1
            fid = str(uuid.uuid4())
            by_name[f["name"]] = fid
            c.execute("INSERT INTO folders(id, rev, name, icon, color, sort, updated_at, deleted, locked) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)",
                      (fid, rev, f["name"], f.get("icon", "folder"), f.get("color"), sort, f.get("updatedAt", 0), int(bool(f.get("locked")))))
        for n in data["notes"]:
            rev += 1
            c.execute("INSERT INTO notes(id, rev, folder_id, doc, title, preview, pinned, created_at, updated_at, deleted, trashed_at)"
                      " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL)",
                      (str(uuid.uuid4()), rev, by_name.get(n.get("folder")) if n.get("folder") else None,
                       json.dumps(n["doc"], ensure_ascii=False), n["title"], n["preview"], int(bool(n.get("pinned"))),
                       n["createdAt"], n["updatedAt"]))
        replaced = 0
        for n in data.get("replace", []):
            rev += 1
            replaced += c.execute("UPDATE notes SET rev = ?, doc = ?, title = ?, preview = ?, created_at = ?, updated_at = ? WHERE id = ? AND deleted = 0",
                                  (rev, json.dumps(n["doc"], ensure_ascii=False), n["title"], n["preview"], n["createdAt"], n["updatedAt"], n["id"])).rowcount
        c.execute("INSERT INTO meta(k, v) VALUES ('rev', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", (str(rev),))
    return {"folders": made, "notes": len(data["notes"]), **({"replaced": replaced} if "replace" in data else {})}


if __name__ == "__main__":
    print(run(json.load(sys.stdin), Db(Path(os.environ.get("DATA_DIR", "./data")) / "notes.db")))
