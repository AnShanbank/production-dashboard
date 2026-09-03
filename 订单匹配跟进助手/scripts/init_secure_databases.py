#!/usr/bin/env python3
from __future__ import annotations

import argparse
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = PROJECT_ROOT / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from ship_assistant import MAIN_DB_DEFAULT, SECURE_DB_DEFAULT, init_databases


def main() -> None:
    parser = argparse.ArgumentParser(description="初始化主业务库和客户保密库")
    parser.add_argument("--main-db", default=str(PROJECT_ROOT / MAIN_DB_DEFAULT))
    parser.add_argument("--secure-db", default=str(PROJECT_ROOT / SECURE_DB_DEFAULT))
    args = parser.parse_args()

    init_databases(args.main_db, args.secure_db)
    print(f"主业务库已初始化: {args.main_db}")
    print(f"客户保密库已初始化: {args.secure_db}")


if __name__ == "__main__":
    main()
