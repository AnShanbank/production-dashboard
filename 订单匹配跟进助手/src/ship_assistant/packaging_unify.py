# -*- coding: utf-8 -*-
"""统一包装统计：以交货单「生产包装规格」为准，统计产成品包装形式与 10KG阀口袋占比。

产品口径对齐库存预警产成品：
- 去掉旧物料编码以 PZ / AA / AB / MF / ME / APZ / PAX 开头的中间体/半成品等
- 保留与染颜料产成品一致的 PP / APP / PS* 为主的物料

扩展维度（来自交货单列）：
- 客户名称 / 送达方编码 → 分产品客户分布
- 销售办公室描述 → 内贸(国内*) / 外贸(国际*)
- 销售组 / 销售组描述 → 销售覆盖（谁未卖阀口袋）
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from openpyxl import load_workbook

from .reference_verify import resolve_reference_files

# 与库存预警中间体/半成品排除口径一致，并按业务要求排除 AA/AB/MF/ME
_EXCLUDE_PREFIX = re.compile(r"^(PZ|APZ|PAX|AA|AB|MF|ME)", re.IGNORECASE)
_FINISHED_PREFIX = re.compile(r"^(PP|APP|PS[A-Z])", re.IGNORECASE)
_MAIN_PACK = re.compile(r"^10\s*kg\s*阀口袋$", re.IGNORECASE)


def _text(value: Any) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    if text.endswith(".0") and text[:-2].isdigit():
        return text[:-2]
    return text


def _num(value: Any) -> float:
    try:
        if value is None or value == "":
            return 0.0
        return float(value)
    except Exception:
        return 0.0


def _pick_header(header_map: dict[str, int], *names: str) -> int | None:
    for name in names:
        if name in header_map:
            return header_map[name]
    return None


def _cell(row, idx):
    if idx is None or idx >= len(row):
        return None
    return row[idx]


def normalize_pack_spec(value: Any) -> str:
    """统一包装规格写法：去空格、KG 大写。"""
    text = _text(value)
    if not text:
        return ""
    text = re.sub(r"\s+", "", text)
    text = text.replace("ｋｇ", "kg").replace("ＫＧ", "KG").replace("Kg", "KG").replace("kG", "KG")
    # 数字后紧跟 kg → KG
    text = re.sub(r"(?i)(\d)kg", r"\1KG", text)
    return text


def is_main_valve_pack(spec: str) -> bool:
    return bool(_MAIN_PACK.match(spec or ""))


def is_excluded_material(code: str) -> bool:
    return bool(_EXCLUDE_PREFIX.match(_text(code)))


def is_finished_like(code: str) -> bool:
    """库存预警染颜料产成品前缀；排除前缀之外的其它编码默认也保留（由排除列表过滤）。"""
    code = _text(code)
    if not code or is_excluded_material(code):
        return False
    return True


def classify_trade(office_desc: Any) -> str:
    """销售办公室描述 → domestic / export / other。"""
    text = _text(office_desc)
    if not text:
        return "other"
    if "国际" in text or "外贸" in text or "海外" in text or "出口" in text:
        return "export"
    if "国内" in text or "内贸" in text:
        return "domestic"
    return "other"


def find_delivery_note_file(repo_root: str | Path, delivery_path: str | Path | None = None) -> Path | None:
    if delivery_path:
        p = Path(delivery_path)
        return p if p.exists() else None
    refs = resolve_reference_files(repo_root)
    path = refs.get("delivery_path") or ""
    if path and Path(path).exists():
        return Path(path)
    # 兼容未复制到「1.数据源/船样」时，直接读 SAP 导出目录
    export_dir = Path(repo_root) / "1.数据源" / "SAP导出" / "船样"
    if export_dir.exists():
        matches = sorted(
            [
                f
                for f in export_dir.iterdir()
                if f.is_file()
                and f.suffix.lower() in (".xlsx", ".xlsm", ".xls")
                and f.name.lower().startswith("delivery_note_")
            ],
            key=lambda item: item.stat().st_mtime,
            reverse=True,
        )
        if matches:
            return matches[0]
    return None


def _forms_list(forms: Counter[str], total: float) -> list[dict[str, Any]]:
    out = []
    for spec, qty in forms.most_common():
        out.append(
            {
                "spec": spec,
                "qty": round(qty, 3),
                "share": round(100.0 * qty / total, 2) if total else 0.0,
                "is_main": is_main_valve_pack(spec),
            }
        )
    return out


def _empty_bucket(code: str, desc: str) -> dict[str, Any]:
    return {
        "code": code,
        "name": desc,
        "total_qty": 0.0,
        "main_qty": 0.0,
        "total_lines": 0,
        "main_lines": 0,
        "forms": Counter(),
        "pack_forms": Counter(),
        "is_finished_prefix": bool(_FINISHED_PREFIX.match(code)),
        "customers": {},
    }


def _empty_customer(name: str, sold_to: str, trade: str, sg_code: str, sg_name: str) -> dict[str, Any]:
    return {
        "name": name,
        "sold_to": sold_to,
        "trade": trade,
        "sales_group": sg_code,
        "sales_group_name": sg_name,
        "total_qty": 0.0,
        "main_qty": 0.0,
        "total_lines": 0,
        "main_lines": 0,
        "forms": Counter(),
    }


def _empty_sg(sg_code: str, sg_name: str, trade: str) -> dict[str, Any]:
    return {
        "code": sg_code,
        "name": sg_name,
        "trade": trade,
        "total_qty": 0.0,
        "main_qty": 0.0,
        "total_lines": 0,
        "main_lines": 0,
        "product_codes": set(),
        "forms": Counter(),
    }


def build_packaging_report(
    repo_root: str | Path,
    delivery_path: str | Path | None = None,
) -> dict[str, Any]:
    root = Path(repo_root)
    file_path = find_delivery_note_file(root, delivery_path)
    if not file_path:
        return {
            "ok": False,
            "error": "未找到交货单文件（请确认 1.数据源/船样/交货单*.XLSX 或 SAP导出/船样/delivery_note_*.XLSX）",
            "summary": {},
            "forms": [],
            "products": [],
            "sales_groups": [],
            "source_file": "",
        }

    wb = load_workbook(filename=str(file_path), read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows_iter = ws.iter_rows(values_only=True)
    headers = [_text(v) for v in next(rows_iter, ())]
    header_map = {h: i for i, h in enumerate(headers) if h}

    idx_pkg = _pick_header(header_map, "生产包装规格")
    idx_form = _pick_header(header_map, "包装形式")
    idx_old = _pick_header(header_map, "旧物料编号", "旧物料号")
    idx_desc = _pick_header(header_map, "物料名称", "物料描述", "物料描述(短文本)")
    idx_qty = _pick_header(header_map, "交货数量", "实际发货数量", "过账数量", "数量")
    idx_customer = _pick_header(header_map, "客户名称", "客户")
    idx_sold_to = _pick_header(header_map, "送达方编码", "送达方")
    idx_sg = _pick_header(header_map, "销售组")
    idx_sg_name = _pick_header(header_map, "销售组描述")
    idx_office = _pick_header(header_map, "销售办公室描述", "销售办公室")

    if idx_pkg is None:
        wb.close()
        return {
            "ok": False,
            "error": "交货单缺少「生产包装规格」列",
            "summary": {},
            "forms": [],
            "products": [],
            "sales_groups": [],
            "source_file": file_path.name,
        }

    form_qty: Counter[str] = Counter()
    form_lines: Counter[str] = Counter()
    by_product: dict[str, dict[str, Any]] = {}
    by_sales_group: dict[str, dict[str, Any]] = {}
    trade_totals: dict[str, dict[str, float]] = {
        "domestic": {"total_qty": 0.0, "main_qty": 0.0, "total_lines": 0.0, "main_lines": 0.0},
        "export": {"total_qty": 0.0, "main_qty": 0.0, "total_lines": 0.0, "main_lines": 0.0},
        "other": {"total_qty": 0.0, "main_qty": 0.0, "total_lines": 0.0, "main_lines": 0.0},
    }
    total_qty = 0.0
    main_qty = 0.0
    total_lines = 0
    main_lines = 0
    excluded_lines = 0
    blank_pkg_lines = 0

    for row in rows_iter:
        code = _text(_cell(row, idx_old))
        if not code:
            continue
        if not is_finished_like(code):
            excluded_lines += 1
            continue
        raw_pkg = _text(_cell(row, idx_pkg))
        if not raw_pkg:
            blank_pkg_lines += 1
            continue
        pkg = normalize_pack_spec(raw_pkg)
        qty = _num(_cell(row, idx_qty))
        if qty <= 0:
            continue
        desc = _text(_cell(row, idx_desc))
        pack_form = _text(_cell(row, idx_form))
        customer = _text(_cell(row, idx_customer)) or "(未填客户)"
        sold_to = _text(_cell(row, idx_sold_to))
        sg_code = _text(_cell(row, idx_sg))
        sg_name = _text(_cell(row, idx_sg_name)) or sg_code or "(未填销售组)"
        if not sg_code:
            sg_code = sg_name
        office = _text(_cell(row, idx_office))
        trade = classify_trade(office)
        is_main = is_main_valve_pack(pkg)

        total_qty += qty
        total_lines += 1
        form_qty[pkg] += qty
        form_lines[pkg] += 1
        if is_main:
            main_qty += qty
            main_lines += 1

        tt = trade_totals[trade]
        tt["total_qty"] += qty
        tt["total_lines"] += 1
        if is_main:
            tt["main_qty"] += qty
            tt["main_lines"] += 1

        bucket = by_product.get(code)
        if not bucket:
            bucket = _empty_bucket(code, desc)
            by_product[code] = bucket
        if desc and not bucket["name"]:
            bucket["name"] = desc
        bucket["total_qty"] += qty
        bucket["total_lines"] += 1
        bucket["forms"][pkg] += qty
        if pack_form:
            bucket["pack_forms"][pack_form] += qty
        if is_main:
            bucket["main_qty"] += qty
            bucket["main_lines"] += 1

        # 同一客户按 渠道+销售组 拆行，便于筛选后重算
        cust_key = f"{customer}\t{sold_to}\t{trade}\t{sg_code}"
        cust = bucket["customers"].get(cust_key)
        if not cust:
            cust = _empty_customer(customer, sold_to, trade, sg_code, sg_name)
            bucket["customers"][cust_key] = cust
        cust["total_qty"] += qty
        cust["total_lines"] += 1
        cust["forms"][pkg] += qty
        if is_main:
            cust["main_qty"] += qty
            cust["main_lines"] += 1

        sg_key = f"{trade}\t{sg_code}"
        sg = by_sales_group.get(sg_key)
        if not sg:
            sg = _empty_sg(sg_code, sg_name, trade)
            by_sales_group[sg_key] = sg
        if sg_name and (not sg["name"] or sg["name"] == sg_code):
            sg["name"] = sg_name
        sg["total_qty"] += qty
        sg["total_lines"] += 1
        sg["forms"][pkg] += qty
        sg["product_codes"].add(code)
        if is_main:
            sg["main_qty"] += qty
            sg["main_lines"] += 1

    wb.close()

    forms = []
    for spec, qty in form_qty.most_common():
        forms.append(
            {
                "spec": spec,
                "qty": round(qty, 3),
                "lines": int(form_lines.get(spec, 0)),
                "share": round(100.0 * qty / total_qty, 2) if total_qty else 0.0,
                "is_main": is_main_valve_pack(spec),
            }
        )

    products = []
    for code, bucket in by_product.items():
        tq = float(bucket["total_qty"] or 0)
        mq = float(bucket["main_qty"] or 0)
        form_list = _forms_list(bucket["forms"], tq)
        customers = []
        for cust in bucket["customers"].values():
            cq = float(cust["total_qty"] or 0)
            cm = float(cust["main_qty"] or 0)
            c_forms = _forms_list(cust["forms"], cq)
            customers.append(
                {
                    "name": cust["name"],
                    "sold_to": cust["sold_to"],
                    "trade": cust["trade"],
                    "sales_group": cust["sales_group"],
                    "sales_group_name": cust["sales_group_name"],
                    "total_qty": round(cq, 3),
                    "main_qty": round(cm, 3),
                    "main_share": round(100.0 * cm / cq, 2) if cq else 0.0,
                    "total_lines": int(cust["total_lines"]),
                    "main_lines": int(cust["main_lines"]),
                    "forms": c_forms,
                    "top_spec": c_forms[0]["spec"] if c_forms else "",
                }
            )
        customers.sort(key=lambda x: (-(x["total_qty"] or 0), x["name"]))
        products.append(
            {
                "code": code,
                "name": bucket["name"] or "",
                "total_qty": round(tq, 3),
                "main_qty": round(mq, 3),
                "main_share": round(100.0 * mq / tq, 2) if tq else 0.0,
                "total_lines": int(bucket["total_lines"]),
                "main_lines": int(bucket["main_lines"]),
                "forms": form_list,
                "top_spec": form_list[0]["spec"] if form_list else "",
                "is_finished_prefix": bool(bucket["is_finished_prefix"]),
                "customers": customers,
            }
        )
    products.sort(key=lambda x: (-(x["total_qty"] or 0), x["code"]))

    sales_groups = []
    for sg in by_sales_group.values():
        tq = float(sg["total_qty"] or 0)
        mq = float(sg["main_qty"] or 0)
        share = round(100.0 * mq / tq, 2) if tq else 0.0
        sales_groups.append(
            {
                "code": sg["code"],
                "name": sg["name"],
                "trade": sg["trade"],
                "total_qty": round(tq, 3),
                "main_qty": round(mq, 3),
                "main_share": share,
                "total_lines": int(sg["total_lines"]),
                "main_lines": int(sg["main_lines"]),
                "product_count": len(sg["product_codes"]),
                "zero_valve": mq <= 0.01 and tq > 0,
                "top_spec": (_forms_list(sg["forms"], tq)[0]["spec"] if sg["forms"] else ""),
            }
        )
    sales_groups.sort(
        key=lambda x: (
            0 if x["zero_valve"] else 1,
            x["main_share"],
            -(x["total_qty"] or 0),
            x["name"],
        )
    )

    trade_summary = {}
    for key, vals in trade_totals.items():
        tq = float(vals["total_qty"] or 0)
        mq = float(vals["main_qty"] or 0)
        trade_summary[key] = {
            "total_qty": round(tq, 3),
            "main_qty": round(mq, 3),
            "main_share": round(100.0 * mq / tq, 2) if tq else 0.0,
            "total_lines": int(vals["total_lines"]),
            "main_lines": int(vals["main_lines"]),
        }

    main_share = round(100.0 * main_qty / total_qty, 2) if total_qty else 0.0
    return {
        "ok": True,
        "source_file": file_path.name,
        "source_path": str(file_path),
        "rule": {
            "pack_column": "生产包装规格",
            "main_pack": "10KG阀口袋",
            "exclude_prefixes": ["PZ", "APZ", "PAX", "AA", "AB", "MF", "ME"],
            "align": "库存预警产成品（排除中间体/半成品类旧物料编码）",
            "trade_map": "销售办公室描述：国内*→内贸，国际*→外贸",
            "sales_group_col": "销售组描述",
        },
        "summary": {
            "total_qty": round(total_qty, 3),
            "main_qty": round(main_qty, 3),
            "main_share": main_share,
            "total_lines": total_lines,
            "main_lines": main_lines,
            "product_count": len(products),
            "form_count": len(forms),
            "excluded_lines": excluded_lines,
            "blank_pkg_lines": blank_pkg_lines,
            "full_main_count": sum(1 for p in products if (p["main_share"] or 0) >= 99.99),
            "zero_main_count": sum(1 for p in products if (p["main_share"] or 0) <= 0.01 and (p["total_qty"] or 0) > 0),
            "sales_group_count": len(sales_groups),
            "zero_sales_group_count": sum(1 for s in sales_groups if s["zero_valve"]),
        },
        "trades": trade_summary,
        "forms": forms,
        "products": products,
        "sales_groups": sales_groups,
    }
