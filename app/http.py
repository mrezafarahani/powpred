"""Shared HTTP client and a small in-memory TTL cache."""
import time
from typing import Any, Awaitable, Callable

import httpx

USER_AGENT = "ski-conditions-api/0.1"

_client: httpx.AsyncClient | None = None


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(
            timeout=httpx.Timeout(30.0),
            headers={"User-Agent": USER_AGENT},
            follow_redirects=True,
        )
    return _client


async def close() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


_cache: dict[str, tuple[float, Any]] = {}


async def cached(key: str, ttl_s: int, fn: Callable[[], Awaitable[Any]]) -> Any:
    hit = _cache.get(key)
    now = time.time()
    if hit and now - hit[0] < ttl_s:
        return hit[1]
    value = await fn()
    _cache[key] = (now, value)
    return value
