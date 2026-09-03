#!/usr/bin/env python3
"""将手工补充运营看板「月度生产计划」I 列起的日分解，同步到标准模板。"""
import os
import re
import shutil
from datetime import datetime

from openpyxl import load_workbook


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATE_DIR = os.path.join(ROOT, "1.数据源", "模板")
MANUAL_DIR = os.path.join(ROOT, "1.数据源", "手工补充", "制造一部")

DEFAULT_MANUAL = os.path.join(MANUAL_DIR, "生产中心运营看板260715.xlsx")
DEFAULT_TEMPLATE = os.path.join(TEMPLATE_DIR, "生产中心运营看板_标准模板.xlsx")
SHEET_NAME = "月度生产计划"
DAILY_START_COL = 9  # I
DAILY_END_COL = 39   # AM


def _norm(v):
    if v is None:
        return ""
    return str(v).strip()


def _row_key(code, workshop, category):
    return f"{_norm(code)}|{_norm(workshop)}|{_norm(category)}"


def _find_header_row(ws, max_scan=15):
    for r in range(1, max_scan + 1):
        a = _norm(ws.cell(r, 1).value)
        b = _norm(ws.cell(r, 2).value)
        if "产品" in a and "工段" in b:
            return r
    return 1


def _build_manual_map(ws, header_row):
    manual_map = {}
    start_row = header_row + 1
    for r in range(start_row, ws.max_row + 1):
        code = ws.cell(r, 1).value
        if code is None or _norm(code) == "":
            continue
        if "合计" in _norm(code):
            continue
        key = _row_key(code, ws.cell(r, 2).value, ws.cell(r, 4).value)
        daily = []
        for c in range(DAILY_START_COL, DAILY_END_COL + 1):
            daily.append(ws.cell(r, c).value)
        manual_map[key] = {"row": r, "daily": daily}
    return manual_map


def update_template(manual_path, template_path):
    if not os.path.exists(manual_path):
        raise FileNotFoundError(f"手工文件不存在: {manual_path}")
    if not os.path.exists(template_path):
        raise FileNotFoundError(f"模板不存在: {template_path}")

    backup_path = template_path.replace(
        ".xlsx",
        f"_backup_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx",
    )
    shutil.copy2(template_path, backup_path)
    print(f"  已备份模板: {os.path.basename(backup_path)}")

    manual_wb = load_workbook(manual_path, data_only=True, read_only=True)
    if SHEET_NAME not in manual_wb.sheetnames:
        manual_wb.close()
        raise KeyError(f"手工文件缺少 sheet: {SHEET_NAME}")
    manual_ws = manual_wb[SHEET_NAME]
    manual_header = _find_header_row(manual_ws)
    manual_map = _build_manual_map(manual_ws, manual_header)
    manual_wb.close()

    tmpl_wb = load_workbook(template_path)
    if SHEET_NAME not in tmpl_wb.sheetnames:
        tmpl_wb.close()
        raise KeyError(f"模板缺少 sheet: {SHEET_NAME}")
    tmpl_ws = tmpl_wb[SHEET_NAME]
    tmpl_header = _find_header_row(tmpl_ws)

    # 同步 H 列标题（如「截止15日计划」）
    manual_h_title = manual_ws_title = None
    manual_wb2 = load_workbook(manual_path, data_only=True, read_only=True)
    manual_ws2 = manual_wb2[SHEET_NAME]
    manual_h_title = manual_ws2.cell(manual_header, 8).value
    manual_wb2.close()
    if manual_h_title:
        tmpl_ws.cell(tmpl_header, 8).value = manual_h_title

    tmpl_keys = set()
    start_row = tmpl_header + 1
    for r in range(start_row, tmpl_ws.max_row + 1):
        code = tmpl_ws.cell(r, 1).value
        if code is None or _norm(code) == "":
            continue
        if "合计" in _norm(code):
            continue
        tmpl_keys.add(_row_key(code, tmpl_ws.cell(r, 2).value, tmpl_ws.cell(r, 4).value))

    updated = 0
    missing_in_manual = []
    for r in range(start_row, tmpl_ws.max_row + 1):
        code = tmpl_ws.cell(r, 1).value
        if code is None or _norm(code) == "":
            continue
        if "合计" in _norm(code):
            continue
        key = _row_key(code, tmpl_ws.cell(r, 2).value, tmpl_ws.cell(r, 4).value)
        src = manual_map.get(key)
        if not src:
            missing_in_manual.append(key)
            continue
        changed = False
        for offset, value in enumerate(src["daily"]):
            col = DAILY_START_COL + offset
            old = tmpl_ws.cell(r, col).value
            if old != value:
                tmpl_ws.cell(r, col).value = value
                changed = True
        if changed:
            updated += 1

    tmpl_wb.save(template_path)
    tmpl_wb.close()

    only_manual = sorted(set(manual_map.keys()) - tmpl_keys)

    print(f"  手工行数: {len(manual_map)}")
    print(f"  已更新日分解行数: {updated}")
    if missing_in_manual:
        print(f"  模板中有但手工中无: {len(missing_in_manual)}")
    if only_manual:
        print(f"  手工中有但模板中无: {only_manual[:5]}{'...' if len(only_manual) > 5 else ''}")
    print(f"  模板已保存: {template_path}")
    return updated


def main():
    import argparse

    parser = argparse.ArgumentParser(description="从手工补充同步月度生产计划日分解到标准模板")
    parser.add_argument("--manual", default=DEFAULT_MANUAL)
    parser.add_argument("--template", default=DEFAULT_TEMPLATE)
    args = parser.parse_args()

    print("=== 同步月度生产计划日分解到标准模板 ===")
    print(f"  手工: {os.path.basename(args.manual)}")
    print(f"  模板: {os.path.basename(args.template)}")
    update_template(args.manual, args.template)
    print("完成")


if __name__ == "__main__":
    main()
