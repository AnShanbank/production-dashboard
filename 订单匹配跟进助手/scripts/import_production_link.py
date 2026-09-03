#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = PROJECT_ROOT.parent
SRC_DIR = PROJECT_ROOT / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from ship_assistant import MAIN_DB_DEFAULT, SECURE_DB_DEFAULT, init_databases, import_latest_production


def main() -> None:
    parser = argparse.ArgumentParser(description="导入 PINHUN/CHANLIANG 并写入船样库")
    parser.add_argument("--main-db", default=str(PROJECT_ROOT / MAIN_DB_DEFAULT))
    parser.add_argument("--secure-db", default=str(PROJECT_ROOT / SECURE_DB_DEFAULT))
    parser.add_argument("--repo-root", default=str(REPO_ROOT))
    parser.add_argument("--pinhun", default="")
    parser.add_argument("--chanliang", default="")
    args = parser.parse_args()

    init_databases(args.main_db, args.secure_db)
    result = import_latest_production(
        args.main_db,
        args.repo_root,
        pinhun_path=args.pinhun or None,
        chanliang_path=args.chanliang or None,
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
