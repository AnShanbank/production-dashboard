# -*- coding: utf-8 -*-
"""按新 order_key 口径重建 order_daily_status / order_change_event。"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from ship_assistant.core import (  # noqa: E402
    MAIN_DB_DEFAULT,
    connect,
    rebuild_change_events,
    rebuild_daily_status,
)


def main() -> None:
    db = ROOT / MAIN_DB_DEFAULT
    with connect(db) as conn:
        dates = [
            r[0]
            for r in conn.execute(
                "SELECT DISTINCT snapshot_date FROM ship_sample_raw ORDER BY 1"
            )
        ]
    print(f"快照日: {dates}")
    for d in dates:
        before = 0
        with connect(db) as conn:
            before = conn.execute(
                "SELECT COUNT(*) FROM order_daily_status WHERE snapshot_date=?", (d,)
            ).fetchone()[0]
        rebuild_daily_status(db, d)
        with connect(db) as conn:
            after = conn.execute(
                "SELECT COUNT(*) FROM order_daily_status WHERE snapshot_date=?", (d,)
            ).fetchone()[0]
        print(f"  daily_status {d}: {before} -> {after}")

    print("重建相邻日 change_event...")
    for a, b in zip(dates, dates[1:]):
        summary = rebuild_change_events(db, a, b)
        print(
            f"  {a} -> {b}: missing={summary['missing_orders']} "
            f"new={summary['new_orders']} stage_changed={summary['stage_changed']}"
        )
    print("完成")


if __name__ == "__main__":
    main()
