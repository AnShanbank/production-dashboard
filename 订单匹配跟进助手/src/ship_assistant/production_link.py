"""拼混(PINHUN) / 日产量(CHANLIANG) 与船样订单的关联。

关联键（已实测）：
- 船样 blend_order_nos ↔ PINHUN 拼混单号
- PINHUN 订单号 ↔ CHANLIANG 订单号（生产订单）
- 船样 lot_nos ↔ CHANLIANG 批号（直连补充）
"""
from __future__ import annotations

import json
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Any

from openpyxl import load_workbook

BLEND_TABLE = "blend_daily"
PRODUCTION_TABLE = "production_daily"
META_TABLE = "production_import_meta"


def _text(value: Any) -> str:
    return str(value or "").strip()


def _num(value: Any) -> float:
    try:
        if value is None or value == "":
            return 0.0
        return float(value)
    except Exception:
        return 0.0


def _date_text(value: Any) -> str:
    if value is None or value == "":
        return ""
    if hasattr(value, "isoformat"):
        try:
            return value.isoformat()[:10]
        except Exception:
            pass
    text = _text(value)
    if " " in text:
        text = text.split(" ", 1)[0]
    return text[:10]


def _parse_json_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [_text(item) for item in value if _text(item)]
    text = _text(value)
    if not text or text in ("[]", "null", "None"):
        return []
    if text.startswith("["):
        try:
            raw = json.loads(text)
            if isinstance(raw, list):
                return [_text(item) for item in raw if _text(item)]
        except Exception:
            pass
    return [text]


def ensure_production_tables(conn: sqlite3.Connection) -> None:
    conn.executescript(
        f"""
        CREATE TABLE IF NOT EXISTS {META_TABLE} (
            source_type TEXT PRIMARY KEY,
            source_file_name TEXT NOT NULL,
            source_file_path TEXT,
            imported_at TEXT NOT NULL,
            row_count INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS {BLEND_TABLE} (
            blend_order_no TEXT NOT NULL,
            plant_code TEXT,
            material_no TEXT,
            old_material_no TEXT,
            batch_no TEXT,
            workshop TEXT,
            start_date TEXT,
            finish_date TEXT,
            tank_qty REAL,
            plan_qty REAL,
            prod_order_no TEXT,
            remaining_qty REAL,
            occupied_qty REAL,
            approval_status TEXT,
            material_desc TEXT,
            source_file_name TEXT,
            imported_at TEXT,
            PRIMARY KEY (blend_order_no)
        );

        CREATE TABLE IF NOT EXISTS {PRODUCTION_TABLE} (
            row_id INTEGER PRIMARY KEY AUTOINCREMENT,
            posting_date TEXT,
            warehouse TEXT,
            workshop TEXT,
            old_material_no TEXT,
            batch_no TEXT,
            qty REAL,
            prod_order_no TEXT,
            plant_code TEXT,
            material_desc TEXT,
            order_type TEXT,
            source_file_name TEXT,
            imported_at TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_blend_prod_order
            ON {BLEND_TABLE}(prod_order_no);
        CREATE INDEX IF NOT EXISTS idx_blend_old_batch
            ON {BLEND_TABLE}(old_material_no, batch_no);
        CREATE INDEX IF NOT EXISTS idx_prod_order
            ON {PRODUCTION_TABLE}(prod_order_no);
        CREATE INDEX IF NOT EXISTS idx_prod_old_batch
            ON {PRODUCTION_TABLE}(old_material_no, batch_no);
        """
    )


def _header_map(headers: list[str]) -> dict[str, int]:
    result: dict[str, int] = {}
    for idx, header in enumerate(headers):
        key = _text(header)
        if key and key not in result:
            result[key] = idx
    return result


def _cell(row: tuple[Any, ...], header_map: dict[str, int], *names: str) -> Any:
    for name in names:
        idx = header_map.get(name)
        if idx is not None and idx < len(row):
            return row[idx]
    return None


def find_latest_sap_file(repo_root: str | Path, prefix: str) -> Path | None:
    export_dir = Path(repo_root) / "1.数据源" / "SAP导出"
    if not export_dir.exists():
        return None
    prefix_u = prefix.upper()
    matches = sorted(
        [
            path
            for path in export_dir.iterdir()
            if path.is_file()
            and path.suffix.lower() in (".xlsx", ".xlsm", ".xls")
            and path.name.upper().startswith(prefix_u)
            and not (
                (rest := path.name[len(prefix) :])
                and rest[:1].isascii()
                and rest[:1].isalpha()
            )
        ],
        key=lambda item: item.stat().st_mtime,
        reverse=True,
    )
    return matches[0] if matches else None


def import_pinhun_file(conn: sqlite3.Connection, xlsx_path: str | Path) -> dict[str, Any]:
    ensure_production_tables(conn)
    path = Path(xlsx_path)
    workbook = load_workbook(filename=str(path), read_only=True, data_only=True)
    worksheet = workbook[workbook.sheetnames[0]]
    rows_iter = worksheet.iter_rows(values_only=True)
    header_row = next(rows_iter, None)
    if not header_row:
        workbook.close()
        return {"source_type": "PINHUN", "row_count": 0, "source_file_name": path.name}

    header_map = _header_map([_text(cell) for cell in header_row])
    now = datetime.now().isoformat(timespec="seconds")
    records: list[tuple[Any, ...]] = []
    for row in rows_iter:
        if not row:
            continue
        blend_no = _text(_cell(row, header_map, "拼混单号"))
        if not blend_no:
            continue
        records.append(
            (
                blend_no,
                _text(_cell(row, header_map, "工厂")),
                _text(_cell(row, header_map, "物料编号")),
                _text(_cell(row, header_map, "旧物料号")),
                _text(_cell(row, header_map, "批号")),
                _text(_cell(row, header_map, "工段描述", "生产管理员")),
                _date_text(_cell(row, header_map, "基本开始日期")),
                _date_text(_cell(row, header_map, "基本完成日期")),
                _num(_cell(row, header_map, "单罐数量")),
                _num(_cell(row, header_map, "总计划量")),
                _text(_cell(row, header_map, "订单号")),
                _num(_cell(row, header_map, "剩余可占用数量")),
                _num(_cell(row, header_map, "占用数量")),
                _text(_cell(row, header_map, "审批状态(A-无需审批/B-需审批/C-审批通过/D-拒绝审批)", "审批状态")),
                _text(_cell(row, header_map, "物料描述")),
                path.name,
                now,
            )
        )
    workbook.close()

    conn.execute(f"DELETE FROM {BLEND_TABLE}")
    conn.executemany(
        f"""
        INSERT OR REPLACE INTO {BLEND_TABLE} (
            blend_order_no, plant_code, material_no, old_material_no, batch_no,
            workshop, start_date, finish_date, tank_qty, plan_qty, prod_order_no,
            remaining_qty, occupied_qty, approval_status, material_desc,
            source_file_name, imported_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        records,
    )
    conn.execute(
        f"""
        INSERT INTO {META_TABLE} (source_type, source_file_name, source_file_path, imported_at, row_count)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(source_type) DO UPDATE SET
            source_file_name = excluded.source_file_name,
            source_file_path = excluded.source_file_path,
            imported_at = excluded.imported_at,
            row_count = excluded.row_count
        """,
        ("PINHUN", path.name, str(path), now, len(records)),
    )
    conn.commit()
    return {
        "source_type": "PINHUN",
        "source_file_name": path.name,
        "source_file_path": str(path),
        "row_count": len(records),
        "imported_at": now,
    }


def import_chanliang_file(conn: sqlite3.Connection, xlsx_path: str | Path) -> dict[str, Any]:
    ensure_production_tables(conn)
    path = Path(xlsx_path)
    workbook = load_workbook(filename=str(path), read_only=True, data_only=True)
    worksheet = workbook[workbook.sheetnames[0]]
    rows_iter = worksheet.iter_rows(values_only=True)
    header_row = next(rows_iter, None)
    if not header_row:
        workbook.close()
        return {"source_type": "CHANLIANG", "row_count": 0, "source_file_name": path.name}

    header_map = _header_map([_text(cell) for cell in header_row])
    now = datetime.now().isoformat(timespec="seconds")
    records: list[tuple[Any, ...]] = []
    for row in rows_iter:
        if not row:
            continue
        old_material = _text(_cell(row, header_map, "旧物料号"))
        batch_no = _text(_cell(row, header_map, "批号"))
        prod_order = _text(_cell(row, header_map, "订单号"))
        qty = _num(_cell(row, header_map, "以录入项单位表示的数量", "数量"))
        if not old_material and not prod_order:
            continue
        if qty == 0 and not batch_no:
            continue
        records.append(
            (
                _date_text(_cell(row, header_map, "凭证中的过账日期", "过账日期")),
                _text(_cell(row, header_map, "库存地点")),
                _text(_cell(row, header_map, "工段")),
                old_material,
                batch_no,
                qty,
                prod_order,
                _text(_cell(row, header_map, "工厂")),
                _text(_cell(row, header_map, "物料描述")),
                _text(_cell(row, header_map, "订单类型")),
                path.name,
                now,
            )
        )
    workbook.close()

    conn.execute(f"DELETE FROM {PRODUCTION_TABLE}")
    conn.executemany(
        f"""
        INSERT INTO {PRODUCTION_TABLE} (
            posting_date, warehouse, workshop, old_material_no, batch_no, qty,
            prod_order_no, plant_code, material_desc, order_type,
            source_file_name, imported_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        records,
    )
    conn.execute(
        f"""
        INSERT INTO {META_TABLE} (source_type, source_file_name, source_file_path, imported_at, row_count)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(source_type) DO UPDATE SET
            source_file_name = excluded.source_file_name,
            source_file_path = excluded.source_file_path,
            imported_at = excluded.imported_at,
            row_count = excluded.row_count
        """,
        ("CHANLIANG", path.name, str(path), now, len(records)),
    )
    conn.commit()
    return {
        "source_type": "CHANLIANG",
        "source_file_name": path.name,
        "source_file_path": str(path),
        "row_count": len(records),
        "imported_at": now,
    }


def import_latest_production(
    main_db_path: str | Path,
    repo_root: str | Path,
    pinhun_path: str | Path | None = None,
    chanliang_path: str | Path | None = None,
) -> dict[str, Any]:
    root = Path(repo_root)
    db_path = Path(main_db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)

    pin_file = Path(pinhun_path) if pinhun_path else find_latest_sap_file(root, "PINHUN_")
    chan_file = Path(chanliang_path) if chanliang_path else find_latest_sap_file(root, "CHANLIANG_")

    results: dict[str, Any] = {"ok": True, "imports": []}
    with sqlite3.connect(str(db_path)) as conn:
        conn.row_factory = sqlite3.Row
        ensure_production_tables(conn)
        if pin_file and pin_file.exists():
            results["imports"].append(import_pinhun_file(conn, pin_file))
        else:
            results["imports"].append(
                {"source_type": "PINHUN", "row_count": 0, "error": "未找到 PINHUN 文件"}
            )
        if chan_file and chan_file.exists():
            results["imports"].append(import_chanliang_file(conn, chan_file))
        else:
            results["imports"].append(
                {"source_type": "CHANLIANG", "row_count": 0, "error": "未找到 CHANLIANG 文件"}
            )
        results["meta"] = get_production_meta(conn)
    return results


def get_production_meta(conn: sqlite3.Connection) -> dict[str, Any]:
    ensure_production_tables(conn)
    rows = conn.execute(f"SELECT * FROM {META_TABLE}").fetchall()
    meta = {row["source_type"]: dict(row) for row in rows}
    blend_count = conn.execute(f"SELECT COUNT(*) FROM {BLEND_TABLE}").fetchone()[0]
    prod_count = conn.execute(f"SELECT COUNT(*) FROM {PRODUCTION_TABLE}").fetchone()[0]
    return {
        "sources": meta,
        "blend_count": blend_count,
        "production_count": prod_count,
    }


def _blend_rows_by_nos(conn: sqlite3.Connection, blend_nos: list[str]) -> list[dict[str, Any]]:
    if not blend_nos:
        return []
    placeholders = ",".join("?" for _ in blend_nos)
    rows = conn.execute(
        f"SELECT * FROM {BLEND_TABLE} WHERE blend_order_no IN ({placeholders})",
        blend_nos,
    ).fetchall()
    return [dict(row) for row in rows]


def _production_by_prod_orders(
    conn: sqlite3.Connection, prod_orders: list[str], limit: int = 40
) -> list[dict[str, Any]]:
    clean = [_text(item) for item in prod_orders if _text(item)]
    if not clean:
        return []
    placeholders = ",".join("?" for _ in clean)
    rows = conn.execute(
        f"""
        SELECT posting_date, warehouse, workshop, old_material_no, batch_no, qty,
               prod_order_no, plant_code, material_desc, order_type
        FROM {PRODUCTION_TABLE}
        WHERE prod_order_no IN ({placeholders})
        ORDER BY posting_date DESC, row_id DESC
        LIMIT ?
        """,
        clean + [limit],
    ).fetchall()
    return [dict(row) for row in rows]


def _production_by_lots(
    conn: sqlite3.Connection,
    old_material_no: str,
    lot_nos: list[str],
    limit: int = 40,
) -> list[dict[str, Any]]:
    old = _text(old_material_no)
    lots = [_text(item) for item in lot_nos if _text(item)]
    if not old or not lots:
        return []
    placeholders = ",".join("?" for _ in lots)
    rows = conn.execute(
        f"""
        SELECT posting_date, warehouse, workshop, old_material_no, batch_no, qty,
               prod_order_no, plant_code, material_desc, order_type
        FROM {PRODUCTION_TABLE}
        WHERE old_material_no = ? AND batch_no IN ({placeholders})
        ORDER BY posting_date DESC, row_id DESC
        LIMIT ?
        """,
        [old] + lots + [limit],
    ).fetchall()
    return [dict(row) for row in rows]


def _sum_qty(rows: list[dict[str, Any]], key: str = "qty") -> float:
    total = 0.0
    for row in rows:
        total += _num(row.get(key))
    return round(total, 3)


def _blend_line_qty(row: dict[str, Any]) -> float:
    """单行拼混可挂接量：优先「单罐数量」。

    PINHUN 一行 = 一罐；「总计划量」是整票拼混目标（如 5 罐×1000=5000），
    会在多行上重复出现。对订单多拼混单汇总时必须加单罐，不能加总计划
    （否则会把 5000 乘成 5 倍）。
    """
    tank = _num(row.get("tank_qty"))
    if tank > 0:
        return tank
    return _num(row.get("plan_qty"))


def _blend_campaign_plan_qty(blends: list[dict[str, Any]]) -> float:
    """整票拼混目标：取各挂接行「总计划量」的最大唯一值之和（按总计划量去重）。

    同一 5000kg 目标拆成 5 罐时，行上总计划量相同，只计一次；
    若挂接不同目标的多张拼混单，则把不同总计划量相加。
    """
    unique_plans: set[float] = set()
    for row in blends:
        plan = round(_num(row.get("plan_qty")), 3)
        if plan > 0:
            unique_plans.add(plan)
    return round(sum(unique_plans), 3)


def _parse_day(value: Any) -> str:
    text = _date_text(value)
    return text[:10] if text else ""


def _day_diff(later: str, earlier: str) -> int | None:
    if not later or not earlier:
        return None
    try:
        from datetime import date as _date

        return (_date.fromisoformat(later[:10]) - _date.fromisoformat(earlier[:10])).days
    except Exception:
        return None


_EVENT_TIEBREAK = {
    "order_create": 5,
    "sap_inbound": 10,
    "blend": 20,
    "blend_start": 21,
    "blend_finish": 22,
    "occupy_blend_plan": 30,
    "primary_gap": 32,
    "primary_pending": 32,
    "primary_finished_wait_ship": 33,
    "occupy_stock": 38,
    "occupy_finished": 40,
    "matched_to_order": 35,
    "shipped": 50,
    "released": 55,
}


def _append_process_spans(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    spans: list[dict[str, Any]] = []
    for idx in range(1, len(events)):
        prev = events[idx - 1]
        curr = events[idx]
        spans.append(
            {
                "from_key": prev.get("key"),
                "to_key": curr.get("key"),
                "from_label": prev.get("label"),
                "to_label": curr.get("label"),
                "days": _day_diff(curr.get("date") or "", prev.get("date") or ""),
            }
        )
    return spans


def _primary_match_pending(order: dict[str, Any]) -> dict[str, Any] | None:
    """一次匹配二次未匹配：对象不固定。

    - 一次匹配到成品 → 等发货即可，不必再二次
    - 一次匹配到拼混计划 → 拼混完成后再二次匹配成品
    """
    first_gap = _num(order.get("first_match_second_unmatch_qty"))
    if first_gap <= 0:
        return None
    match_date = _parse_day(order.get("match_date"))
    primary_since = _parse_day(
        order.get("primary_since_snapshot") or order.get("first_seen_snapshot") or order.get("match_date")
    )
    day = primary_since or match_date
    if not day:
        return None

    stock_qty = _num(order.get("inventory_reserved_qty"))
    blend_qty = _num(order.get("blend_plan_reserved_qty"))
    blend_nos = _parse_json_list(order.get("blend_order_nos"))
    has_blend_hint = blend_qty > 0 or bool(blend_nos) or bool(order.get("has_blend_order"))

    if stock_qty > 0 and blend_qty <= 0:
        kind = "finished"
    elif blend_qty > 0 or (has_blend_hint and stock_qty <= 0):
        kind = "blend"
    elif stock_qty > 0:
        kind = "finished"
    else:
        # 字段已空时：无拼混挂接则按成品口径——等发货即可
        kind = "blend" if has_blend_hint else "finished"

    if kind == "finished":
        return {
            "key": "primary_finished_wait_ship",
            "label": "一次匹配成品待发货",
            "date": day,
            "qty": first_gap,
            "kind": "finished",
            "detail": "一次匹配到成品，等发货即可（不必再走二次匹配）",
            "path_label": "一次匹配成品待发",
        }
    return {
        "key": "primary_pending",
        "label": "一次匹配拼混待二次",
        "date": day,
        "qty": first_gap,
        "kind": "blend",
        "detail": "一次匹配到拼混计划，拼混完成后再二次匹配成品",
        "path_label": "一次匹配拼混待二次",
    }


def _occupation_dates(order: dict[str, Any]) -> dict[str, Any]:
    """占用字段严格按船样列映射。

    - blend_plan_reserved_qty → 占用拼混计划
    - inventory_reserved_qty → 成品库占用
    - second_reserved_qty / finished_unshipped_qty → 二次占用（成品待发）
    - first_match_second_unmatch_qty → 一次匹配待跟进（成品=等发货；拼混=待二次）
    """
    match_date = _parse_day(order.get("match_date"))
    primary_since = _parse_day(
        order.get("primary_since_snapshot") or order.get("first_seen_snapshot") or order.get("match_date")
    )
    ready_since = _parse_day(order.get("ready_since_snapshot") or order.get("match_date"))
    if not match_date and primary_since:
        match_date = primary_since

    blend_qty = _num(order.get("blend_plan_reserved_qty"))
    stock_qty = _num(order.get("inventory_reserved_qty"))
    second_qty = _num(order.get("second_reserved_qty"))
    finished_qty = _num(order.get("finished_unshipped_qty"))
    matched_qty = _num(order.get("matched_unshipped_qty"))
    secondary_qty = second_qty if second_qty > 0 else finished_qty

    occupy_blend_date = (primary_since or match_date) if blend_qty > 0 else ""
    occupy_stock_date = (ready_since or match_date) if stock_qty > 0 else ""
    occupy_secondary_date = (ready_since or match_date) if secondary_qty > 0 else ""
    primary_pending = _primary_match_pending(order)

    stage = _text(order.get("stage_name") or order.get("business_stage"))
    if (
        not occupy_blend_date
        and not occupy_stock_date
        and not occupy_secondary_date
        and matched_qty > 0
        and (("成品" in stage) or ("二次" in stage))
    ):
        occupy_secondary_date = ready_since or match_date
        secondary_qty = matched_qty

    fallback_match = bool(
        match_date
        and not occupy_blend_date
        and not occupy_stock_date
        and not occupy_secondary_date
        and not primary_pending
        and matched_qty > 0
    )

    return {
        "match_date": match_date or None,
        "occupy_blend_date": occupy_blend_date or None,
        "occupy_stock_date": occupy_stock_date or None,
        "occupy_finished_date": occupy_secondary_date or occupy_stock_date or None,
        "occupy_secondary_date": occupy_secondary_date or None,
        "primary_gap_date": (primary_pending or {}).get("date"),
        "primary_pending": primary_pending,
        "occupy_blend_qty": blend_qty if occupy_blend_date else 0.0,
        "occupy_stock_qty": stock_qty if occupy_stock_date else 0.0,
        "occupy_finished_qty": secondary_qty if occupy_secondary_date else (stock_qty if occupy_stock_date else 0.0),
        "occupy_secondary_qty": secondary_qty if occupy_secondary_date else 0.0,
        "primary_gap_qty": (primary_pending or {}).get("qty") or 0.0,
        "fallback_match": fallback_match,
        "matched_qty": matched_qty,
    }


def _outcome_event(order: dict[str, Any]) -> dict[str, Any] | None:
    """匹配订单后的去向：已发货 / 释放重匹配（质量等问题释放后可再匹配）。"""
    stage = _text(order.get("stage_name") or order.get("business_stage"))
    tags = " ".join(str(t) for t in (order.get("event_tags") or []))
    verify = order.get("disappearance_verification") or {}
    disposition = _text(verify.get("disposition") if isinstance(verify, dict) else "")
    shipped_qty = _num(order.get("posted_shipped_qty") or order.get("shipped_qty"))
    unshipped = _num(order.get("unshipped_qty"))
    match_date = _parse_day(order.get("match_date"))
    snap = _parse_day(order.get("snapshot_date") or order.get("ready_since_snapshot") or order.get("match_date"))

    is_shipped = (
        stage in ("已发货", "已确认已发货")
        or disposition == "shipped"
        or ("判定已发货" in tags)
        or (shipped_qty > 0 and unshipped <= 1e-6 and matched_qty_or_shipped(order, shipped_qty))
    )
    is_released = (
        stage in ("释放重匹配", "已确认重新匹配")
        or disposition == "rematch"
        or ("判定释放重匹配" in tags)
        or ("释放后重新匹配" in tags)
    )
    if is_shipped:
        return {
            "key": "shipped",
            "label": "已发货",
            "date": snap or match_date or "",
            "qty": shipped_qty or _num(order.get("sales_order_qty")) or _num(order.get("matched_unshipped_qty")),
            "detail": "匹配订单料已发货（或快照消失经交货单确认）",
        }
    if is_released:
        return {
            "key": "released",
            "label": "释放重匹配",
            "date": snap or match_date or "",
            "qty": _num(order.get("matched_unshipped_qty") or order.get("unshipped_qty")),
            "detail": "曾占用后释放（质量等问题），可再匹配其他订单",
        }
    return None


def matched_qty_or_shipped(order: dict[str, Any], shipped_qty: float) -> bool:
    total = _num(order.get("sales_order_qty"))
    if total > 0:
        return shipped_qty >= total - 1e-6
    return shipped_qty > 0


def _inbound_blend_check(inbound_qty: float, blend_qty: float, inbound_date: str, blend_date: str) -> dict[str, Any]:
    """入库与粉碎是否对上（数量 + 关联）。"""
    gap = round(blend_qty - inbound_qty, 3) if (blend_qty or inbound_qty) else None
    linked = bool(inbound_qty > 0 and blend_qty > 0)
    qty_ok = linked and abs(gap or 0) <= 1.0
    date_gap = _day_diff(blend_date, inbound_date) if inbound_date and blend_date else None
    if not linked:
        status = "未同时命中"
        note = "缺入库或缺粉碎挂接，无法对照"
    elif qty_ok:
        status = "数量匹配"
        note = "单罐与 SAP 入库量基本一致"
    else:
        status = "数量偏差"
        note = f"粉碎单罐比入库多 {gap} kg" if (gap or 0) > 0 else f"入库比粉碎单罐多 {abs(gap or 0)} kg"
    return {
        "linked": linked,
        "qty_ok": qty_ok,
        "status": status,
        "note": note,
        "qty_gap": gap,
        "inbound_to_blend_days": date_gap,
    }


def _build_lifecycle_cycles(
    inbound_date: str,
    blend_date: str,
    occupy_blend_date: str | None,
    occupy_finished_date: str | None,
    match_date: str | None,
    outcome_date: str | None = None,
    create_date: str | None = None,
) -> dict[str, Any]:
    occupy_any = occupy_blend_date or occupy_finished_date or match_date or ""
    end_date = outcome_date or occupy_any
    created = create_date or ""
    inbound_to_blend = _day_diff(blend_date, inbound_date) if inbound_date and blend_date else None
    return {
        "create_to_inbound_days": _day_diff(inbound_date, created) if created and inbound_date else None,
        "create_to_occupy_days": _day_diff(occupy_any, created) if created and occupy_any else None,
        "create_to_outcome_days": _day_diff(end_date, created) if created and outcome_date else None,
        "inbound_to_blend_days": inbound_to_blend,
        "blend_to_occupy_plan_days": _day_diff(occupy_blend_date or "", blend_date) if occupy_blend_date and blend_date else None,
        "occupy_plan_to_finished_days": _day_diff(occupy_finished_date or "", occupy_blend_date or "")
        if occupy_finished_date and occupy_blend_date
        else None,
        "inbound_to_occupy_days": _day_diff(occupy_any, inbound_date) if occupy_any and inbound_date else None,
        "blend_to_occupy_days": _day_diff(occupy_any, blend_date) if occupy_any and blend_date else None,
        "occupy_to_outcome_days": _day_diff(end_date, occupy_any) if outcome_date and occupy_any else None,
        "inbound_to_match_days": _day_diff(occupy_any, inbound_date) if occupy_any and inbound_date else None,
        "blend_to_match_days": _day_diff(occupy_any, blend_date) if occupy_any and blend_date else None,
        "blend_to_inbound_days": _day_diff(inbound_date, blend_date) if inbound_date and blend_date else None,
    }


def _order_create_event(order: dict[str, Any]) -> dict[str, Any] | None:
    created = _parse_day(order.get("order_created_date"))
    if not created:
        return None
    qty = _num(order.get("sales_order_qty")) or _num(order.get("matched_unshipped_qty")) or _num(order.get("unshipped_qty"))
    return {
        "key": "order_create",
        "label": "销售订单创建",
        "date": created,
        "qty": qty if qty > 0 else None,
        "detail": "船样「订单创建日期」· OTD 起点",
    }


def _sort_lifecycle_events(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """按实际日期排序；同日再用软优先级（入库/粉碎/占用/发货），不强制唯一工序。"""
    return sorted(
        events,
        key=lambda item: (
            item.get("date") or "9999",
            _EVENT_TIEBREAK.get(str(item.get("key") or ""), 99),
        ),
    )


def _append_occupation_and_outcome_events(
    events: list[dict[str, Any]],
    occupation: dict[str, Any],
    order: dict[str, Any],
    default_qty: float,
) -> dict[str, Any] | None:
    if occupation.get("occupy_blend_date"):
        events.append(
            {
                "key": "occupy_blend_plan",
                "label": "占用拼混计划",
                "date": occupation["occupy_blend_date"],
                "qty": occupation["occupy_blend_qty"],
                "detail": "船样「拼混计划占用数量」",
            }
        )
    if occupation.get("occupy_stock_date"):
        events.append(
            {
                "key": "occupy_stock",
                "label": "成品库占用",
                "date": occupation["occupy_stock_date"],
                "qty": occupation["occupy_stock_qty"],
                "detail": "船样「库存占用数量」",
            }
        )
    if occupation.get("occupy_secondary_date"):
        events.append(
            {
                "key": "occupy_finished",
                "label": "二次占用(成品待发)",
                "date": occupation["occupy_secondary_date"],
                "qty": occupation["occupy_secondary_qty"],
                "detail": "船样「二次占用数量/成品待发」",
            }
        )
    if occupation.get("primary_pending"):
        pending = occupation["primary_pending"]
        events.append(
            {
                "key": pending.get("key") or "primary_pending",
                "label": pending.get("label") or "一次匹配待跟进",
                "date": pending.get("date"),
                "qty": pending.get("qty"),
                "detail": pending.get("detail") or "",
            }
        )
    elif occupation.get("primary_gap_date"):
        events.append(
            {
                "key": "primary_pending",
                "label": "一次匹配拼混待二次",
                "date": occupation["primary_gap_date"],
                "qty": occupation["primary_gap_qty"],
                "detail": "一次匹配到拼混计划，拼混完成后再二次匹配成品",
            }
        )
    if occupation.get("fallback_match") and occupation.get("match_date"):
        events.append(
            {
                "key": "matched_to_order",
                "label": "匹配进销售单",
                "date": occupation["match_date"],
                "qty": occupation.get("matched_qty") or default_qty,
                "detail": f"匹配日期 {occupation['match_date']}",
            }
        )
    outcome = _outcome_event(order)
    if outcome and outcome.get("date"):
        events.append(outcome)
    return outcome


def build_batch_lifecycles(
    order: dict[str, Any],
    blends: list[dict[str, Any]],
    production: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """按挂接拼混单/批号构建「生产对照 + 订单占用去向」时间轴。

    本模块要看的是：
    1) 产量入库与拼混粉碎是否对得上；
    2) 料被订单占用时走拼混计划还是成品（路径灵活，与船样阶段一致）；
    3) 匹配订单后是否已发货，或占用后因质量等问题释放重匹配。
    """
    occupation = _occupation_dates(order)
    match_date = occupation["match_date"]
    occupy_blend_date = occupation["occupy_blend_date"]
    occupy_finished_date = occupation["occupy_finished_date"]
    create_event = _order_create_event(order)
    create_date = (create_event or {}).get("date") or ""

    prod_by_po: dict[str, list[dict[str, Any]]] = {}
    prod_by_batch: dict[str, list[dict[str, Any]]] = {}
    for row in production:
        po = _text(row.get("prod_order_no"))
        batch = _text(row.get("batch_no"))
        if po:
            prod_by_po.setdefault(po, []).append(row)
        if batch:
            prod_by_batch.setdefault(batch, []).append(row)

    lifecycles: list[dict[str, Any]] = []
    for blend in blends:
        blend_no = _text(blend.get("blend_order_no"))
        blend_batch = _text(blend.get("batch_no"))
        prod_order = _text(blend.get("prod_order_no"))
        tank_qty = _blend_line_qty(blend)
        start_date = _parse_day(blend.get("start_date"))
        finish_date = _parse_day(blend.get("finish_date"))
        blend_date = start_date or finish_date

        posts = list(prod_by_po.get(prod_order, []))
        if not posts and blend_batch:
            posts = list(prod_by_batch.get(blend_batch, []))

        inbound_date = ""
        inbound_qty = 0.0
        inbound_batches: list[str] = []
        for post in sorted(posts, key=lambda item: _parse_day(item.get("posting_date")) or "9999"):
            day = _parse_day(post.get("posting_date"))
            if not inbound_date and day:
                inbound_date = day
            inbound_qty += _num(post.get("qty"))
            bno = _text(post.get("batch_no"))
            if bno and bno not in inbound_batches:
                inbound_batches.append(bno)

        events: list[dict[str, Any]] = []
        if create_event:
            events.append(dict(create_event))
        if inbound_date:
            events.append(
                {
                    "key": "sap_inbound",
                    "label": "产量入库",
                    "date": inbound_date,
                    "qty": round(inbound_qty, 3),
                    "detail": (
                        f"SAP/CHANLIANG 半成品入库 · 生产订单号 {prod_order}"
                        + (f" / 批号 {'、'.join(inbound_batches[:3])}" if inbound_batches else "")
                        + "（CHANLIANG「订单号」，非交货单号；本笔常与船样「订单号」同号）"
                    ).strip(),
                }
            )
        if blend_date:
            blend_detail_parts = [f"拼混单 {blend_no}"] if blend_no else []
            if start_date and finish_date and finish_date != start_date:
                blend_detail_parts.append(f"完成 {finish_date}")
            events.append(
                {
                    "key": "blend",
                    "label": "拼混粉碎",
                    "date": blend_date,
                    "qty": tank_qty,
                    "detail": " · ".join(blend_detail_parts) or "PINHUN",
                }
            )

        outcome = _append_occupation_and_outcome_events(events, occupation, order, tank_qty)
        events = _sort_lifecycle_events(events)
        spans = _append_process_spans(events)
        check = _inbound_blend_check(inbound_qty, tank_qty, inbound_date, blend_date or "")
        cycles = _build_lifecycle_cycles(
            inbound_date,
            blend_date or "",
            occupy_blend_date,
            occupy_finished_date,
            match_date,
            (outcome or {}).get("date"),
            create_date,
        )
        notes: list[str] = []
        if check["status"] != "数量匹配" and check["linked"]:
            notes.append(check["note"])
        if not check["linked"]:
            notes.append(check["note"])

        occupy_path = []
        if occupy_blend_date:
            occupy_path.append("拼混计划")
        if occupation.get("occupy_stock_date"):
            occupy_path.append("成品库")
        if occupation.get("occupy_secondary_date"):
            occupy_path.append("二次占用")
        if occupation.get("primary_pending"):
            occupy_path.append(occupation["primary_pending"].get("path_label") or "一次匹配待跟进")
        elif occupation.get("primary_gap_date"):
            occupy_path.append("一次匹配拼混待二次")
        if occupation.get("fallback_match"):
            occupy_path.append("匹配")

        lifecycles.append(
            {
                "blend_order_no": blend_no,
                "blend_batch_no": blend_batch,
                "prod_order_no": prod_order,
                "old_material_no": _text(blend.get("old_material_no") or order.get("old_material_no")),
                "tank_qty": tank_qty,
                "inbound_date": inbound_date or None,
                "inbound_qty": round(inbound_qty, 3),
                "inbound_batch_nos": inbound_batches,
                "blend_start_date": start_date or None,
                "blend_finish_date": finish_date or None,
                "match_date": match_date or None,
                "occupy_blend_date": occupy_blend_date,
                "occupy_finished_date": occupy_finished_date,
                "occupy_path": occupy_path,
                "outcome": (outcome or {}).get("key"),
                "match_check": check,
                "events": events,
                "spans": spans,
                "notes": notes,
                "warnings": notes,
                "cycles": cycles,
            }
        )

    if not lifecycles and production:
        lot_nos = _parse_json_list(order.get("lot_nos"))
        batch_nos = _parse_json_list(order.get("batch_nos"))
        target_batches = lot_nos or batch_nos
        grouped: dict[str, list[dict[str, Any]]] = {}
        for row in production:
            bno = _text(row.get("batch_no"))
            if target_batches and bno not in target_batches:
                continue
            grouped.setdefault(bno or _text(row.get("prod_order_no")) or "unknown", []).append(row)
        for batch_key, posts in grouped.items():
            posts_sorted = sorted(posts, key=lambda item: _parse_day(item.get("posting_date")) or "9999")
            inbound_date = _parse_day(posts_sorted[0].get("posting_date")) if posts_sorted else ""
            inbound_qty = round(sum(_num(item.get("qty")) for item in posts_sorted), 3)
            events: list[dict[str, Any]] = []
            if create_event:
                events.append(dict(create_event))
            if inbound_date:
                events.append(
                    {
                        "key": "sap_inbound",
                        "label": "产量入库",
                        "date": inbound_date,
                        "qty": inbound_qty,
                        "detail": f"SAP/CHANLIANG · 批号 {batch_key}",
                    }
                )
            outcome = _append_occupation_and_outcome_events(events, occupation, order, inbound_qty)
            events = _sort_lifecycle_events(events)
            occupy_path = []
            if occupy_blend_date:
                occupy_path.append("拼混计划")
            if occupation.get("occupy_stock_date"):
                occupy_path.append("成品库")
            if occupation.get("occupy_secondary_date"):
                occupy_path.append("二次占用")
            if occupation.get("primary_pending"):
                occupy_path.append(occupation["primary_pending"].get("path_label") or "一次匹配待跟进")
            elif occupation.get("primary_gap_date"):
                occupy_path.append("一次匹配拼混待二次")
            lifecycles.append(
                {
                    "blend_order_no": "",
                    "blend_batch_no": batch_key,
                    "prod_order_no": _text(posts_sorted[0].get("prod_order_no")) if posts_sorted else "",
                    "old_material_no": _text(order.get("old_material_no")),
                    "tank_qty": inbound_qty,
                    "inbound_date": inbound_date or None,
                    "inbound_qty": inbound_qty,
                    "inbound_batch_nos": [batch_key] if batch_key else [],
                    "blend_start_date": None,
                    "blend_finish_date": None,
                    "match_date": match_date or None,
                    "occupy_blend_date": occupy_blend_date,
                    "occupy_finished_date": occupy_finished_date,
                    "occupy_path": occupy_path,
                    "outcome": (outcome or {}).get("key"),
                    "match_check": _inbound_blend_check(inbound_qty, 0.0, inbound_date, ""),
                    "events": events,
                    "spans": _append_process_spans(events),
                    "notes": ["无拼混单挂接，仅能看入库与订单占用/发货"],
                    "warnings": [],
                    "cycles": _build_lifecycle_cycles(
                        inbound_date,
                        "",
                        occupy_blend_date,
                        occupy_finished_date,
                        match_date,
                        (outcome or {}).get("date"),
                        create_date,
                    ),
                }
            )

    return lifecycles


def _summarize_lifecycles(lifecycles: list[dict[str, Any]]) -> dict[str, Any]:
    inbound_to_blend = [
        item["cycles"]["inbound_to_blend_days"]
        for item in lifecycles
        if item.get("cycles", {}).get("inbound_to_blend_days") is not None
    ]
    inbound_to_occupy = [
        item["cycles"]["inbound_to_occupy_days"]
        for item in lifecycles
        if item.get("cycles", {}).get("inbound_to_occupy_days") is not None
    ]
    blend_to_occupy = [
        item["cycles"]["blend_to_occupy_days"]
        for item in lifecycles
        if item.get("cycles", {}).get("blend_to_occupy_days") is not None
    ]
    qty_matched = sum(1 for item in lifecycles if (item.get("match_check") or {}).get("qty_ok"))
    qty_gap_count = sum(
        1
        for item in lifecycles
        if (item.get("match_check") or {}).get("linked") and not (item.get("match_check") or {}).get("qty_ok")
    )
    shipped_count = sum(1 for item in lifecycles if item.get("outcome") == "shipped")
    released_count = sum(1 for item in lifecycles if item.get("outcome") == "released")
    return {
        "batch_count": len(lifecycles),
        "qty_matched_count": qty_matched,
        "qty_gap_count": qty_gap_count,
        "shipped_count": shipped_count,
        "released_count": released_count,
        "avg_inbound_to_blend_days": round(sum(inbound_to_blend) / len(inbound_to_blend), 1)
        if inbound_to_blend
        else None,
        "avg_inbound_to_occupy_days": round(sum(inbound_to_occupy) / len(inbound_to_occupy), 1)
        if inbound_to_occupy
        else None,
        "avg_blend_to_occupy_days": round(sum(blend_to_occupy) / len(blend_to_occupy), 1)
        if blend_to_occupy
        else None,
        "max_inbound_to_occupy_days": max(inbound_to_occupy) if inbound_to_occupy else None,
        "date_anomaly_count": 0,
        "avg_inbound_to_match_days": round(sum(inbound_to_occupy) / len(inbound_to_occupy), 1)
        if inbound_to_occupy
        else None,
        "avg_blend_to_match_days": round(sum(blend_to_occupy) / len(blend_to_occupy), 1)
        if blend_to_occupy
        else None,
        "avg_blend_to_inbound_days": None,
        "max_inbound_to_match_days": max(inbound_to_occupy) if inbound_to_occupy else None,
    }


def _build_production_link_summary(
    blends: list[dict[str, Any]],
    production: list[dict[str, Any]],
    order: dict[str, Any],
    link_path: str,
    prod_orders: list[str],
) -> dict[str, Any]:
    tank_qty = round(sum(_blend_line_qty(row) for row in blends), 3)
    campaign_plan = _blend_campaign_plan_qty(blends)
    occupied_qty = _sum_qty(blends, "occupied_qty")
    remaining_qty = _sum_qty(blends, "remaining_qty")
    production_qty = _sum_qty(production, "qty")
    matched_unshipped = _num(order.get("matched_unshipped_qty"))
    first_gap = _num(order.get("first_match_second_unmatch_qty"))
    sales_qty = _num(order.get("sales_order_qty"))
    demand_qty = (
        sales_qty
        if sales_qty > 0
        else max(matched_unshipped, first_gap, _num(order.get("unshipped_qty")))
    )
    # 与 CHANLIANG 对照用「挂接单罐合计」，不用重复的总计划量
    compare_qty = tank_qty
    create_date = _parse_day(order.get("order_created_date"))
    return {
        "has_blend_link": bool(blends),
        "has_production_link": bool(production),
        "blend_count": len(blends),
        "production_row_count": len(production),
        "blend_tank_qty": tank_qty,
        "blend_campaign_plan_qty": campaign_plan,
        # 兼容旧字段：拼混计划 = 挂接单罐合计（可与已产逐罐对照）
        "blend_plan_qty": tank_qty,
        "blend_occupied_qty": occupied_qty,
        "blend_remaining_qty": remaining_qty,
        "production_qty": production_qty,
        "demand_qty": demand_qty,
        "matched_unshipped_qty": matched_unshipped,
        "first_gap_qty": first_gap,
        "order_created_date": create_date or None,
        "qty_gap_plan_vs_prod": round(compare_qty - production_qty, 3) if compare_qty else None,
        "link_path": link_path,
        "prod_order_nos": sorted({po for po in prod_orders if po}),
    }


def _compose_production_link(
    order: dict[str, Any],
    blends: list[dict[str, Any]],
    production: list[dict[str, Any]],
    link_path: str,
    prod_orders: list[str],
    production_limit: int | None = 30,
) -> dict[str, Any]:
    summary = _build_production_link_summary(blends, production, order, link_path, prod_orders)
    lifecycles = build_batch_lifecycles(order, blends, production)
    summary["lifecycle_summary"] = _summarize_lifecycles(lifecycles)
    prod_rows = production if production_limit is None else production[:production_limit]
    return {
        "blends": blends,
        "production": prod_rows,
        "batch_lifecycles": lifecycles,
        "summary": summary,
    }


def _lookup_raw_order_dates(conn: sqlite3.Connection, order_key: str) -> dict[str, str | None]:
    if not order_key:
        return {"match_date": None, "order_created_date": None}
    row = conn.execute(
        """
        SELECT MIN(match_date) AS match_date,
               MIN(order_created_date) AS order_created_date
        FROM (
          SELECT match_date,
                 order_created_date,
                 CASE WHEN COALESCE(order_no, '') != ''
                      THEN COALESCE(sales_document_no, '') || '|' || COALESCE(order_no, '')
                      WHEN COALESCE(old_material_no, '') != '' OR COALESCE(material_no, '') != ''
                      THEN COALESCE(sales_document_no, '') || '||' || COALESCE(NULLIF(old_material_no, ''), material_no, '')
                      ELSE COALESCE(sales_document_no, '')
                 END AS order_key
          FROM ship_sample_raw
        ) t
        WHERE order_key = ?
        """,
        (order_key,),
    ).fetchone()
    if not row:
        return {"match_date": None, "order_created_date": None}
    return {
        "match_date": row["match_date"],
        "order_created_date": row["order_created_date"],
    }


def build_order_production_link(conn: sqlite3.Connection, order: dict[str, Any]) -> dict[str, Any]:
    ensure_production_tables(conn)
    order = dict(order or {})
    need_match = not _parse_day(order.get("match_date"))
    need_created = not _parse_day(order.get("order_created_date"))
    if (need_match or need_created) and order.get("order_key"):
        raw_dates = _lookup_raw_order_dates(conn, str(order.get("order_key") or ""))
        if need_match and raw_dates.get("match_date"):
            order["match_date"] = raw_dates["match_date"]
        if need_created and raw_dates.get("order_created_date"):
            order["order_created_date"] = raw_dates["order_created_date"]

    blend_nos = _parse_json_list(order.get("blend_order_nos"))
    lot_nos = _parse_json_list(order.get("lot_nos"))
    batch_nos = _parse_json_list(order.get("batch_nos"))
    # lot 为空时用船样批号再试；并合并进产量批次回查
    if not lot_nos and batch_nos:
        lot_nos = list(batch_nos)
    else:
        for bno in batch_nos:
            if bno not in lot_nos:
                lot_nos.append(bno)
    old_material = _text(order.get("old_material_no"))

    blends = _blend_rows_by_nos(conn, blend_nos)
    prod_orders = [_text(row.get("prod_order_no")) for row in blends if _text(row.get("prod_order_no"))]

    by_po = _production_by_prod_orders(conn, prod_orders)
    by_lot = _production_by_lots(conn, old_material, lot_nos)

    seen: set[tuple[Any, ...]] = set()
    production: list[dict[str, Any]] = []
    for row in by_po + by_lot:
        key = (
            row.get("posting_date"),
            row.get("prod_order_no"),
            row.get("old_material_no"),
            row.get("batch_no"),
            row.get("qty"),
        )
        if key in seen:
            continue
        seen.add(key)
        production.append(row)

    production.sort(key=lambda item: (_text(item.get("posting_date")), _text(item.get("batch_no"))), reverse=True)

    link_parts = []
    if blends:
        link_parts.append("blend")
    if by_po:
        link_parts.append("prod_order")
    if by_lot:
        link_parts.append("lot")
    link_path = "+".join(link_parts) if link_parts else "none"

    return _compose_production_link(order, blends, production, link_path, prod_orders, production_limit=30)


def _empty_production_link(order: dict[str, Any], data_ready: bool = False) -> dict[str, Any]:
    return {
        "blends": [],
        "production": [],
        "batch_lifecycles": [],
        "summary": {
            "has_blend_link": False,
            "has_production_link": False,
            "blend_count": 0,
            "production_row_count": 0,
            "blend_tank_qty": 0,
            "blend_campaign_plan_qty": 0,
            "blend_plan_qty": 0,
            "blend_occupied_qty": 0,
            "blend_remaining_qty": 0,
            "production_qty": 0,
            "demand_qty": 0,
            "matched_unshipped_qty": _num(order.get("matched_unshipped_qty")),
            "first_gap_qty": _num(order.get("first_match_second_unmatch_qty")),
            "qty_gap_plan_vs_prod": None,
            "link_path": "none",
            "prod_order_nos": [],
            "lifecycle_summary": {
                "batch_count": 0,
                "avg_inbound_to_match_days": None,
                "avg_blend_to_match_days": None,
                "avg_blend_to_inbound_days": None,
                "max_inbound_to_match_days": None,
            },
            "data_ready": data_ready,
        },
    }


def _build_link_from_maps(
    order: dict[str, Any],
    blend_map: dict[str, dict[str, Any]],
    prod_by_order: dict[str, list[dict[str, Any]]],
    prod_by_lot: dict[tuple[str, str], list[dict[str, Any]]],
) -> dict[str, Any]:
    blend_nos = _parse_json_list(order.get("blend_order_nos"))
    lot_nos = _parse_json_list(order.get("lot_nos"))
    batch_nos = _parse_json_list(order.get("batch_nos"))
    if not lot_nos and batch_nos:
        lot_nos = list(batch_nos)
    else:
        for bno in batch_nos:
            if bno not in lot_nos:
                lot_nos.append(bno)
    old_material = _text(order.get("old_material_no"))

    blends = [blend_map[no] for no in blend_nos if no in blend_map]
    prod_orders = [_text(row.get("prod_order_no")) for row in blends if _text(row.get("prod_order_no"))]

    by_po: list[dict[str, Any]] = []
    for po in prod_orders:
        by_po.extend(prod_by_order.get(po, []))

    by_lot: list[dict[str, Any]] = []
    for lot in lot_nos:
        by_lot.extend(prod_by_lot.get((old_material, lot), []))

    seen: set[tuple[Any, ...]] = set()
    production: list[dict[str, Any]] = []
    for row in by_po + by_lot:
        key = (
            row.get("posting_date"),
            row.get("prod_order_no"),
            row.get("old_material_no"),
            row.get("batch_no"),
            row.get("qty"),
        )
        if key in seen:
            continue
        seen.add(key)
        production.append(row)

    production.sort(
        key=lambda item: (_text(item.get("posting_date")), _text(item.get("batch_no"))),
        reverse=True,
    )

    link_parts = []
    if blends:
        link_parts.append("blend")
    if by_po:
        link_parts.append("prod_order")
    if by_lot:
        link_parts.append("lot")
    link_path = "+".join(link_parts) if link_parts else "none"

    link = _compose_production_link(order, blends, production, link_path, prod_orders, production_limit=30)
    link["summary"]["data_ready"] = True
    return link


def enrich_orders(
    conn: sqlite3.Connection,
    orders: list[dict[str, Any]],
    include_rows: bool = True,
    blend_limit: int = 8,
    production_limit: int = 12,
) -> list[dict[str, Any]]:
    if not orders:
        return orders
    ensure_production_tables(conn)
    has_data = (
        conn.execute(f"SELECT COUNT(*) FROM {BLEND_TABLE}").fetchone()[0] > 0
        or conn.execute(f"SELECT COUNT(*) FROM {PRODUCTION_TABLE}").fetchone()[0] > 0
    )
    if not has_data:
        for order in orders:
            order["production_link"] = _empty_production_link(order, data_ready=False)
        return orders

    # Bulk preload to avoid N+1 SQL on large order lists
    blend_map = {
        _text(row["blend_order_no"]): dict(row)
        for row in conn.execute(f"SELECT * FROM {BLEND_TABLE}").fetchall()
        if _text(row["blend_order_no"])
    }
    prod_by_order: dict[str, list[dict[str, Any]]] = {}
    prod_by_lot: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for row in conn.execute(
        f"""
        SELECT posting_date, warehouse, workshop, old_material_no, batch_no, qty,
               prod_order_no, plant_code, material_desc, order_type
        FROM {PRODUCTION_TABLE}
        """
    ).fetchall():
        item = dict(row)
        po = _text(item.get("prod_order_no"))
        if po:
            prod_by_order.setdefault(po, []).append(item)
        old = _text(item.get("old_material_no"))
        batch = _text(item.get("batch_no"))
        if old and batch:
            prod_by_lot.setdefault((old, batch), []).append(item)

    for order in orders:
        link = _build_link_from_maps(order, blend_map, prod_by_order, prod_by_lot)
        if not include_rows:
            link["blends"] = (link.get("blends") or [])[: max(0, blend_limit)]
            link["production"] = (link.get("production") or [])[: max(0, production_limit)]
            link["batch_lifecycles"] = (link.get("batch_lifecycles") or [])[: max(0, blend_limit)]
        order["production_link"] = link
    return orders


def _json_list_nonempty(value: Any) -> bool:
    return bool(_parse_json_list(value))


def _merge_json_lists(*values: Any) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for value in values:
        for item in _parse_json_list(value):
            if item not in seen:
                seen.add(item)
                out.append(item)
    return out


def _pick_history_identity_keys(
    conn: sqlite3.Connection,
    order_key: str,
    snapshots: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """从整条时间线回填拼混单/批号/批次。

    快照消失或最后一天缺批号时，若只用最新一帧会挂不上 PINHUN/CHANLIANG，
    导致「车间衔接」空白。这里优先取最近一帧非空值，并合并历史出现过的号。
    """
    snaps = list(snapshots or [])
    blend_vals: list[Any] = []
    lot_vals: list[Any] = []
    batch_vals: list[Any] = []
    for snap in snaps:
        blend_vals.append(snap.get("blend_order_nos"))
        lot_vals.append(snap.get("lot_nos"))
        batch_vals.append(snap.get("batch_nos"))

    if order_key:
        rows = conn.execute(
            """
            SELECT blend_order_nos, lot_nos, batch_nos, old_material_no
            FROM order_daily_status
            WHERE order_key = ?
            ORDER BY snapshot_date DESC
            """,
            (order_key,),
        ).fetchall()
        for row in rows:
            blend_vals.append(row["blend_order_nos"])
            lot_vals.append(row["lot_nos"])
            batch_vals.append(row["batch_nos"])

    def latest_nonempty(vals: list[Any]) -> Any:
        for value in vals:
            if _json_list_nonempty(value):
                return value
        return None

    return {
        "blend_order_nos": latest_nonempty(blend_vals) or "[]",
        "lot_nos": latest_nonempty(lot_vals) or "[]",
        "batch_nos": latest_nonempty(batch_vals) or "[]",
        "blend_order_nos_all": _merge_json_lists(*blend_vals),
        "lot_nos_all": _merge_json_lists(*lot_vals),
        "batch_nos_all": _merge_json_lists(*batch_vals),
    }


def enrich_tracks(conn: sqlite3.Connection, tracks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not tracks:
        return tracks
    for track in tracks:
        snaps = track.get("snapshots") or []
        latest = snaps[-1] if snaps else {}
        order_key = _text(track.get("order_key") or latest.get("order_key"))
        history_keys = _pick_history_identity_keys(conn, order_key, snaps)

        probe = {
            "order_key": order_key,
            # 拼混/批号：优先整条链路历史回填，避免最后一天消失后车间衔接空白
            "blend_order_nos": history_keys["blend_order_nos_all"]
            or latest.get("blend_order_nos")
            or track.get("blend_order_nos"),
            "lot_nos": history_keys["lot_nos_all"] or latest.get("lot_nos") or track.get("lot_nos"),
            "batch_nos": history_keys["batch_nos_all"]
            or latest.get("batch_nos")
            or track.get("batch_nos"),
            "old_material_no": track.get("old_material_no") or latest.get("old_material_no"),
            "matched_unshipped_qty": latest.get("matched_unshipped_qty"),
            "first_match_second_unmatch_qty": latest.get("first_match_second_unmatch_qty"),
            "unshipped_qty": latest.get("unshipped_qty"),
            "sales_order_qty": latest.get("sales_order_qty"),
            "blend_plan_reserved_qty": latest.get("blend_plan_reserved_qty"),
            "inventory_reserved_qty": latest.get("inventory_reserved_qty"),
            "finished_unshipped_qty": latest.get("finished_unshipped_qty"),
            "second_reserved_qty": latest.get("second_reserved_qty"),
            "posted_shipped_qty": latest.get("posted_shipped_qty") or latest.get("shipped_qty"),
            "shipped_qty": latest.get("shipped_qty") or latest.get("posted_shipped_qty"),
            "event_tags": latest.get("event_tags") or track.get("event_tags"),
            "disappearance_verification": latest.get("disappearance_verification")
            or track.get("disappearance_verification"),
            "snapshot_date": latest.get("snapshot_date"),
            "stage_name": latest.get("business_stage") or latest.get("stage_name") or track.get("stage_name"),
            "match_date": track.get("match_date") or latest.get("match_date"),
            "order_created_date": track.get("order_created_date") or latest.get("order_created_date"),
            "primary_since_snapshot": track.get("primary_since_snapshot") or latest.get("primary_since_snapshot"),
            "ready_since_snapshot": track.get("ready_since_snapshot") or latest.get("ready_since_snapshot"),
            "first_seen_snapshot": track.get("first_seen_snapshot") or latest.get("first_seen_snapshot"),
            "has_blend_order": latest.get("has_blend_order"),
            "distribution_channel_name": track.get("distribution_channel_name")
            or latest.get("distribution_channel_name"),
        }
        if not probe.get("old_material_no") and order_key:
            row = conn.execute(
                """
                SELECT old_material_no FROM order_daily_status
                WHERE order_key = ? AND COALESCE(old_material_no, '') != ''
                ORDER BY snapshot_date DESC LIMIT 1
                """,
                (order_key,),
            ).fetchone()
            if row:
                probe["old_material_no"] = row["old_material_no"]
                track["old_material_no"] = row["old_material_no"]

        link = build_order_production_link(conn, probe)
        link["summary"]["data_ready"] = True
        # 标注：关键键是否来自历史快照回填（方便前端解释「消失单为何仍能对照」）
        latest_has_keys = (
            _json_list_nonempty(latest.get("blend_order_nos"))
            or _json_list_nonempty(latest.get("lot_nos"))
            or _json_list_nonempty(latest.get("batch_nos"))
        )
        link["summary"]["identity_from_history"] = bool(
            (probe.get("blend_order_nos") or probe.get("lot_nos") or probe.get("batch_nos"))
            and not latest_has_keys
        )
        created = _parse_day(
            probe.get("order_created_date")
            or (link.get("summary") or {}).get("order_created_date")
        )
        if created:
            track["order_created_date"] = created
            link.setdefault("summary", {})["order_created_date"] = created
        track["production_link"] = link
    return tracks
