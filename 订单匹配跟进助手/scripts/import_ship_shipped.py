#!/usr/bin/env python3
from __future__ import annotations

import argparse
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = PROJECT_ROOT / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from ship_assistant import MAIN_DB_DEFAULT, init_databases
from ship_assistant.ship_shipped_link import (
    get_shipped_match_summary,
    replace_shipped_snapshot,
)


def main() -> None:
    parser = argparse.ArgumentParser(description="导入船样已发货视图，并与交货单双重核对")
    parser.add_argument("--file", required=True, help="已发货船样 Excel 路径")
    parser.add_argument("--snapshot-date", required=True, help="快照日期，如 2026-07-20")
    parser.add_argument("--main-db", default=str(PROJECT_ROOT / MAIN_DB_DEFAULT))
    parser.add_argument("--no-match", action="store_true", help="只入库，不跑交货单核对")
    args = parser.parse_args()

    init_databases(args.main_db, str(PROJECT_ROOT / "data" / "customer_secure.db"))
    result = replace_shipped_snapshot(
        args.main_db,
        args.file,
        args.snapshot_date,
        rebuild_match=not args.no_match,
    )
    print("已发货视图导入完成")
    print(f"快照日期: {result['snapshot_date']}")
    print(f"来源文件: {result['source_file_name']}")
    print(f"导入行数: {result['row_count']}")
    if not args.no_match:
        print(f"两边硬/弱对上: {result.get('match_both', 0)}")
        print(f"仅已发货EXPORT: {result.get('match_export_only', 0)}")
        print(f"两边都无: {result.get('match_miss', 0)}")
        summary = get_shipped_match_summary(args.main_db, args.snapshot_date)
        print("按 dual_verdict:", summary["by_verdict"])
        print("按 dn_match_level:", summary["by_level"])


if __name__ == "__main__":
    main()
