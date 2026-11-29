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
