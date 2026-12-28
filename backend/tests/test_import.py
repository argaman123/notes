from app.db import Db
from app.tools.import_notes import run


def test_import_adds_notes_and_reuses_folders(tmp_path):
    db = Db(tmp_path / "notes.db")
    doc = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Hi"}]}]}
    data = {"folders": [{"name": "Work"}, {"name": "Work"}],
            "notes": [{"folder": "Work", "doc": doc, "title": "Hi", "preview": "", "createdAt": 1, "updatedAt": 2},
                      {"doc": doc, "title": "Hi", "preview": "", "pinned": True, "createdAt": 1, "updatedAt": 2}]}
    assert run(data, db) == {"folders": 1, "notes": 2}
    assert run({"folders": [{"name": "Work"}], "notes": []}, db) == {"folders": 0, "notes": 0}
    rows = db.query("SELECT folder_id, pinned, rev FROM notes ORDER BY rev")
    assert rows[0]["folder_id"] is not None and rows[1]["folder_id"] is None and rows[1]["pinned"] == 1
    assert db.get_meta("rev") == "3"


def test_replace_updates_notes_in_place_and_folders_can_be_locked(tmp_path):
    db = Db(tmp_path / "notes.db")
    doc = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Hi"}]}]}
    run({"folders": [{"name": "Work"}], "notes": [{"folder": "Work", "doc": doc, "title": "Hi", "preview": "", "pinned": True, "createdAt": 1, "updatedAt": 2}]}, db)
    nid = db.query("SELECT id FROM notes")[0]["id"]
    new = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Hello"}]}]}
    out = run({"folders": [{"name": "Personal", "locked": True}], "notes": [],
               "replace": [{"id": nid, "doc": new, "title": "Hello", "preview": "", "createdAt": 5, "updatedAt": 6}, {"id": "gone", "doc": new, "title": "x", "preview": "", "createdAt": 1, "updatedAt": 1}]}, db)
    assert out == {"folders": 1, "notes": 0, "replaced": 1}
    row = db.query("SELECT * FROM notes")[0]
    assert (row["title"], row["created_at"], row["updated_at"], row["pinned"], row["rev"]) == ("Hello", 5, 6, 1, 4)
    assert row["folder_id"] is not None
    assert db.query("SELECT locked FROM folders WHERE name = 'Personal'")[0]["locked"] == 1
