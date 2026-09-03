#!/usr/bin/env python3
"""回溯更新所有历史快照中的客户名称"""

import sys
from pathlib import Path

# 添加项目根目录到 Python 路径
script_dir = Path(__file__).parent
src_dir = script_dir.parent / "src"
sys.path.insert(0, str(src_dir))

from ship_assistant.core import backfill_customer_names, MAIN_DB_DEFAULT

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="回溯更新历史快照中的客户名称")
    parser.add_argument("--main-db", default=MAIN_DB_DEFAULT, help="主数据库路径")
    args = parser.parse_args()
    
    print(f"开始回溯更新客户名称...")
    print(f"数据库路径: {args.main_db}")
    
    result = backfill_customer_names(args.main_db)
    
    print("\n更新完成!")
    print(f"  - 收集到的售达方映射数: {result.get('sold_to_mappings', 0)}")
    print(f"  - 更新的原始明细行数: {result.get('updated_raw_rows', 0)}")
    print(f"  - 更新的订单主线行数: {result.get('updated_order_rows', 0)}")
    if result.get('message'):
        print(f"  - 提示信息: {result['message']}")
