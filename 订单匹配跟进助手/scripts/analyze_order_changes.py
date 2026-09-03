#!/usr/bin/env python3
from __future__ import annotations

import argparse
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = PROJECT_ROOT / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from ship_assistant import MAIN_DB_DEFAULT, export_change_report


def main() -> None:
    parser = argparse.ArgumentParser(description="对比两个快照日期的订单动态变化")
    parser.add_argument("--from-date", required=True, help="起始快照日期")
    parser.add_argument("--to-date", required=True, help="结束快照日期")
    parser.add_argument("--main-db", default=str(PROJECT_ROOT / MAIN_DB_DEFAULT))
    parser.add_argument(
        "--output",
        default=str(PROJECT_ROOT / "output" / "order_change_report.csv"),
        help="对比结果导出 CSV 路径",
    )
    args = parser.parse_args()

    summary = export_change_report(args.main_db, args.from_date, args.to_date, args.output)

    print("订单动态分析完成")
    print(f"新增订单数: {summary['new_orders']}")
    print(f"消失订单数: {summary['missing_orders']}")
    print(f"进入二次匹配数: {summary['entered_second_match']}")
    print(f"一次匹配缺口消除数: {summary['resolved_second_gap']}")
    print(f"新增库存地点落位数: {summary['entered_inventory_location']}")
    print(f"导出文件: {summary['output_csv_path']}")


if __name__ == "__main__":
    main()
