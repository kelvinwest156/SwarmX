"""
Timezone-aware 5-field Cron Validation, Guardrails & Plain-English Preview for X-VibeBot Swarm.
Enforces a minimum cooldown floor (default 15 minutes) so typos like `* * * * *`
cannot drain AI tokens or trigger X anti-bot rate limits.
"""

from datetime import datetime, timezone
from typing import Dict, Any, List, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

MIN_CRON_INTERVAL_MINUTES = 15

CRON_PRESETS: List[Dict[str, str]] = [
    {"label": "Every 30m", "expr": "*/30 * * * *", "desc": "Every 30 minutes"},
    {"label": "Every 45m", "expr": "*/45 * * * *", "desc": "Every 45 minutes"},
    {"label": "Hourly", "expr": "0 * * * *", "desc": "Every hour on the hour"},
    {"label": "Every 2h", "expr": "0 */2 * * *", "desc": "Every 2 hours"},
    {"label": "2x Daily", "expr": "0 10,18 * * *", "desc": "Daily at 10:00 & 18:00"},
    {"label": "Weekdays 9:30 & 17:30", "expr": "30 9,17 * * 1-5", "desc": "Weekdays at 09:30 & 17:30"},
]


def resolve_timezone(tz_name: Optional[str]) -> ZoneInfo:
    """Safely resolves an IANA timezone string, falling back to UTC."""
    clean = (tz_name or "UTC").strip() or "UTC"
    try:
        return ZoneInfo(clean)
    except (ZoneInfoNotFoundError, Exception):
        return ZoneInfo("UTC")


def describe_cron_human(cron_expr: str) -> str:
    """Produces a concise beginner-friendly plain-English summary for common 5-field crons."""
    clean = " ".join((cron_expr or "").strip().split())
    parts = clean.split(" ")
    if len(parts) != 5:
        return "Custom schedule"

    minute, hour, dom, month, dow = parts

    day_suffix = ""
    if dow == "1-5":
        day_suffix = " (Mon–Fri)"
    elif dow in ("0,6", "6,0"):
        day_suffix = " (Weekends)"
    elif dow != "*":
        day_suffix = f" (days: {dow})"

    if dom == "*" and month == "*":
        if minute.startswith("*/") and hour == "*":
            return f"Every {minute[2:]} minutes{day_suffix}"
        if minute.isdigit() and hour == "*":
            return f"Hourly at :{int(minute):02d}{day_suffix}"
        if minute.isdigit() and hour.startswith("*/"):
            return f"Every {hour[2:]} hours at :{int(minute):02d}{day_suffix}"
        if minute.isdigit() and "," in hour and all(h.isdigit() for h in hour.split(",")):
            times = " & ".join(f"{int(h):02d}:{int(minute):02d}" for h in hour.split(","))
            return f"At {times}{day_suffix}"
        if minute.isdigit() and hour.isdigit():
            return f"Daily at {int(hour):02d}:{int(minute):02d}{day_suffix}"

    return f"Custom cron ({clean})"


def validate_and_preview_cron(
    cron_expr: str,
    tz_name: str = "UTC",
    min_interval_minutes: int = MIN_CRON_INTERVAL_MINUTES,
    base_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Validates a standard 5-field cron expression, enforces the minimum cooldown floor,
    and returns next_run_utc + next 3 upcoming runs in the user's timezone.
    Raises ValueError with a beginner-friendly message if invalid or too frequent.
    """
    from croniter import croniter

    clean_expr = " ".join((cron_expr or "").strip().split())
    if len(clean_expr.split(" ")) != 5:
        raise ValueError(
            "Cron expression must have exactly 5 fields: minute hour day-of-month month day-of-week (e.g. '0 */2 * * *')."
        )

    if not croniter.is_valid(clean_expr):
        raise ValueError(
            f"Invalid cron expression '{clean_expr}'. Example: '0 */2 * * *' for every 2 hours."
        )

    tz = resolve_timezone(tz_name)
    now_utc = (base_utc or datetime.now(timezone.utc))
    if now_utc.tzinfo is None:
        now_utc = now_utc.replace(tzinfo=timezone.utc)
    now_local = now_utc.astimezone(tz)

    itr = croniter(clean_expr, now_local)
    runs_local: List[datetime] = [itr.get_next(datetime) for _ in range(4)]

    # Guardrail: ensure consecutive runs respect minimum cooldown floor
    min_secs = max(60, int(min_interval_minutes) * 60)
    for i in range(len(runs_local) - 1):
        gap_secs = (runs_local[i + 1] - runs_local[i]).total_seconds()
        if gap_secs < min_secs:
            gap_mins = max(1, int(gap_secs // 60))
            raise ValueError(
                f"Schedule is too frequent (runs every ~{gap_mins}m). "
                f"Minimum safe interval is {min_interval_minutes} minutes to protect your AI tokens and X account."
            )

    next_local = runs_local[0]
    next_utc_naive = next_local.astimezone(timezone.utc).replace(tzinfo=None)

    human = describe_cron_human(clean_expr)
    upcoming = [dt.strftime("%a %b %d, %H:%M %Z") for dt in runs_local[:3]]
    return {
        "valid": True,
        "error": None,
        "cron_expr": clean_expr,
        "timezone": str(tz),
        "human_summary": human,
        "human_description": human,
        "min_interval_minutes": int(min_interval_minutes),
        "next_run_utc": next_utc_naive,
        "next_run_local_iso": next_local.isoformat(),
        "upcoming_runs": upcoming,
        "next_runs": upcoming,
    }


def compute_next_run_utc(
    cron_expr: str,
    tz_name: str = "UTC",
    base_utc: Optional[datetime] = None,
) -> datetime:
    """Computes the next UTC-naive datetime for a stored cron expression."""
    info = validate_and_preview_cron(
        cron_expr,
        tz_name=tz_name,
        min_interval_minutes=MIN_CRON_INTERVAL_MINUTES,
        base_utc=base_utc,
    )
    return info["next_run_utc"]
