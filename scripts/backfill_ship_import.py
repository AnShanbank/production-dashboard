# -*- coding: utf-8 -*-
"""Backfill ship snapshots stuck in SAP export folder (no delivery_note -> pipeline aborted)."""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXPORT_DIR = ROOT / "1.数据源" / "SAP导出" / "船样"
TARGET_DIR = ROOT / "1.数据源" / "船样"
SHIP_DB_DIR = ROOT / "订单匹配跟进助手"
MAIN_DB = SHIP_DB_DIR / "data" / "ship_tracking.db"

BACKFILL = [
    {
        "snapshot_date": "2026-08-14",
        "short": "0814",
        "ship": "ship_sample_0814.XLSX",
        "shipped": "ship_sample_shipped_0814.XLSX",
        "sales": "sales_order_0814.XLSX",
    },
    {
        "snapshot_date": "2026-08-19",
        "short": "0819",
        "ship": "ship_sample_0819.XLSX",
        "shipped": "ship_sample_shipped_0819.XLSX",
        "sales": "sales_order_0819.XLSX",
    },
]


def copy_pair(src_name: str, dest_name: str) -> Path:
    src = EXPORT_DIR / src_name
    dest = TARGET_DIR / dest_name
    if not src.exists():
        raise FileNotFoundError(src)
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dest)
    print(f"[COPY] {src.name} -> {dest.name}")
    return dest


def run_py(script_rel: str, args: list[str], cwd: Path) -> None:
    cmd = [sys.executable, str(SHIP_DB_DIR / script_rel), *args]
    print("[RUN]", " ".join(cmd))
    code = subprocess.run(cmd, cwd=str(cwd)).returncode
    if code != 0:
        raise RuntimeError(f"Command failed ({code}): {' '.join(cmd)}")


def main() -> int:
    src_dir = SHIP_DB_DIR / "src"
    sys.path.insert(0, str(src_dir))
    from ship_assistant.sales_order_baseline import import_sales_and_delivery

    for item in BACKFILL:
        print("\n" + "=" * 48)
        print(f"  Backfill {item['snapshot_date']}")
        print("=" * 48)

        ship = copy_pair(item["ship"], f"船样{item['short']}.XLSX")
        shipped = copy_pair(item["shipped"], f"船样已发货{item['short']}.XLSX")
        sales = copy_pair(item["sales"], f"销售订单{item['short']}.XLSX")

        run_py(
            "scripts/import_ship_sample.py",
            ["--file", str(ship), "--snapshot-date", item["snapshot_date"]],
            SHIP_DB_DIR,
        )
        run_py(
            "scripts/import_ship_shipped.py",
            ["--file", str(shipped), "--snapshot-date", item["snapshot_date"]],
            SHIP_DB_DIR,
        )

        baseline = import_sales_and_delivery(
            str(MAIN_DB),
            str(ROOT),
            sales_path=str(sales),
            delivery_path=None,
            force=True,
        )
        print(
            f"[OK] sales rows={baseline.get('sales_rows')} "
            f"delivery rows={baseline.get('delivery_rows')} "
            f"(delivery file missing for this day)"
        )

    print("\n[DONE] Backfill complete.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
