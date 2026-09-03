#!/usr/bin/env python3
"""将排产计划会 Markdown 纪要导出为 Word。"""

import re
import sys
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt, RGBColor

FONT = "微软雅黑"
BLUE = "1A5276"
LIGHT_BLUE = "D6E4F0"


def shade(cell, color):
    cell._tc.get_or_add_tcPr().append(
        parse_xml(f'<w:shd {nsdecls("w")} w:fill="{color}"/>')
    )


def add_run(paragraph, text, bold=False, size=10, color=None):
    run = paragraph.add_run(text)
    run.bold = bold
    run.font.size = Pt(size)
    run.font.name = FONT
    run._element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    if color:
        run.font.color.rgb = color
    return run


def section_title(doc, text):
    p = doc.add_paragraph()
    p.space_before = Pt(10)
    p.space_after = Pt(4)
    add_run(p, text, bold=True, size=12, color=RGBColor(255, 255, 255))
    p._element.get_or_add_pPr().append(
        parse_xml(f'<w:shd {nsdecls("w")} w:fill="{BLUE}"/>')
    )


def body_text(doc, text, bold=False, size=10, space_after=2):
    p = doc.add_paragraph()
    p.space_before = Pt(0)
    p.space_after = Pt(space_after)
    clean = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
    clean = clean.replace("⚠️", "[!]").replace("✅", "[OK]").replace("🔄", "[~]")
    clean = clean.replace("⏸", "[待]").replace("❌", "[X]").replace("📌", "[ ]")
    add_run(p, clean, bold=bold, size=size)
    return p


def bullet(doc, text, level=0):
    p = doc.add_paragraph(style="List Bullet")
    p.paragraph_format.left_indent = Cm(0.5 + level * 0.4)
    p.space_after = Pt(1)
    clean = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
    add_run(p, clean, size=9)


def make_table(doc, headers, rows, col_widths=None, header_color=LIGHT_BLUE):
    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(headers):
        cell = table.rows[0].cells[i]
        cell.text = ""
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        add_run(p, h, bold=True, size=8)
        shade(cell, header_color)
    for r, row_data in enumerate(rows):
        for c, val in enumerate(row_data):
            cell = table.rows[r + 1].cells[c]
            cell.text = ""
            p = cell.paragraphs[0]
            add_run(p, re.sub(r"\*\*(.+?)\*\*", r"\1", str(val)), size=8)
    if col_widths:
        for row in table.rows:
            for i, w in enumerate(col_widths):
                if i < len(row.cells):
                    row.cells[i].width = Cm(w)
    sp = doc.add_paragraph()
    sp.space_after = Pt(4)


def build_docx(output_path: Path):
    doc = Document()
    sec = doc.sections[0]
    sec.page_width = Cm(21)
    sec.page_height = Cm(29.7)
    sec.left_margin = Cm(2.0)
    sec.right_margin = Cm(2.0)
    sec.top_margin = Cm(1.5)
    sec.bottom_margin = Cm(1.5)

    style = doc.styles["Normal"]
    style.font.name = FONT
    style.font.size = Pt(10)
    style.element.rPr.rFonts.set(qn("w:eastAsia"), FONT)

    # 标题
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    add_run(p, "排产计划会纪要", bold=True, size=18, color=RGBColor(26, 82, 118))
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    add_run(p, "2026-08-25　排产周期：2026年9月", size=10, color=RGBColor(120, 120, 120))

    section_title(doc, "会议信息")
    body_text(doc, "主持：____________    记录：____________    地点：____________", size=9)
    attendees = [
        "营销中心：乔治、田向荣、赵静、张镤允",
        "制造一部：张鑫国、宋光、于瑞强、赵洪宇",
        "制造二部：王新伟、朱永久",
        "采购部：许江",
        "运营部：宋云鹤、王林、阮芳、曹金裕",
        "质量管理部：田亮、李翠",
        "技术中心：李龙、贾宏伟、孟范雪",
    ]
    body_text(doc, "参会：", bold=True, size=9, space_after=0)
    for item in attendees:
        bullet(doc, item)
    body_text(doc, "缺席：—", size=9)
    body_text(doc, "决策状态：已共识待落地", size=9)

    section_title(doc, "一、排产要点（9月）")
    body_text(
        doc,
        "具体产量与工段以排产表为准；本节只保留决策、约束、风险、顺序等执行信息。明细表不在纪要重复列示。",
        size=9,
    )

    body_text(doc, "总体", bold=True, size=10)
    bullet(doc, "9月总体需求约 830t，各线基本满载。")
    bullet(doc, "颜料红166A、166T 外贸订单已到，优先排产。")
    bullet(doc, "大分子红 45t 目标受工艺/产能制约，两套方案待领导拍板。")

    body_text(doc, "工段与产能约束", bold=True, size=10)
    make_table(
        doc,
        ["工段/产线", "要点"],
        [
            ["36线", "9月不排。"],
            ["101线", "排颜料黄180/155/181等；SYA坚持先消化库存。"],
            [
                "403线",
                "[!] 10月或动全流程自动化，需事业部决策；先交12t 颜料黄180E 外贸（约8号）再转墨水；高温产能紧张，加产曾议至60t但未定。",
            ],
            [
                "701线（大分子红）",
                "[!] 工艺未突破前不具备45t产能；DMF循环效率、大塔能力、PCB未解决；与181、62、98 DMF冲突；扩量10%未验证，若扩须统一执行。",
            ],
        ],
        col_widths=[3.5, 13.5],
    )

    body_text(doc, "重点产品", bold=True, size=10)

    groups = [
        (
            "颜料黄180系列",
            [
                "[OK] 101线：总量无异议；SYA需求15t、库存12t，不新增排产，先消化库存；外贸船样建议裁减25t。",
                "[~] 403线：F3T库存约80t、船样积压近40t需改造；FB喷墨约两月排一次，FCB须同步。",
            ],
        ),
        (
            "大分子红排产方案1（[!] 待领导定方案）",
            [
                "166A 1.5t：老工艺、2批，先不扩量。",
                "166T 3.5t：5批，DMF处理完；发新利；A/T工艺变更李龙牵头定是否扩量。",
                "166S1 2t：3批；无单也可按排产结果定产。",
                "166C 5t。",
                "1660（待对照确认）28t：扩量工艺；需求合理性存疑。",
            ],
        ),
        (
            "大分子红排产方案2（[!] 待领导定方案）",
            [
                "方案一（45t目标）：1660 15t + 颜料红242BTS 30t；",
                "方案二：按销售需求排、优先交单。",
                "扩量工艺资料未备好，工艺未下车间可拒执行。",
            ],
        ),
        (
            "1390（具体排产数量需要领导定方案 [!]）",
            [
                "外贸压滤值不达标，不得随意改工艺（乔治）；超级粉仅为验证，非替代方案。",
                "二部：9月改造，车间10t可、20t不可；15t外贸单有压滤值要求。",
            ],
        ),
        (
            "颜料黄128（[!]）",
            [
                "反投处理中，继续投3–4批（含一批预处理原料）；8/26 须给能否交货结论。",
                "不可行 → 9月不排128，改排大分子黄8t；影响192后续；需评估优质630中间体采购。",
            ],
        ),
        (
            "颜料黄155F（[!]）",
            ["约8t F型退货（3月前货，不影响现排）；须与龙哥定方案，退货转155D。"],
        ),
        (
            "颜料黄192",
            [
                "十一之后排；客户月需由1t→2t，建议先6t、余量择机；dabi 原料供应未知；受128交货影响。"
            ],
        ),
        (
            "颜料黄151系列",
            ["151试产10–15批；1510N、151C连续化试产各占2釜，预计挤占151约40t产能。"],
        ),
        (
            "其他",
            [
                "颜料黄181 20t：整月连续；中间体乔治确认无问题；日本增量订单未明。",
                "颜料黄155D 5t：常规品质，清库存；高强单取消。",
                "颜料橙36A：10月可能减产。",
                "颜料橙67：810约11号出料。",
                "颜料黄139L 140t：钛阳8t/月，200kg大袋。",
                "颜料黄150A/F：试产4批/6批；150A库存足但建议保产能继续做老工艺A。",
                "颜料黄194/194A 25t：901线，研发不确定。",
            ],
        ),
    ]
    for title, items in groups:
        body_text(doc, title, bold=True, size=9, space_after=1)
        for item in items:
            bullet(doc, item)

    body_text(doc, "暂缓 / 取消", bold=True, size=10)
    make_table(
        doc,
        ["品名", "结论"],
        [
            ["PPY001XLAH 颜料黄180XLAH", "未报计划，9月不排；有需求走流程。"],
            ["PPY0130 颜料黄128", "[待] 等8/26反投结论；不可行改排大分子黄8t。"],
        ],
        col_widths=[5.5, 11.5],
    )

    section_title(doc, "四、托盘尺寸")
    make_table(
        doc,
        ["托盘", "更改前", "更改后", "备注"],
        [
            ["CP3", "1.1×1.1m", "1.14×1.14m", "内外贸无影响，差4cm；集装箱不冲突"],
            ["CP5", "1.1×1m等", "1.14×750mm", "方头纸箱等同步调整"],
        ],
        col_widths=[2.0, 3.0, 3.5, 8.5],
    )
    body_text(
        doc,
        "先耗旧库存再切换国际标准；CP3/CP5名称保留作国标代号，特殊需求单独定制；纸箱纸袋与采购沟通。",
        size=9,
    )

    section_title(doc, "五、特殊订单")
    body_text(doc, "原则：不增无谓工作量，但要把事说清楚（乔治、田向荣同意）。", size=9)
    body_text(
        doc,
        "双重识别：销售助理 SAP 勾选 → OA 触发运营二次识别（信息部确认可实现）。",
        size=9,
    )
    body_text(
        doc,
        "前置：对齐特殊品质定义与产品清单、建客户档案；标准与档案运营制定，完成后发群讨论。",
        size=9,
    )
    body_text(doc, "延续 / 未决", bold=True, size=10)
    make_table(
        doc,
        ["事项", "验收标准", "责任人", "截止", "状态"],
        [
            ["托盘改国标", "耗库存后切换；包材同步", "王林", "", "[待]"],
            ["特殊订单流程", "SAP端增加识别", "宋云鹤", "", "[待]"],
            ["大分子红45t", "方案一/二领导拍板", "待领导确定", "", "[待]"],
            ["制造二部139", "方案一/二领导拍板", "待领导确定", "", "[待]"],
        ],
        col_widths=[3.5, 5.5, 2.5, 2.0, 1.5],
    )

    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.space_before = Pt(14)
    add_run(
        p,
        "排产计划会纪要 · 2026-08-25 · 排产表另存，纪要只载执行要点",
        size=8,
        color=RGBColor(160, 160, 160),
    )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    doc.save(output_path)
    print(f"OK: {output_path}")


if __name__ == "__main__":
    out = (
        Path(sys.argv[1])
        if len(sys.argv) > 1
        else Path(__file__).resolve().parent.parent
        / "专题会议"
        / "排产计划"
        / "2026-08-25 排产计划会.docx"
    )
    build_docx(out)
