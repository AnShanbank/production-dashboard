import os
import sys

from openpyxl import load_workbook

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from daily_sheet_utils import resolve_daily_sheet_name


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAP_DIR = os.path.join(ROOT, "1.数据源", "SAP导出")
DEPT1_DIR = os.path.join(ROOT, "1.数据源", "制造一部")
DEPT2_DIR = os.path.join(ROOT, "1.数据源", "制造二部")


def _sheet_names(xlsx_path):
    wb = load_workbook(xlsx_path, read_only=True)
    names = list(wb.sheetnames or [])
    wb.close()
    return names


def read_header_by_kind(xlsx_path, kind, max_cols=200):
    name = resolve_daily_sheet_name(_sheet_names(xlsx_path), kind)
    if not name:
        raise KeyError(f"日更页签未找到: {kind} @ {os.path.basename(xlsx_path)}")
    return read_header(xlsx_path, name, max_cols=max_cols)


def find_latest(dir_path, prefix, exclude=None):
    files = [
        f
        for f in os.listdir(dir_path)
        if f.startswith(prefix)
        and (f.lower().endswith(".xlsx") or f.lower().endswith(".xlsm") or f.lower().endswith(".xls"))
        and not (f[len(prefix) : len(prefix) + 1].isascii() and f[len(prefix) : len(prefix) + 1].isalpha())
        and (exclude is None or exclude not in f)
    ]
    if not files:
        raise FileNotFoundError(f"No file: {prefix}* in {dir_path}")
    files.sort()
    return os.path.join(dir_path, files[-1])

def find_latest_auto(dir_path, prefix):
    files = [
        f
        for f in os.listdir(dir_path)
        if f.startswith(prefix)
        and "_auto" in f
        and (f.lower().endswith(".xlsx") or f.lower().endswith(".xlsm") or f.lower().endswith(".xls"))
    ]
    if not files:
        return None
    files.sort(key=lambda f: os.path.getmtime(os.path.join(dir_path, f)), reverse=True)
    return os.path.join(dir_path, files[0])


def read_header(xlsx_path, sheet_name=None, max_cols=200):
    wb = load_workbook(xlsx_path, read_only=True, data_only=True)
    ws = wb.active if sheet_name is None else wb[sheet_name]
    header = []
    for cell in next(ws.iter_rows(min_row=1, max_row=1, values_only=True)):
        header.append("" if cell is None else str(cell).strip())
        if len(header) >= max_cols:
            break
    wb.close()
    while header and header[-1] == "":
        header.pop()
    return header


def compare(prefix, expected, actual, take):
    exp = expected[:take]
    act = actual[:take]
    ok = exp == act
    print("-" * 80)
    print(prefix)
    print(f"Expected cols (first {take}): {len(exp)} | Actual cols (first {take}): {len(act)}")
    if ok:
        print("[OK] Header matches")
        return True
    print("[FAIL] Header mismatch")
    max_len = max(len(exp), len(act))
    for i in range(max_len):
        e = exp[i] if i < len(exp) else ""
        a = act[i] if i < len(act) else ""
        if e != a:
            print(f"  col {i+1}: expected='{e}' actual='{a}'")
    return False


def compare_by_name_coverage(prefix, sap_headers, auto_headers, required_auto_headers):
    """ZPPR 全布局后：不再要求 SAP 与模板前 21 列位置一致，只要求模板关键列能在 SAP 中按名命中。"""
    print("-" * 80)
    print(prefix)
    sap_set = {str(h).strip() for h in sap_headers if str(h).strip()}
    auto_set = {str(h).strip() for h in auto_headers if str(h).strip()}
    required = [str(h).strip() for h in required_auto_headers if str(h).strip()]
    missing_in_sap = [h for h in required if h not in sap_set]
    print(f"SAP cols={len(sap_set)} | AUTO cols={len(auto_set)} | required={len(required)}")
    if missing_in_sap:
        print("[FAIL] 模板关键列在 SAP 导出中缺失（按列头名）:")
        for h in missing_in_sap[:20]:
            print(f"  - {h}")
        return False
    print("[OK] 模板关键列均可按列头名在 SAP 中找到")
    # 提示：深挖列是否已出现在 SAP
    for tip in ("船样数量", "七彩成品库存"):
        mark = "Y" if tip in sap_set else "N"
        print(f"  [CHECK] SAP 含「{tip}」: {mark}")
    return True


def main():
    chan_fp = find_latest(SAP_DIR, "CHANLIANG_")
    pin_fp = find_latest(SAP_DIR, "PINHUN_")
    xiao_fp = find_latest(SAP_DIR, "XIAOSHOU_")
    kucun_fp = find_latest(SAP_DIR, "KUCUN_")

    dept1_auto = find_latest_auto(DEPT1_DIR, "生产中心运营看板") or os.path.join(DEPT1_DIR, "生产中心运营看板_auto.xlsx")
    dept2_auto = find_latest_auto(DEPT2_DIR, "生产中心运营看板-制造二部") or os.path.join(DEPT2_DIR, "生产中心运营看板-制造二部_auto.xlsx")

    print("=" * 80)
    print("Field Mapping Check")
    print("=" * 80)
    print(f"SAP: {os.path.basename(chan_fp)}, {os.path.basename(pin_fp)}, {os.path.basename(xiao_fp)}, {os.path.basename(kucun_fp)}")
    print(f"AUTO: {os.path.basename(dept1_auto)}, {os.path.basename(dept2_auto)}")

    ok = True

    chan_h = read_header(chan_fp)
    pin_h = read_header(pin_fp)
    xiao_h = read_header(xiao_fp)
    kucun_h = read_header(kucun_fp)

    dept1_chan = read_header_by_kind(dept1_auto, "产量")
    dept1_pin = read_header_by_kind(dept1_auto, "拼混")
    dept1_xiao = read_header_by_kind(dept1_auto, "发货")
    dept1_kucun = read_header(dept1_auto, "ZPPR013成品、半成品")

    dept2_chan = read_header_by_kind(dept2_auto, "产量")

    ok = compare("制造一部 / 产量（日更） 前11列", chan_h, dept1_chan, 11) and ok
    ok = compare("制造二部 / 产量（日更） 前11列", chan_h, dept2_chan, 11) and ok
    ok = compare("制造一部 / 拼混（日更） 前26列", pin_h, dept1_pin, 26) and ok
    ok = compare("制造一部 / 发货（日更） 前9列", xiao_h, dept1_xiao, 9) and ok
    # 模板前 21 列是关键结构列；全布局下 SAP 列更多/顺序可能不同，按名校验
    required_zppr = [h for h in dept1_kucun[:21] if h]
    ok = compare_by_name_coverage(
        "制造一部 / 库存(ZPPR013) 按列头名覆盖（兼容全布局）",
        kucun_h,
        dept1_kucun,
        required_zppr,
    ) and ok

    print("-" * 80)
    if ok:
        print("[PASS] Field mapping OK (header-level)")
        return 0
    print("[FAIL] Field mapping failed (header-level). Fix mapping or template headers.")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
