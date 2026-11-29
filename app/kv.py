"""Storage for resorts added by users.

On Vercel this is the project's private Vercel Blob store, with one small
JSON blob per added resort under `powpred/resorts/<id>.json`:
  - adding writes one blob, removing deletes one, so two people changing
    different resorts never overwrite each other;
  - loading lists the prefix (a fresh API call, not a cached read), so the
    set of added resorts is always current.
Credentials come from the connected store (BLOB_STORE_ID + the request's
Vercel OIDC token, registered by the middleware in app/main.py) or from
BLOB_READ_WRITE_TOKEN.

Without Blob credentials (local development, tests) it falls back to a JSON file.
"""
import asyncio
import json
import os
from pathlib import Path

PREFIX = "powpred/resorts/"
FILE_PATH = Path(os.environ.get(
    "CUSTOM_RESORTS_FILE",
    "/tmp/powpred_custom_resorts.json" if os.environ.get("VERCEL")
    else Path(__file__).resolve().parent.parent / "data" / "custom_resorts.json",
))


def backend() -> str:
    if os.environ.get("BLOB_STORE_ID") or os.environ.get("BLOB_READ_WRITE_TOKEN"):
        return "blob"
    return "file"


def _pathname(resort_id: str) -> str:
    return f"{PREFIX}{resort_id}.json"


# --- Vercel Blob -------------------------------------------------------------

async def _blob_load_all() -> dict[str, dict]:
    from vercel import blob

    pathnames = [b.pathname async for b in blob.query_blobs(prefix=PREFIX)]

    async def read(pathname: str):
        try:
            r = await blob.get_blob(pathname, access="private")
        except blob.BlobNotFoundError:  # deleted between list and read
            return None
        return pathname[len(PREFIX):-len(".json")], json.loads(r.body)

    pairs = await asyncio.gather(*(read(p) for p in pathnames if p.endswith(".json")))
    return dict(p for p in pairs if p)


async def _blob_put(resort_id: str, data: dict) -> None:
    from vercel import blob

    await blob.put_blob(_pathname(resort_id), json.dumps(data).encode(), access="private",
                        content_type="application/json", allow_overwrite=True)


async def _blob_delete(resort_id: str) -> bool:
    from vercel import blob

    try:
        await blob.head_blob(_pathname(resort_id))
    except blob.BlobNotFoundError:
        return False
    await blob.delete_blob(_pathname(resort_id))
    return True


# --- local JSON file ------------------------------------------------------------

def _read_file() -> dict:
    try:
        return json.loads(FILE_PATH.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def _write_file(data: dict) -> None:
    FILE_PATH.parent.mkdir(parents=True, exist_ok=True)
    FILE_PATH.write_text(json.dumps(data, indent=1))


# --- public API ------------------------------------------------------------------

async def load_all() -> dict[str, dict]:
    return await _blob_load_all() if backend() == "blob" else _read_file()


async def put(resort_id: str, data: dict) -> None:
    if backend() == "blob":
        await _blob_put(resort_id, data)
        return
    d = _read_file()
    d[resort_id] = data
    _write_file(d)


async def delete(resort_id: str) -> bool:
    if backend() == "blob":
        return await _blob_delete(resort_id)
    d = _read_file()
    existed = d.pop(resort_id, None) is not None
    _write_file(d)
    return existed
