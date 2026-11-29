from functools import lru_cache
from pathlib import Path

import yaml

CONFIG_DIR = Path(__file__).resolve().parent.parent / "config"


@lru_cache
def resorts() -> dict:
    with open(CONFIG_DIR / "resorts.yaml") as f:
        data = yaml.safe_load(f)
    for rid, r in data.items():
        r["id"] = rid
    return data


@lru_cache
def scoring() -> dict:
    with open(CONFIG_DIR / "scoring.yaml") as f:
        return yaml.safe_load(f)


def resort(resort_id: str) -> dict | None:
    return resorts().get(resort_id)


@lru_cache
def passes() -> dict:
    """{"season": ..., "by_path": {onthesnow_path: [{"pass", "name", "access"}]}}"""
    with open(CONFIG_DIR / "passes.yaml") as f:
        data = yaml.safe_load(f)
    by_path: dict[str, list[dict]] = {}
    for key, p in data["passes"].items():
        for path, access in p["resorts"].items():
            by_path.setdefault(path, []).append({"pass": key, "name": p["name"], "access": access})
    return {"season": data["season"], "by_path": by_path}


def passes_for(onthesnow_path: str | None) -> list[dict]:
    """Passes a resort is on; an empty list means no major pass."""
    return passes()["by_path"].get(onthesnow_path or "", [])
