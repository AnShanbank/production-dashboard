# -*- coding: utf-8 -*-
"""生成「特殊订单」跨部门泳道流程图 Visio (.vsdx)
连线：内置动态连接线（可调），不使用 AutoConnect（会把框顶出泳道）。
"""
import os
import sys
import win32com.client

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, "专题会议", "特殊订单跨部门流程图.vsdx")
STENCIL = r"C:\Program Files\Microsoft Office\Root\Office16\Visio Content\2052\BASFLO_M.VSSX"

LANES = ["制造部", "技术部", "质量部", "高层", "财务BP", "运营部", "销售部"]
# 列中心 X（英寸）
LANE_CX = [1.4, 3.6, 5.8, 8.0, 10.2, 12.5, 14.9]
LANE_W = 2.1
PAGE_W = 16.5
PAGE_H = 11.5
HEADER_H = 0.5
LANE_TOP = 10.5          # 泳道顶（含表头）
LANE_BOTTOM = 0.4
CONTENT_TOP = 9.7        # 节点最高 Y（表头下方）

visSectionCharacter = 3
visCharacterSize = 0
visSectionConnectionPts = 7


def set_fill(shape, rgb):
    shape.CellsU("FillForegnd").FormulaU = rgb
    shape.CellsU("FillPattern").FormulaU = "1"


def set_line(shape, weight="1pt", color="RGB(80,80,80)"):
    shape.CellsU("LineWeight").FormulaU = weight
    shape.CellsU("LineColor").FormulaU = color


def set_font(shape, size_pt=9):
    try:
        shape.CellsSRC(visSectionCharacter, 0, visCharacterSize).FormulaU = f"{size_pt}pt"
    except Exception:
        pass


def drop(page, master, x, y, w, h, text, fill=None, font=9):
    sh = page.Drop(master, x, y)
    sh.Text = text
    sh.CellsU("Width").FormulaU = f"{w} in"
    sh.CellsU("Height").FormulaU = f"{h} in"
    sh.CellsU("PinX").FormulaU = f"{x} in"
    sh.CellsU("PinY").FormulaU = f"{y} in"
    # 禁止布局引擎挪动框
    for cell in ("LockMoveX", "LockMoveY", "LockRotate"):
        try:
            sh.CellsU(cell).FormulaU = "1"
        except Exception:
            pass
    set_font(sh, font)
    if fill:
        set_fill(sh, fill)
    set_line(sh)
    return sh


def unlock_move(shape):
    for cell in ("LockMoveX", "LockMoveY"):
        try:
            shape.CellsU(cell).FormulaU = "0"
        except Exception:
            pass


def _best_conn_row(shape, toward_x, toward_y):
    try:
        n = shape.RowCount(visSectionConnectionPts)
    except Exception:
        return None
    if n <= 0:
        return None
    px = shape.CellsU("PinX").ResultIU
    py = shape.CellsU("PinY").ResultIU
    best_i, best_score = 0, 1e18
    for i in range(n):
        try:
            cx = shape.CellsSRC(visSectionConnectionPts, i, 0).ResultIU
            cy = shape.CellsSRC(visSectionConnectionPts, i, 1).ResultIU
        except Exception:
            continue
        d = (cx - toward_x) ** 2 + (cy - toward_y) ** 2
        outward = (cx - px) * (toward_x - px) + (cy - py) * (toward_y - py)
        score = d - max(outward, 0) * 0.8
        if score < best_score:
            best_score, best_i = score, i
    return best_i


def link(page, m_conn, a, b, label=""):
    """只 Drop 动态连接线并粘到连接点，绝不 AutoConnect（避免挪框）。"""
    ax = a.CellsU("PinX").ResultIU
    ay = a.CellsU("PinY").ResultIU
    bx = b.CellsU("PinX").ResultIU
    by = b.CellsU("PinY").ResultIU

    c = page.Drop(m_conn, (ax + bx) / 2, (ay + by) / 2)

    row_a = _best_conn_row(a, bx, by)
    row_b = _best_conn_row(b, ax, ay)
    try:
        if row_a is not None:
            c.CellsU("BeginX").GlueTo(a.CellsSRC(visSectionConnectionPts, row_a, 0))
            c.CellsU("BeginY").GlueTo(a.CellsSRC(visSectionConnectionPts, row_a, 1))
        else:
            c.CellsU("BeginX").GlueTo(a.CellsU("PinX"))
        if row_b is not None:
            c.CellsU("EndX").GlueTo(b.CellsSRC(visSectionConnectionPts, row_b, 0))
            c.CellsU("EndY").GlueTo(b.CellsSRC(visSectionConnectionPts, row_b, 1))
        else:
            c.CellsU("EndX").GlueTo(b.CellsU("PinX"))
    except Exception:
        try:
            c.CellsU("BeginX").GlueTo(a.CellsU("PinX"))
            c.CellsU("EndX").GlueTo(b.CellsU("PinX"))
        except Exception:
            pass

    for cell, val in (
        ("ShapeRouteStyle", "1"),  # 直角
        ("ConLineRouteExt", "0"),
        ("ConFixedCode", "0"),     # 可调
        ("EndArrow", "4"),
        ("BeginArrow", "0"),
        ("Rounding", "0"),
    ):
        try:
            c.CellsU(cell).FormulaU = val
        except Exception:
            pass

    if label:
        c.Text = label
        set_font(c, 9)

    set_line(c, "1.5pt", "RGB(50,50,50)")
    return c


def main():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)

    visio = win32com.client.Dispatch("Visio.Application")
    visio.Visible = False
    visio.AlertResponse = 7

    doc = visio.Documents.Add("")
    page = doc.Pages.Item(1)
    page.Name = "特殊订单流程"
    page.PageSheet.CellsU("PageWidth").FormulaU = f"{PAGE_W} in"
    page.PageSheet.CellsU("PageHeight").FormulaU = f"{PAGE_H} in"
    for cell, val in (
        ("RouteStyle", "1"),
        ("LineRouteExt", "0"),
        ("PlaceStyle", "0"),   # 禁止自动摆放
        ("ResizePage", "0"),
    ):
        try:
            page.PageSheet.CellsU(cell).FormulaU = val
        except Exception:
            pass

    stencil = visio.Documents.OpenEx(STENCIL, 64)
    m_proc = stencil.Masters.ItemU("Process")
    m_dec = stencil.Masters.ItemU("Decision")
    m_term = stencil.Masters.ItemU("Start/End")
    m_conn = stencil.Masters.ItemU("Dynamic connector")

    lane_fills = [
        "RGB(232,245,233)",
        "RGB(227,242,253)",
        "RGB(255,243,224)",
        "RGB(243,229,245)",
        "RGB(225,245,230)",
        "RGB(227,242,253)",
        "RGB(255,235,238)",
    ]

    # 泳道（先画，置底）
    for i, name in enumerate(LANES):
        cx = LANE_CX[i]
        x1, x2 = cx - LANE_W / 2, cx + LANE_W / 2
        bg = page.DrawRectangle(x1, LANE_BOTTOM, x2, LANE_TOP - HEADER_H)
        bg.Text = ""
        set_fill(bg, lane_fills[i])
        bg.CellsU("FillForegndTrans").FormulaU = "0.4"
        set_line(bg, "0.75pt", "RGB(160,160,160)")
        try:
            bg.CellsU("LockMoveX").FormulaU = "1"
            bg.CellsU("LockMoveY").FormulaU = "1"
            bg.CellsU("LockSelect").FormulaU = "1"
        except Exception:
            pass
        bg.SendToBack()

        hd = page.DrawRectangle(x1, LANE_TOP - HEADER_H, x2, LANE_TOP)
        hd.Text = name
        set_fill(hd, lane_fills[i])
        set_font(hd, 12)
        set_line(hd, "1.25pt", "RGB(80,80,80)")
        try:
            hd.CellsU("LockMoveX").FormulaU = "1"
            hd.CellsU("LockMoveY").FormulaU = "1"
        except Exception:
            pass

    # 标题放在页面顶部内侧，不挤占泳道
    title = page.DrawRectangle(0.3, LANE_TOP + 0.15, PAGE_W - 0.3, PAGE_H - 0.2)
    title.Text = "特殊订单跨部门处理流程"
    set_fill(title, "RGB(255,255,255)")
    set_line(title, "0pt", "RGB(255,255,255)")
    set_font(title, 16)

    FILL_P = "RGB(255,255,255)"
    FILL_D = "RGB(255,249,196)"
    FILL_T = "RGB(200,230,201)"
    FILL_E = "RGB(255,205,210)"
    C = LANE_CX

    # 节点全部落在泳道内部（Y ≤ CONTENT_TOP）
    nodes = {}
    nodes["input"] = drop(page, m_term, C[5], 9.55, 1.75, 0.55, "输入特殊订单信息", FILL_T, 9)
    nodes["confirm"] = drop(page, m_proc, C[6], 9.55, 1.75, 0.55, "确认特殊订单信息", FILL_P, 9)
    nodes["record"] = drop(page, m_proc, C[5], 8.55, 1.45, 0.5, "备案", FILL_P, 9)
    nodes["inv"] = drop(page, m_dec, C[2], 8.55, 1.65, 1.0, "判断库存\n是否满足", FILL_D, 8)
    nodes["inv_ok"] = drop(
        page, m_proc, C[5], 7.25, 1.85, 0.85,
        "接收库存满足反馈\n并发起发货订单\n匹配流程", FILL_P, 8,
    )
    nodes["ship1"] = drop(page, m_term, C[6], 7.25, 1.65, 0.65, "寄样或发货\n流程结束", FILL_T, 9)
    nodes["tech"] = drop(page, m_dec, C[1], 7.5, 1.65, 1.0, "制定技术\n方案", FILL_D, 8)
    nodes["tech_esc"] = drop(
        page, m_proc, C[1], 6.1, 1.75, 0.7,
        "反馈至技术副总\n升级管理", FILL_E, 8,
    )
    nodes["eval"] = drop(page, m_proc, C[2], 6.25, 1.75, 0.7, "评估技术方案\n的有效性", FILL_P, 8)
    nodes["econ"] = drop(page, m_dec, C[4], 6.25, 1.65, 1.0, "是否有\n经济效益", FILL_D, 8)
    nodes["mgmt"] = drop(page, m_proc, C[3], 4.95, 1.5, 0.5, "高层决策", FILL_P, 9)
    nodes["pass"] = drop(page, m_proc, C[4], 4.95, 1.65, 0.5, "传递高层决策", FILL_P, 9)
    nodes["recv_dec"] = drop(page, m_proc, C[5], 4.95, 1.4, 0.5, "接收决策", FILL_P, 9)
    nodes["recv_fb"] = drop(page, m_proc, C[5], 4.05, 1.4, 0.5, "接收反馈", FILL_P, 9)
    nodes["sales_fb"] = drop(page, m_proc, C[6], 4.05, 1.4, 0.5, "接收反馈", FILL_P, 9)
    nodes["chg"] = drop(
        page, m_proc, C[5], 3.05, 1.85, 0.85,
        "变更生产计划\n发起生产计划\n调整流程", FILL_P, 8,
    )
    nodes["mfg"] = drop(
        page, m_proc, C[0], 3.05, 1.85, 0.9,
        "执行生产任务后入库\n自动关联质检流程", FILL_P, 8,
    )
    nodes["qa"] = drop(page, m_dec, C[2], 1.85, 1.65, 1.0, "判断质量\n是否满足", FILL_D, 8)
    nodes["qa_ok"] = drop(
        page, m_proc, C[5], 1.85, 1.85, 0.85,
        "接收质检合格反馈\n发起发货订单\n匹配流程", FILL_P, 8,
    )
    nodes["ship2"] = drop(page, m_term, C[6], 1.85, 1.65, 0.65, "寄样或发货\n流程结束", FILL_T, 9)

    # 记录目标坐标，连线后强制写回（防止任何副作用）
    pinned = {
        name: (sh.CellsU("PinX").ResultIU, sh.CellsU("PinY").ResultIU)
        for name, sh in nodes.items()
    }

    edges = [
        ("input", "confirm", ""),
        ("confirm", "record", ""),
        ("record", "inv", ""),
        ("inv", "inv_ok", "是"),
        ("inv_ok", "ship1", ""),
        ("inv", "tech", "否"),
        ("tech", "tech_esc", "否"),
        ("tech", "eval", "是"),
        ("eval", "econ", ""),
        ("econ", "mgmt", "否"),
        ("mgmt", "pass", ""),
        ("pass", "recv_dec", ""),
        ("recv_dec", "recv_fb", ""),
        ("recv_fb", "sales_fb", "否"),
        ("recv_fb", "chg", "是"),
        ("econ", "chg", "是"),
        ("chg", "mfg", ""),
        ("mfg", "qa", ""),
        ("qa", "tech", "否"),
        ("qa", "qa_ok", "是"),
        ("qa_ok", "ship2", ""),
    ]
    for a, b, lab in edges:
        link(page, m_conn, nodes[a], nodes[b], lab)

    # 强制把所有业务框拉回泳道内原位，再解锁便于用户后续拖动
    for name, sh in nodes.items():
        x, y = pinned[name]
        sh.CellsU("PinX").FormulaU = f"{x} in"
        sh.CellsU("PinY").FormulaU = f"{y} in"
        unlock_move(sh)

    legend = page.DrawRectangle(0.3, 0.45, 5.2, 1.15)
    legend.Text = (
        "图例：圆角=起止　矩形=处理　菱形=判定　是/否=分支\n"
        "连线=Visio 动态连接线（可选中拖绿色折点调整）；框在对应泳道内"
    )
    set_fill(legend, "RGB(250,250,250)")
    set_font(legend, 8)

    final = OUT
    if os.path.exists(OUT):
        try:
            os.remove(OUT)
        except OSError:
            final = OUT.replace(".vsdx", "_新.vsdx")

    doc.SaveAs(final)
    stencil.Close()
    doc.Close()
    visio.Quit()
    print("OK|" + final)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback
        traceback.print_exc()
        try:
            win32com.client.Dispatch("Visio.Application").Quit()
        except Exception:
            pass
        sys.exit(1)
