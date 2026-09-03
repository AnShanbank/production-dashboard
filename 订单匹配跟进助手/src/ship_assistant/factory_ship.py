# -*- coding: utf-8 -*-
"""厂区发货下钻：按交货单「实际发货过账日期」汇总当月各产品发货量。"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from openpyxl import load_workbook

from .packaging_unify import (
    _cell,
    _num,
    _pick_header,
    _text,
    classify_trade,
    find_delivery_note_file,
    is_excluded_material,
    is_finished_like,
)


def _parse_ymd(value: Any) -> tuple[int, int, int] | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value.year, value.month, value.day
    if isinstance(value, date):
        return value.year, value.month, value.day
    if isinstance(value, (int, float)):
        # Excel 序列日（Windows 1900 体系）
        try:
            n = float(value)
            if n > 20000:
                dt = datetime(1899, 12, 30) + timedelta(days=n)
                return dt.year, dt.month, dt.day
        except Exception:
            return None
    text = _text(value)[:10]
    if len(text) >= 8 and text[4] in "-/.":
        try:
            y = int(text[0:4])
            m = int(text[5:7])
            d = int(text[8:10]) if len(text) >= 10 else 1
            return y, m, d
        except Exception:
            return None
    return None


def _product_kind(code: str) -> str:
    """finished / intermediate / other — 便于前端筛选展示。"""
    c = _text(code)
    if not c:
        return "other"
    if is_excluded_material(c):
        return "intermediate"
    if is_finished_like(c):
        # 排除前缀之外也算 finished-like；中间体已在 excluded
        upper = c.upper()
        if upper.startswith(("PP", "APP")) or upper.startswith("PS"):
            return "finished"
        return "other"
    return "other"


def build_factory_ship_report(
    repo_root: str | Path,
    year: int,
    month: int,
    delivery_path: str | Path | None = None,
) -> dict[str, Any]:
    root = Path(repo_root)
    year = int(year)
    month = int(month)
    file_path = find_delivery_note_file(root, delivery_path)
    empty = {
        "ok": False,
        "error": "",
        "year": year,
        "month": month,
        "source_file": "",
        "summary": {},
        "products": [],
        "trade": {},
    }
    if not file_path:
        empty["error"] = (
            "未找到交货单文件（请确认 1.数据源/船样/交货单*.XLSX 或 SAP导出/船样/delivery_note_*.XLSX）"
        )
        return empty

    wb = load_workbook(filename=str(file_path), read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows_iter = ws.iter_rows(values_only=True)
    headers = [_text(v) for v in next(rows_iter, ())]
    header_map = {h: i for i, h in enumerate(headers) if h}

    idx_old = _pick_header(header_map, "旧物料编号", "旧物料号")
    idx_mat = _pick_header(header_map, "物料编号", "物料")
    idx_desc = _pick_header(header_map, "物料名称", "物料描述", "物料描述(短文本)")
    idx_qty = _pick_header(header_map, "交货数量", "实际发货数量", "过账数量", "数量")
    idx_gi = _pick_header(header_map, "实际发货过账日期", "发货过账日期")
    idx_dd = _pick_header(header_map, "交货日期")
    idx_office = _pick_header(header_map, "销售办公室描述", "销售办公室")
    idx_sg = _pick_header(header_map, "销售组")
    idx_sg_name = _pick_header(header_map, "销售组描述")
    idx_customer = _pick_header(header_map, "客户名称", "客户")

    if idx_qty is None:
        wb.close()
        empty["error"] = "交货单缺少「交货数量」列"
        empty["source_file"] = file_path.name
        return empty
    if idx_old is None and idx_mat is None:
        wb.close()
        empty["error"] = "交货单缺少「旧物料编号/物料编号」列"
        empty["source_file"] = file_path.name
        return empty

    # code -> aggregate
    by_product: dict[str, dict[str, Any]] = {}
    trade_totals = {
        "domestic": {"qty_kg": 0.0, "lines": 0},
        "export": {"qty_kg": 0.0, "lines": 0},
        "other": {"qty_kg": 0.0, "lines": 0},
    }
    total_qty = 0.0
    total_lines = 0
    skipped_no_date = 0
    skipped_other_month = 0
    date_source_gi = 0
    date_source_dd = 0

    for row in rows_iter:
        code = _text(_cell(row, idx_old)) or _text(_cell(row, idx_mat))
        if not code:
            continue
        qty = _num(_cell(row, idx_qty))
        if qty <= 0:
            continue

        ymd = _parse_ymd(_cell(row, idx_gi))
        used_gi = bool(ymd)
        if not ymd:
            ymd = _parse_ymd(_cell(row, idx_dd))
        if not ymd:
            skipped_no_date += 1
            continue
        if ymd[0] != year or ymd[1] != month:
            skipped_other_month += 1
            continue
        if used_gi:
            date_source_gi += 1
        else:
            date_source_dd += 1

        desc = _text(_cell(row, idx_desc))
        trade = classify_trade(_cell(row, idx_office))
        sg_code = _text(_cell(row, idx_sg))
        sg_name = _text(_cell(row, idx_sg_name)) or sg_code or "(未填销售组)"
        if not sg_code:
            sg_code = sg_name
        customer = _text(_cell(row, idx_customer)) or "(未填客户)"

        bucket = by_product.get(code)
        if not bucket:
            bucket = {
                "code": code,
                "name": desc,
                "kind": _product_kind(code),
                "qty_kg": 0.0,
                "lines": 0,
                "trade": {
                    "domestic": 0.0,
                    "export": 0.0,
                    "other": 0.0,
                },
                "customers": defaultdict(float),
                "sales_groups": defaultdict(float),
            }
            by_product[code] = bucket
        if desc and not bucket["name"]:
            bucket["name"] = desc
        bucket["qty_kg"] += qty
        bucket["lines"] += 1
        bucket["trade"][trade] += qty
        bucket["customers"][customer] += qty
        bucket["sales_groups"][sg_name] += qty

        total_qty += qty
        total_lines += 1
        trade_totals[trade]["qty_kg"] += qty
        trade_totals[trade]["lines"] += 1

    wb.close()

    products = []
    for code, bucket in by_product.items():
        tq = float(bucket["qty_kg"] or 0)
        cust_list = [
            {"name": n, "qty_kg": round(q, 3)}
            for n, q in sorted(bucket["customers"].items(), key=lambda x: (-x[1], x[0]))
        ]
        sg_list = [
            {"name": n, "qty_kg": round(q, 3)}
            for n, q in sorted(bucket["sales_groups"].items(), key=lambda x: (-x[1], x[0]))
        ]
        products.append(
            {
                "code": code,
                "name": bucket["name"] or "",
                "kind": bucket["kind"],
                "qty_kg": round(tq, 3),
                "qty_ton": round(tq / 1000.0, 3),
                "lines": int(bucket["lines"]),
                "share": round(100.0 * tq / total_qty, 2) if total_qty else 0.0,
                "trade": {
                    "domestic": round(float(bucket["trade"]["domestic"]), 3),
                    "export": round(float(bucket["trade"]["export"]), 3),
                    "other": round(float(bucket["trade"]["other"]), 3),
                },
                "customers": cust_list[:20],
                "sales_groups": sg_list[:10],
            }
        )
    products.sort(key=lambda x: (-(x["qty_kg"] or 0), x["code"]))

    trade_out = {}
    for key, val in trade_totals.items():
        q = float(val["qty_kg"] or 0)
        trade_out[key] = {
            "qty_kg": round(q, 3),
            "qty_ton": round(q / 1000.0, 3),
            "lines": int(val["lines"]),
            "share": round(100.0 * q / total_qty, 2) if total_qty else 0.0,
        }

    return {
        "ok": True,
        "error": "",
        "year": year,
        "month": month,
        "source_file": file_path.name,
        "date_field": "实际发货过账日期（缺则交货日期）",
        "summary": {
            "product_count": len(products),
            "total_qty_kg": round(total_qty, 3),
            "total_qty_ton": round(total_qty / 1000.0, 3),
            "total_lines": total_lines,
            "date_source_gi_lines": date_source_gi,
            "date_source_delivery_date_lines": date_source_dd,
            "skipped_no_date": skipped_no_date,
            "skipped_other_month": skipped_other_month,
        },
        "trade": trade_out,
        "products": products,
    }
