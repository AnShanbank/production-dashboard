# -*- coding: utf-8 -*-
"""按 Word 修改稿同步 Excel；以后只维护 Excel。"""

import os
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, Border, Side, PatternFill
from openpyxl.utils import get_column_letter

OUT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_XLSX = os.path.join(OUT_DIR, "供应链看板BI_部门访谈时间计划表_20260727.xlsx")

thin = Border(
    left=Side(style="thin", color="B0B0B0"),
    right=Side(style="thin", color="B0B0B0"),
    top=Side(style="thin", color="B0B0B0"),
    bottom=Side(style="thin", color="B0B0B0"),
)
header_fill = PatternFill("solid", fgColor="1A5276")
header_font = Font(name="微软雅黑", bold=True, color="FFFFFF", size=10)
p0_fill = PatternFill("solid", fgColor="FDEDEC")
p1_fill = PatternFill("solid", fgColor="FEF9E7")
p2_fill = PatternFill("solid", fgColor="EAF2F8")
done_fill = PatternFill("solid", fgColor="D5F5E3")
week1_fill = PatternFill("solid", fgColor="D5F5E3")
week2_fill = PatternFill("solid", fgColor="D6EAF8")
miss_fill = PatternFill("solid", fgColor="FCF3CF")
empty_fill = PatternFill("solid", fgColor="FADBD8")
title_font = Font(name="微软雅黑", bold=True, size=14, color="1A5276")
normal = Font(name="微软雅黑", size=10)
center = Alignment(horizontal="center", vertical="center", wrap_text=True)
left = Alignment(horizontal="left", vertical="center", wrap_text=True)


def style_header(ws, row, cols):
    for c in range(1, cols + 1):
        cell = ws.cell(row=row, column=c)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = center
        cell.border = thin


def style_cells(ws, row, cols, fill=None, align_map=None):
    for c in range(1, cols + 1):
        cell = ws.cell(row=row, column=c)
        cell.font = normal
        if align_map and c in align_map:
            cell.alignment = align_map[c]
        else:
            cell.alignment = center
        cell.border = thin
        if fill:
            cell.fill = fill


def set_widths(ws, widths):
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w


def build():
    wb = Workbook()

    # ========== Sheet1: 两周访谈时间表（以 Word 修改稿为准）==========
    ws = wb.active
    ws.title = "两周访谈时间表"
    ws["A1"] = "供应链看板/BI 部门意见征集 — 访谈时间计划表"
    ws["A1"].font = title_font
    ws.merge_cells("A1:H1")
    ws["A2"] = (
        "周期：2026-07-27 ～ 2026-08-08　|　目标：下周结束前完成供应链主要部门　|　"
        "用途：自研看板迭代 / 外包BI需求　|　以本表为准（Word已停用）"
    )
    ws["A2"].font = Font(name="微软雅黑", size=9, color="666666")
    ws.merge_cells("A2:H2")

    headers = ["周次", "日期", "星期", "时段", "访谈对象", "时长", "访谈目的", "状态/备注"]
    for i, h in enumerate(headers, 1):
        ws.cell(row=4, column=i, value=h)
    style_header(ws, 4, 8)

    # 同步自 Word 本周/下周表
    schedule = [
        # 本周（Word TABLE1）
        ("本周", "2026-07-27", "一", "—", "制造一部", "30 min", "", "对接人：张鑫国", "w1", False),
        ("本周", "2026-07-28", "二", "—", "制造二部", "30 min", "", "对接人：王新伟、朱永久", "w1", False),
        ("本周", "2026-07-28", "二", "15:00–15:30", "采购部", "30 min",
         "安全库存、缺口、到货预警", "对接人：许江", "w1", False),
        ("本周", "2026-07-29", "三", "线上", "内贸、外贸", "30 min", "",
         "内贸田向荣 / 外贸邰彤", "w1", False),
        ("本周", "2026-07-30", "四", "14:00–14:30", "技术部", "30 min", "",
         "技术中心已完成研发部访谈", "w1", False),
        ("本周", "2026-07-30", "四", "15:00–15:30", "设备部", "30 min",
         "BI内容呈现备品备件库存情况", "新增部门", "w1", False),
        ("本周", "2026-08-01", "五", "上午", "（待定）", "30 min", "",
         "对象待填", "w1", True),
        # 下周（Word TABLE2）
        ("下周", "2026-08-03", "一", "上午", "物流包装", "30 min",
         "发货通知汇总能体现/识别发货清单", "", "w2", False),
        ("下周", "2026-08-03", "一", "下午", "质量部", "30 min",
         "在检天数、放行、发货卡点", "此前已访但未问BI，本场补问", "w2", False),
        ("下周", "2026-08-04", "二", "上午", "（待定）", "30 min",
         "反打环节定义是否要改", "原物流回访槽，对象待填", "w2", True),
        ("下周", "2026-08-04", "二", "下午", "（待定）", "30 min",
         "异常/试产是否进看板", "原技术轻访槽，对象待填", "w2", True),
        ("下周", "2026-08-05", "三", "周会", "供应链周会通报", "30 min",
         "请各部门确认纪要", "", "w2", False),
        ("下周", "2026-08-06", "四", "上午", "（待定）", "30 min",
         "呆滞金额/货值", "原财务轻访槽，对象待填", "w2", True),
        ("下周", "2026-08-06", "四", "下午", "需求合并会（运营）", "30 min",
         "口径冲突拍板", "对象可再确认", "w2", False),
        ("下周", "2026-08-08", "五", "上午", "定稿", "30 min",
         "需求汇总+优先级输出", "", "w2", False),
    ]

    for i, row in enumerate(schedule):
        r = 5 + i
        fill = empty_fill if row[9] else (week1_fill if row[8] == "w1" else week2_fill)
        for c, val in enumerate(row[:8], 1):
            ws.cell(row=r, column=c, value=val)
        style_cells(
            ws, r, 8, fill,
            {5: left, 7: left, 8: left},
        )

    set_widths(ws, [8, 12, 6, 14, 16, 10, 36, 28])
    ws.row_dimensions[1].height = 24
    ws.row_dimensions[2].height = 22
    for r in range(4, 20):
        ws.row_dimensions[r].height = 30
    ws.freeze_panes = "A5"

    ws["A21"] = "红色底 = 对象仍为空（Word里留空），请尽快补填；绿色=本周，蓝色=下周。"
    ws["A21"].font = Font(name="微软雅黑", size=9, color="C0392B")
    ws.merge_cells("A21:H21")

    # ========== Sheet2: 部门优先级（同步 Word 对接人 + 补设备部）==========
    ws2 = wb.create_sheet("部门优先级")
    ws2["A1"] = "按供应链重要性排序的访谈优先级（对接人已按 Word 修改稿同步）"
    ws2["A1"].font = title_font
    ws2.merge_cells("A1:F1")
    for i, h in enumerate(
        ["优先级", "部门", "为什么先访", "看板/BI对应模块", "对接人", "访谈状态"], 1
    ):
        ws2.cell(row=3, column=i, value=h)
    style_header(ws2, 3, 6)

    prio = [
        ("P0", "运营物流", "全景效率/库存/发货/月计划；BI骨架",
         "全景/库存/计划/包装/呆滞", "王林", "计划中（下周物流包装）", p0_fill),
        ("P0", "销售内贸", "需求源头、OTD、客户交付",
         "订单/OTD/包装渠道", "田向荣", "本周7/29线上", p0_fill),
        ("P0", "销售外贸", "外贸交期与包装差异大",
         "订单/OTD/包装渠道", "邰彤", "本周7/29线上", p0_fill),
        ("P0", "制造一部", "产能与计划达成；数据量大",
         "生产监控/人效/计划", "张鑫国", "本周7/27", p0_fill),
        ("P0", "制造二部", "并行产线；是否分厂视图",
         "生产监控/人效/计划", "王新伟、朱永久", "本周7/28", p0_fill),
        ("P1", "采购部", "上游断料卡排产",
         "原料采购", "许江", "本周7/28 15:00", p1_fill),
        ("P1", "质量部", "在检→可售卡点",
         "在检释放", "田亮", "已完成访谈但未问BI → 下周8/3补问", p1_fill),
        ("P1", "设备部", "备品备件库存影响连续生产",
         "备品备件库存（新增）", "待定", "本周7/30 15:00（Word新增）", p1_fill),
        ("P2", "技术中心/技术部", "工艺对照，非主链路（轻访）",
         "差异分析相关", "（研发部已完成）", "本周7/30 14:00 技术部；研发部已完成", p2_fill),
        ("P2", "财务", "呆滞货值（轻访可选）",
         "呆滞金额", "待定", "下周8/6上午槽位待确认", p2_fill),
    ]
    for i, row in enumerate(prio):
        r = 4 + i
        for c, val in enumerate(row[:6], 1):
            ws2.cell(row=r, column=c, value=val)
        style_cells(ws2, r, 6, row[6], {2: left, 3: left, 4: left, 5: left, 6: left})

    set_widths(ws2, [8, 16, 32, 28, 18, 36])
    for r in range(3, 15):
        ws2.row_dimensions[r].height = 28

    # ========== Sheet3: 尚未覆盖的部门 ==========
    ws3 = wb.create_sheet("尚未覆盖部门")
    ws3["A1"] = "对照供应链周会常参会部门 / 知识库：计划表里还缺或未单列的部门"
    ws3["A1"].font = title_font
    ws3.merge_cells("A1:E1")
    for i, h in enumerate(["部门", "现状", "供应链相关度", "建议", "参考对接人"], 1):
        ws3.cell(row=3, column=i, value=h)
    style_header(ws3, 3, 5)

    missing = [
        ("营销中心", "周会常参会（张镤允），计划表未单列",
         "高（销售计划汇总、内外贸协调）", "建议并入7/29销售场，或单独补30min", "张镤允", miss_fill),
        ("运营部（相对物流）", "计划写「运营物流」，未单独访运营",
         "高（看板/周会/预警统筹）", "你方可自填需求；若需领导视角可访王林/宋云鹤", "王林、宋云鹤", miss_fill),
        ("信息技术/信息部", "周会曾涉编码流程，计划表无",
         "中（系统编码、数据接口）", "若谈外包BI数据对接，建议轻访", "待定", miss_fill),
        ("研发部", "Word备注「已完成研发部」，未单列日程",
         "中（试产/剂型）", "已完成可只归档纪要；与技术部区分是否同一批人", "—", done_fill),
        ("物流部（仓储发货全盘）", "下周仅「物流包装」30min",
         "高", "若包装≠全盘物流，建议补仓储/库存/效率口径", "王林侧", miss_fill),
        ("财务", "优先级有，对接人空，时段待定",
         "中低", "确认8/6上午是否访财务", "待定", miss_fill),
        ("设备部", "Word本周已排，原优先级表没有 → 已补入优先级",
         "中（备件库存）", "已同步进本表，无需再补排", "待定", done_fill),
    ]
    for i, row in enumerate(missing):
        r = 4 + i
        for c, val in enumerate(row[:5], 1):
            ws3.cell(row=r, column=c, value=val)
        style_cells(ws3, r, 5, row[5], {1: left, 2: left, 3: left, 4: left, 5: left})

    set_widths(ws3, [18, 36, 28, 40, 16])
    for r in range(3, 12):
        ws3.row_dimensions[r].height = 36

    ws3["A12"] = (
        "已在计划内的主要部门：运营物流、销售内贸、销售外贸、制造一/二部、采购、质量、"
        "技术部/技术中心、设备部、财务（可选）。"
    )
    ws3["A12"].font = Font(name="微软雅黑", size=9, color="1A5276")
    ws3.merge_cells("A12:E12")

    # ========== Sheet4: 访谈提纲 ==========
    ws4 = wb.create_sheet("访谈提纲")
    ws4["A1"] = "每次访谈固定问法 + 部门专项"
    ws4["A1"].font = title_font
    ws4.merge_cells("A1:C1")
    for i, h in enumerate(["类型", "问题", "备注"], 1):
        ws4.cell(row=3, column=i, value=h)
    style_header(ws4, 3, 3)
    qs = [
        ("通用", "日常最常看哪3个数？现在从哪张表/系统取？", ""),
        ("通用", "周会上最烦、最常扯皮的口径是什么？", ""),
        ("通用", "预警：希望提前几天、按产品还是按订单？", ""),
        ("通用", "现有看板/Excel：哪块有用、哪块从来不用、缺哪块？", ""),
        ("通用", "若外包BI与现有看板并存：必须一致的字段清单（不超过10个）", ""),
        ("物流/包装专项", "发货通知汇总能否识别发货清单？七环节完成率定义是否一致？", "下周物流包装重点"),
        ("销售专项", "内贸30天/外贸45天起算日是下单、船样还是可发？", ""),
        ("制造专项", "计划vs实际用SAP还是OA？", ""),
        ("采购专项", "缺口用「计划−库存」还是「安全库存−可用」？", ""),
        ("质量专项", "在检超N天算预警，N是多少？（补问BI）", "此前已访未问BI"),
        ("设备专项", "备品备件库存希望按什么维度呈现（机台/备件类别/急缺）？", "本周新增"),
    ]
    for i, row in enumerate(qs):
        r = 4 + i
        for c, val in enumerate(row, 1):
            ws4.cell(row=r, column=c, value=val)
        fill = (
            PatternFill("solid", fgColor="F2F3F5")
            if row[0] == "通用"
            else PatternFill("solid", fgColor="E8F6F3")
        )
        style_cells(ws4, r, 3, fill, {1: center, 2: left, 3: left})
    set_widths(ws4, [16, 58, 22])

    # ========== Sheet5: 交付物 ==========
    ws5 = wb.create_sheet("交付物清单")
    ws5["A1"] = "8月8日前应完成的交付物"
    ws5["A1"].font = title_font
    for i, h in enumerate(["序号", "交付物", "完成节点", "状态"], 1):
        ws5.cell(row=3, column=i, value=h)
    style_header(ws5, 3, 4)
    for i, row in enumerate([
        (1, "各部门访谈纪要（一部门一页）", "每次访谈当天", "未开始"),
        (2, "指标优先级表（P0进范围 / P1二期 / 砍掉）", "2026-08-08", "未开始"),
        (3, "口径争议清单（需管理层拍板，≤5条）", "2026-08-06", "未开始"),
        (4, "外包/自研范围说明（订单→采购/排产→制造→质检→库存→发货OTD）", "2026-08-08", "未开始"),
    ]):
        r = 4 + i
        for c, val in enumerate(row, 1):
            ws5.cell(row=r, column=c, value=val)
        style_cells(ws5, r, 4)
    set_widths(ws5, [8, 55, 18, 12])

    wb.save(OUT_XLSX)
    return OUT_XLSX


if __name__ == "__main__":
    path = build()
    print("XLSX:", path)
