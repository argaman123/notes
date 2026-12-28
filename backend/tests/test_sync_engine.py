from app.engine.sync import resolve_folder, resolve_note


def note(**kw):
    base = {"id": "n1", "rev": 1, "folderId": None, "doc": {"type": "doc"}, "title": "Hi", "preview": "",
            "pinned": False, "createdAt": 1, "updatedAt": 100, "deleted": False, "trashedAt": None, "locked": False}
    return {**base, **kw}


ids = iter(f"copy{i}" for i in range(100))
new_id = lambda: next(ids)  # noqa: E731


def test_new_note_is_written():
    assert resolve_note(None, note(), 0, new_id) == [note()]


def test_edit_on_the_latest_copy_applies():
    out = resolve_note(note(rev=3), note(title="New", updatedAt=200), 3, new_id)
    assert [o["title"] for o in out] == ["New"]


def test_conflict_keeps_both_newer_keeps_the_id():
    server = note(rev=5, title="Server", updatedAt=150)
    out = resolve_note(server, note(title="Mine", updatedAt=200), 3, new_id)
    assert out[0]["id"] == "n1" and out[0]["title"] == "Mine"
    assert out[1]["title"] == "Server" and out[1]["id"].startswith("copy")


def test_conflict_older_edit_becomes_a_copy():
    out = resolve_note(note(rev=5, title="Server", updatedAt=300), note(title="Mine", updatedAt=200), 3, new_id)
    assert len(out) == 1 and out[0]["title"] == "Mine" and out[0]["id"].startswith("copy")


def test_same_content_is_not_a_conflict():
    assert resolve_note(note(rev=5, updatedAt=300), note(updatedAt=200), 3, new_id) == []


def test_edit_beats_delete_both_ways():
    assert resolve_note(note(rev=5, title="Edited"), note(deleted=True, updatedAt=999), 3, new_id) == []
    out = resolve_note(note(rev=5, deleted=True, updatedAt=999), note(title="Edited", updatedAt=1), 3, new_id)
    assert out[0]["title"] == "Edited" and not out[0]["deleted"]


BASE = {"updatedAt": 100, "folderId": None, "pinned": False, "trashedAt": None, "locked": False}


def test_a_pin_here_joins_an_edit_there():
    server = note(rev=5, title="Edited there", updatedAt=300)
    out = resolve_note(server, note(pinned=True), 3, new_id, BASE)
    assert len(out) == 1 and out[0]["title"] == "Edited there" and out[0]["pinned"] and out[0]["id"] == "n1"


def test_an_edit_here_joins_a_lock_and_move_there():
    server = note(rev=5, locked=True, folderId="f1")
    out = resolve_note(server, note(title="Mine", updatedAt=200), 3, new_id, BASE)
    assert len(out) == 1 and out[0]["title"] == "Mine" and out[0]["locked"] and out[0]["folderId"] == "f1"


def test_marks_from_both_sides_are_kept():
    out = resolve_note(note(rev=5, locked=True), note(pinned=True), 3, new_id, BASE)
    assert len(out) == 1 and out[0]["pinned"] and out[0]["locked"]


def test_an_edit_beats_trash_both_ways():
    out = resolve_note(note(rev=5, trashedAt=7), note(title="Mine", updatedAt=200), 3, new_id, BASE)
    assert len(out) == 1 and out[0]["title"] == "Mine" and out[0]["trashedAt"] is None
    # nothing left to write: the server's edited copy already is the answer
    assert resolve_note(note(rev=5, title="Theirs", updatedAt=200), note(trashedAt=7), 3, new_id, BASE) == []


def test_text_changed_on_both_sides_still_keeps_both():
    out = resolve_note(note(rev=5, title="Theirs", updatedAt=150), note(title="Mine", updatedAt=200), 3, new_id, BASE)
    assert [o["title"] for o in out] == ["Mine", "Theirs"]


def test_folders_newer_wins():
    server = {"id": "f", "rev": 4, "name": "A", "updatedAt": 200}
    assert resolve_folder(server, {"id": "f", "name": "B", "updatedAt": 100}, 2) == []
    assert resolve_folder(server, {"id": "f", "name": "C", "updatedAt": 300}, 2)[0]["name"] == "C"
    assert resolve_folder(server, {"id": "f", "name": "D", "updatedAt": 1}, 4)[0]["name"] == "D"
