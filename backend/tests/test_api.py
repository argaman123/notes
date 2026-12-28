from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

HOME = ("127.0.0.1", 50000)


@pytest.fixture
def app(tmp_path):
    static = tmp_path / "static"
    (static / "assets").mkdir(parents=True)
    (static / "index.html").write_text("<!doctype html><title>Notes</title>")
    (static / "assets" / "app-abc.js").write_text("1")
    return create_app(data_dir=tmp_path / "data", static_dir=static,
                      clock=lambda: datetime(2026, 10, 28, 12, tzinfo=timezone.utc))


def device(app, ip=HOME):
    return TestClient(app, client=ip, base_url="https://notes.test")


def signed_in(app, ip=HOME):
    c = device(app, ip)
    assert c.post("/api/auth/login", json={"password": "secret"}).status_code == 200
    return c


def setup(app):
    assert device(app).post("/api/auth/setup", json={"password": "secret"}).status_code == 200


def note(id="n1", **kw):
    return {"id": id, "folderId": None, "doc": {"type": "doc", "content": [{"type": "paragraph"}]}, "title": "Hi",
            "preview": "", "pinned": False, "createdAt": 1, "updatedAt": 100, "deleted": False, "baseRev": 0, **kw}


def test_health(app):
    assert device(app).get("/api/health").json() == {"ok": True, "version": "dev"}


def test_setup_only_from_home_or_tailscale(app):
    s = device(app).get("/api/auth/state").json()
    assert s == {"authed": False, "hasPassword": False, "canSetup": True, "passkeys": 0}
    assert device(app, ("8.8.8.8", 1)).get("/api/auth/state").json()["canSetup"] is False
    assert device(app, ("8.8.8.8", 1)).post("/api/auth/setup", json={"password": "secret"}).status_code == 403
    assert device(app, ("100.101.2.3", 1)).post("/api/auth/setup", json={"password": "secret"}).status_code == 200
    assert device(app).post("/api/auth/setup", json={"password": "other"}).status_code == 409


def test_setup_signs_in(app):
    c = device(app)
    assert c.post("/api/auth/setup", json={"password": "secret"}).status_code == 200
    assert c.get("/api/auth/state").json()["authed"] is True


def test_login_logout_and_wrong_password(app):
    setup(app)
    c = device(app)
    assert c.post("/api/auth/login", json={"password": "nope"}).status_code == 401
    assert c.post("/api/auth/login", json={"password": "secret"}).status_code == 200
    assert c.get("/api/auth/state").json()["authed"] is True
    c.post("/api/auth/logout")
    assert c.get("/api/auth/state").json()["authed"] is False


def test_check_password_for_locked_folders(app):
    setup(app)
    assert device(app).post("/api/auth/check", json={"password": "secret"}).status_code == 401  # not signed in
    c = signed_in(app)
    assert c.post("/api/auth/check", json={"password": "nope"}).status_code == 401
    assert c.post("/api/auth/check", json={"password": "secret"}).json() == {"ok": True}


def test_too_many_wrong_passwords_are_blocked(app):
    setup(app)
    c = device(app, ("8.8.4.4", 1))
    for _ in range(10):
        assert c.post("/api/auth/login", json={"password": "nope"}).status_code == 401
    assert c.post("/api/auth/login", json={"password": "secret"}).status_code == 429


def test_sync_needs_sign_in(app):
    setup(app)
    assert device(app).post("/api/sync", json={}).status_code == 401


def test_two_devices_sync(app):
    setup(app)
    phone, pc = signed_in(app), signed_in(app)
    r = phone.post("/api/sync", json={"cursor": 0, "notes": [note(title="סופ״ש")],
                                      "folders": [{"id": "f1", "name": "Work", "icon": "work", "color": None, "sort": 1,
                                                   "updatedAt": 5, "deleted": False}]}).json()
    assert r["cursor"] == 2 and r["notes"][0]["rev"] == 1 and r["notes"][0]["title"] == "סופ״ש"
    pulled = pc.post("/api/sync", json={"cursor": 0}).json()
    assert [n["id"] for n in pulled["notes"]] == ["n1"] and [f["name"] for f in pulled["folders"]] == ["Work"]
    assert pc.post("/api/sync", json={"cursor": pulled["cursor"]}).json()["notes"] == []


def test_folder_lock_round_trips(app):
    setup(app)
    phone, pc = signed_in(app), signed_in(app)
    phone.post("/api/sync", json={"folders": [{"id": "f1", "name": "Private", "icon": "folder", "color": None, "sort": 1,
                                               "updatedAt": 5, "deleted": False, "locked": True}]})
    assert pc.post("/api/sync", json={"cursor": 0}).json()["folders"][0]["locked"] is True


def test_trash_round_trips(app):
    setup(app)
    phone, pc = signed_in(app), signed_in(app)
    phone.post("/api/sync", json={"notes": [note(trashedAt=1234)]})
    assert pc.post("/api/sync", json={"cursor": 0}).json()["notes"][0]["trashedAt"] == 1234
    phone.post("/api/sync", json={"cursor": 1, "notes": [note(trashedAt=None, baseRev=1)]})
    assert pc.post("/api/sync", json={"cursor": 1}).json()["notes"][0]["trashedAt"] is None


def test_conflict_keeps_both(app):
    setup(app)
    phone, pc = signed_in(app), signed_in(app)
    phone.post("/api/sync", json={"notes": [note()]})
    phone.post("/api/sync", json={"cursor": 1, "notes": [note(title="From phone", updatedAt=300, baseRev=1)]})
    r = pc.post("/api/sync", json={"cursor": 1, "notes": [note(title="From PC", updatedAt=200, baseRev=1)]}).json()
    titles = sorted(n["title"] for n in r["notes"])
    assert titles == ["From PC", "From phone"]
    assert next(n for n in r["notes"] if n["id"] == "n1")["title"] == "From phone"


def test_a_pin_on_one_device_joins_an_edit_on_the_other(app):
    setup(app)
    phone, pc = signed_in(app), signed_in(app)
    phone.post("/api/sync", json={"notes": [note()]})
    phone.post("/api/sync", json={"cursor": 1, "notes": [note(title="Edited", updatedAt=300, baseRev=1)]})
    r = pc.post("/api/sync", json={"cursor": 1, "notes": [
        note(pinned=True, locked=True, baseRev=1, base={"updatedAt": 100, "pinned": False})]}).json()
    assert [(n["id"], n["title"], n["pinned"], n["locked"]) for n in r["notes"]] == [("n1", "Edited", True, True)]


def test_passkey_options_need_a_matching_origin(app):
    setup(app)
    c = signed_in(app)
    assert c.post("/api/auth/passkey/register/options").status_code == 400
    r = c.post("/api/auth/passkey/register/options", headers={"origin": "https://notes.test"})
    assert r.status_code == 200 and r.json()["rp"]["id"] == "notes.test" and r.json()["challenge"]
    assert device(app).post("/api/auth/passkey/login/options", headers={"origin": "https://notes.test"}).status_code == 404


def test_serves_the_app(app):
    c = device(app)
    assert "Notes" in c.get("/").text
    assert "Notes" in c.get("/some/screen").text
    assert c.get("/").headers["cache-control"] == "no-cache"
    assert "immutable" in c.get("/assets/app-abc.js").headers["cache-control"]
    assert c.get("/api/nope").status_code == 404


def test_a_notes_lock_syncs_and_an_older_app_leaves_it_alone(app):
    setup(app)
    phone, pc = signed_in(app), signed_in(app)
    phone.post("/api/sync", json={"notes": [note(locked=True)]})
    assert pc.post("/api/sync", json={"cursor": 0}).json()["notes"][0]["locked"] is True
    phone.post("/api/sync", json={"cursor": 1, "notes": [note(title="edited", baseRev=1)]})  # no "locked": an older app
    got = pc.post("/api/sync", json={"cursor": 1}).json()["notes"][0]
    assert (got["title"], got["locked"]) == ("edited", True)
