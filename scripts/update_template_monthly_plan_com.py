#!/usr/bin/env python3
"""用 Excel COM 将手工补充「月度生产计划」I 列起的日分解同步到标准模板。"""
import os
import shutil
import sys
from datetime import datetime

import pythoncom
import win32com.client


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATE_DIR = os.path.join(ROOT, "1.数据源", "模板")
MANUAL_DIR = os.path.join(ROOT, "1.数据源", "手工补充", "制造一部")

DEFAULT_MANUAL = os.path.join(MANUAL_DIR, "生产中心运营看板260715.xlsx")
DEFAULT_TEMPLATE = os.path.join(TEMPLATE_DIR, "生产中心运营看板_标准模板.xlsx")
SHEET_NAME = "月度生产计划"
DAILY_START_COL = 9   # I
DAILY_END_COL = 39    # AM
H_COL = 8


def _norm(v):
    if v is None:
        return ""
    return str(v).strip()


def _row_key(code, workshop, category):
    return f"{_norm(code)}|{_norm(workshop)}|{_norm(category)}"


def _find_header_row(ws, max_scan=15):
    for r in range(1, max_scan + 1):
        a = _norm(ws.Cells(r, 1).Value)
        b = _norm(ws.Cells(r, 2).Value)
        if "产品" in a and "工段" in b:
            return r
    return 1


def _build_manual_map(ws, header_row):
    manual_map = {}
    last_row = ws.Cells(ws.Rows.Count, 1).End(-4162).Row  # xlUp
    for r in range(header_row + 1, last_row + 1):
        code = ws.Cells(r, 1).Value
        if code is None or _norm(code) == "":
            continue
        if "合计" in _norm(code):
            continue
        key = _row_key(code, ws.Cells(r, 2).Value, ws.Cells(r, 4).Value)
        daily = []
        for c in range(DAILY_START_COL, DAILY_END_COL + 1):
            daily.append(ws.Cells(r, c).Value)
        manual_map[key] = daily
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

    pythoncom.CoInitialize()
    excel = win32com.client.DispatchEx("Excel.Application")
    try:
        excel.Visible = False
    except Exception:
        pass
    try:
        excel.DisplayAlerts = False
    except Exception:
        pass

    manual_wb = None
    tmpl_wb = None
    try:
        manual_wb = excel.Workbooks.Open(os.path.abspath(manual_path), UpdateLinks=0, ReadOnly=True)
        tmpl_wb = excel.Workbooks.Open(os.path.abspath(template_path), UpdateLinks=0, ReadOnly=False)

        manual_ws = manual_wb.Worksheets(SHEET_NAME)
        tmpl_ws = tmpl_wb.Worksheets(SHEET_NAME)

        manual_header = _find_header_row(manual_ws)
        tmpl_header = _find_header_row(tmpl_ws)
        manual_map = _build_manual_map(manual_ws, manual_header)

        h_title = manual_ws.Cells(manual_header, H_COL).Value
        if h_title:
            tmpl_ws.Cells(tmpl_header, H_COL).Value = h_title

        tmpl_last = tmpl_ws.Cells(tmpl_ws.Rows.Count, 1).End(-4162).Row
        updated = 0
        missing = []
        for r in range(tmpl_header + 1, tmpl_last + 1):
            code = tmpl_ws.Cells(r, 1).Value
            if code is None or _norm(code) == "":
                continue
            if "合计" in _norm(code):
                continue
            key = _row_key(code, tmpl_ws.Cells(r, 2).Value, tmpl_ws.Cells(r, 4).Value)
            daily = manual_map.get(key)
            if daily is None:
                missing.append(key)
                continue
            changed = False
            for offset, value in enumerate(daily):
                col = DAILY_START_COL + offset
                old = tmpl_ws.Cells(r, col).Value
                if old != value:
                    tmpl_ws.Cells(r, col).Value = value
                    changed = True
            if changed:
                updated += 1

        tmpl_wb.Save()
        print(f"  手工行数: {len(manual_map)}")
        print(f"  已更新日分解行数: {updated}")
        if missing:
            print(f"  模板中有但手工中无: {len(missing)}")
        return updated
    finally:
        if manual_wb is not None:
            manual_wb.Close(SaveChanges=False)
        if tmpl_wb is not None:
            tmpl_wb.Close(SaveChanges=True)
        excel.Quit()
        pythoncom.CoUninitialize()


def main():
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--manual", default=DEFAULT_MANUAL)
    parser.add_argument("--template", default=DEFAULT_TEMPLATE)
    parser.add_argument("--restore-backup", default="", help="从指定备份恢复模板后再同步")
    args = parser.parse_args()

    template_path = args.template
    if args.restore_backup:
        shutil.copy2(args.restore_backup, template_path)
        print(f"  已从备份恢复: {os.path.basename(args.restore_backup)}")

    print("=== COM 同步月度生产计划日分解到标准模板 ===")
    print(f"  手工: {os.path.basename(args.manual)}")
    print(f"  模板: {os.path.basename(template_path)}")
    update_template(args.manual, template_path)
    print("完成")


if __name__ == "__main__":
    main()
