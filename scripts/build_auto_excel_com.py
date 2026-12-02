import os
import sys
import time
import win32com.client
import pywintypes
import pythoncom
import shutil
import re
from openpyxl import load_workbook
from openpyxl.utils.datetime import to_excel
from datetime import datetime, date, timedelta


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
EXPORT_DIR = os.path.join(ROOT, "1.数据源", "SAP导出")
DEPT1_DIR = os.path.join(ROOT, "1.数据源", "制造一部")
DEPT2_DIR = os.path.join(ROOT, "1.数据源", "制造二部")
TEMPLATE_DIR = os.path.join(ROOT, "1.数据源", "模板")
MANUAL_DIR = os.path.join(ROOT, "1.数据源", "手工补充")

EXCLUDE_CHANLIANG_LGORT = set()
EXCLUDE_CHANLIANG_GONGDUAN = set()
EXCLUDE_PINHUN_WORKSHOP_DESC = set()
APPLY_OA_CUTOFF_FILTER = os.environ.get("APPLY_OA_CUTOFF_FILTER") == "1"
STANDARD_TEMPLATE_DEPT1 = os.environ.get("STANDARD_TEMPLATE_DEPT1", os.path.join(TEMPLATE_DIR, "生产中心运营看板_标准模板.xlsx"))
STANDARD_TEMPLATE_DEPT2 = os.environ.get("STANDARD_TEMPLATE_DEPT2", os.path.join(TEMPLATE_DIR, "生产中心运营看板-制造二部_标准模板.xlsx"))
STANDARD_TEMPLATE_INV = os.environ.get("STANDARD_TEMPLATE_INV", os.path.join(TEMPLATE_DIR, "26年库存报表_标准模板.XLSX"))


def _is_prefix_variant(filename, prefix):
    """CHANLIANG_INTER_ / ZHONGJT_Z400_ 这类变体：前缀后紧跟英文字母，不是日期。"""
    rest = filename[len(prefix) :]
    return bool(rest) and rest[0].isascii() and rest[0].isalpha()


def find_latest(dir_path, prefix, exclude=None):
    files = [
        f
        for f in os.listdir(dir_path)
        if f.startswith(prefix)
        and (f.lower().endswith(".xlsx") or f.lower().endswith(".xlsm") or f.lower().endswith(".xls"))
        and not f.startswith("~$")
        and not _is_prefix_variant(f, prefix)
        and (exclude is None or exclude not in f)
    ]
    if not files:
        raise FileNotFoundError(f"No file: {prefix}* in {dir_path}")
    files.sort()
    return os.path.join(dir_path, files[-1])


def find_latest_optional(dir_path, prefix, exclude=None):
    try:
        return find_latest(dir_path, prefix, exclude)
    except FileNotFoundError:
        return None


def is_valid_zhongjt_deep_export(filepath):
    """ZMMR001 深挖布局：第 10 列应为「库位」，且数据行足够多。"""
    try:
        rows = read_sap_xlsx(filepath)
    except Exception:
        return False
    if len(rows) < 50:
        return False
    header = [str(x or "").strip() for x in (rows[0] or [])]
    if len(header) < 32:
        return False
    return "库位" in header[9]


def find_latest_valid_zhongjt(dir_path, prefix):
    """取最新且布局正确的 ZHONGJT_Z400/Z500 导出（跳过错误布局的小文件）。"""
    files = [
        f
        for f in os.listdir(dir_path)
        if f.startswith(prefix)
        and f.lower().endswith(".xlsx")
        and not f.startswith("~$")
        and not _is_prefix_variant(f, prefix)
    ]
    if not files:
        raise FileNotFoundError(f"No file: {prefix}* in {dir_path}")
    for name in sorted(files, reverse=True):
        path = os.path.join(dir_path, name)
        if is_valid_zhongjt_deep_export(path):
            return path
    raise FileNotFoundError(f"No valid deep-export: {prefix}* in {dir_path}")


def find_workbook_sheet(wb, keyword):
    for s in wb.Worksheets:
        if keyword in str(s.Name):
            return s
    return None


def write_raw_sap_to_inv_sheet(wb, sheet_keyword, sheet_name, filepath):
    """把 SAP 日导原始表写入库存报表（染颜料关键中间体：AABI / 中间体入库）。"""
    if not filepath or not os.path.isfile(filepath):
        print(f"  [SKIP] 未找到 {sheet_keyword} 导出")
        return
    rows = read_sap_xlsx(filepath)
    if not rows:
        print(f"  [WARN] {os.path.basename(filepath)} 为空")
        return
    ws = find_workbook_sheet(wb, sheet_keyword)
    if ws is None:
        ws = wb.Worksheets.Add(After=wb.Worksheets(wb.Worksheets.Count))
        ws.Name = sheet_name
    col_count = max((len(r) for r in rows if r), default=20)
    clear_and_write(ws, 1, 1, rows, col_count)
    print(f"  {ws.Name} ← {os.path.basename(filepath)} ({max(0, len(rows) - 1)} 数据行)")


def extract_mmdd_from_name(name):
    """从文件名取 MMDD；支持 20261018 / 261018 / 1018。"""
    base = os.path.basename(name)
    m = re.search(r"(20\d{2})[.\-_]?(0[1-9]|1[0-2])[.\-_]?([0-3]\d)", base)
    if m:
        return m.group(2) + m.group(3)
    m = re.search(r"(?:^|[^\d])(\d{2})(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)", base)
    if m:
        return m.group(2) + m.group(3)
    m = re.search(r"(?:^|[^\d])(0[1-9]|1[0-2])([0-3]\d)(?:[^\d]|$)", base)
    if m:
        return m.group(1) + m.group(2)
    return None


def find_latest_dated_manual_template(dir_path, prefix):
    files = [
        f
        for f in os.listdir(dir_path)
        if f.startswith(prefix)
        and (f.lower().endswith(".xlsx") or f.lower().endswith(".xlsm") or f.lower().endswith(".xls"))
        and not f.startswith("~$")
        and "_auto" not in f
    ]
    if not files:
        raise FileNotFoundError(f"No manual template: {prefix}* in {dir_path}")

    def sort_key(fn):
        mmdd = extract_mmdd_from_name(fn) or "0000"
        full_path = os.path.join(dir_path, fn)
        try:
            mtime = os.path.getmtime(full_path)
        except Exception:
            mtime = 0
        return (mmdd, mtime, fn.lower())

    files.sort(key=sort_key)
    return os.path.join(dir_path, files[-1])


def find_latest_manual_board(dept_dir, prefix, exclude=None):
    """最新手工版运营看板：优先 手工补充/<部门>，其次部门根目录（排除 _auto）。"""
    candidates = []
    search_dirs = [
        os.path.join(MANUAL_DIR, os.path.basename(dept_dir)),
        dept_dir,
    ]
    for d in search_dirs:
        if not os.path.isdir(d):
            continue
        for fn in os.listdir(d):
            if not fn.startswith(prefix):
                continue
            if "_auto" in fn or fn.startswith("~$"):
                continue
            if exclude and exclude in fn:
                continue
            low = fn.lower()
            if not (low.endswith(".xlsx") or low.endswith(".xlsm") or low.endswith(".xls")):
                continue
            full = os.path.join(d, fn)
            mmdd = extract_mmdd_from_name(fn) or "0000"
            try:
                mtime = os.path.getmtime(full)
            except Exception:
                mtime = 0
            candidates.append((mmdd, mtime, full))
    if not candidates:
        return None
    candidates.sort()
    return candidates[-1][2]


def infer_manual_board_for_auto_file(file_path):
    """根据 auto 文件路径推断应对齐的手工版看板。"""
    fp = os.path.abspath(file_path or "")
    base = os.path.basename(fp)
    if "制造二部" in fp or "制造二部" in base:
        return find_latest_manual_board(DEPT2_DIR, "生产中心运营看板-制造二部")
    return find_latest_manual_board(DEPT1_DIR, "生产中心运营看板", exclude="制造二部")

def resolve_standard_template(dir_path, preferred_name, prefix):
    if preferred_name:
        preferred_path = preferred_name if os.path.isabs(preferred_name) else os.path.join(dir_path, preferred_name)
        if os.path.exists(preferred_path):
            return preferred_path
        # 如果在部门目录找不到，再检查是否在模板目录
        if os.path.exists(TEMPLATE_DIR):
            template_path = os.path.join(TEMPLATE_DIR, os.path.basename(preferred_name))
            if os.path.exists(template_path):
                return template_path
        print(f"[WARN] 标准模板不存在，回退自动选择：{preferred_path}")
    return find_latest_dated_manual_template(dir_path, prefix)


def resolve_daily_sheet_name(sheetnames, kind):
    """日更页签：优先当年精确名，否则任意年精确名，再模糊匹配。"""
    names = [str(n or "") for n in (sheetnames or [])]
    year = datetime.now().year
    exact = {
        "产量": f"{year}年产量（日更）",
        "发货": f"{year}年发货情况（日更）",
        "拼混": f"{year}年拼混单（日更）",
    }.get(kind)
    if exact and exact in names:
        return exact
    re_any = {
        "产量": re.compile(r"^\d{4}年产量（日更）$"),
        "发货": re.compile(r"^\d{4}年发货情况（日更）$"),
        "拼混": re.compile(r"^\d{4}年拼混单（日更）$"),
    }.get(kind)
    if re_any:
        for n in names:
            if re_any.match(n):
                return n
    fuzzy = {
        "产量": lambda n: "产量" in n and "日更" in n,
        "发货": lambda n: "发货" in n and "日更" in n,
        "拼混": lambda n: "拼混" in n and "日更" in n,
    }.get(kind)
    if not fuzzy:
        return None
    for n in names:
        if fuzzy(n):
            return n
    return None


def _com_sheet_names(wb):
    return [wb.Sheets(i).Name for i in range(1, wb.Sheets.Count + 1)]


def _quote_sheet(name):
    return "'" + str(name).replace("'", "''") + "'"


def _sumifs_yield_formula(sheet_name, r, month_num):
    q = _quote_sheet(sheet_name)
    return (
        f"=SUMIFS({q}!F:F,{q}!C:C,$A{r},"
        f"{q}!D:D,$B{r},{q}!O:O,{month_num})/1000"
    )


def _yield_sheet_name(names):
    return resolve_daily_sheet_name(names, "产量") or f"{datetime.now().year}年产量（日更）"


def _workbook_has_sheets(xlsx_path, required_sheets=None, required_daily_kinds=None):
    """快速检查底稿是否含 auto 写入所需页签（手工表常改名导致 COM 中断）。"""
    if not xlsx_path or not os.path.exists(xlsx_path):
        return False
    need = [s for s in (required_sheets or []) if s]
    kinds = [k for k in (required_daily_kinds or []) if k]
    if not need and not kinds:
        return True
    try:
        wb = load_workbook(xlsx_path, read_only=True)
        names = list(wb.sheetnames or [])
        name_set = set(names)
        wb.close()
    except Exception:
        return False
    if not all(s in name_set for s in need):
        return False
    return all(resolve_daily_sheet_name(names, k) for k in kinds)


def resolve_board_template(
    dept_dir,
    prefix,
    preferred_standard,
    exclude=None,
    required_sheets=None,
    required_daily_kinds=None,
):
    """换月时优先用最新手工补充看板作底稿；缺日更等必需页签则回退标准模板。
    手工表仍通过 align_auto_plan_and_progress(manual_path=...) 叠计划/进度/异常。"""
    manual = find_latest_manual_board(dept_dir, prefix, exclude=exclude)
    if manual and _workbook_has_sheets(
        manual, required_sheets=required_sheets, required_daily_kinds=required_daily_kinds
    ):
        return manual
    if manual and (required_sheets or required_daily_kinds):
        missing = []
        try:
            wb = load_workbook(manual, read_only=True)
            names = list(wb.sheetnames or [])
            name_set = set(names)
            wb.close()
            missing = [s for s in (required_sheets or []) if s not in name_set]
            for k in required_daily_kinds or []:
                if not resolve_daily_sheet_name(names, k):
                    missing.append(f"日更:{k}")
        except Exception as e:
            missing = [f"(无法读取: {e})"]
        print(
            f"  [WARN] 手工底稿缺必需页签，回退标准模板: {os.path.basename(manual)}"
            f"（缺 {missing}；计划/进度仍从该手工表叠加）"
        )
    return resolve_standard_template(dept_dir, preferred_standard, prefix)


def extract_mmdd_from_export(fp):
    """从导出文件名取 MMDD。优先末尾日期，避免 ZHONGJT_Z400_0807 → 误取 4000。"""
    name = os.path.basename(fp or "")
    m = re.search(r"(0[1-9]|1[0-2])([0-3][0-9])(?:\.[^.]+)?$", name, re.I)
    if m:
        return m.group(1) + m.group(2)
    return extract_mmdd_from_name(name)


def resolve_inventory_z400_template():
    latest_alias = os.path.join(DEPT1_DIR, "26年库存报表_auto.xlsx")
    if os.path.exists(latest_alias):
        return latest_alias
    return resolve_standard_template(DEPT1_DIR, STANDARD_TEMPLATE_INV, "26年库存报表")


def read_sap_xlsx(filepath):
    wb = load_workbook(filepath, read_only=True, data_only=True)
    ws = wb.active
    rows = [list(r) for r in ws.iter_rows(values_only=True)]
    wb.close()
    return rows


def collect_sheet_values(xlsx_path, sheet_name, col_index_0, max_rows=200000):
    wb = load_workbook(xlsx_path, read_only=True, data_only=True)
    if sheet_name not in wb.sheetnames:
        wb.close()
        return set()
    ws = wb[sheet_name]
    s = set()
    r = 0
    for row in ws.iter_rows(min_row=2, values_only=True):
        r += 1
        if r > max_rows:
            break
        if not row or len(row) <= col_index_0:
            continue
        v = row[col_index_0]
        if v is None:
            continue
        sv = str(v).strip()
        if sv:
            s.add(sv)
    wb.close()
    return s


def _normalize_stage_value(v):
    if v is None:
        return ""
    s = str(v).strip()
    if s == "":
        return ""
    try:
        f = float(s)
        if f.is_integer():
            return str(int(f)).zfill(3)
    except Exception:
        pass
    if s.isdigit():
        return s.zfill(3)
    return s


def _parse_any_date_to_date(v):
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    if isinstance(v, (int, float)):
        try:
            base = datetime(1899, 12, 30)
            return (base + timedelta(days=float(v))).date()
        except Exception:
            return None
    s = str(v).strip()
    if not s:
        return None
    try:
        return datetime.strptime(s[:10], "%Y-%m-%d").date()
    except Exception:
        return None


def get_oa_cutoff_date(xlsx_path):
    wb = load_workbook(xlsx_path, read_only=True, data_only=True)
    if "OA入库" not in wb.sheetnames:
        wb.close()
        return None
    ws = wb["OA入库"]
    cutoff = None
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row or len(row) < 6:
            continue
        dt = _parse_any_date_to_date(row[5])
        if dt is None:
            continue
        if cutoff is None or dt > cutoff:
            cutoff = dt
    wb.close()
    return cutoff


def normalize_excel_dates(data_rows, date_cols):
    for row in data_rows:
        for ci in date_cols:
            if ci >= len(row):
                continue
            v = row[ci]
            if isinstance(v, datetime):
                row[ci] = float(to_excel(v))
            elif isinstance(v, date):
                row[ci] = float(to_excel(datetime(v.year, v.month, v.day)))


def dedupe_rows(data_rows, key_cols):
    out = []
    seen = set()
    for r in data_rows:
        key = []
        for ci in key_cols:
            v = r[ci] if ci < len(r) else None
            if isinstance(v, datetime):
                v = v.date()
            key.append(v)
        k = tuple(key)
        if k in seen:
            continue
        seen.add(k)
        out.append(r)
    return out


def clear_and_write(ws, start_row, start_col, data_rows, col_count):
    xlUp = -4162
    last_row = ws.Cells(ws.Rows.Count, start_col).End(xlUp).Row
    if last_row >= start_row:
        ws.Range(ws.Cells(start_row, start_col), ws.Cells(last_row, start_col + col_count - 1)).ClearContents()
    if not data_rows:
        return start_row - 1
    chunk = 500
    total = len(data_rows)
    for offset in range(0, total, chunk):
        part = data_rows[offset : offset + chunk]
        r1 = start_row + offset
        r2 = r1 + len(part) - 1
        rng = ws.Range(ws.Cells(r1, start_col), ws.Cells(r2, start_col + col_count - 1))
        rng.Value = tuple(tuple(r[:col_count]) for r in part)
    return start_row + total - 1


def read_com_headers(ws, max_cols=80):
    from sap_sheet_map import norm_header

    headers = []
    for c in range(1, max_cols + 1):
        v = ws.Cells(1, c).Value
        h = norm_header(v)
        if h:
            headers.append(h)
        elif headers:
            break
    return headers


def to_num_com(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return v
    try:
        return float(v)
    except (ValueError, TypeError):
        return v


def build_kucun_mapped_rows(sap_kucun, template_headers, *, append_extras=True):
    """SAP KUCUN 全布局 → 模板列序（按列头名），并可选追加深挖列。"""
    from sap_sheet_map import (
        ZPPR_DEEP_EXTRA_HEADERS,
        append_extra_headers,
        map_rows_by_headers,
    )

    target = list(template_headers or [])
    if not target and sap_kucun:
        from sap_sheet_map import norm_header

        target = [norm_header(h) for h in sap_kucun[0] if norm_header(h)]
    if append_extras and sap_kucun:
        target = append_extra_headers(target, sap_kucun[0], prefer_extras=ZPPR_DEEP_EXTRA_HEADERS)
    mapped, missing, used = map_rows_by_headers(sap_kucun, target, to_num=to_num_com)
    return mapped, target, missing, used


def write_kucun_by_headers(ws, sap_kucun, *, append_extras=True, label="ZPPR013"):
    template_headers = read_com_headers(ws)
    mapped, target, missing, used = build_kucun_mapped_rows(
        sap_kucun, template_headers, append_extras=append_extras
    )
    # 追加列表头写到第 1 行（模板原有列头不动）
    if len(target) > len(template_headers):
        for c, h in enumerate(target, 1):
            if c > len(template_headers):
                ws.Cells(1, c).Value = h
    clear_and_write(ws, 2, 1, mapped, max(len(target), 1))
    print(
        f"  {label} ← KUCUN ({len(mapped)} 行, 目标列 {len(target)}, "
        f"命中 {len(used)}, 缺列 {len(missing)})"
    )
    if missing:
        print(f"    [WARN] SAP 缺列: {', '.join(missing[:8])}" + (" ..." if len(missing) > 8 else ""))
    extras = target[len(template_headers) :]
    if extras:
        print(f"    [INFO] 追加深挖列: {', '.join(extras[:10])}" + (" ..." if len(extras) > 10 else ""))
    return mapped, target


def map_zhongjt_row(src):
    if not src:
        return None

    def get(idx):
        return src[idx] if idx < len(src) else None

    # 标准模板 ZMMR001 页签列顺序：
    # 库位, 旧物料号, 库存总计, 可用数量, 非限制库存, 质检库存, 冻结库存,
    # 在运库存, 工厂间转储库存, 工厂内转储库存, PP占用, SD第一次占用,
    # SD二次占用数量, 船样占用, 非限制库存合计, 批号, 批次, 工厂, 产品等级, 库位描述
    return [
        get(9),
        get(31),
        get(16),
        get(13),
        get(17),
        get(18),
        get(19),
        get(20),
        get(22),
        get(21),
        get(23),
        get(24),
        get(25),
        get(26),
        get(37),
        get(11),
        get(12),
        get(8),
        get(45),
        get(10),
    ]


def autofill_formulas(ws, formula_row, start_col, end_col, last_row):
    if last_row <= formula_row:
        return
    src = ws.Range(ws.Cells(formula_row, start_col), ws.Cells(formula_row, end_col))
    dst = ws.Range(ws.Cells(formula_row, start_col), ws.Cells(last_row, end_col))
    src.AutoFill(dst)


def _sheet_cell_text(wsx, row, col):
    v = wsx.Cells(row, col).Value
    return str(v).strip() if v is not None else ""


def _normalize_workshop_key(v):
    """工段号统一成可比较字符串，避免 COM/Excel 把 101 读成 101.0 导致对不上。"""
    if v is None:
        return ""
    if isinstance(v, bool):
        return str(v).strip()
    if isinstance(v, (int, float)):
        try:
            if float(v) == int(v):
                return str(int(v))
        except Exception:
            pass
        return str(v).strip()
    s = str(v).strip()
    if not s:
        return ""
    try:
        f = float(s)
        if f == int(f):
            return str(int(f))
    except Exception:
        pass
    return s


def _normalize_product_key(v):
    return str(v).strip().upper() if v is not None else ""


def _workshop_cell_value(wid):
    key = _normalize_workshop_key(wid)
    if key.isdigit():
        try:
            return int(key)
        except Exception:
            return key
    return wid if wid is not None else key


def _find_progress_header_cols(wsx):
    """定位生产进度表表头列：工段/产品/系列/实际入库等。"""
    cols = {
        "workshop": 1,
        "product": 2,
        "series": 3,
        "area": 4,
        "planned": 5,
        "sap": None,
        "actual": None,
        "deviation": None,
        "month_plan": None,
        "rate": None,
    }
    for c in range(1, 40):
        t = _sheet_cell_text(wsx, 2, c)
        if not t:
            continue
        if "SAP" in t and "入库" in t and cols["sap"] is None:
            cols["sap"] = c
        elif "实际入库" in t and cols["actual"] is None:
            cols["actual"] = c
        elif "偏差" in t and cols["deviation"] is None:
            cols["deviation"] = c
        elif "月度计划" in t and cols["month_plan"] is None:
            cols["month_plan"] = c
        elif ("完成率" in t or "月计划完成" in t) and cols["rate"] is None:
            cols["rate"] = c
    if cols["actual"] is None:
        cols["actual"] = 6 if cols["sap"] is None else cols["sap"] + 1
    if cols["deviation"] is None:
        cols["deviation"] = cols["actual"] + 1
    if cols["month_plan"] is None:
        cols["month_plan"] = cols["deviation"] + 1
    if cols["rate"] is None:
        cols["rate"] = cols["month_plan"] + 1
    return cols


def _find_area_lookup_sheet(wb):
    """区域 VLOOKUP 对照表：现网模板用「分类」，旧稿可能叫「配套」。"""
    names = [str(wsx.Name) for wsx in wb.Worksheets]
    for prefer in ("分类", "配套"):
        for on in names:
            if prefer in on:
                return on
    return "分类"


def _collect_monthly_plan_product_rows(wb):
    """从月度生产计划收集 (工段, 产品编码, 系列)。含 0 计划行，便于与进度表并集对齐。"""
    xlUp = -4162
    rows = []
    seen = set()
    for wsx in wb.Worksheets:
        nm = str(wsx.Name)
        if "月度生产计划" not in nm:
            continue
        header_row = None
        for r in range(1, 15):
            s1 = _sheet_cell_text(wsx, r, 1)
            s2 = _sheet_cell_text(wsx, r, 2)
            if "产品" in s1 and "工段" in s2:
                header_row = r
                break
        if header_row is None:
            header_row = 1
        try:
            last_row = wsx.Cells(wsx.Rows.Count, 1).End(xlUp).Row
        except Exception:
            last_row = header_row
        for r in range(header_row + 1, last_row + 1):
            code_raw = wsx.Cells(r, 1).Value
            wid_raw = wsx.Cells(r, 2).Value
            code = _normalize_product_key(code_raw)
            wid = _normalize_workshop_key(wid_raw)
            if not code or not wid or "合计" in code:
                continue
            key = (wid, code)
            if key in seen:
                continue
            seen.add(key)
            series = wsx.Cells(r, 4).Value
            display_code = str(code_raw).strip() if code_raw is not None else code
            rows.append({"workshop": wid, "code": display_code, "series": series})
    return rows


def _find_sheet_by_keyword(wb, keyword):
    for wsx in wb.Worksheets:
        if keyword in str(wsx.Name):
            return wsx
    return None


def sync_monthly_plan_from_manual(wb, manual_path):
    """
    用最新手工版的「月度生产计划」覆盖 auto/标准模板中的同名页。
    解决：标准模板工段骨架落后（如 MPY0120 仍停在 306、MPC0030 月计划量未更新）。
    """
    if not manual_path or not os.path.exists(manual_path):
        return False
    excel = wb.Application
    src = None
    try:
        src = excel.Workbooks.Open(os.path.abspath(manual_path), UpdateLinks=0, ReadOnly=True)
        src_ws = _find_sheet_by_keyword(src, "月度生产计划")
        dst_ws = _find_sheet_by_keyword(wb, "月度生产计划")
        if src_ws is None or dst_ws is None:
            print(f"  [WARN] 月度计划同步跳过：缺少「月度生产计划」页（{os.path.basename(manual_path)}）")
            return False
        src_ws.UsedRange.Copy(dst_ws.Range("A1"))
        try:
            excel.CutCopyMode = False
        except Exception:
            pass
        print(f"  [月度计划同步] 已覆盖为手工版: {os.path.basename(manual_path)}")
        return True
    except Exception as e:
        print(f"  [WARN] 月度计划同步失败: {e}")
        return False
    finally:
        if src is not None:
            try:
                src.Close(SaveChanges=False)
            except Exception:
                pass


def rewrite_progress_plan_formulas_to_sumifs(wb):
    """
    进度表截止计划/月计划改为按 产品×工段 SUMIFS，
    避免月度计划行序或工段调整后，硬编码 H45/E45 指错行。
    """
    xlUp = -4162
    changed = 0
    for wsx in wb.Worksheets:
        nm = str(wsx.Name)
        if "生产进度" not in nm:
            continue
        cols = _find_progress_header_cols(wsx)
        try:
            last_row = wsx.Cells(wsx.Rows.Count, cols["product"]).End(xlUp).Row
        except Exception:
            last_row = 2
        for r in range(3, last_row + 1):
            wid = _normalize_workshop_key(wsx.Cells(r, cols["workshop"]).Value)
            code = _normalize_product_key(wsx.Cells(r, cols["product"]).Value)
            if not wid or not code:
                continue
            wsx.Cells(r, cols["planned"]).Formula = (
                f"=IFERROR(SUMIFS(月度生产计划!H:H,月度生产计划!A:A,B{r},月度生产计划!B:B,A{r}),0)"
            )
            wsx.Cells(r, cols["month_plan"]).Formula = (
                f"=IFERROR(SUMIFS(月度生产计划!E:E,月度生产计划!A:A,B{r},月度生产计划!B:B,A{r}),0)"
            )
            changed += 1
        if changed:
            print(f"  [进度表公式] {nm}: 已将 {changed} 行计划引用改为 SUMIFS(产品×工段)")
    return changed


def _collect_progress_product_rows_from_workbook_com(src_wb):
    """从手工版生产进度表收集 (工段, 产品, 系列)。保留多工段同一产品。"""
    xlUp = -4162
    rows = []
    seen = set()
    for wsx in src_wb.Worksheets:
        nm = str(wsx.Name)
        if "生产进度" not in nm:
            continue
        cols = _find_progress_header_cols(wsx)
        try:
            last_row = wsx.Cells(wsx.Rows.Count, cols["product"]).End(xlUp).Row
        except Exception:
            last_row = 2
        for r in range(3, last_row + 1):
            wid = _normalize_workshop_key(wsx.Cells(r, cols["workshop"]).Value)
            code_raw = wsx.Cells(r, cols["product"]).Value
            code = _normalize_product_key(code_raw)
            if not wid or not code or "合计" in code:
                continue
            key = (wid, code)
            if key in seen:
                continue
            seen.add(key)
            series = wsx.Cells(r, cols["series"]).Value
            display_code = str(code_raw).strip() if code_raw is not None else code
            rows.append({"workshop": wid, "code": display_code, "series": series})
    return rows


def ensure_progress_rows_from_row_list(wb, export_mmdd, plan_rows, label="月度计划"):
    """按给定 (工段,产品) 列表给生产进度表补缺行；不改写已有行。"""
    xlUp = -4162
    if not plan_rows:
        return 0

    try:
        month_num = int(export_mmdd[:2]) if export_mmdd and len(export_mmdd) >= 4 else datetime.now().month
    except Exception:
        month_num = datetime.now().month
    month_label = f"{month_num}月"
    added_total = 0
    area_sheet = _find_area_lookup_sheet(wb)
    _yield_nm = _yield_sheet_name(_com_sheet_names(wb))

    for wsx in wb.Worksheets:
        nm = str(wsx.Name)
        if "生产进度" not in nm:
            continue
        cols = _find_progress_header_cols(wsx)
        try:
            last_row = wsx.Cells(wsx.Rows.Count, cols["product"]).End(xlUp).Row
        except Exception:
            last_row = 2
        if last_row < 2:
            last_row = 2

        existing = set()
        for r in range(3, last_row + 1):
            wid = _normalize_workshop_key(wsx.Cells(r, cols["workshop"]).Value)
            code = _normalize_product_key(wsx.Cells(r, cols["product"]).Value)
            if wid and code:
                existing.add((wid, code))

        missing = [
            p
            for p in plan_rows
            if (_normalize_workshop_key(p["workshop"]), _normalize_product_key(p["code"])) not in existing
        ]
        if not missing:
            continue

        def col_letter(idx):
            return chr(ord("A") + int(idx) - 1)

        act_col = cols["actual"]
        plan_col = cols["planned"]
        mp_col = cols["month_plan"]
        sap_col = cols["sap"]

        for p in missing:
            last_row += 1
            r = last_row
            wid = _normalize_workshop_key(p["workshop"])
            code = p["code"]
            series = p["series"]
            wsx.Cells(r, cols["workshop"]).Value = _workshop_cell_value(wid)
            wsx.Cells(r, cols["product"]).Value = code
            if series is not None and str(series).strip() != "":
                wsx.Cells(r, cols["series"]).Value = series
            wsx.Cells(r, cols["area"]).Formula = (
                f'=IFERROR(VLOOKUP(A{r},{area_sheet}!AT:AU,2,),"")'
            )
            wsx.Cells(r, cols["planned"]).Formula = (
                f"=IFERROR(SUMIFS(月度生产计划!H:H,月度生产计划!A:A,B{r},月度生产计划!B:B,A{r}),0)"
            )
            if sap_col is not None:
                wsx.Cells(r, sap_col).Formula = _sumifs_yield_formula(_yield_nm, r, month_num)
            wsx.Cells(r, act_col).Formula = (
                f"=SUMIFS(OA入库!Q:Q,OA入库!J:J,{nm}!A{r},OA入库!K:K,{nm}!B{r},"
                f'OA入库!U:U,"{month_label}")/1000'
            )
            wsx.Cells(r, cols["deviation"]).Formula = f"={col_letter(act_col)}{r}-{col_letter(plan_col)}{r}"
            wsx.Cells(r, mp_col).Formula = (
                f"=IFERROR(SUMIFS(月度生产计划!E:E,月度生产计划!A:A,B{r},月度生产计划!B:B,A{r}),0)"
            )
            wsx.Cells(r, cols["rate"]).Formula = (
                f'=IFERROR({col_letter(act_col)}{r}/{col_letter(mp_col)}{r}*100%,"-")'
            )
            added_total += 1
            existing.add((wid, _normalize_product_key(code)))

        print(
            f"  [进度表补行/{label}] {nm}: 补齐 {len(missing)} 个产品×工段"
            f"（例: {missing[0]['code']}@{_normalize_workshop_key(missing[0]['workshop'])}）"
        )

    return added_total


def ensure_progress_rows_from_manual_progress(wb, manual_path, export_mmdd):
    """
    手工版生产进度表里的产品×工段也并入 auto（只增不改）。
    同一产品可在多工段（MPY0120@301/306），以表格为准，不能按计划唯一工段折叠。
    """
    if not manual_path or not os.path.exists(manual_path):
        return 0
    excel = wb.Application
    src = None
    try:
        src = excel.Workbooks.Open(os.path.abspath(manual_path), UpdateLinks=0, ReadOnly=True)
        rows = _collect_progress_product_rows_from_workbook_com(src)
        if not rows:
            return 0
        return ensure_progress_rows_from_row_list(wb, export_mmdd, rows, label="手工进度")
    except Exception as e:
        print(f"  [WARN] 手工进度补行失败: {e}")
        return 0
    finally:
        if src is not None:
            try:
                src.Close(SaveChanges=False)
            except Exception:
                pass


def fill_blank_progress_workshops_from_monthly_plan(wb):
    """
    仅补「工段为空」的进度行：若该产品在月度计划中只有唯一工段，则填上。
    已有工段一律保留——同一产品可在多个工段（如 MPY0120@301 与 @306），
    模块按表格「产品×工段」区分，禁止把 306 改成 301 或清掉。
    计划有、进度没有的组合交给 ensure_progress_rows_from_monthly_plan 补行。
    """
    xlUp = -4162
    plan_rows = _collect_monthly_plan_product_rows(wb)
    if not plan_rows:
        return 0
    by_code = {}
    for p in plan_rows:
        wid = _normalize_workshop_key(p["workshop"])
        code = _normalize_product_key(p["code"])
        if not wid or not code:
            continue
        by_code.setdefault(code, [])
        if wid not in by_code[code]:
            by_code[code].append(wid)

    updated = 0
    for wsx in wb.Worksheets:
        nm = str(wsx.Name)
        if "生产进度" not in nm:
            continue
        cols = _find_progress_header_cols(wsx)
        try:
            last_row = wsx.Cells(wsx.Rows.Count, cols["product"]).End(xlUp).Row
        except Exception:
            last_row = 2

        for r in range(3, last_row + 1):
            wid = _normalize_workshop_key(wsx.Cells(r, cols["workshop"]).Value)
            code = _normalize_product_key(wsx.Cells(r, cols["product"]).Value)
            if wid or not code:
                continue
            plan_wids = by_code.get(code) or []
            if len(plan_wids) != 1:
                continue
            target = plan_wids[0]
            wsx.Cells(r, cols["workshop"]).Value = _workshop_cell_value(target)
            updated += 1
            print(f"  [进度表补工段] {nm}: {code} 空→{target}")
    return updated


def align_auto_plan_and_progress(wb, export_mmdd, manual_path=None):
    """手工月度计划 + 手工进度多工段骨架 → 空工段补全 → 计划/进度缺行补齐。不改写已有产品×工段。"""
    if manual_path:
        sync_monthly_plan_from_manual(wb, manual_path)
    rewrite_progress_plan_formulas_to_sumifs(wb)
    fill_blank_progress_workshops_from_monthly_plan(wb)
    added = ensure_progress_rows_from_monthly_plan(wb, export_mmdd)
    if manual_path:
        added += ensure_progress_rows_from_manual_progress(wb, manual_path, export_mmdd)
    return added


def ensure_progress_rows_from_monthly_plan(wb, export_mmdd):
    """
    月度生产计划有、生产进度表没有的产品×工段，自动补行。
    避免标准模板落后于手工计划时，auto 丢产品（如 MPC0030@101），
    进而 SAP SUMIFS 无法挂到对应工段。
    """
    plan_rows = _collect_monthly_plan_product_rows(wb)
    return ensure_progress_rows_from_row_list(wb, export_mmdd, plan_rows, label="月度计划")


def ensure_sap_inbound_column(wb, export_mmdd):
    xlUp = -4162
    changed_any = False
    _yield_nm = _yield_sheet_name(_com_sheet_names(wb))
    for wsx in wb.Worksheets:
        nm = str(wsx.Name)
        if "生产进度" not in nm:
            continue

        actual_col = None
        sap_col = None
        for c in range(1, 40):
            v = wsx.Cells(2, c).Value
            t = str(v).strip() if v is not None else ""
            if "SAP" in t and "入库" in t:
                sap_col = c
            if actual_col is None and "实际入库" in t:
                actual_col = c

        try:
            month_num = int(export_mmdd[:2]) if export_mmdd and len(export_mmdd) >= 4 else datetime.now().month
        except Exception:
            month_num = datetime.now().month

        if sap_col is None and actual_col is not None:
            # 插入新列
            wsx.Columns(actual_col).Insert()
            sap_col = actual_col
            wsx.Cells(2, sap_col).Value = "SAP入库产量(吨)"
            changed_any = True
        elif sap_col is None:
            continue

        last_row = wsx.Cells(wsx.Rows.Count, 2).End(xlUp).Row
        if last_row < 3:
            continue

        # 更新或添加公式
        formulas = []
        for r in range(3, last_row + 1):
            formulas.append([_sumifs_yield_formula(_yield_nm, r, month_num)])
        rng = wsx.Range(wsx.Cells(3, sap_col), wsx.Cells(last_row, sap_col))
        rng.Formula = tuple(tuple(x) for x in formulas)
        changed_any = True

    return changed_any


def rewrite_progress_oa_month(wb, export_mmdd):
    """把进度表 OA 实际入库的月份条件改成导出月，避免沿用上月模板的「8月」。"""
    try:
        month_num = int(export_mmdd[:2]) if export_mmdd and len(export_mmdd) >= 4 else datetime.now().month
    except Exception:
        month_num = datetime.now().month
    month_label = f"{month_num}月"
    xlUp = -4162
    changed = 0
    for wsx in wb.Worksheets:
        nm = str(wsx.Name)
        if "生产进度" not in nm:
            continue
        cols = _find_progress_header_cols(wsx)
        act_col = cols.get("actual")
        if not act_col:
            continue
        try:
            last_row = wsx.Cells(wsx.Rows.Count, cols["product"]).End(xlUp).Row
        except Exception:
            last_row = 2
        sheet_n = 0
        for r in range(3, last_row + 1):
            code = _normalize_product_key(wsx.Cells(r, cols["product"]).Value)
            if not code or "合计" in code:
                continue
            wsx.Cells(r, act_col).Formula = (
                f"=SUMIFS(OA入库!Q:Q,OA入库!J:J,{nm}!A{r},OA入库!K:K,{nm}!B{r},"
                f'OA入库!U:U,"{month_label}")/1000'
            )
            sheet_n += 1
            changed += 1
        if sheet_n:
            print(f"  [OA月份] {nm}: {sheet_n} 行实际入库已改为 {month_label}")
    return changed


def ensure_month_plan_cutoff(wb, export_mmdd):
    try:
        if not export_mmdd or len(export_mmdd) < 4:
            return False
        month_num = int(export_mmdd[:2])
        day_num = int(export_mmdd[2:4])
        if day_num < 1:
            return False
    except Exception:
        return False

    # SAP 早晨导出的入库通常只反映前一日，因此计划累计也按前一日截止。
    cutoff_day = max(day_num - 1, 0)
    end_col = 8 + min(cutoff_day, 31)
    changed_any = False
    xlUp = -4162

    for wsx in wb.Worksheets:
        nm = str(wsx.Name)
        if "月度生产计划" not in nm:
            continue

        header_row = None
        for r in range(1, 15):
            v1 = wsx.Cells(r, 1).Value
            v2 = wsx.Cells(r, 2).Value
            s1 = str(v1).strip() if v1 is not None else ""
            s2 = str(v2).strip() if v2 is not None else ""
            if "产品" in s1 and "工段" in s2:
                header_row = r
                break
        if header_row is None:
            header_row = 2
        start_row = header_row + 1

        try:
            if cutoff_day > 0:
                wsx.Cells(header_row, 8).Value = f"截至{cutoff_day}日计划(吨)"
            else:
                wsx.Cells(header_row, 8).Value = "截至前一日计划(吨)"
        except Exception:
            pass

        try:
            last_row = wsx.Cells(wsx.Rows.Count, 1).End(xlUp).Row
        except Exception:
            last_row = 0

        if last_row < start_row:
            continue

        for r in range(start_row, last_row + 1):
            v = wsx.Cells(r, 1).Value
            if v is None or str(v).strip() == "":
                continue
            sv = str(v).strip()
            if "合计" in sv:
                continue
            try:
                if cutoff_day > 0:
                    wsx.Cells(r, 8).FormulaR1C1 = f"=SUM(RC9:RC{end_col})/1000"
                else:
                    wsx.Cells(r, 8).Value = 0
                changed_any = True
            except Exception:
                continue
        continue

    return changed_any


def build():
    print("═══════════════════════════════════════════")
    print("  自动版 Excel 生成（Excel COM 保留图表/公式）")
    print("═══════════════════════════════════════════")
    print()

    print("[1/4] 读取 SAP 导出数据...")
    files_map = {
        "chanliang": find_latest(EXPORT_DIR, "CHANLIANG_"),
        "pinhun": find_latest(EXPORT_DIR, "PINHUN_"),
        "xiaoshou": find_latest(EXPORT_DIR, "XIAOSHOU_"),
        "kucun": find_latest(EXPORT_DIR, "KUCUN_"),
        "zhongjt": find_latest(EXPORT_DIR, "ZHONGJT_", "Z400"),
    }
    print("  [INFO] 默认构建已剥离 ZMMR001 Z400/Z500；如需生成请使用专项脚本。")
    sap = {}
    for k, fp in files_map.items():
        print(f"  读取 {os.path.basename(fp)}...")
        sap[k] = read_sap_xlsx(fp)
        print(f"    → {len(sap[k])} 行")

    export_mmdd = extract_mmdd_from_export(files_map.get("chanliang", "")) or extract_mmdd_from_export(files_map.get("kucun", "")) or datetime.now().strftime("%m%d")
    export_yymmdd = datetime.now().strftime("%y") + export_mmdd
    dept1_auto_dir = os.path.join(DEPT1_DIR, "auto")
    dept2_auto_dir = os.path.join(DEPT2_DIR, "auto")
    os.makedirs(dept1_auto_dir, exist_ok=True)
    os.makedirs(dept2_auto_dir, exist_ok=True)

    print()
    print("[2/4] 启动 Excel 并生成制造一部 auto 看板...")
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
    try:
        excel.AskToUpdateLinks = False
    except Exception:
        pass

    xlCalculationManual = -4135
    xlCalculationAutomatic = -4105
    CREATE_LATEST_ALIAS = os.environ.get("CREATE_LATEST_ALIAS", "1") == "1"

    def save_as_with_fallback(wb, out_path):
        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        base, ext = os.path.splitext(out_path)
        alt_path = f"{base}_{ts}{ext}"
        try:
            if os.path.exists(out_path):
                try:
                    os.remove(out_path)
                except Exception:
                    pass
            wb.SaveAs(out_path)
            return out_path
        except pywintypes.com_error:
            try:
                wb.SaveAs(alt_path)
                print(f"[WARN] 目标文件被占用，已改存到：{alt_path}")
                return alt_path
            except pywintypes.com_error:
                print(f"[FAIL] 保存失败：目标文件可能正在被 Excel 打开占用，请先关闭后重试：{out_path}")
                raise

    def refresh_latest_alias(saved_path, alias_path):
        if not CREATE_LATEST_ALIAS:
            return
        if os.path.abspath(saved_path) == os.path.abspath(alias_path):
            return
        try:
            if os.path.exists(alias_path):
                try:
                    os.remove(alias_path)
                except Exception:
                    pass
            shutil.copy2(saved_path, alias_path)
        except Exception:
            print(f"[WARN] 无法刷新 latest 别名文件（可能被占用）：{alias_path}")

    try:
        tmpl1 = resolve_board_template(
            DEPT1_DIR, "生产中心运营看板", STANDARD_TEMPLATE_DEPT1, exclude="制造二部",
            required_sheets=["ZPPR013成品、半成品"],
            required_daily_kinds=["产量", "拼混", "发货"],
        )
        out1 = os.path.join(dept1_auto_dir, f"生产中心运营看板{export_yymmdd}_auto.xlsx")
        out1_latest = os.path.join(DEPT1_DIR, "生产中心运营看板_auto.xlsx")
        print(f"  模板: {os.path.basename(tmpl1)}")

        allowed_mats_dept1 = set()
        _tw1 = load_workbook(tmpl1, read_only=True)
        _tmpl1_names = list(_tw1.sheetnames or [])
        _tw1.close()
        _yield1 = resolve_daily_sheet_name(_tmpl1_names, "产量")
        _pin1 = resolve_daily_sheet_name(_tmpl1_names, "拼混")
        _ship1 = resolve_daily_sheet_name(_tmpl1_names, "发货")
        allowed_stages_dept1_raw = collect_sheet_values(tmpl1, _yield1, 2) if _yield1 else set()
        allowed_stages_dept1 = {_normalize_stage_value(x) for x in allowed_stages_dept1_raw if _normalize_stage_value(x)}
        if allowed_stages_dept1:
            print(f"  工段白名单(一部): {len(allowed_stages_dept1)} 个")
        cutoff1 = get_oa_cutoff_date(tmpl1)
        if cutoff1:
            print(f"  截止日期(一部): {cutoff1.isoformat()}")
            if not APPLY_OA_CUTOFF_FILTER:
                print("  [INFO] 已检测到 OA 截止日期，但不会用于过滤 SAP 明细（可设置 APPLY_OA_CUTOFF_FILTER=1 启用过滤）")

        chan_rows = [
            r
            for r in sap["chanliang"][1:]
            if r
            and str(r[0]).strip() not in EXCLUDE_CHANLIANG_LGORT
            and str(r[2]).strip() not in EXCLUDE_CHANLIANG_GONGDUAN
            and (not allowed_stages_dept1 or _normalize_stage_value(r[2]) in allowed_stages_dept1)
            and (not allowed_mats_dept1 or str(r[3]).strip() in allowed_mats_dept1)
        ]
        pin_rows = [
            r
            for r in sap["pinhun"][1:]
            if r and str(r[6]).strip() not in EXCLUDE_PINHUN_WORKSHOP_DESC
        ]
        xiao_rows = [r for r in sap["xiaoshou"][1:] if r]
        kucun_rows = [r for r in sap["kucun"][1:] if r]
        # 注意：ZPPR 写入改为按列头名映射（见 write_kucun_by_headers），此处仅保留原始行供日志
        print(f"  KUCUN 原始数据行: {len(kucun_rows)}（含全布局多列时按表头映射）")
        z300_rows = [map_zhongjt_row(r) for r in sap["zhongjt"][1:] if r]

        if cutoff1 and APPLY_OA_CUTOFF_FILTER:
            before = len(chan_rows)
            chan_rows = [
                r
                for r in chan_rows
                if (d := _parse_any_date_to_date(r[1] if len(r) > 1 else None)) is not None and d <= cutoff1
            ]
            print(f"  产量明细按截止日期过滤: {before} → {len(chan_rows)}")
            before = len(pin_rows)
            pin_rows = [
                r
                for r in pin_rows
                if (d := _parse_any_date_to_date(r[7] if len(r) > 7 else None)) is not None and d <= cutoff1
            ]
            print(f"  拼混明细按截止日期过滤: {before} → {len(pin_rows)}")
            before = len(xiao_rows)
            xiao_rows = [
                r
                for r in xiao_rows
                if (d := _parse_any_date_to_date(r[1] if len(r) > 1 else None)) is not None and d <= cutoff1
            ]
            print(f"  发货明细按截止日期过滤: {before} → {len(xiao_rows)}")

        normalize_excel_dates(chan_rows, [1])
        normalize_excel_dates(pin_rows, [7, 8])
        normalize_excel_dates(xiao_rows, [1])

        wb1 = excel.Workbooks.Open(tmpl1, UpdateLinks=0, ReadOnly=False)
        excel.Calculation = xlCalculationManual

        if not _yield1 or not _pin1 or not _ship1:
            raise RuntimeError(f"一部模板缺日更页签: 产量={_yield1} 拼混={_pin1} 发货={_ship1}")
        ws = wb1.Worksheets(_yield1)
        last = clear_and_write(ws, 2, 1, chan_rows, 11)
        autofill_formulas(ws, 2, 12, 19, last)

        ws = wb1.Worksheets(_pin1)
        last = clear_and_write(ws, 2, 1, pin_rows, 26)
        autofill_formulas(ws, 2, 27, 28, last)

        ws = wb1.Worksheets(_ship1)
        last = clear_and_write(ws, 2, 1, xiao_rows, 9)
        autofill_formulas(ws, 2, 10, 14, last)

        ws = wb1.Worksheets("ZPPR013成品、半成品")
        write_kucun_by_headers(ws, sap["kucun"], append_extras=True, label="ZPPR013成品、半成品")

        excel.Calculation = xlCalculationAutomatic
        wb1.RefreshAll()
        excel.CalculateFullRebuild()
        manual1 = find_latest_manual_board(DEPT1_DIR, "生产中心运营看板", exclude="制造二部")
        overlay1 = None
        if manual1:
            same = os.path.normcase(os.path.abspath(manual1)) == os.path.normcase(os.path.abspath(tmpl1))
            print(f"  手工月度计划: {os.path.basename(manual1)}" + ("（与模板为同一文件，跳过二次打开）" if same else ""))
            if not same:
                overlay1 = manual1
        align_auto_plan_and_progress(wb1, export_mmdd, manual_path=overlay1)
        ensure_sap_inbound_column(wb1, export_mmdd)
        rewrite_progress_oa_month(wb1, export_mmdd)
        ensure_month_plan_cutoff(wb1, export_mmdd)
        excel.CalculateFullRebuild()
        saved1 = save_as_with_fallback(wb1, out1)
        wb1.Close(SaveChanges=False)
        print(f"  → 已保存: {os.path.relpath(saved1, ROOT)}")
        refresh_latest_alias(saved1, out1_latest)

        print()
        print("[3/4] 生成制造二部 auto 看板...")
        tmpl2 = resolve_board_template(
            DEPT2_DIR, "生产中心运营看板-制造二部", STANDARD_TEMPLATE_DEPT2,
            required_daily_kinds=["产量"],
        )
        out2 = os.path.join(dept2_auto_dir, f"生产中心运营看板-制造二部{export_yymmdd}_auto.xlsx")
        out2_latest = os.path.join(DEPT2_DIR, "生产中心运营看板-制造二部_auto.xlsx")
        print(f"  模板: {os.path.basename(tmpl2)}")

        allowed_mats_dept2 = set()
        _tw2 = load_workbook(tmpl2, read_only=True)
        _tmpl2_names = list(_tw2.sheetnames or [])
        _tw2.close()
        _yield2 = resolve_daily_sheet_name(_tmpl2_names, "产量")
        allowed_stages_dept2_raw = collect_sheet_values(tmpl2, _yield2, 2) if _yield2 else set()
        allowed_stages_dept2 = {_normalize_stage_value(x) for x in allowed_stages_dept2_raw if _normalize_stage_value(x)}
        if allowed_stages_dept2:
            print(f"  工段白名单(二部): {len(allowed_stages_dept2)} 个")
        cutoff2 = get_oa_cutoff_date(tmpl2)
        if cutoff2:
            print(f"  截止日期(二部): {cutoff2.isoformat()}")
            if not APPLY_OA_CUTOFF_FILTER:
                print("  [INFO] 已检测到 OA 截止日期，但不会用于过滤 SAP 明细（可设置 APPLY_OA_CUTOFF_FILTER=1 启用过滤）")

        chan_rows_dept2 = [
            r
            for r in sap["chanliang"][1:]
            if r
            and str(r[0]).strip() not in EXCLUDE_CHANLIANG_LGORT
            and str(r[2]).strip() not in EXCLUDE_CHANLIANG_GONGDUAN
            and (
                (_normalize_stage_value(r[2]) in allowed_stages_dept2)
                if allowed_stages_dept2
                else (not allowed_stages_dept1 or _normalize_stage_value(r[2]) not in allowed_stages_dept1)
            )
            and (not allowed_mats_dept2 or str(r[3]).strip() in allowed_mats_dept2)
        ]
        if cutoff2 and APPLY_OA_CUTOFF_FILTER:
            before = len(chan_rows_dept2)
            chan_rows_dept2 = [
                r
                for r in chan_rows_dept2
                if (d := _parse_any_date_to_date(r[1] if len(r) > 1 else None)) is not None and d <= cutoff2
            ]
            print(f"  二部产量明细按截止日期过滤: {before} → {len(chan_rows_dept2)}")
        normalize_excel_dates(chan_rows_dept2, [1])

        wb2 = excel.Workbooks.Open(tmpl2, UpdateLinks=0, ReadOnly=False)
        excel.Calculation = xlCalculationManual

        if not _yield2:
            raise RuntimeError("二部模板缺少产量日更页签")
        ws = wb2.Worksheets(_yield2)
        last = clear_and_write(ws, 2, 1, chan_rows_dept2, 11)
        autofill_formulas(ws, 2, 12, 19, last)

        excel.Calculation = xlCalculationAutomatic
        wb2.RefreshAll()
        excel.CalculateFullRebuild()
        manual2 = find_latest_manual_board(DEPT2_DIR, "生产中心运营看板-制造二部")
        overlay2 = None
        if manual2:
            same = os.path.normcase(os.path.abspath(manual2)) == os.path.normcase(os.path.abspath(tmpl2))
            print(f"  手工月度计划: {os.path.basename(manual2)}" + ("（与模板为同一文件，跳过二次打开）" if same else ""))
            if not same:
                overlay2 = manual2
        align_auto_plan_and_progress(wb2, export_mmdd, manual_path=overlay2)
        ensure_sap_inbound_column(wb2, export_mmdd)
        rewrite_progress_oa_month(wb2, export_mmdd)
        ensure_month_plan_cutoff(wb2, export_mmdd)
        excel.CalculateFullRebuild()
        saved2 = save_as_with_fallback(wb2, out2)
        wb2.Close(SaveChanges=False)
        print(f"  → 已保存: {os.path.relpath(saved2, ROOT)}")
        refresh_latest_alias(saved2, out2_latest)

        print()
        print("[4/4] 生成库存报表 auto...")
        tmpl_inv = resolve_standard_template(DEPT1_DIR, STANDARD_TEMPLATE_INV, "26年库存报表")
        base_inv = os.path.splitext(os.path.basename(tmpl_inv))[0]
        out_inv = os.path.join(dept1_auto_dir, f"26年库存报表（{export_mmdd}）_auto.xlsx")
        out_inv_latest = os.path.join(DEPT1_DIR, "26年库存报表_auto.xlsx")
        print(f"  模板: {os.path.basename(tmpl_inv)}")
        wb_inv = excel.Workbooks.Open(tmpl_inv, UpdateLinks=0, ReadOnly=False)
        excel.Calculation = xlCalculationManual

        def find_sheet(keyword):
            for s in wb_inv.Worksheets:
                if keyword in str(s.Name):
                    return s
            return None

        ws2 = find_sheet("ZPPR013")
        if ws2 is not None:
            write_kucun_by_headers(ws2, sap["kucun"], append_extras=True, label=str(ws2.Name))
        ws3 = find_sheet("ZMMR001 Z300")
        if ws3 is not None:
            clear_and_write(ws3, 2, 1, z300_rows, 20)
        ws4 = find_sheet("ZMMR001 Z400")
        if ws4 is not None:
            clear_and_write(ws4, 2, 1, [], 20)
            print("  [INFO] ZMMR001 Z400/Z500 页签已清空，改由专项脚本维护")

        print("  [INFO] 写入染颜料关键中间体（AABI/BI / 中间体入库）...")
        aabi_file = find_latest_optional(EXPORT_DIR, "AABI_")  # 排除 AABI_Z* 变体
        if aabi_file:
            write_raw_sap_to_inv_sheet(wb_inv, "AABI", "(五)AABI库存", aabi_file)
        else:
            write_raw_sap_to_inv_sheet(
                wb_inv, "AABI Z100", "(五)AABI Z100库存", find_latest_optional(EXPORT_DIR, "AABI_Z100_")
            )
            write_raw_sap_to_inv_sheet(
                wb_inv, "AABI Z500", "(六)AABI Z500天正", find_latest_optional(EXPORT_DIR, "AABI_Z500_")
            )
        write_raw_sap_to_inv_sheet(
            wb_inv, "中间体入库", "(七)中间体入库", find_latest_optional(EXPORT_DIR, "CHANLIANG_INTER_")
        )

        excel.Calculation = xlCalculationAutomatic
        wb_inv.RefreshAll()
        excel.CalculateFullRebuild()
        saved_inv = save_as_with_fallback(wb_inv, out_inv)
        wb_inv.Close(SaveChanges=False)
        print(f"  → 已保存: {os.path.relpath(saved_inv, ROOT)}")
        refresh_latest_alias(saved_inv, out_inv_latest)

    finally:
        try:
            excel.DisplayAlerts = True
        except Exception:
            pass
        try:
            excel.Quit()
        except Exception:
            pass


def build_inventory_z400_only():
    print("═══════════════════════════════════════════")
    print("  库存报表 Z400/Z500 专项更新（仅深挖页签）")
    print("  只写「（四）ZMMR001」；不改（一）主表 /（二）ZPPR")
    print("═══════════════════════════════════════════")
    print()

    z400_rows = []
    z400_file = None
    try:
        z400_file = find_latest_valid_zhongjt(EXPORT_DIR, "ZHONGJT_Z400_")
        print(f"[1/3] 读取 Z400 导出: {os.path.basename(z400_file)}")
        sap_z400 = read_sap_xlsx(z400_file)
        z400_rows = [map_zhongjt_row(r) for r in sap_z400[1:] if r]
        print(f"  → {len(z400_rows)} 行（库位应含 8301/4101/4301）")
    except FileNotFoundError:
        print("[1/3] [WARN] 未找到有效 ZHONGJT_Z400_*（需重导 Z400；布局第 10 列应为「库位」）")

    z500_rows = []
    z500_file = None
    try:
        z500_file = find_latest_valid_zhongjt(EXPORT_DIR, "ZHONGJT_Z500_")
        print(f"[2/3] 读取 Z500 导出: {os.path.basename(z500_file)}")
        sap_z500 = read_sap_xlsx(z500_file)
        z500_rows = [map_zhongjt_row(r) for r in sap_z500[1:] if r]
        print(f"  → {len(z500_rows)} 行（库位应含 8301/4101/4301）")
    except FileNotFoundError:
        print("[2/3] [WARN] 未找到有效 ZHONGJT_Z500_*，页签仅写入 Z400")

    merged_rows = z400_rows + z500_rows
    print(f"  合并后共 {len(merged_rows)} 行（Z400 {len(z400_rows)} + Z500 {len(z500_rows)}）")

    export_mmdds = []
    if z400_file:
        export_mmdds.append(extract_mmdd_from_export(z400_file))
    if z500_file:
        export_mmdds.append(extract_mmdd_from_export(z500_file))
    export_mmdds = [m for m in export_mmdds if m]
    export_mmdd = max(export_mmdds) if export_mmdds else datetime.now().strftime("%m%d")
    dept1_auto_dir = os.path.join(DEPT1_DIR, "auto")
    os.makedirs(dept1_auto_dir, exist_ok=True)

    print()
    print("[3/3] 仅更新 ZMMR001 Z400/Z500 页签（主表结构不动）...")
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
    try:
        excel.AskToUpdateLinks = False
    except Exception:
        pass

    xlCalculationManual = -4135
    xlCalculationAutomatic = -4105
    CREATE_LATEST_ALIAS = os.environ.get("CREATE_LATEST_ALIAS", "1") == "1"

    def save_as_with_fallback(wb, out_path):
        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        base, ext = os.path.splitext(out_path)
        alt_path = f"{base}_{ts}{ext}"
        try:
            if os.path.exists(out_path):
                try:
                    os.remove(out_path)
                except Exception:
                    pass
            wb.SaveAs(out_path)
            return out_path
        except pywintypes.com_error:
            try:
                wb.SaveAs(alt_path)
                print(f"[WARN] 目标文件被占用，已改存到：{alt_path}")
                return alt_path
            except pywintypes.com_error:
                print(f"[FAIL] 保存失败：目标文件可能正在被 Excel 打开占用，请先关闭后重试：{out_path}")
                raise

    def refresh_latest_alias(saved_path, alias_path):
        if not CREATE_LATEST_ALIAS:
            return
        if os.path.abspath(saved_path) == os.path.abspath(alias_path):
            return
        try:
            if os.path.exists(alias_path):
                try:
                    os.remove(alias_path)
                except Exception:
                    pass
            shutil.copy2(saved_path, alias_path)
        except Exception:
            print(f"[WARN] 无法刷新 latest 别名文件（可能被占用）：{alias_path}")

    try:
        tmpl_inv = resolve_inventory_z400_template()
        out_inv = os.path.join(dept1_auto_dir, f"26年库存报表（{export_mmdd}）_auto.xlsx")
        out_inv_latest = os.path.join(DEPT1_DIR, "26年库存报表_auto.xlsx")
        print(f"  模板: {os.path.basename(tmpl_inv)}")
        wb_inv = excel.Workbooks.Open(tmpl_inv, UpdateLinks=0, ReadOnly=False)
        excel.Calculation = xlCalculationManual

        def find_sheet(keyword):
            for s in wb_inv.Worksheets:
                if keyword in str(s.Name):
                    return s
            return None

        ws4 = find_sheet("ZMMR001 Z400")
        if ws4 is None:
            raise RuntimeError("未找到 ZMMR001 Z400 页签")
        clear_and_write(ws4, 2, 1, merged_rows, 20)

        excel.Calculation = xlCalculationAutomatic
        wb_inv.RefreshAll()
        excel.CalculateFullRebuild()
        saved_inv = save_as_with_fallback(wb_inv, out_inv)
        wb_inv.Close(SaveChanges=False)
        print(f"  → 已保存: {os.path.relpath(saved_inv, ROOT)}")
        refresh_latest_alias(saved_inv, out_inv_latest)
    finally:
        try:
            excel.DisplayAlerts = True
        except Exception:
            pass
        try:
            excel.Quit()
        except Exception:
            pass

def _openpyxl_norm_ws(v):
    if v is None:
        return ""
    if isinstance(v, bool):
        return str(v).strip()
    if isinstance(v, (int, float)):
        try:
            if float(v) == int(v):
                return str(int(v))
        except Exception:
            pass
        return str(v).strip()
    s = str(v).strip()
    if not s:
        return ""
    try:
        f = float(s)
        if f == int(f):
            return str(int(f))
    except Exception:
        pass
    return s


def _openpyxl_norm_code(v):
    return str(v).strip().upper() if v is not None else ""


def sync_progress_rows_openpyxl(file_path, export_mmdd=None):
    """用 openpyxl 补齐进度表缺失产品行（不依赖 Excel COM，适合文件被占用时的快速修复）。"""
    fp = os.path.abspath(file_path)
    if not export_mmdd:
        export_mmdd = extract_mmdd_from_name(os.path.basename(fp)) or datetime.now().strftime("%m%d")
    try:
        month_num = int(export_mmdd[:2])
    except Exception:
        month_num = datetime.now().month
    month_label = f"{month_num}月"

    wb = load_workbook(fp)
    plan_ws = None
    prog_ws = None
    for sn in wb.sheetnames:
        if plan_ws is None and "月度生产计划" in sn:
            plan_ws = wb[sn]
        if prog_ws is None and "生产进度" in sn:
            prog_ws = wb[sn]
    if plan_ws is None or prog_ws is None:
        wb.close()
        raise RuntimeError(f"缺少月度生产计划或生产进度表: {os.path.basename(fp)}")

    area_sheet = "分类"
    for sn in wb.sheetnames:
        if "分类" in sn:
            area_sheet = sn
            break
        if "配套" in sn:
            area_sheet = sn

    # 计划表头
    header_row = 1
    for r in range(1, 15):
        a = str(plan_ws.cell(r, 1).value or "")
        b = str(plan_ws.cell(r, 2).value or "")
        if "产品" in a and "工段" in b:
            header_row = r
            break

    plan_rows = []
    seen = set()
    for r in range(header_row + 1, (plan_ws.max_row or header_row) + 1):
        code_raw = plan_ws.cell(r, 1).value
        wid_raw = plan_ws.cell(r, 2).value
        code = _openpyxl_norm_code(code_raw)
        wid = _openpyxl_norm_ws(wid_raw)
        if not code or not wid or "合计" in code:
            continue
        key = (wid, code)
        if key in seen:
            continue
        seen.add(key)
        plan_rows.append(
            {
                "workshop": wid,
                "code": str(code_raw).strip() if code_raw is not None else code,
                "series": plan_ws.cell(r, 4).value,
            }
        )

    # 进度表头列
    header = [prog_ws.cell(2, c).value for c in range(1, 16)]
    def find_col(pred, default):
        for i, v in enumerate(header, 1):
            t = str(v or "")
            if pred(t):
                return i
        return default
    col_ws = 1
    col_code = 2
    col_series = 3
    col_area = 4
    col_plan = 5
    col_sap = find_col(lambda t: "SAP" in t and "入库" in t, None)
    col_actual = find_col(lambda t: "实际入库" in t, 7 if col_sap else 6)
    col_dev = find_col(lambda t: "偏差" in t, col_actual + 1)
    col_mp = find_col(lambda t: "月度计划" in t, col_dev + 1)
    col_rate = find_col(lambda t: ("完成率" in t or "月计划完成" in t), col_mp + 1)
    prog_name = prog_ws.title

    existing = set()
    last_row = 2
    for r in range(3, (prog_ws.max_row or 2) + 1):
        code = _openpyxl_norm_code(prog_ws.cell(r, col_code).value)
        wid = _openpyxl_norm_ws(prog_ws.cell(r, col_ws).value)
        if not code and not wid:
            continue
        last_row = r
        if wid and code:
            existing.add((wid, code))

    missing = [p for p in plan_rows if (p["workshop"], _openpyxl_norm_code(p["code"])) not in existing]
    if not missing:
        wb.close()
        print(f"  [进度表补行] {os.path.basename(fp)}: 已对齐，无需补行")
        return 0

    def col_letter(idx):
        return chr(ord("A") + int(idx) - 1)

    _yield_nm = _yield_sheet_name(list(wb.sheetnames or []))
    for p in missing:
        last_row += 1
        r = last_row
        wid = p["workshop"]
        code = p["code"]
        series = p["series"]
        prog_ws.cell(r, col_ws).value = int(wid) if str(wid).isdigit() else wid
        prog_ws.cell(r, col_code).value = code
        if series is not None and str(series).strip() != "":
            prog_ws.cell(r, col_series).value = series
        prog_ws.cell(r, col_area).value = f"=IFERROR(VLOOKUP(A{r},{area_sheet}!AT:AU,2,),\"\")"
        prog_ws.cell(r, col_plan).value = (
            f"=IFERROR(SUMIFS(月度生产计划!H:H,月度生产计划!A:A,B{r},月度生产计划!B:B,A{r}),0)"
        )
        if col_sap:
            prog_ws.cell(r, col_sap).value = _sumifs_yield_formula(_yield_nm, r, month_num)
        prog_ws.cell(r, col_actual).value = (
            f"=SUMIFS(OA入库!Q:Q,OA入库!J:J,{prog_name}!A{r},OA入库!K:K,{prog_name}!B{r},"
            f"OA入库!U:U,\"{month_label}\")/1000"
        )
        prog_ws.cell(r, col_dev).value = f"={col_letter(col_actual)}{r}-{col_letter(col_plan)}{r}"
        prog_ws.cell(r, col_mp).value = (
            f"=IFERROR(SUMIFS(月度生产计划!E:E,月度生产计划!A:A,B{r},月度生产计划!B:B,A{r}),0)"
        )
        prog_ws.cell(r, col_rate).value = (
            f"=IFERROR({col_letter(col_actual)}{r}/{col_letter(col_mp)}{r}*100%,\"-\")"
        )

    wb.save(fp)
    wb.close()
    print(
        f"  [进度表补行] {os.path.basename(fp)}: 补齐 {len(missing)} 行"
        f"（例: {missing[0]['code']}@{missing[0]['workshop']}）"
    )
    return len(missing)


def recalculate_workbooks_com(file_paths):
    """
    用 Excel COM 全量重算并保存，恢复公式缓存值。
    经 ASCII 临时目录中转，避免中文路径导致 Workbooks.Open 失败。
    """
    paths = []
    seen = set()
    for p in file_paths or []:
        if not p:
            continue
        fp = os.path.abspath(p)
        if not os.path.exists(fp) or fp in seen:
            continue
        seen.add(fp)
        paths.append(fp)
    if not paths:
        return 0

    tmpdir = os.path.join(os.environ.get("TEMP", r"C:\temp"), "scm_recalc")
    os.makedirs(tmpdir, exist_ok=True)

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
    try:
        excel.AskToUpdateLinks = False
    except Exception:
        pass

    xlCalculationAutomatic = -4105
    done = 0
    try:
        for fp in paths:
            print(f"[Excel重算] 打开: {os.path.relpath(fp, ROOT)}")
            tmp = os.path.join(tmpdir, f"recalc_{abs(hash(fp)) & 0xffffffff:08x}.xlsx")
            try:
                if os.path.exists(tmp):
                    os.remove(tmp)
            except Exception:
                pass
            shutil.copy2(fp, tmp)
            wb = excel.Workbooks.Open(tmp, UpdateLinks=0, ReadOnly=False)
            try:
                try:
                    excel.Calculation = xlCalculationAutomatic
                except Exception:
                    pass
                try:
                    wb.RefreshAll()
                except Exception:
                    pass
                try:
                    excel.CalculateFullRebuild()
                except Exception:
                    try:
                        excel.CalculateFull()
                    except Exception:
                        excel.Calculate()
                wb.Save()
                done += 1
                print(f"  → 已重算并保存")
            finally:
                wb.Close(SaveChanges=False)
            shutil.copy2(tmp, fp)
    finally:
        try:
            excel.Quit()
        except Exception:
            pass
        pythoncom.CoUninitialize()
    print(f"[Excel重算] 完成 {done}/{len(paths)} 个文件")
    return done


def sync_progress_rows_files(file_paths, export_mmdd=None, recalculate=True):
    """
    用 Excel COM 补齐进度表相对月度计划缺失的产品行，并重算保存。
    注意：勿用 openpyxl 直接改运营看板——会破坏 Excel 可打开性/公式缓存。
    """
    paths = []
    seen = set()
    for p in file_paths:
        if not p:
            continue
        fp = os.path.abspath(p)
        if not os.path.exists(fp) or fp in seen:
            continue
        seen.add(fp)
        paths.append(fp)
    if not paths:
        raise FileNotFoundError("未找到可补行的看板文件")
    if not export_mmdd:
        export_mmdd = extract_mmdd_from_name(os.path.basename(paths[0])) or datetime.now().strftime("%m%d")

    # 先探测路径：中文路径下 COM Open 可能失败，复制到 ASCII 临时目录处理
    tmpdir = os.path.join(os.environ.get("TEMP", r"C:\temp"), "scm_progress_sync")
    os.makedirs(tmpdir, exist_ok=True)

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
    try:
        excel.AskToUpdateLinks = False
    except Exception:
        pass

    xlCalculationAutomatic = -4105
    total = 0
    try:
        for fp in paths:
            print(f"[进度表补行] 处理: {os.path.relpath(fp, ROOT)}")
            tmp = os.path.join(tmpdir, f"sync_{abs(hash(fp)) & 0xffffffff:08x}.xlsx")
            try:
                if os.path.exists(tmp):
                    os.remove(tmp)
            except Exception:
                pass
            shutil.copy2(fp, tmp)
            wb = excel.Workbooks.Open(tmp, UpdateLinks=0, ReadOnly=False)
            try:
                manual = infer_manual_board_for_auto_file(fp)
                if manual:
                    print(f"  手工月度计划: {os.path.basename(manual)}")
                added = align_auto_plan_and_progress(wb, export_mmdd, manual_path=manual)
                ensure_sap_inbound_column(wb, export_mmdd)
                ensure_month_plan_cutoff(wb, export_mmdd)
                try:
                    excel.Calculation = xlCalculationAutomatic
                except Exception:
                    pass
                if recalculate:
                    try:
                        excel.CalculateFullRebuild()
                    except Exception:
                        try:
                            excel.Calculate()
                        except Exception:
                            pass
                wb.Save()
                total += int(added or 0)
            finally:
                wb.Close(SaveChanges=False)
            shutil.copy2(tmp, fp)
            print(f"  → 已写回 {os.path.basename(fp)}（补齐 {int(added or 0)} 行）")
    finally:
        try:
            excel.Quit()
        except Exception:
            pass
        pythoncom.CoUninitialize()
    print(f"[进度表补行] 完成，共补齐 {total} 行")
    return total


if __name__ == "__main__":
    try:
        mode = sys.argv[1] if len(sys.argv) > 1 else ""
        if mode == "inventory-z400-only":
            build_inventory_z400_only()
        elif mode == "sync-progress-rows":
            mmdd = sys.argv[2] if len(sys.argv) > 2 and re.fullmatch(r"\d{4}", sys.argv[2] or "") else None
            arg_files = [a for a in sys.argv[2:] if not re.fullmatch(r"\d{4}", a or "")]
            if not arg_files:
                arg_files = [
                    os.path.join(DEPT1_DIR, "生产中心运营看板_auto.xlsx"),
                    find_latest(os.path.join(DEPT1_DIR, "auto"), "生产中心运营看板"),
                    STANDARD_TEMPLATE_DEPT1,
                ]
            sync_progress_rows_files(arg_files, export_mmdd=mmdd)
        elif mode == "recalc-excel":
            arg_files = sys.argv[2:]
            if not arg_files:
                arg_files = [
                    os.path.join(DEPT1_DIR, "生产中心运营看板_auto.xlsx"),
                    find_latest(os.path.join(DEPT1_DIR, "auto"), "生产中心运营看板"),
                ]
            recalculate_workbooks_com(arg_files)
        else:
            build()
    except Exception as e:
        print(f"[FAIL] {e}")
        sys.exit(1)
