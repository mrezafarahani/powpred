"""SQLite history of merged conditions snapshots."""
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

DB_PATH = Path(__file__).resolve().parent.parent / "data" / "snapshots.db"


def _conn() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(exist_ok=True)
    c = sqlite3.connect(DB_PATH)
    c.execute("""CREATE TABLE IF NOT EXISTS conditions (
        resort_id TEXT, fetched_at TEXT, data TEXT)""")
    c.execute("CREATE INDEX IF NOT EXISTS ix_cond ON conditions(resort_id, fetched_at)")
    return c


def save(resort_id: str, data: dict) -> None:
    with _conn() as c:
        c.execute("INSERT INTO conditions VALUES (?, ?, ?)",
                  (resort_id, datetime.now(timezone.utc).isoformat(), json.dumps(data)))


def latest_with(resort_id: str, field: str, since_iso: str) -> dict | None:
    """Most recent snapshot since `since_iso` where `field` was not null."""
    with _conn() as c:
        rows = c.execute(
            "SELECT data FROM conditions WHERE resort_id=? AND fetched_at>=? ORDER BY fetched_at DESC",
            (resort_id, since_iso)).fetchall()
    for (d,) in rows:
        data = json.loads(d)
        if data.get(field) is not None:
            return data
    return None


def history(resort_id: str, limit: int = 100) -> list[dict]:
    with _conn() as c:
        rows = c.execute(
            "SELECT fetched_at, data FROM conditions WHERE resort_id=? ORDER BY fetched_at DESC LIMIT ?",
            (resort_id, limit)).fetchall()
    return [{"fetched_at": t, **json.loads(d)} for t, d in rows]
