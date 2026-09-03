#!/usr/bin/env python3
from __future__ import annotations

import argparse
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = PROJECT_ROOT / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from ship_assistant import MAIN_DB_DEFAULT, SECURE_DB_DEFAULT, init_databases, replace_snapshot


def main() -> None:
    parser = argparse.ArgumentParser(description="导入单日船样快照到 SQLite")
    parser.add_argument("--file", required=True, help="船样 Excel 路径")
    parser.add_argument("--snapshot-date", required=True, help="快照日期，格式如 2026-07-06")
    parser.add_argument("--main-db", default=str(PROJECT_ROOT / MAIN_DB_DEFAULT))
    parser.add_argument("--secure-db", default=str(PROJECT_ROOT / SECURE_DB_DEFAULT))
    args = parser.parse_args()

    init_databases(args.main_db, args.secure_db)
    result = replace_snapshot(args.main_db, args.file, args.snapshot_date)

    print("导入完成")
    print(f"快照日期: {result['snapshot_date']}")
    print(f"来源文件: {result['source_file_name']}")
    print(f"导入行数: {result['row_count']}")
    print(f"批次号: {result['import_batch_id']}")


if __name__ == "__main__":
    main()
