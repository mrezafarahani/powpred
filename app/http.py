"""Shared HTTP client and a small in-memory TTL cache."""
import asyncio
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


RETRY_STATUS = {429, 500, 502, 503, 504}


async def get_with_retry(url: str, *, params: dict | None = None, attempts: int = 3,
                         backoff_s: float = 1.5, **kw) -> httpx.Response:
    """GET with retries on rate limiting and server errors (exponential backoff,
    honouring a short Retry-After)."""
    for i in range(attempts):
        r = await client().get(url, params=params, **kw)
        if r.status_code not in RETRY_STATUS or i == attempts - 1:
            r.raise_for_status()
            return r
        wait = backoff_s * (2 ** i)
        ra = r.headers.get("Retry-After")
        if ra and ra.isdigit():
            wait = min(float(ra), 10.0)
        await asyncio.sleep(wait)
    raise RuntimeError("unreachable")


# key -> (expires_at, value)
_cache: dict[str, tuple[float, Any]] = {}


async def cached(key: str, ttl_s: int, fn: Callable[[], Awaitable[Any]],
                 ttl_for: Callable[[Any], int] | None = None) -> Any:
    """Cache fn() for ttl_s seconds. `ttl_for(value)` can shorten the lifetime,
    e.g. so a result built from failed sources is retried soon."""
    hit = _cache.get(key)
    now = time.time()
    if hit and now < hit[0]:
        return hit[1]
    value = await fn()
    ttl = ttl_for(value) if ttl_for else ttl_s
    _cache[key] = (now + ttl, value)
    return value
