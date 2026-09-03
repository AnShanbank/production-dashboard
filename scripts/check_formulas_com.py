import os
import sys
import win32com.client


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEPT1_DIR = os.path.join(ROOT, "1.数据源", "制造一部")
DEPT2_DIR = os.path.join(ROOT, "1.数据源", "制造二部")

def _find_latest_auto(dir_path, prefix):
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


def _find_last_row(ws, anchor_col):
    xlUp = -4162
    return ws.Cells(ws.Rows.Count, anchor_col).End(xlUp).Row


def _check_formula_block(ws, sheet_name, start_row, end_row, start_col, end_col):
    if end_row < start_row:
        return []
    rng = ws.Range(ws.Cells(start_row, start_col), ws.Cells(end_row, end_col))
    formulas = rng.FormulaR1C1
    issues = []
    rows = end_row - start_row + 1
    cols = end_col - start_col + 1

    def get_cell_formula(rr, cc):
        if rows == 1 and cols == 1:
            return formulas
        if rows == 1:
            return formulas[0][cc]
        if cols == 1:
            return formulas[rr][0]
        return formulas[rr][cc]

    for rr in range(rows):
        for cc in range(cols):
            f = get_cell_formula(rr, cc)
            if f is None:
                f = ""
            f = str(f).strip()
            if f == "":
                issues.append(
                    f"{sheet_name} R{start_row+rr}C{start_col+cc}: expected formula but got blank/value"
                )
    return issues


def _check_formula_pattern(ws, sheet_name, start_row, end_row, start_col, end_col):
    if end_row < start_row:
        return []
    base_rng = ws.Range(ws.Cells(start_row, start_col), ws.Cells(start_row, end_col))
    base = base_rng.FormulaR1C1
    if isinstance(base, (list, tuple)):
        base_row = list(base[0])
    else:
        base_row = [base]

    rng = ws.Range(ws.Cells(start_row, start_col), ws.Cells(end_row, end_col))
    formulas = rng.FormulaR1C1
    issues = []
    rows = end_row - start_row + 1
    cols = end_col - start_col + 1

    def get_cell_formula(rr, cc):
        if rows == 1 and cols == 1:
            return formulas
        if rows == 1:
            return formulas[0][cc]
        if cols == 1:
            return formulas[rr][0]
        return formulas[rr][cc]

    for rr in range(rows):
        for cc in range(cols):
            want = str(base_row[cc] if cc < len(base_row) else "").strip()
            got = str(get_cell_formula(rr, cc) or "").strip()
            if want == "" or got == "":
                continue
            if got != want:
                issues.append(
                    f"{sheet_name} R{start_row+rr}C{start_col+cc}: FormulaR1C1 changed"
                )
    return issues


def check_workbook(xlsx_path, name):
    excel = win32com.client.Dispatch("Excel.Application")
    excel.Visible = False
    excel.DisplayAlerts = False
    excel.AskToUpdateLinks = False

    try:
        wb = excel.Workbooks.Open(xlsx_path, UpdateLinks=0, ReadOnly=True)
        issues = []

        def ws(n):
            try:
                return wb.Worksheets(n)
            except Exception:
                return None

        s = ws("2026年产量（日更）")
        if s is not None:
            last = _find_last_row(s, 1)
            issues += _check_formula_block(s, "2026年产量（日更）", 2, last, 12, 19)
            issues += _check_formula_pattern(s, "2026年产量（日更）", 2, last, 12, 19)

        s = ws("2026年拼混单（日更）")
        if s is not None:
            last = _find_last_row(s, 1)
            issues += _check_formula_block(s, "2026年拼混单（日更）", 2, last, 27, 28)
            issues += _check_formula_pattern(s, "2026年拼混单（日更）", 2, last, 27, 28)

        s = ws("2026年发货情况（日更）")
        if s is not None:
            last = _find_last_row(s, 1)
            issues += _check_formula_block(s, "2026年发货情况（日更）", 2, last, 10, 14)
            issues += _check_formula_pattern(s, "2026年发货情况（日更）", 2, last, 10, 14)

        wb.Close(SaveChanges=False)

        if issues:
            print(f"[FAIL] Formula check failed: {name}")
            for line in issues[:200]:
                print("  " + line)
            if len(issues) > 200:
                print(f"  ... ({len(issues)-200} more)")
            return 2
        print(f"[OK] Formula check passed: {name}")
        return 0
    finally:
        try:
            excel.DisplayAlerts = True
        except Exception:
            pass
        try:
            excel.Quit()
        except Exception:
            pass


def main():
    dept1 = sys.argv[1] if len(sys.argv) > 1 else (_find_latest_auto(DEPT1_DIR, "生产中心运营看板") or os.path.join(DEPT1_DIR, "生产中心运营看板_auto.xlsx"))
    dept2 = sys.argv[2] if len(sys.argv) > 2 else (_find_latest_auto(DEPT2_DIR, "生产中心运营看板-制造二部") or os.path.join(DEPT2_DIR, "生产中心运营看板-制造二部_auto.xlsx"))

    code1 = check_workbook(dept1, "制造一部 auto")
    code2 = check_workbook(dept2, "制造二部 auto")
    return 0 if code1 == 0 and code2 == 0 else 2


if __name__ == "__main__":
    raise SystemExit(main())
