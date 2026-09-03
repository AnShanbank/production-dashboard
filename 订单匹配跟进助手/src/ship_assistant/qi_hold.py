# -*- coding: utf-8 -*-
"""FAHUO（ZPPR008 默认布局）在检库存滞留预警。

业务含义：
- 「凭证中的过账日期」= 报表入库基准日（料已进仓储）
- 「在检库存」> 0 = 质检占用、尚未释放到非限制，不可用
- 「非限制使用的估价的库存」= 质检结束后可用量
- 「产品等级」有值 = 质检判定已完成；若仍在检未转非限制 =「质检完未过账」（更严重）

分级（相对 as_of / 今天）：
- 0–2 天：正常跟进
- 3 天：预警
- 4 天：调查原因
- ≥5 天：加急（≥14 天额外标记历史遗留）

升级：产品等级有值且仍在检 → 至少「调查」，并在原天数级别上再抬一级。

后续（预留）：接入独立质检数据表后，不合格/群发结果与在检未释放对不上时再预警。
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from pathlib import Path
from typing import Any

from openpyxl import load_workbook

from .production_link import find_latest_sap_file

LEVELS = (
    ("ok", "正常", 0, 2),
    ("warn", "预警", 3, 3),
    ("investigate", "调查", 4, 4),
    ("urgent", "加急", 5, None),
)

LEVEL_LABELS = {code: label for code, label, _lo, _hi in LEVELS}
LEVEL_ORDER = [code for code, *_ in LEVELS]
LEVEL_RANK = {code: idx for idx, code in enumerate(LEVEL_ORDER)}


def _text(value: Any) -> str:
    return str(value or "").strip()


def _num(value: Any) -> float:
    try:
        if value is None or value == "":
            return 0.0
        return float(value)
    except Exception:
        return 0.0


def _to_date(value: Any) -> date | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if hasattr(value, "date") and callable(value.date):
        try:
            return value.date()
        except Exception:
            pass
    text = _text(value)
    if " " in text:
        text = text.split(" ", 1)[0]
    text = text.replace("/", "-")[:10]
    try:
        return date.fromisoformat(text)
    except Exception:
        return None


def _level_for_age(age_days: int) -> str:
    if age_days <= 2:
        return "ok"
    if age_days == 3:
        return "warn"
    if age_days == 4:
        return "investigate"
    return "urgent"


def _format_product_grade(value: Any) -> str:
    """清洗 SAP 产品等级（常见 '              3.000' → '3'）。"""
    if value is None or value == "":
        return ""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        num = float(value)
        return str(int(num)) if num == int(num) else str(num)
    text = _text(value)
    if not text:
        return ""
    try:
        num = float(text)
        return str(int(num)) if num == int(num) else str(num)
    except Exception:
        return text


def _escalate_for_grade(base_level: str, has_grade: bool) -> tuple[str, list[str]]:
    """质检已完成（有产品等级）但仍在检 → 抬级，至少调查。"""
    if not has_grade:
        return base_level, []
    reasons = ["质检完未过账"]
    idx = LEVEL_RANK.get(base_level, 0)
    idx = max(idx + 1, LEVEL_RANK["investigate"])
    idx = min(idx, len(LEVEL_ORDER) - 1)
    return LEVEL_ORDER[idx], reasons


def _header_map(header_row: tuple[Any, ...] | list[Any]) -> dict[str, int]:
    mapping: dict[str, int] = {}
    for idx, cell in enumerate(header_row or []):
        name = _text(cell)
        if name and name not in mapping:
            mapping[name] = idx
    return mapping


def _col(header_map: dict[str, int], *names: str) -> int | None:
    for name in names:
        if name in header_map:
            return header_map[name]
    return None


def _cell(row: tuple[Any, ...], idx: int | None) -> Any:
    if idx is None or idx >= len(row):
        return None
    return row[idx]


def analyze_fahuo_qi_hold(
    file_path: str | Path,
    as_of: date | None = None,
) -> dict[str, Any]:
    path = Path(file_path)
    as_of = as_of or date.today()

    wb = load_workbook(str(path), read_only=True, data_only=True)
    ws = wb.active
    rows_iter = ws.iter_rows(values_only=True)
    try:
        header = next(rows_iter)
    except StopIteration:
        wb.close()
        return {
            "ok": True,
            "source_file": path.name,
            "as_of": as_of.isoformat(),
            "rows": [],
            "summary": _empty_summary(),
            "charts": _empty_charts(),
            "error": "空文件",
        }

    hm = _header_map(header)
    idx_ws = _col(hm, "工段")
    idx_mat = _col(hm, "物料编号", "物料号")
    idx_date = _col(hm, "凭证中的过账日期", "过账日期")
    idx_old = _col(hm, "旧物料号", "旧物料编号")
    idx_order = _col(hm, "订单号")
    idx_lot = _col(hm, "批号")
    idx_qty = _col(hm, "以录入项单位表示的数量", "数量")
    idx_qi = _col(hm, "在检库存")
    idx_un = _col(hm, "非限制使用的估价的库存", "非限制库存", "非限制")
    idx_plant = _col(hm, "工厂")
    idx_desc = _col(hm, "物料描述")
    idx_loc = _col(hm, "库存地点")
    idx_mrp = _col(hm, "MRP 控制员姓名", "MRP控制员姓名")
    idx_grade = _col(hm, "产品等级")

    if idx_qi is None or idx_date is None:
        wb.close()
        return {
            "ok": False,
            "source_file": path.name,
            "as_of": as_of.isoformat(),
            "rows": [],
            "summary": _empty_summary(),
            "charts": _empty_charts(),
            "error": "缺少「在检库存」或「凭证中的过账日期」列，请确认 FAHUO（ZPPR008 默认布局）",
        }

    detail: list[dict[str, Any]] = []
    for row in rows_iter:
        if not row:
            continue
        qi = _num(_cell(row, idx_qi))
        if qi <= 0:
            continue
        post_date = _to_date(_cell(row, idx_date))
        if not post_date:
            continue
        age = (as_of - post_date).days
        if age < 0:
            age = 0
        base_level = _level_for_age(age)
        product_grade = _format_product_grade(_cell(row, idx_grade))
        has_grade = bool(product_grade)
        # 在检>0 且有产品等级 = 质检判定完成但未转非限制
        qi_done_not_posted = has_grade
        level, reasons = _escalate_for_grade(base_level, qi_done_not_posted)
        un = _num(_cell(row, idx_un))
        qty = _num(_cell(row, idx_qty))
        detail.append(
            {
                "post_date": post_date.isoformat(),
                "age_days": age,
                "base_level": base_level,
                "level": level,
                "level_label": LEVEL_LABELS[level],
                "legacy": age >= 14,
                "product_grade": product_grade,
                "qi_done_not_posted": qi_done_not_posted,
                "reasons": reasons,
                # 预留：独立质检数据表联查后填充（不合格/群发 vs 在检未释放）
                "qi_result_status": None,
                "qi_result_mismatch": False,
                "workshop": _text(_cell(row, idx_ws)),
                "material_no": _text(_cell(row, idx_mat)),
                "old_material_no": _text(_cell(row, idx_old)),
                "lot_no": _text(_cell(row, idx_lot)),
                "order_no": _text(_cell(row, idx_order)),
                "qty": qty,
                "qi_qty": qi,
                "unrestricted_qty": un,
                "plant": _text(_cell(row, idx_plant)),
                "material_desc": _text(_cell(row, idx_desc)),
                "storage_loc": _text(_cell(row, idx_loc)),
                "mrp_controller": _text(_cell(row, idx_mrp)),
            }
        )
    wb.close()

    detail.sort(
        key=lambda r: (
            -int(bool(r["qi_done_not_posted"])),
            -LEVEL_RANK.get(r["level"], 0),
            -r["age_days"],
            -r["qi_qty"],
            r["old_material_no"],
            r["lot_no"],
        )
    )

    by_level: dict[str, dict[str, float]] = {
        code: {"count": 0, "qi_qty": 0.0} for code, *_ in LEVELS
    }
    age_bucket_defs = [
        ("0-2", 0, 2),
        ("3", 3, 3),
        ("4", 4, 4),
        ("5-7", 5, 7),
        ("8-14", 8, 14),
        (">14", 15, None),
    ]
    by_age: dict[str, dict[str, float]] = {
        label: {"count": 0, "qi_qty": 0.0} for label, *_ in age_bucket_defs
    }
    by_workshop: dict[str, dict[str, float]] = defaultdict(lambda: {"count": 0, "qi_qty": 0.0})
    by_product: dict[str, dict[str, float]] = defaultdict(lambda: {"count": 0, "qi_qty": 0.0})

    for row in detail:
        lv = row["level"]
        by_level[lv]["count"] += 1
        by_level[lv]["qi_qty"] += row["qi_qty"]
        age = row["age_days"]
        for label, lo, hi in age_bucket_defs:
            if age < lo:
                continue
            if hi is None or age <= hi:
                by_age[label]["count"] += 1
                by_age[label]["qi_qty"] += row["qi_qty"]
                break
        ws_key = row["workshop"] or "未填工段"
        by_workshop[ws_key]["count"] += 1
        by_workshop[ws_key]["qi_qty"] += row["qi_qty"]
        prod = row["old_material_no"] or row["material_no"] or "未知物料"
        by_product[prod]["count"] += 1
        by_product[prod]["qi_qty"] += row["qi_qty"]

    alert_count = int(
        by_level["warn"]["count"]
        + by_level["investigate"]["count"]
        + by_level["urgent"]["count"]
    )
    alert_qty = (
        by_level["warn"]["qi_qty"]
        + by_level["investigate"]["qi_qty"]
        + by_level["urgent"]["qi_qty"]
    )
    legacy_count = sum(1 for r in detail if r["legacy"])
    legacy_qty = sum(r["qi_qty"] for r in detail if r["legacy"])
    grade_pending_count = sum(1 for r in detail if r["qi_done_not_posted"])
    grade_pending_qty = sum(r["qi_qty"] for r in detail if r["qi_done_not_posted"])

    workshop_top = sorted(
        (
            {"workshop": k, "count": int(v["count"]), "qi_qty": round(v["qi_qty"], 1)}
            for k, v in by_workshop.items()
        ),
        key=lambda x: (-x["qi_qty"], -x["count"], x["workshop"]),
    )[:12]

    product_top = sorted(
        (
            {"product": k, "count": int(v["count"]), "qi_qty": round(v["qi_qty"], 1)}
            for k, v in by_product.items()
        ),
        key=lambda x: (-x["qi_qty"], -x["count"], x["product"]),
    )[:15]

    summary = {
        "total_count": len(detail),
        "total_qi_qty": round(sum(r["qi_qty"] for r in detail), 1),
        "alert_count": alert_count,
        "alert_qi_qty": round(alert_qty, 1),
        "warn_count": int(by_level["warn"]["count"]),
        "warn_qi_qty": round(by_level["warn"]["qi_qty"], 1),
        "investigate_count": int(by_level["investigate"]["count"]),
        "investigate_qi_qty": round(by_level["investigate"]["qi_qty"], 1),
        "urgent_count": int(by_level["urgent"]["count"]),
        "urgent_qi_qty": round(by_level["urgent"]["qi_qty"], 1),
        "ok_count": int(by_level["ok"]["count"]),
        "ok_qi_qty": round(by_level["ok"]["qi_qty"], 1),
        "legacy_count": legacy_count,
        "legacy_qi_qty": round(legacy_qty, 1),
        "grade_pending_count": grade_pending_count,
        "grade_pending_qi_qty": round(grade_pending_qty, 1),
        "max_age_days": max((r["age_days"] for r in detail), default=0),
    }

    charts = {
        "level": [
            {
                "level": code,
                "label": label,
                "count": int(by_level[code]["count"]),
                "qi_qty": round(by_level[code]["qi_qty"], 1),
            }
            for code, label, *_ in LEVELS
        ],
        "age": [
            {
                "bucket": label,
                "count": int(by_age[label]["count"]),
                "qi_qty": round(by_age[label]["qi_qty"], 1),
            }
            for label, *_ in age_bucket_defs
        ],
        "grade_status": [
            {
                "key": "qi_done_not_posted",
                "label": "质检完未过账",
                "count": grade_pending_count,
                "qi_qty": round(grade_pending_qty, 1),
            },
            {
                "key": "qi_pending",
                "label": "质检未出结果",
                "count": len(detail) - grade_pending_count,
                "qi_qty": round(
                    sum(r["qi_qty"] for r in detail if not r["qi_done_not_posted"]),
                    1,
                ),
            },
        ],
        "workshop_top": workshop_top,
        "product_top": product_top,
    }

    return {
        "ok": True,
        "source_file": path.name,
        "source_path": str(path),
        "as_of": as_of.isoformat(),
        "thresholds": {
            "ok": "0-2天 正常跟进",
            "warn": "3天 预警",
            "investigate": "4天 调查原因",
            "urgent": "≥5天 加急（≥14天历史遗留）",
            "grade": "产品等级有值=质检完成；仍在检→至少调查（质检完未过账）",
            "qi_table": "后续接入质检数据表：不合格/群发结果与在检未释放对不上时再预警",
        },
        "summary": summary,
        "charts": charts,
        "rows": detail,
    }


def _empty_summary() -> dict[str, Any]:
    return {
        "total_count": 0,
        "total_qi_qty": 0,
        "alert_count": 0,
        "alert_qi_qty": 0,
        "warn_count": 0,
        "warn_qi_qty": 0,
        "investigate_count": 0,
        "investigate_qi_qty": 0,
        "urgent_count": 0,
        "urgent_qi_qty": 0,
        "ok_count": 0,
        "ok_qi_qty": 0,
        "legacy_count": 0,
        "legacy_qi_qty": 0,
        "grade_pending_count": 0,
        "grade_pending_qi_qty": 0,
        "max_age_days": 0,
    }


def _empty_charts() -> dict[str, Any]:
    return {
        "level": [],
        "age": [],
        "grade_status": [],
        "workshop_top": [],
        "product_top": [],
    }


def build_qi_hold_report(
    repo_root: str | Path,
    fahuo_path: str | Path | None = None,
    as_of: date | None = None,
) -> dict[str, Any]:
    root = Path(repo_root)
    file_path = Path(fahuo_path) if fahuo_path else find_latest_sap_file(root, "FAHUO_")
    if not file_path or not Path(file_path).exists():
        return {
            "ok": False,
            "source_file": "",
            "as_of": (as_of or date.today()).isoformat(),
            "rows": [],
            "summary": _empty_summary(),
            "charts": _empty_charts(),
            "error": "未找到 FAHUO_*.XLSX，请先完成 ZPPR008 默认布局导出",
        }
    return analyze_fahuo_qi_hold(file_path, as_of=as_of)
