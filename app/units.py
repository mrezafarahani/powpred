"""Unit output. Everything is computed in metric; the key suffix says the unit.
For imperial output each metric key gets an imperial twin:
  *_cm -> *_in, *_mm -> *_in, *_c -> *_f, *_kmh -> *_mph, *_m -> *_ft
units = "metric" | "imperial" | "both"
"""
from typing import Any

CONVERSIONS = {
    "_cm": ("_in", lambda v: v / 2.54, 1),
    "_mm": ("_in", lambda v: v / 25.4, 2),
    "_kmh": ("_mph", lambda v: v / 1.609344, 0),
    "_c": ("_f", lambda v: v * 9 / 5 + 32, 0),
    "_m": ("_ft", lambda v: v * 3.28084, 0),
}


def _convert_value(v: Any, fn, digits: int) -> Any:
    if isinstance(v, bool) or v is None:
        return v
    if isinstance(v, (int, float)):
        r = round(fn(v), digits)
        return int(r) if digits == 0 else r
    if isinstance(v, list):
        return [_convert_value(x, fn, digits) for x in v]
    if isinstance(v, dict):
        return {k: _convert_value(x, fn, digits) for k, x in v.items()}
    return v


def _match(key: str):
    for suffix, conv in CONVERSIONS.items():
        if key.endswith(suffix):
            return suffix, conv
    return None


def convert(obj: Any, units: str = "both") -> Any:
    if units == "metric":
        return obj
    if isinstance(obj, list):
        return [convert(x, units) for x in obj]
    if not isinstance(obj, dict):
        return obj
    out = {}
    for k, v in obj.items():
        m = _match(k)
        if m and not isinstance(v, (str,)):
            suffix, (new_suffix, fn, digits) = m
            imp_key = k[: -len(suffix)] + new_suffix
            if units == "both":
                out[k] = convert(v, units) if isinstance(v, (dict, list)) and not _numeric(v) else v
            out[imp_key] = _convert_value(v, fn, digits)
        else:
            out[k] = convert(v, units)
    return out


def _numeric(v: Any) -> bool:
    if isinstance(v, (int, float)):
        return True
    if isinstance(v, list):
        return all(isinstance(x, (int, float)) or x is None for x in v)
    if isinstance(v, dict):
        return all(isinstance(x, (int, float)) or x is None for x in v.values())
    return False
