#!/usr/bin/env python3
from __future__ import annotations

import argparse
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = PROJECT_ROOT / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from ship_assistant import MAIN_DB_DEFAULT, SECURE_DB_DEFAULT, import_customer_secure_map, init_databases


def main() -> None:
    parser = argparse.ArgumentParser(description="导入客户保密映射表")
    parser.add_argument("--file", required=True, help="CSV 文件，至少包含 sold_to_party,customer_name")
    parser.add_argument("--main-db", default=str(PROJECT_ROOT / MAIN_DB_DEFAULT))
    parser.add_argument("--secure-db", default=str(PROJECT_ROOT / SECURE_DB_DEFAULT))
    args = parser.parse_args()

    init_databases(args.main_db, args.secure_db)
    imported_count = import_customer_secure_map(args.secure_db, args.file)

    print(f"客户保密映射导入完成，共 {imported_count} 条")


if __name__ == "__main__":
    main()
