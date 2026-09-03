#!/usr/bin/env python3
"""生成供应链周会纪要 Word 模板 — 精简版"""

from docx import Document
from docx.shared import Inches, Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn, nsdecls
from docx.oxml import parse_xml

FONT = '微软雅黑'
BLUE = '1A5276'
LIGHT_BLUE = 'D6E4F0'
LIGHT_GRAY = 'F2F3F5'
ORANGE_BG = 'FFF3E0'
RED_BG = 'FDEDEC'
YELLOW_BG = 'FEF9E7'

def shade(cell, color):
    cell._tc.get_or_add_tcPr().append(
        parse_xml(f'<w:shd {nsdecls("w")} w:fill="{color}"/>'))

def run_cell(cell, text, bold=False, size=9, color=None, align=None):
    cell.text = ''
    p = cell.paragraphs[0]
    if align:
        p.alignment = align
    # 减小段落间距
    p.space_before = Pt(1)
    p.space_after = Pt(1)
    r = p.add_run(str(text))
    r.bold = bold
    r.font.size = Pt(size)
    r.font.name = FONT
    r._element.rPr.rFonts.set(qn('w:eastAsia'), FONT)
    if color:
        r.font.color.rgb = color

def make_table(doc, headers, rows, col_widths, header_color=LIGHT_BLUE):
    """创建紧凑表格"""
    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.style = 'Table Grid'
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = True
    # Header
    for i, h in enumerate(headers):
        cell = table.rows[0].cells[i]
        run_cell(cell, h, bold=True, size=8, align=WD_ALIGN_PARAGRAPH.CENTER)
        shade(cell, header_color)
    # Data
    for r, row_data in enumerate(rows):
        for c, val in enumerate(row_data):
            cell = table.rows[r + 1].cells[c]
            run_cell(cell, val, size=8)
    # Widths
    if col_widths:
        for row in table.rows:
            for i, w in enumerate(col_widths):
                if i < len(row.cells):
                    row.cells[i].width = Cm(w)
    # 表格后小间距
    sp = doc.add_paragraph()
    sp.space_before = Pt(2)
    sp.space_after = Pt(2)
    return table

def section_title(doc, text):
    """蓝色模块标题"""
    p = doc.add_paragraph()
    p.space_before = Pt(12)
    p.space_after = Pt(4)
    r = p.add_run(text)
    r.bold = True; r.font.size = Pt(12); r.font.color.rgb = RGBColor(255,255,255)
    r.font.name = FONT; r._element.rPr.rFonts.set(qn('w:eastAsia'), FONT)
    p._element.get_or_add_pPr().append(
        parse_xml(f'<w:shd {nsdecls("w")} w:fill="{BLUE}"/>'))

def info_row(doc, text):
    p = doc.add_paragraph()
    p.space_before = Pt(1); p.space_after = Pt(1)
    r = p.add_run(text)
    r.font.size = Pt(9); r.font.name = FONT
    r._element.rPr.rFonts.set(qn('w:eastAsia'), FONT)

# ========================================================
doc = Document()
sec = doc.sections[0]
sec.page_width = Cm(21); sec.page_height = Cm(29.7)
sec.left_margin = Cm(1.8); sec.right_margin = Cm(1.8)
sec.top_margin = Cm(1.2); sec.bottom_margin = Cm(1.2)

style = doc.styles['Normal']
style.font.name = FONT; style.font.size = Pt(9)
style.element.rPr.rFonts.set(qn('w:eastAsia'), FONT)

# ====== 标题 ======
p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.space_after = Pt(2)
r = p.add_run('供应链周会纪要'); r.bold = True; r.font.size = Pt(18)
r.font.color.rgb = RGBColor(26,82,118); r.font.name = FONT
r._element.rPr.rFonts.set(qn('w:eastAsia'), FONT)

p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.space_after = Pt(8)
r = p.add_run('2026年____月____日   第____周   14:00-15:00')
r.font.size = Pt(10); r.font.color.rgb = RGBColor(120,120,120)
r.font.name = FONT; r._element.rPr.rFonts.set(qn('w:eastAsia'), FONT)

# ====== 会议信息 ======
info_row(doc, '主持：____________    记录：____________    地点：____________')
info_row(doc, '参会：销售部____________  制造一部____________  制造二部____________  采购部____________  物流部____________')
info_row(doc, '缺席：____________')

# ================================================================
# 模块一：各部门汇报（一张总表）
# ================================================================
section_title(doc, '一、各部门汇报')

dept_rows = [
    ['销售端', '', '', ''],
    ['制造一部', '', '', ''],
    ['制造二部', '', '', ''],
    ['采购端', '', '', ''],
    ['物流部', '', '', ''],
]
make_table(doc,
    ['部门', '重点信息（本周进展 / 异常 / 需求）', '关键数据', '⚠️ 预警'],
    dept_rows,
    col_widths=[2.0, 6.5, 4.0, 4.5],
    header_color=LIGHT_BLUE
)

# ================================================================
# 模块二：预警汇总
# ================================================================
section_title(doc, '二、⚠️ 预警汇总')

warn_rows = [
    ['', '', '🔴 高', '', '', ''],
    ['', '', '🟡 中', '', '', ''],
    ['', '', '🟡 中', '', '', ''],
    ['', '', '🟢 低', '', '', ''],
]
make_table(doc,
    ['来源部门', '预警内容', '风险等级', '影响范围', '责任人', '预计关闭'],
    warn_rows,
    col_widths=[2.0, 5.5, 1.8, 3.0, 2.0, 2.5],
    header_color='F5B7B1'  # 浅红
)

# ================================================================
# 模块三：待办与协同
# ================================================================
section_title(doc, '三、待办事项 & 跨部门协同')

todo_rows = [
    ['', '', '', '', '', '📌'],
    ['', '', '', '', '', '📌'],
    ['', '', '', '', '', '📌'],
    ['', '', '', '', '', '📌'],
    ['', '', '', '', '', '📌'],
    ['', '', '', '', '', '📌'],
]
make_table(doc,
    ['事项', '责任人', '部门', '截止日期', '备注', '状态'],
    todo_rows,
    col_widths=[5.5, 2.0, 2.5, 2.5, 2.5, 1.5],
    header_color=LIGHT_BLUE
)

# ================================================================
# 模块四：下次会议
# ================================================================
section_title(doc, '四、下次会议')
info_row(doc, '时间：2026/__/__（周三）14:00-15:00    重点关注：________________________________')

# ====== 页脚 ======
p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
p.space_before = Pt(16)
r = p.add_run('供应链周会纪要 · 2026年第____周')
r.font.size = Pt(8); r.font.color.rgb = RGBColor(160,160,160)
r.font.name = FONT; r._element.rPr.rFonts.set(qn('w:eastAsia'), FONT)

# ====== 保存 ======
output = '/Volumes/曹金裕/供应链生产预警系统/供应链知识库/_模板/供应链周会纪要模板.docx'
doc.save(output)
print(f'✅ 精简版模板已生成：{output}')
