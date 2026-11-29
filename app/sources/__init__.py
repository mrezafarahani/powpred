"""Source adapters. Each conditions adapter returns a dict with the normalized
conditions fields (metric units); missing values are None."""

CONDITION_FIELDS = (
    "status",            # "open" | "closed" | None
    "season_open_date",  # ISO date
    "season_close_date",
    "reported_at",       # ISO datetime of the resort's report
    "base_depth_cm",
    "mid_depth_cm",
    "summit_depth_cm",
    "new_snow_24h_cm",
    "new_snow_48h_cm",
    "new_snow_72h_cm",
    "runs_open",
    "runs_total",
    "lifts_open",
    "lifts_total",
    "after_hours",       # True when the source reports counts that reset after closing
)


def empty_conditions(source: str) -> dict:
    d = {k: None for k in CONDITION_FIELDS}
    d["source"] = source
    return d
