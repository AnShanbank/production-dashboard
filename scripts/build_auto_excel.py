#!/usr/bin/env python3
"""
build_auto_excel.py
从 SAP 导出原始数据 → 自动填充生产运营看板和库存报表
使用 openpyxl 原地编辑，保留所有公式、图表、格式

用法: py scripts/build_auto_excel.py
"""

import os, sys, glob, shutil
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
EXPORT_DIR = os.path.join(ROOT, '1.数据源', 'SAP导出')
DEPT1_DIR = os.path.join(ROOT, '1.数据源', '制造一部')
DEPT2_DIR = os.path.join(ROOT, '1.数据源', '制造二部')

EXCLUDE_CHANLIANG_LGORT = {'1201', '2201', '4101', '6127', '6130', '6131', '8302'}
EXCLUDE_PINHUN_WORKSHOP_DESC = {'001工段', '902工段', '903工段'}

# ── 工具函数 ──────────────────────────────────────────

def find_latest(dir_path, prefix, exclude=None):
    files = []
    for f in os.listdir(dir_path):
        if not f.startswith(prefix) or not f.lower().endswith('.xlsx'):
            continue
        if exclude is not None and exclude in f:
            continue
        rest = f[len(prefix):]
        if rest and rest[0].isascii() and rest[0].isalpha():
            continue
        files.append(f)
    if not files:
        raise FileNotFoundError(f'No file: {prefix}*.xlsx in {dir_path}')
    files.sort()
    return os.path.join(dir_path, files[-1])

def read_sap_xlsx(filepath):
    """读取 SAP 导出的 XLSX，返回行列表（含表头）"""
    wb = load_workbook(filepath, read_only=True, data_only=True)
    ws = wb.active
    rows = [[cell.value for cell in row] for row in ws.iter_rows()]
    wb.close()
    return rows

def resolve_daily_sheet_name(sheetnames, kind):
    """日更页签：优先当年精确名，否则模糊匹配。"""
    names = list(sheetnames or [])
    year = __import__('datetime').datetime.now().year
    exact = {
        '产量': f'{year}年产量（日更）',
        '发货': f'{year}年发货情况（日更）',
        '拼混': f'{year}年拼混单（日更）',
    }.get(kind)
    if exact and exact in names:
        return exact
    import re
    re_any = {
        '产量': re.compile(r'^\d{4}年产量（日更）$'),
        '发货': re.compile(r'^\d{4}年发货情况（日更）$'),
        '拼混': re.compile(r'^\d{4}年拼混单（日更）$'),
    }.get(kind)
    if re_any:
        for n in names:
            if re_any.match(str(n or '')):
                return n
    fuzzy = {
        '产量': lambda n: '产量' in n and '日更' in n,
        '发货': lambda n: '发货' in n and '日更' in n,
        '拼混': lambda n: '拼混' in n and '日更' in n,
    }.get(kind)
    if not fuzzy:
        return None
    for n in names:
        if fuzzy(str(n or '')):
            return n
    return None

def sheet_by_kind(wb, kind):
    name = resolve_daily_sheet_name(wb.sheetnames, kind)
    if not name:
        raise KeyError(f'模板缺少日更页签: {kind}')
    return wb[name], name

def to_num(v):
    """转换为数字或保持原值"""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return v
    try:
        return float(v)
    except (ValueError, TypeError):
        return v

# ── Sheet 填充函数 ────────────────────────────────────

def fill_chanliang(ws, raw_data):
    """产量（日更）← CHANLIANG"""
    # 删除旧数据行（保留表头第1行）
    if ws.max_row > 1:
        ws.delete_rows(2, ws.max_row - 1)

    for i in range(1, len(raw_data)):
        src = raw_data[i]
        if not src or all(v is None for v in src):
            continue
        lgort = str(src[0]).strip() if len(src) > 0 and src[0] is not None else ''
        if lgort in EXCLUDE_CHANLIANG_LGORT:
            continue
        r = i + 1  # Excel 行号

        # A-K: SAP 导出文件已是 11 列，与看板前 11 列一致，按原顺序写入
        # 0 库存地点, 1 过账日期, 2 工段, 3 旧物料号, 4 批号, 5 数量, 6 订单号, 7 工厂, 8 物料描述, 9 MRP 控制员姓名, 10 订单类型
        ws.cell(row=r, column=1, value=src[0])             # A: 库存地点
        ws.cell(row=r, column=2, value=to_num(src[1]))      # B: 凭证中的过账日期
        ws.cell(row=r, column=3, value=src[2])             # C: 工段
        ws.cell(row=r, column=4, value=src[3])             # D: 旧物料号
        ws.cell(row=r, column=5, value=src[4])             # E: 批号
        ws.cell(row=r, column=6, value=to_num(src[5]))      # F: 以录入项单位表示的数量
        ws.cell(row=r, column=7, value=src[6])             # G: 订单号
        ws.cell(row=r, column=8, value=src[7])             # H: 工厂
        ws.cell(row=r, column=9, value=src[8])             # I: 物料描述
        ws.cell(row=r, column=10, value=src[9])            # J: MRP控制员姓名
        ws.cell(row=r, column=11, value=src[10])           # K: 订单类型

        # L-S: 公式列
        ws.cell(row=r, column=12).value = f'=VLOOKUP(D{r},分类!E:F,2,FALSE)'   # L: 类别
        ws.cell(row=r, column=13).value = f'=VLOOKUP(D:D,分类!AM:AN,2,)'        # M: 产量
        ws.cell(row=r, column=14).value = f'=VLOOKUP(D{r},分类!R:S,2,FALSE)'   # N: 染颜料
        ws.cell(row=r, column=15).value = f'=MONTH(B:B)'                        # O: 月份
        ws.cell(row=r, column=16).value = f'=VLOOKUP(C{r},分类!AT:AU,2,FALSE)' # P: 区域
        ws.cell(row=r, column=17).value = f'=VLOOKUP(D{r},分类!AG:AH,2,FALSE)' # Q: 能源产量
        ws.cell(row=r, column=18).value = f'=YEAR(B:B)'                         # R: 年
        ws.cell(row=r, column=19).value = f'=MONTH(B:B)&"月"'                   # S: 月份文本

    print(f'  产量（日更） ← CHANLIANG ({len(raw_data)-1} 行)')


def fill_pinhun(ws, raw_data):
    """拼混单（日更）← PINHUN"""
    if ws.max_row > 1:
        ws.delete_rows(2, ws.max_row - 1)

    for i in range(1, len(raw_data)):
        src = raw_data[i]
        if not src or all(v is None for v in src):
            continue
        wd = str(src[6]).strip() if len(src) > 6 and src[6] is not None else ''
        if wd in EXCLUDE_PINHUN_WORKSHOP_DESC:
            continue
        r = i + 1

        # A-Z(26列): 直接复制
        for c in range(26):
            val = src[c]
            if c in (7, 8):  # 日期列
                val = to_num(val)
            ws.cell(row=r, column=c+1, value=val)

        # AA(27): 月份 = MONTH(H:H)
        ws.cell(row=r, column=27).value = '=MONTH(H:H)'
        # AB(28): 类别 = VLOOKUP(Q,分类!W:X,2,FALSE)
        # 模板里该公式可能带外部引用标记（例如 [2]分类!W:X），这里保持一致，避免映射口径变化
        ws.cell(row=r, column=28).value = f'=VLOOKUP(Q{r},[2]分类!W:X,2,FALSE)'

    print(f'  拼混单（日更） ← PINHUN ({len(raw_data)-1} 行)')


def fill_xiaoshou(ws, raw_data):
    """发货情况（日更）← XIAOSHOU"""
    if ws.max_row > 1:
        ws.delete_rows(2, ws.max_row - 1)

    for i in range(1, len(raw_data)):
        src = raw_data[i]
        if not src or all(v is None for v in src):
            continue
        r = i + 1

        # A-I(9列): 直接复制
        ws.cell(row=r, column=1, value=src[0])        # A: 交货单描述
        ws.cell(row=r, column=2, value=to_num(src[1])) # B: 实际发货过账日期
        ws.cell(row=r, column=3, value=src[2])         # C: 制单人名称
        ws.cell(row=r, column=4, value=src[3])         # D: 工厂
        ws.cell(row=r, column=5, value=src[4])         # E: 包装形式
        ws.cell(row=r, column=6, value=src[5])         # F: 旧物料编号
        ws.cell(row=r, column=7, value=to_num(src[6])) # G: 交货数量
        ws.cell(row=r, column=8, value=src[7])         # H: 批号
        ws.cell(row=r, column=9, value=src[8])         # I: 批次

        # J-N(10-14): 公式列
        ws.cell(row=r, column=10).value = f'=VLOOKUP(F{r},分类!W:X,2,FALSE)'   # J: 类别
        ws.cell(row=r, column=11).value = '=MONTH(B:B)'                         # K: 月份
        ws.cell(row=r, column=12).value = f'=VLOOKUP(F{r},分类!W:Y,3,FALSE)'   # L: 类别2
        ws.cell(row=r, column=13).value = '=VLOOKUP(B:B,分类!AW:AX,2,FALSE)'   # M: 周期
        ws.cell(row=r, column=14).value = '=VLOOKUP(F:F,分类!AQ:AR,2,)'        # N: 库存类别

    print(f'  发货情况（日更） ← XIAOSHOU ({len(raw_data)-1} 行)')


def fill_kucun(ws, raw_data, *, keep_template_headers=True, append_extras=True):
    """ZPPR013成品、半成品 ← KUCUN，按列头名映射（兼容全布局多列）。

    - 保留模板前 N 列表头顺序（运营看板公式/引用不乱）
    - SAP 多出来的列（如船样数量）按需追加到右侧
    """
    from sap_sheet_map import (
        ZPPR_DEEP_EXTRA_HEADERS,
        append_extra_headers,
        map_rows_by_headers,
        norm_header,
    )

    if ws.max_row > 1:
        ws.delete_rows(2, ws.max_row - 1)

    template_headers = []
    for c in range(1, ws.max_column + 1):
        h = norm_header(ws.cell(1, c).value)
        if h:
            template_headers.append(h)
        elif template_headers:
            break
    if not template_headers:
        # 模板无表头时，直接用 SAP 表头
        template_headers = [norm_header(h) for h in (raw_data[0] if raw_data else []) if norm_header(h)]

    target = list(template_headers)
    if append_extras and raw_data:
        target = append_extra_headers(template_headers, raw_data[0], prefer_extras=ZPPR_DEEP_EXTRA_HEADERS)

    mapped, missing, used = map_rows_by_headers(raw_data, target, to_num=to_num)

    # 写表头：模板列保持；追加列写上 SAP 名
    if not keep_template_headers or len(target) > len(template_headers):
        for c, h in enumerate(target, 1):
            if c <= len(template_headers) and keep_template_headers:
                continue
            ws.cell(1, c).value = h

    for i, row in enumerate(mapped):
        r = i + 2
        for c, val in enumerate(row, 1):
            ws.cell(row=r, column=c, value=val)

    print(
        f'  ZPPR013成品、半成品 ← KUCUN ({len(mapped)} 行, 目标列 {len(target)}, '
        f'命中 {len(used)}, 缺列 {len(missing)})'
    )
    if missing:
        print(f'    [WARN] SAP 缺列: {", ".join(missing[:8])}' + (' ...' if len(missing) > 8 else ''))
    extras = target[len(template_headers):]
    if extras:
        print(f'    [INFO] 追加深挖列: {", ".join(extras[:10])}' + (' ...' if len(extras) > 10 else ''))


def map_zhongjt_row(src):
    if not src:
        return None

    def get(idx):
        return src[idx] if idx < len(src) else None

    return [
        get(9),   # 库位
        get(31),  # 旧物料号
        get(16),  # 库存总计
        get(13),  # 可用数量
        get(17),  # 非限制库存
        get(18),  # 质检库存
        get(19),  # 冻结库存
        get(20),  # 在运库存
        get(22),  # 工厂间转储库存
        get(21),  # 工厂内转储库存
        get(23),  # PP占用
        get(24),  # SD第一次占用
        get(25),  # SD二次占用数量
        get(26),  # 船样占用
        get(37),  # 非限制库存合计
        get(11),  # 批号
        get(12),  # 批次
        get(8),   # 工厂
        get(45),  # 产品等级
        get(10),  # 库位描述
    ]


def fill_zhongjt(ws, raw_data):
    """ZMMR001 Sheet ← ZHONGJT/ZHONGJT_Z400 (纯数据)"""
    if ws.max_row > 1:
        ws.delete_rows(2, ws.max_row - 1)

    for i in range(1, len(raw_data)):
        src = raw_data[i]
        if not src or all(v is None for v in src):
            continue
        r = i + 1
        mapped = map_zhongjt_row(src)
        for c in range(20):
            ws.cell(row=r, column=c+1, value=to_num(mapped[c]))

    print(f'  {ws.title} ← 数据 ({len(raw_data)-1} 行)')


# ── 主流程 ──────────────────────────────────────────

def main():
    print('═' * 50)
    print('  自动版 Excel 生成 — 生产运营看板 & 库存报表')
    print('═' * 50)
    print()

    # ── Step 1: 读取 SAP 导出数据 ──
    print('[1/5] 读取 SAP 导出数据...')
    sap = {}
    files_map = {
        'chanliang': find_latest(EXPORT_DIR, 'CHANLIANG_'),
        'pinhun': find_latest(EXPORT_DIR, 'PINHUN_'),
        'xiaoshou': find_latest(EXPORT_DIR, 'XIAOSHOU_'),
        'kucun': find_latest(EXPORT_DIR, 'KUCUN_'),
        'zhongjt': find_latest(EXPORT_DIR, 'ZHONGJT_', 'Z400'),
        'zhongjt_z400': find_latest(EXPORT_DIR, 'ZHONGJT_Z400_'),
    }
    for key, fp in files_map.items():
        print(f'  读取 {os.path.basename(fp)}...')
        sap[key] = read_sap_xlsx(fp)
        print(f'    → {len(sap[key])} 行')

    # ── Step 2: 制造一部 auto 看板 ──
    print('\n[2/5] 生成制造一部 auto 看板...')
    tmpl1 = find_latest(DEPT1_DIR, '生产中心运营看板2606', '_auto')
    print(f'  模板: {os.path.basename(tmpl1)}')
    wb1 = load_workbook(tmpl1)

    ws, nm = sheet_by_kind(wb1, '产量')
    fill_chanliang(ws, sap['chanliang'])
    print(f'  页签: {nm}')
    ws, nm = sheet_by_kind(wb1, '拼混')
    fill_pinhun(ws, sap['pinhun'])
    print(f'  页签: {nm}')
    ws, nm = sheet_by_kind(wb1, '发货')
    fill_xiaoshou(ws, sap['xiaoshou'])
    print(f'  页签: {nm}')
    fill_kucun(wb1['ZPPR013成品、半成品'], sap['kucun'])

    out1 = os.path.join(DEPT1_DIR, '生产中心运营看板_auto.xlsx')
    wb1.save(out1)
    wb1.close()
    print(f'  → 已保存: {os.path.relpath(out1, ROOT)}')

    # ── Step 3: 制造二部 auto 看板 ──
    print('\n[3/5] 生成制造二部 auto 看板...')
    tmpl2 = find_latest(DEPT2_DIR, '生产中心运营看板-制造二部', '_auto')
    print(f'  模板: {os.path.basename(tmpl2)}')
    wb2 = load_workbook(tmpl2)

    ws, nm = sheet_by_kind(wb2, '产量')
    fill_chanliang(ws, sap['chanliang'])
    print(f'  页签: {nm}')

    out2 = os.path.join(DEPT2_DIR, '生产中心运营看板-制造二部_auto.xlsx')
    wb2.save(out2)
    wb2.close()
    print(f'  → 已保存: {os.path.relpath(out2, ROOT)}')

    # ── Step 4: 库存报表 auto ──
    print('\n[4/5] 生成库存报表 auto...')
    tmpl_inv = find_latest(DEPT1_DIR, '26年库存报表', '_auto')
    print(f'  模板: {os.path.basename(tmpl_inv)}')
    wb_inv = load_workbook(tmpl_inv)

    # 查找 Sheet
    def find_sheet(wb, keyword):
        for name in wb.sheetnames:
            if keyword in name:
                return wb[name]
        return None

    ws2 = find_sheet(wb_inv, 'ZPPR013')
    ws3 = find_sheet(wb_inv, 'ZMMR001 Z300')
    ws4 = find_sheet(wb_inv, 'ZMMR001 Z400')

    if ws2:
        fill_kucun(ws2, sap['kucun'])
    else:
        print('  [WARN] 未找到 ZPPR013 Sheet')

    if ws3:
        fill_zhongjt(ws3, sap['zhongjt'])
    else:
        print('  [WARN] 未找到 ZMMR001 Z300 Sheet')

    if ws4:
        fill_zhongjt(ws4, sap['zhongjt_z400'])
    else:
        print('  [WARN] 未找到 ZMMR001 Z400 Sheet')

    out_inv = os.path.join(DEPT1_DIR, '26年库存报表_auto.xlsx')
    wb_inv.save(out_inv)
    wb_inv.close()
    print(f'  → 已保存: {os.path.relpath(out_inv, ROOT)}')

    # ── Step 5: 汇总 ──
    print('\n[5/5] 完成!')
    print('─' * 50)
    print(f'  制造一部看板: {os.path.relpath(out1, ROOT)}')
    print(f'  制造二部看板: {os.path.relpath(out2, ROOT)}')
    print(f'  库存报表:     {os.path.relpath(out_inv, ROOT)}')
    print('─' * 50)


if __name__ == '__main__':
    main()
