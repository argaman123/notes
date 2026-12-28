"""How an incoming change meets the server's copy. Pure functions: no storage, no clock.

Every stored record has a `rev`, the server's change counter when it was last written. A client sends
each change with `baseRev`, the rev of the copy it edited. If that is still the server's rev, the change
simply applies. If not, both sides changed the record since they last agreed (a conflict):

- Notes keep both versions: the newer edit keeps the note's id; the other becomes a separate note, so
  nothing typed is ever lost. An edit always beats a delete. Identical content is not a conflict.
- When the client also says what its copy looked like before (`base`), only a real clash of text makes two
  versions: a pin, lock, move or trip to Trash on one side joins the other side's edit.
- Folders: the newer edit wins.
"""
from collections.abc import Callable

NOTE_MARKS = ("folderId", "pinned", "trashedAt", "locked")
NOTE_CONTENT = ("folderId", "doc", "title", "preview", "pinned", "deleted", "trashedAt", "locked")


def _same(a: dict, b: dict, keys: tuple[str, ...]) -> bool:
    return all(a.get(k) == b.get(k) for k in keys)


def _merge(server: dict, incoming: dict, base: dict) -> dict | None:
    """Both sides changed the note. One note if at most one of them changed its text, else None."""
    here, there = incoming["updatedAt"] != base["updatedAt"], server["updatedAt"] != base["updatedAt"]
    if here and there:
        return None
    text = server if there else incoming
    out = {**text, **{k: incoming.get(k) if incoming.get(k) != base.get(k) else server.get(k) for k in NOTE_MARKS}}
    if here or there:
        out["trashedAt"] = text.get("trashedAt")  # an edit beats a trip to Trash
    return out


def resolve_note(server: dict | None, incoming: dict, base_rev: int, new_id: Callable[[], str],
                 base: dict | None = None) -> list[dict]:
    """The note records to write (each gets a new rev), in order. Empty: keep the server's as it is."""
    if server is None or server["rev"] == base_rev:
        return [incoming]
    if _same(server, incoming, NOTE_CONTENT):
        return []
    if incoming["deleted"] and not server["deleted"]:
        return []  # deleted here, edited there: keep the edit
    if server["deleted"] and not incoming["deleted"]:
        return [incoming]  # edited here, deleted there: bring it back
    if base and not server["deleted"] and (merged := _merge(server, incoming, base)):
        return [] if _same(server, merged, NOTE_CONTENT) else [merged]
    if incoming["updatedAt"] >= server["updatedAt"]:
        return [incoming, {**server, "id": new_id()}]
    return [{**incoming, "id": new_id()}]


def resolve_folder(server: dict | None, incoming: dict, base_rev: int) -> list[dict]:
    if server is None or server["rev"] == base_rev or incoming["updatedAt"] >= server["updatedAt"]:
        return [incoming]
    return []
