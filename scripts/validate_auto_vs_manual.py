import os
import sys
from collections import defaultdict
from datetime import datetime, date

from openpyxl import load_workbook
from openpyxl.utils.datetime import from_excel

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from daily_sheet_utils import resolve_daily_sheet_name


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEPT1_DIR = os.path.join(ROOT, "1.数据源", "制造一部")


def _resolve_kind(xlsx_path, kind):
    wb = load_workbook(xlsx_path, read_only=True)
    names = list(wb.sheetnames or [])
    wb.close()
    name = resolve_daily_sheet_name(names, kind)
    if not name:
        raise KeyError(f"日更页签未找到: {kind} @ {os.path.basename(xlsx_path)}")
    return name


def _to_date_key(v):
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.date().isoformat()
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, (int, float)):
        try:
            return from_excel(v).date().isoformat()
        except Exception:
            return None
    s = str(v).strip()
    if not s:
        return None
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%Y.%m.%d"):
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except Exception:
            pass
    return None


def _to_float(v):
    if v is None:
        return 0.0
    if isinstance(v, bool):
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(",", "")
    if not s:
        return 0.0
    try:
        return float(s)
    except Exception:
        return 0.0


def _read_sheet_rows(xlsx_path, sheet_name):
    wb = load_workbook(xlsx_path, read_only=True, data_only=True)
    if sheet_name not in wb.sheetnames:
        wb.close()
        raise KeyError(f"Sheet not found: {sheet_name}")
    ws = wb[sheet_name]
    rows = []
    for row in ws.iter_rows(values_only=True):
        rows.append(list(row))
    wb.close()
    return rows


def _header_index(header_row):
    idx = {}
    for i, h in enumerate(header_row):
        if h is None:
            continue
        key = str(h).strip()
        if key and key not in idx:
            idx[key] = i
    return idx


def _sum_by_date(rows, date_col_name, value_col_name):
    header = rows[0]
    idx = _header_index(header)
    if date_col_name not in idx or value_col_name not in idx:
        raise KeyError(f"Missing columns: {date_col_name} / {value_col_name}")
    di = idx[date_col_name]
    vi = idx[value_col_name]

    sums = defaultdict(float)
    for r in rows[1:]:
        if r is None:
            continue
        dk = _to_date_key(r[di] if di < len(r) else None)
        if not dk:
            continue
        val = _to_float(r[vi] if vi < len(r) else None)
        sums[dk] += val
    return sums


def _compare_series(name, manual, auto, rel_threshold=0.01):
    manual_dates = set(manual.keys())
    auto_dates = set(auto.keys())
    common = sorted(manual_dates & auto_dates)
    only_manual = sorted(manual_dates - auto_dates)
    only_auto = sorted(auto_dates - manual_dates)

    diffs = []
    for d in common:
        m = manual.get(d, 0.0)
        a = auto.get(d, 0.0)
        denom = abs(m) if abs(m) > 1e-9 else 1.0
        rel = abs(a - m) / denom
        if rel > rel_threshold:
            diffs.append((rel, d, m, a, a - m))
    diffs.sort(reverse=True)

    print("=" * 70)
    print(name)
    print("=" * 70)
    print(f"Manual dates: {len(manual_dates)} | Auto dates: {len(auto_dates)} | Common: {len(common)}")
    if only_manual:
        print(f"Only in manual (top 10): {only_manual[:10]}")
    if only_auto:
        print(f"Only in auto   (top 10): {only_auto[:10]}")
    if not diffs:
        print(f"[OK] All common dates within {rel_threshold * 100:.2f}%")
        return True

    print(f"[FAIL] {len(diffs)} dates exceed {rel_threshold * 100:.2f}% (top 20):")
    for rel, d, m, a, delta in diffs[:20]:
        print(f"  {d} | manual={m:.3f} auto={a:.3f} delta={delta:.3f} rel={rel * 100:.2f}%")
    return False


def main():
    manual_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(DEPT1_DIR, "生产中心运营看板260621.xlsx")
    auto_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(DEPT1_DIR, "生产中心运营看板_auto.xlsx")

    print(f"[INFO] Manual: {manual_path}")
    print(f"[INFO] Auto  : {auto_path}")

    ok = True

    chan_manual = _read_sheet_rows(manual_path, _resolve_kind(manual_path, "产量"))
    chan_auto = _read_sheet_rows(auto_path, _resolve_kind(auto_path, "产量"))
    ok = _compare_series(
        "产量（日更）按过账日期汇总：以录入项单位表示的数量",
        _sum_by_date(chan_manual, "凭证中的过账日期", "以录入项单位表示的数量"),
        _sum_by_date(chan_auto, "凭证中的过账日期", "以录入项单位表示的数量"),
    ) and ok

    xiao_manual = _read_sheet_rows(manual_path, _resolve_kind(manual_path, "发货"))
    xiao_auto = _read_sheet_rows(auto_path, _resolve_kind(auto_path, "发货"))
    ok = _compare_series(
        "发货（日更）按过账日期汇总：交货数量",
        _sum_by_date(xiao_manual, "实际发货过账日期", "交货数量"),
        _sum_by_date(xiao_auto, "实际发货过账日期", "交货数量"),
    ) and ok

    pin_manual = _read_sheet_rows(manual_path, _resolve_kind(manual_path, "拼混"))
    pin_auto = _read_sheet_rows(auto_path, _resolve_kind(auto_path, "拼混"))
    ok = _compare_series(
        "拼混单（日更）按完成日期汇总：总计划量",
        _sum_by_date(pin_manual, "基本完成日期", "总计划量"),
        _sum_by_date(pin_auto, "基本完成日期", "总计划量"),
    ) and ok

    return 0 if ok else 2


if __name__ == "__main__":
    raise SystemExit(main())

