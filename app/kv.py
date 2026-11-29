"""Storage for resorts added by users.

On Vercel this is Upstash Redis (provisioned from the Vercel Marketplace),
used through its REST API: one Redis hash, field = resort id, value = JSON.
Without Upstash credentials (local development, tests) it falls back to a
JSON file.
"""
import json
import os
from pathlib import Path

from .http import client

HASH_KEY = "powpred:resorts"
FILE_PATH = Path(os.environ.get(
    "CUSTOM_RESORTS_FILE",
    "/tmp/powpred_custom_resorts.json" if os.environ.get("VERCEL")
    else Path(__file__).resolve().parent.parent / "data" / "custom_resorts.json",
))


def _upstash() -> tuple[str, str] | None:
    url = os.environ.get("KV_REST_API_URL") or os.environ.get("UPSTASH_REDIS_REST_URL")
    token = os.environ.get("KV_REST_API_TOKEN") or os.environ.get("UPSTASH_REDIS_REST_TOKEN")
    return (url.rstrip("/"), token) if url and token else None


def backend() -> str:
    return "upstash" if _upstash() else "file"


async def _redis(*command: str):
    url, token = _upstash()
    r = await client().post(url, json=list(command), headers={"Authorization": f"Bearer {token}"})
    r.raise_for_status()
    body = r.json()
    if "error" in body:
        raise RuntimeError(f"Upstash: {body['error']}")
    return body.get("result")


def _read_file() -> dict:
    try:
        return json.loads(FILE_PATH.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def _write_file(data: dict) -> None:
    FILE_PATH.parent.mkdir(parents=True, exist_ok=True)
    FILE_PATH.write_text(json.dumps(data, indent=1))


async def load_all() -> dict[str, dict]:
    if _upstash():
        flat = await _redis("HGETALL", HASH_KEY) or []
        return {flat[i]: json.loads(flat[i + 1]) for i in range(0, len(flat), 2)}
    return _read_file()


async def put(resort_id: str, data: dict) -> None:
    if _upstash():
        await _redis("HSET", HASH_KEY, resort_id, json.dumps(data))
        return
    d = _read_file()
    d[resort_id] = data
    _write_file(d)


async def delete(resort_id: str) -> bool:
    if _upstash():
        return bool(await _redis("HDEL", HASH_KEY, resort_id))
    d = _read_file()
    existed = d.pop(resort_id, None) is not None
    _write_file(d)
    return existed
