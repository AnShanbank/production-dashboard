import os
import sys
from datetime import datetime, date
from collections import defaultdict

from openpyxl import load_workbook

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from daily_sheet_utils import resolve_daily_sheet_name


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEPT1_DIR = os.path.join(ROOT, "1.数据源", "制造一部")
SAP_DIR = os.path.join(ROOT, "1.数据源", "SAP导出")


def _to_date(v):
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    s = str(v).strip()
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%Y.%m.%d"):
        try:
            return datetime.strptime(s, fmt).date()
        except Exception:
            pass
    return None


def _to_float(v):
    if v is None or v == "":
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    try:
        return float(str(v).strip().replace(",", ""))
    except Exception:
        return 0.0


def _load_rows(xlsx_path, sheet_name=None):
    wb = load_workbook(xlsx_path, read_only=True, data_only=True)
    ws = wb.active if sheet_name is None else wb[sheet_name]
    rows = []
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not r or all(v is None for v in r[:11]):
            continue
        rows.append(r[:11])
    wb.close()
    return rows


def _key(r):
    lgort = str(r[0]).strip() if r[0] is not None else ""
    d = _to_date(r[1])
    stage = str(r[2]).strip() if r[2] is not None else ""
    mat = str(r[3]).strip() if r[3] is not None else ""
    batch = str(r[4]).strip() if r[4] is not None else ""
    qty = round(_to_float(r[5]), 6)
    order_no = str(r[6]).strip() if r[6] is not None else ""
    plant = str(r[7]).strip() if r[7] is not None else ""
    order_type = str(r[10]).strip() if r[10] is not None else ""
    return (lgort, d, stage, mat, batch, qty, order_no, plant, order_type)


def _sum_qty(rows):
    return sum(_to_float(r[5]) for r in rows)


def main():
    target_str = sys.argv[1] if len(sys.argv) > 1 else datetime.now().strftime("%Y-%m-%d")
    target = _to_date(target_str)
    if target is None:
        print(f"[FAIL] Bad date: {target_str}")
        return 1

    manual_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(DEPT1_DIR, "生产中心运营看板260621.xlsx")
    sap_path = sys.argv[3] if len(sys.argv) > 3 else os.path.join(SAP_DIR, "CHANLIANG_0623.XLSX")

    _wb = load_workbook(manual_path, read_only=True)
    _yield = resolve_daily_sheet_name(_wb.sheetnames, "产量")
    _wb.close()
    if not _yield:
        print(f"[FAIL] 未找到产量日更页签: {manual_path}")
        return 1
    manual_rows = [r for r in _load_rows(manual_path, _yield) if _to_date(r[1]) == target]
    sap_rows = [r for r in _load_rows(sap_path, None) if _to_date(r[1]) == target]

    manual_keys = {_key(r) for r in manual_rows}
    sap_keys = {_key(r) for r in sap_rows}

    only_manual = sorted(manual_keys - sap_keys)
    only_sap = sorted(sap_keys - manual_keys)

    print("=" * 80)
    print(f"CHANLIANG day diff: {target.isoformat()}")
    print(f"Manual: {manual_path}")
    print(f"SAP   : {sap_path}")
    print("=" * 80)
    print(f"Manual rows: {len(manual_rows)} | sum qty: {_sum_qty(manual_rows):.3f}")
    print(f"SAP rows   : {len(sap_rows)} | sum qty: {_sum_qty(sap_rows):.3f}")
    print(f"Only in manual: {len(only_manual)} | Only in SAP: {len(only_sap)}")

    def show(title, items):
        print("-" * 80)
        print(title)
        for it in items[:30]:
            print(it)

    show("Only in manual (top 30 keys)", only_manual)
    show("Only in SAP (top 30 keys)", only_sap)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

