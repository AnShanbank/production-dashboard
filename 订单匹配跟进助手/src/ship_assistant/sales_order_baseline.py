# -*- coding: utf-8 -*-
"""销售订单 / 交货单入库，作为全链条与销售订单跟踪的基准宇宙。

船样快照从 7 月才开始做，很多历史已发货订单从未进入船样。
本模块以销售订单行为全集，交货单闭环已发货，再左联船样过程状态。
"""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Any

from openpyxl import load_workbook

from .reference_verify import resolve_reference_files


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d")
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


def ensure_sales_baseline_tables(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS sales_order_raw (
            sales_document_no TEXT NOT NULL,
            sales_line TEXT NOT NULL DEFAULT '',
            order_created_date TEXT,
            sold_to_party TEXT,
            customer_name TEXT,
            material_no TEXT,
            old_material_no TEXT,
            material_desc TEXT,
            distribution_channel_name TEXT,
            sales_org_code TEXT,
            order_qty REAL DEFAULT 0,
            shipped_qty REAL DEFAULT 0,
            reject_reason TEXT,
            inventory_status TEXT,
            source_file_name TEXT,
            source_row_no INTEGER,
            imported_at TEXT,
            PRIMARY KEY (sales_document_no, sales_line)
        );

        CREATE TABLE IF NOT EXISTS delivery_note_raw (
            delivery_no TEXT NOT NULL,
            delivery_line TEXT NOT NULL DEFAULT '',
            sales_document_no TEXT,
            sales_line TEXT,
            material_no TEXT,
            old_material_no TEXT,
            material_desc TEXT,
            batch_no TEXT,
            lot_no TEXT,
            delivery_qty REAL DEFAULT 0,
            delivery_date TEXT,
            delivery_created_date TEXT,
            actual_gi_date TEXT,
            customer_name TEXT,
            sold_to_party TEXT,
            source_file_name TEXT,
            source_row_no INTEGER,
            imported_at TEXT,
            PRIMARY KEY (delivery_no, delivery_line, source_row_no)
        );

        CREATE TABLE IF NOT EXISTS sales_delivery_import_meta (
            source_kind TEXT PRIMARY KEY,
            source_file_name TEXT,
            source_mtime REAL,
            imported_at TEXT,
            row_count INTEGER DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_sales_order_doc ON sales_order_raw(sales_document_no);
        CREATE INDEX IF NOT EXISTS idx_delivery_sales_doc ON delivery_note_raw(sales_document_no);
        CREATE INDEX IF NOT EXISTS idx_delivery_batch ON delivery_note_raw(batch_no, lot_no);
        """
    )
    _ensure_delivery_note_date_columns(conn)


def _ensure_delivery_note_date_columns(conn: sqlite3.Connection) -> None:
    cols = {str(r[1]) for r in conn.execute("PRAGMA table_info(delivery_note_raw)").fetchall()}
    if "delivery_date" not in cols:
        conn.execute("ALTER TABLE delivery_note_raw ADD COLUMN delivery_date TEXT")
    if "delivery_created_date" not in cols:
        conn.execute("ALTER TABLE delivery_note_raw ADD COLUMN delivery_created_date TEXT")


def _delivery_missing_created_dates(conn: sqlite3.Connection) -> bool:
    """旧库缺创建日字段值时，触发交货单重导入。"""
    try:
        total = conn.execute("SELECT COUNT(*) FROM delivery_note_raw").fetchone()[0]
        if not total:
            return False
        empty = conn.execute(
            """
            SELECT COUNT(*) FROM delivery_note_raw
            WHERE delivery_created_date IS NULL OR TRIM(delivery_created_date)=''
            """
        ).fetchone()[0]
        return int(empty) >= int(total)
    except Exception:
        return True


def _file_mtime(path: str | Path | None) -> float:
    if not path:
        return 0.0
    p = Path(path)
    if not p.exists():
        return 0.0
    return p.stat().st_mtime


def _need_reimport(conn: sqlite3.Connection, kind: str, path: str | Path | None) -> bool:
    if not path:
        return False
    p = Path(path)
    if not p.exists():
        return False
    row = conn.execute(
        "SELECT source_file_name, source_mtime FROM sales_delivery_import_meta WHERE source_kind=?",
        (kind,),
    ).fetchone()
    mtime = p.stat().st_mtime
    if not row:
        return True
    return str(row[0] or "") != p.name or float(row[1] or 0) != mtime


def _load_sales_rows(xlsx_path: str | Path) -> list[dict[str, Any]]:
    wb = load_workbook(filename=str(xlsx_path), read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows_iter = ws.iter_rows(values_only=True)
    headers = [_text(value) for value in next(rows_iter, ())]
    header_map = {header: idx for idx, header in enumerate(headers) if header}
    idx_doc = _pick_header(header_map, "销售订单编号", "销售和分销凭证号", "销售凭证")
    idx_line = _pick_header(header_map, "销售订单行", "销售凭证项目", "项目")
    idx_created = _pick_header(header_map, "创建日期", "单据日期", "销售订单日期")
    idx_sold_to = _pick_header(header_map, "送达方编码", "售达方", "售达方编码")
    idx_customer = _pick_header(header_map, "客户名称", "售达方名称")
    idx_material = _pick_header(header_map, "物料编号", "物料")
    idx_old = _pick_header(header_map, "旧物料编号")
    idx_desc = _pick_header(header_map, "物料名称", "物料描述", "物料描述(短文本)")
    idx_channel = _pick_header(
        header_map,
        "分销渠道描述",
        "分销渠道名称",
        "分销渠道",
        "订单审批状态",
    )
    idx_org = _pick_header(header_map, "销售组织")
    idx_qty = _pick_header(
        header_map,
        "销售数量",
        "订单数量",
        "销售订单数量",
        "订单数量(销售单位)",
        "销售订单数量(3)",
    )
    idx_shipped = _pick_header(header_map, "已发货数量")
    idx_reject = _pick_header(header_map, "拒绝原因", "拒绝原因描述")
    idx_status = _pick_header(header_map, "库存占用状态", "总体拒绝状态")
    out: list[dict[str, Any]] = []
    for row_no, row in enumerate(rows_iter, start=2):
        sales_doc = _text(_cell(row, idx_doc))
        if not sales_doc:
            continue
        out.append(
            {
                "sales_document_no": sales_doc,
                "sales_line": _text(_cell(row, idx_line)) or "",
                "order_created_date": _text(_cell(row, idx_created))[:10],
                "sold_to_party": _text(_cell(row, idx_sold_to)),
                "customer_name": _text(_cell(row, idx_customer)),
                "material_no": _text(_cell(row, idx_material)),
                "old_material_no": _text(_cell(row, idx_old)),
                "material_desc": _text(_cell(row, idx_desc)),
                "distribution_channel_name": _text(_cell(row, idx_channel)),
                "sales_org_code": _text(_cell(row, idx_org)),
                "order_qty": _num(_cell(row, idx_qty)),
                "shipped_qty": _num(_cell(row, idx_shipped)),
                "reject_reason": _text(_cell(row, idx_reject)),
                "inventory_status": _text(_cell(row, idx_status)),
                "source_row_no": row_no,
            }
        )
    wb.close()
    return out


def _load_delivery_rows(xlsx_path: str | Path) -> list[dict[str, Any]]:
    wb = load_workbook(filename=str(xlsx_path), read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows_iter = ws.iter_rows(values_only=True)
    headers = [_text(value) for value in next(rows_iter, ())]
    header_map = {header: idx for idx, header in enumerate(headers) if header}
    idx_delivery = _pick_header(header_map, "发货单号", "交货单号", "交货")
    idx_dline = _pick_header(header_map, "交货单行", "交货项目")
    idx_doc = _pick_header(header_map, "销售订单编号", "销售和分销凭证号", "销售凭证")
    idx_sline = _pick_header(header_map, "销售订单行", "销售凭证项目")
    idx_material = _pick_header(header_map, "物料编号", "物料")
    idx_old = _pick_header(header_map, "旧物料编号")
    idx_desc = _pick_header(header_map, "物料名称", "物料描述", "物料描述(短文本)")
    idx_batch = _pick_header(header_map, "批号")
    idx_lot = _pick_header(header_map, "批次")
    idx_qty = _pick_header(header_map, "交货数量", "实际发货数量", "过账数量", "数量")
    idx_delivery_date = _pick_header(header_map, "交货日期")
    idx_created = _pick_header(header_map, "交货单创建日期", "创建日期")
    idx_gi = _pick_header(header_map, "实际发货过账日期", "发货过账日期")
    idx_customer = _pick_header(header_map, "客户名称")
    idx_sold_to = _pick_header(header_map, "送达方编码", "售达方")
    out: list[dict[str, Any]] = []
    for row_no, row in enumerate(rows_iter, start=2):
        sales_doc = _text(_cell(row, idx_doc))
        delivery_no = _text(_cell(row, idx_delivery)) or f"ROW{row_no}"
        if not sales_doc and not delivery_no:
            continue
        out.append(
            {
                "delivery_no": delivery_no,
                "delivery_line": _text(_cell(row, idx_dline)) or str(row_no),
                "sales_document_no": sales_doc,
                "sales_line": _text(_cell(row, idx_sline)),
                "material_no": _text(_cell(row, idx_material)),
                "old_material_no": _text(_cell(row, idx_old)),
                "material_desc": _text(_cell(row, idx_desc)),
                "batch_no": _text(_cell(row, idx_batch)),
                "lot_no": _text(_cell(row, idx_lot)),
                "delivery_qty": _num(_cell(row, idx_qty)),
                "delivery_date": _text(_cell(row, idx_delivery_date))[:10],
                "delivery_created_date": _text(_cell(row, idx_created))[:10],
                "actual_gi_date": _text(_cell(row, idx_gi))[:10],
                "customer_name": _text(_cell(row, idx_customer)),
                "sold_to_party": _text(_cell(row, idx_sold_to)),
                "source_row_no": row_no,
            }
        )
    wb.close()
    return out


def import_sales_and_delivery(
    main_db_path: str | Path,
    repo_root: str | Path,
    sales_path: str | Path | None = None,
    delivery_path: str | Path | None = None,
    force: bool = False,
) -> dict[str, Any]:
    """从最新销售订单 / 交货单 Excel 覆盖写入基准表。"""
    refs = resolve_reference_files(repo_root, sales_path=sales_path, delivery_path=delivery_path)
    sales_file = refs.get("sales_path") or ""
    delivery_file = refs.get("delivery_path") or ""
    now = datetime.now().isoformat(timespec="seconds")
    result = {
        "sales_path": sales_file,
        "delivery_path": delivery_file,
        "sales_rows": 0,
        "delivery_rows": 0,
        "sales_imported": False,
        "delivery_imported": False,
        "skipped": False,
    }

    with sqlite3.connect(str(main_db_path)) as conn:
        ensure_sales_baseline_tables(conn)
        sales_needed = force or _need_reimport(conn, "sales_order", sales_file)
        delivery_needed = (
            force
            or _need_reimport(conn, "delivery_note", delivery_file)
            or (_delivery_missing_created_dates(conn) and bool(delivery_file))
        )
        if not sales_needed and not delivery_needed:
            result["skipped"] = True
            meta = {
                row[0]: {"file": row[1], "rows": row[2]}
                for row in conn.execute(
                    "SELECT source_kind, source_file_name, row_count FROM sales_delivery_import_meta"
                )
            }
            result["meta"] = meta
            return result

        if sales_needed and sales_file:
            rows = _load_sales_rows(sales_file)
            conn.execute("DELETE FROM sales_order_raw")
            conn.executemany(
                """
                INSERT OR REPLACE INTO sales_order_raw (
                    sales_document_no, sales_line, order_created_date, sold_to_party, customer_name,
                    material_no, old_material_no, material_desc, distribution_channel_name, sales_org_code,
                    order_qty, shipped_qty, reject_reason, inventory_status,
                    source_file_name, source_row_no, imported_at
                ) VALUES (
                    :sales_document_no, :sales_line, :order_created_date, :sold_to_party, :customer_name,
                    :material_no, :old_material_no, :material_desc, :distribution_channel_name, :sales_org_code,
                    :order_qty, :shipped_qty, :reject_reason, :inventory_status,
                    :source_file_name, :source_row_no, :imported_at
                )
                """,
                [
                    {
                        **row,
                        "source_file_name": Path(sales_file).name,
                        "imported_at": now,
                    }
                    for row in rows
                ],
            )
            conn.execute(
                """
                INSERT OR REPLACE INTO sales_delivery_import_meta
                (source_kind, source_file_name, source_mtime, imported_at, row_count)
                VALUES ('sales_order', ?, ?, ?, ?)
                """,
                (Path(sales_file).name, _file_mtime(sales_file), now, len(rows)),
            )
            result["sales_rows"] = len(rows)
            result["sales_imported"] = True

        if delivery_needed and delivery_file:
            rows = _load_delivery_rows(delivery_file)
            conn.execute("DELETE FROM delivery_note_raw")
            conn.executemany(
                """
                INSERT OR REPLACE INTO delivery_note_raw (
                    delivery_no, delivery_line, sales_document_no, sales_line,
                    material_no, old_material_no, material_desc, batch_no, lot_no,
                    delivery_qty, delivery_date, delivery_created_date, actual_gi_date,
                    customer_name, sold_to_party,
                    source_file_name, source_row_no, imported_at
                ) VALUES (
                    :delivery_no, :delivery_line, :sales_document_no, :sales_line,
                    :material_no, :old_material_no, :material_desc, :batch_no, :lot_no,
                    :delivery_qty, :delivery_date, :delivery_created_date, :actual_gi_date,
                    :customer_name, :sold_to_party,
                    :source_file_name, :source_row_no, :imported_at
                )
                """,
                [
                    {
                        **row,
                        "source_file_name": Path(delivery_file).name,
                        "imported_at": now,
                    }
                    for row in rows
                ],
            )
            conn.execute(
                """
                INSERT OR REPLACE INTO sales_delivery_import_meta
                (source_kind, source_file_name, source_mtime, imported_at, row_count)
                VALUES ('delivery_note', ?, ?, ?, ?)
                """,
                (Path(delivery_file).name, _file_mtime(delivery_file), now, len(rows)),
            )
            result["delivery_rows"] = len(rows)
            result["delivery_imported"] = True
        conn.commit()
    return result


def ensure_sales_baseline_fresh(main_db_path: str | Path, repo_root: str | Path) -> dict[str, Any]:
    return import_sales_and_delivery(main_db_path, repo_root, force=False)


def _is_closed_line(order_qty: float, shipped_qty: float, dn_qty: float, reject_reason: str) -> bool:
    if reject_reason:
        return True
    qty = max(order_qty, 0.0)
    shipped = max(shipped_qty, dn_qty, 0.0)
    if qty <= 0:
        return shipped > 0
    return shipped >= qty - 1e-6


def _order_key(sales_doc: str, sales_line: str) -> str:
    sales_doc = _text(sales_doc)
    sales_line = _text(sales_line)
    if sales_line:
        return f"{sales_doc}|{sales_line}"
    return sales_doc


def _channel_type(name: str) -> str:
    return "外贸" if "外贸" in (name or "") else "内贸"


def build_baseline_orders(
    conn: sqlite3.Connection,
    keyword: str = "",
    status: str = "all",
    limit: int = 2000,
) -> list[dict[str, Any]]:
    """以销售订单行为基准输出订单行（形态贴近 order_daily_status / UI）。"""
    ensure_sales_baseline_tables(conn)
    kw = _text(keyword)
    params: list[Any] = []
    where = "1=1"
    if kw:
        where += """ AND (
            s.sales_document_no LIKE ? OR s.sales_line LIKE ? OR s.material_no LIKE ?
            OR s.old_material_no LIKE ? OR s.material_desc LIKE ? OR s.customer_name LIKE ?
            OR s.sold_to_party LIKE ?
        )"""
        like = f"%{kw}%"
        params.extend([like, like, like, like, like, like, like])

    sql = f"""
        SELECT
            s.*,
            COALESCE(d.dn_qty, 0) AS dn_qty,
            COALESCE(d.dn_lines, 0) AS dn_lines,
            d.latest_gi_date,
            d.delivery_nos,
            d.batch_nos,
            d.lot_nos
        FROM sales_order_raw s
        LEFT JOIN (
            SELECT
                sales_document_no,
                SUM(delivery_qty) AS dn_qty,
                COUNT(*) AS dn_lines,
                MAX(actual_gi_date) AS latest_gi_date,
                GROUP_CONCAT(DISTINCT delivery_no) AS delivery_nos,
                GROUP_CONCAT(DISTINCT NULLIF(batch_no, '')) AS batch_nos,
                GROUP_CONCAT(DISTINCT NULLIF(lot_no, '')) AS lot_nos
            FROM delivery_note_raw
            WHERE sales_document_no IS NOT NULL AND sales_document_no != ''
            GROUP BY sales_document_no
        ) d ON d.sales_document_no = s.sales_document_no
        WHERE {where}
        ORDER BY s.order_created_date DESC, s.sales_document_no DESC, s.sales_line ASC
        LIMIT ?
    """
    params.append(max(1, min(int(limit), 20000)))
    rows = [dict(row) for row in conn.execute(sql, params).fetchall()]
    out: list[dict[str, Any]] = []
    for row in rows:
        order_qty = float(row.get("order_qty") or 0)
        shipped_qty = float(row.get("shipped_qty") or 0)
        dn_qty = float(row.get("dn_qty") or 0)
        effective_shipped = max(shipped_qty, dn_qty)
        closed = _is_closed_line(order_qty, shipped_qty, dn_qty, _text(row.get("reject_reason")))
        open_qty = max(0.0, order_qty - effective_shipped) if order_qty > 0 else 0.0
        if closed:
            open_qty = 0.0
        if status == "open" and closed:
            continue
        if status == "closed" and not closed:
            continue
        stage = "已发货" if closed else ("待匹配" if open_qty > 0 else "待匹配")
        if closed and dn_qty <= 0 and shipped_qty > 0:
            stage = "已发货"
        channel = _text(row.get("distribution_channel_name"))
        batch_list = [x for x in _text(row.get("batch_nos")).split(",") if x]
        lot_list = [x for x in _text(row.get("lot_nos")).split(",") if x]
        sales_doc = _text(row.get("sales_document_no"))
        sales_line = _text(row.get("sales_line"))
        item = {
            "snapshot_date": _text(row.get("order_created_date")) or "",
            "order_key": _order_key(sales_doc, sales_line),
            "sales_document_no": sales_doc,
            "order_no": sales_line,
            "sold_to_party": _text(row.get("sold_to_party")),
            "material_no": _text(row.get("material_no")),
            "old_material_no": _text(row.get("old_material_no")),
            "material_desc": _text(row.get("material_desc")),
            "customer_masked": _text(row.get("customer_name")),
            "distribution_channel_name": channel,
            "sales_order_qty": order_qty,
            "order_total_qty": order_qty,
            "posted_shipped_qty": effective_shipped,
            "shipped_qty": effective_shipped,
            "unshipped_qty": open_qty,
            "matched_unshipped_qty": 0.0,
            "finished_unshipped_qty": 0.0,
            "first_match_second_unmatch_qty": 0.0,
            "second_reserved_qty": 0.0,
            "inventory_reserved_qty": 0.0,
            "blend_plan_reserved_qty": 0.0,
            "delivery_notice_qty": 0.0,
            "unshipped_matched_qty": 0.0,
            "unshipped_unmatched_qty": open_qty,
            "has_inventory_location": 0,
            "has_blend_order": 0,
            "inventory_locations": "[]",
            "blend_order_nos": "[]",
            "batch_nos": json.dumps(batch_list, ensure_ascii=False),
            "lot_nos": json.dumps(lot_list, ensure_ascii=False),
            "stage_name": stage,
            "order_created_date": _text(row.get("order_created_date")),
            "match_date": "",
            "first_seen_snapshot": "",
            "shipping_channel_type": _channel_type(channel),
            "shipping_cycle_limit_days": 45 if "外贸" in channel else 30,
            "fulfillment_route_key": "shipped" if closed else "sales_baseline_open",
            "fulfillment_route_label": "已发货(销售/交货基准)" if closed else "销售订单未闭环(未入船样)",
            "is_ready_to_ship": 0,
            "from_sales_baseline": 1,
            "baseline_closed": 1 if closed else 0,
            "baseline_dn_qty": dn_qty,
            "baseline_latest_gi_date": _text(row.get("latest_gi_date")),
            "baseline_delivery_nos": _text(row.get("delivery_nos")),
            "line_count": 1,
        }
        out.append(item)
    return out


def merge_baseline_into_orders(
    conn: sqlite3.Connection,
    ship_orders: list[dict[str, Any]],
    keyword: str = "",
    include_closed: bool = True,
    limit: int = 2000,
) -> list[dict[str, Any]]:
    """船样订单优先；补全销售订单基准中未出现的行（尤其已发货历史单）。"""
    existing_docs = {
        _text(row.get("sales_document_no"))
        for row in ship_orders
        if _text(row.get("sales_document_no"))
    }
    existing_keys = {_text(row.get("order_key")) for row in ship_orders if _text(row.get("order_key"))}
    status = "all" if include_closed else "open"
    baseline = build_baseline_orders(conn, keyword=keyword, status=status, limit=limit)
    extras: list[dict[str, Any]] = []
    for row in baseline:
        key = _text(row.get("order_key"))
        doc = _text(row.get("sales_document_no"))
        if key in existing_keys:
            continue
        # 同销售单已有船样主线时：仅补「整单都已关闭且船样没有」的情况；
        # 若船样已有该销售单任意行，跳过同单其他未出现行，避免列表爆炸。
        if doc in existing_docs and not row.get("baseline_closed"):
            continue
        if doc in existing_docs and row.get("baseline_closed"):
            # 船样仍挂着该单开放行时，不必再插关闭分身
            continue
        extras.append(row)
    return list(ship_orders) + extras


def _parse_json_list(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(x).strip() for x in raw if str(x).strip()]
    text = _text(raw)
    if not text:
        return []
    if text.startswith("["):
        try:
            data = json.loads(text)
            if isinstance(data, list):
                return [str(x).strip() for x in data if str(x).strip()]
        except Exception:
            pass
    return [text]


def _build_delivery_timeline_events(dns: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """按交货单号汇总：创建日 / 过账日节点（同日去重）。"""
    by_no: dict[str, dict[str, Any]] = {}
    for d in dns or []:
        no = _text(d.get("delivery_no"))
        if not no:
            continue
        item = by_no.setdefault(
            no,
            {
                "delivery_no": no,
                "qty": 0.0,
                "delivery_created_date": "",
                "actual_gi_date": "",
                "delivery_date": "",
            },
        )
        item["qty"] += float(d.get("delivery_qty") or 0)
        created = _text(d.get("delivery_created_date"))[:10]
        gi = _text(d.get("actual_gi_date"))[:10]
        dd = _text(d.get("delivery_date"))[:10]
        if created and (not item["delivery_created_date"] or created < item["delivery_created_date"]):
            item["delivery_created_date"] = created
        if gi and (not item["actual_gi_date"] or gi > item["actual_gi_date"]):
            item["actual_gi_date"] = gi
        if dd and not item["delivery_date"]:
            item["delivery_date"] = dd

    events: list[dict[str, Any]] = []
    for no in sorted(by_no.keys()):
        item = by_no[no]
        qty = float(item.get("qty") or 0)
        created = item.get("delivery_created_date") or ""
        gi = item.get("actual_gi_date") or ""
        if created:
            events.append(
                {
                    "key": "dn_created",
                    "label": "交货单创建",
                    "date": created,
                    "qty": qty or None,
                    "detail": f"交货单 {no}" + (f" · 过账 {gi}" if gi and gi != created else ""),
                    "lane": "match",
                    "delivery_no": no,
                }
            )
        if gi and gi != created:
            events.append(
                {
                    "key": "dn_gi",
                    "label": "发货过账",
                    "date": gi,
                    "qty": qty or None,
                    "detail": f"交货单 {no}" + (f" · 创建 {created}" if created else ""),
                    "lane": "match",
                    "delivery_no": no,
                }
            )
        elif gi and not created:
            events.append(
                {
                    "key": "dn_gi",
                    "label": "发货过账",
                    "date": gi,
                    "qty": qty or None,
                    "detail": f"交货单 {no}",
                    "lane": "match",
                    "delivery_no": no,
                }
            )
    events.sort(key=lambda e: (str(e.get("date") or ""), 0 if e.get("key") == "dn_created" else 1))
    return events


def _lookup_delivery_rows_for_track(
    conn: sqlite3.Connection, track: dict[str, Any]
) -> list[dict[str, Any]]:
    ensure_sales_baseline_tables(conn)
    sales_doc = _text(track.get("sales_document_no"))
    rows: list[dict[str, Any]] = []
    if sales_doc:
        rows = [
            dict(r)
            for r in conn.execute(
                """
                SELECT * FROM delivery_note_raw
                WHERE sales_document_no=?
                ORDER BY delivery_created_date, actual_gi_date, delivery_no, delivery_line
                """,
                (sales_doc,),
            ).fetchall()
        ]
    if rows:
        return rows

    # 无销售单命中时，按本主线批号+批次兜底（可能挂到别的销售单）
    snaps = track.get("snapshots") or []
    last = snaps[-1] if snaps else track
    batches = set(_parse_json_list((last or {}).get("batch_nos")))
    lots = set(_parse_json_list((last or {}).get("lot_nos")))
    if not batches and not lots:
        return []
    clauses: list[str] = []
    params: list[str] = []
    for b in batches:
        clauses.append("batch_no=?")
        params.append(b)
    for lot in lots:
        clauses.append("lot_no=?")
        params.append(lot)
    if not clauses:
        return []
    sql = (
        "SELECT * FROM delivery_note_raw WHERE ("
        + " OR ".join(clauses)
        + ") ORDER BY delivery_created_date, actual_gi_date, delivery_no, delivery_line"
    )
    return [dict(r) for r in conn.execute(sql, params).fetchall()]


def attach_delivery_timeline_to_tracks(
    conn: sqlite3.Connection, tracks: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """给船样/基准主线挂上交货单创建/过账节点，供前端总览轴渲染。

    优先按本主线批号/批次过滤，避免把整销售单所有交货单重复画进每一条主线。
    """
    ensure_sales_baseline_tables(conn)
    for track in tracks or []:
        if track.get("delivery_timeline"):
            continue
        dns = _lookup_delivery_rows_for_track(conn, track)
        sales_doc = _text(track.get("sales_document_no"))
        same_doc = [d for d in dns if _text(d.get("sales_document_no")) == sales_doc] if sales_doc else list(dns)
        snaps = track.get("snapshots") or []
        last = snaps[-1] if snaps else track
        batches = set(_parse_json_list((last or {}).get("batch_nos")))
        lots = set(_parse_json_list((last or {}).get("lot_nos")))
        # 解析 order_key 里的批号/批次兜底
        key = _text(track.get("order_key"))
        if "|" in key:
            parts = key.split("|")
            if len(parts) >= 6:
                if parts[4]:
                    batches.add(parts[4])
                if parts[5]:
                    lots.add(parts[5])
        filtered = same_doc
        if batches or lots:
            narrowed = [
                d
                for d in same_doc
                if (_text(d.get("batch_no")) in batches if batches else True)
                and (_text(d.get("lot_no")) in lots if lots else True)
            ]
            # 有批号信息但未命中时，不把整单交货单塞进该主线（避免误导）
            filtered = narrowed
        track["delivery_timeline"] = _build_delivery_timeline_events(filtered)
        track["delivery_timeline_sales_all"] = _build_delivery_timeline_events(same_doc)
        if same_doc:
            created_dates = sorted(
                {
                    _text(d.get("delivery_created_date"))[:10]
                    for d in same_doc
                    if _text(d.get("delivery_created_date"))
                }
            )
            gi_dates = sorted(
                {_text(d.get("actual_gi_date"))[:10] for d in same_doc if _text(d.get("actual_gi_date"))}
            )
            track["baseline_delivery_created_date"] = created_dates[0] if created_dates else ""
            track["baseline_latest_gi_date"] = gi_dates[-1] if gi_dates else ""
            track["baseline_delivery_nos"] = sorted(
                {_text(d.get("delivery_no")) for d in same_doc if _text(d.get("delivery_no"))}
            )
            track["baseline_delivery_qty"] = round(
                sum(float(d.get("delivery_qty") or 0) for d in same_doc), 3
            )
    return tracks


def build_baseline_timeline_tracks(
    conn: sqlite3.Connection,
    keyword: str,
) -> list[dict[str, Any]]:
    """无船样快照时，用销售订单 + 交货单合成最小全链条。"""
    ensure_sales_baseline_tables(conn)
    kw = _text(keyword)
    if not kw:
        return []
    like = f"%{kw}%"
    sales_rows = [
        dict(row)
        for row in conn.execute(
            """
            SELECT * FROM sales_order_raw
            WHERE sales_document_no = ?
               OR sales_document_no LIKE ?
               OR material_desc LIKE ?
               OR old_material_no LIKE ?
               OR material_no LIKE ?
               OR customer_name LIKE ?
            ORDER BY sales_document_no, sales_line
            """,
            (kw, like, like, like, like, like),
        ).fetchall()
    ]
    if not sales_rows:
        return []

    docs = sorted({_text(r.get("sales_document_no")) for r in sales_rows if _text(r.get("sales_document_no"))})
    delivery_by_doc: dict[str, list[dict[str, Any]]] = {}
    for doc in docs:
        delivery_by_doc[doc] = [
            dict(row)
            for row in conn.execute(
                "SELECT * FROM delivery_note_raw WHERE sales_document_no=? ORDER BY actual_gi_date, delivery_no, delivery_line",
                (doc,),
            ).fetchall()
        ]

    tracks: list[dict[str, Any]] = []
    for row in sales_rows:
        sales_doc = _text(row.get("sales_document_no"))
        sales_line = _text(row.get("sales_line"))
        order_qty = float(row.get("order_qty") or 0)
        shipped_qty = float(row.get("shipped_qty") or 0)
        dns = delivery_by_doc.get(sales_doc) or []
        # 优先同行；否则同物料；否则整单交货
        matched_dns = [
            d
            for d in dns
            if _text(d.get("sales_line")) and _text(d.get("sales_line")) == sales_line
        ]
        if not matched_dns:
            mat = {_text(row.get("material_no")), _text(row.get("old_material_no"))} - {""}
            if mat:
                matched_dns = [
                    d
                    for d in dns
                    if _text(d.get("material_no")) in mat or _text(d.get("old_material_no")) in mat
                ]
        if not matched_dns:
            matched_dns = list(dns)
        dn_qty = sum(float(d.get("delivery_qty") or 0) for d in matched_dns)
        effective_shipped = max(shipped_qty, dn_qty)
        closed = _is_closed_line(order_qty, shipped_qty, dn_qty, _text(row.get("reject_reason")))
        open_qty = 0.0 if closed else max(0.0, order_qty - effective_shipped)
        created = _text(row.get("order_created_date"))[:10]
        channel = _text(row.get("distribution_channel_name"))
        batch_nos = sorted({_text(d.get("batch_no")) for d in matched_dns if _text(d.get("batch_no"))})
        lot_nos = sorted({_text(d.get("lot_no")) for d in matched_dns if _text(d.get("lot_no"))})
        delivery_nos = sorted({_text(d.get("delivery_no")) for d in matched_dns if _text(d.get("delivery_no"))})
        gi_dates = sorted({_text(d.get("actual_gi_date"))[:10] for d in matched_dns if _text(d.get("actual_gi_date"))})
        created_dates = sorted(
            {_text(d.get("delivery_created_date"))[:10] for d in matched_dns if _text(d.get("delivery_created_date"))}
        )

        snapshots: list[dict[str, Any]] = []
        create_snap = {
            "snapshot_date": created or "创建",
            "order_key": _order_key(sales_doc, sales_line),
            "sales_document_no": sales_doc,
            "order_no": sales_line,
            "sold_to_party": _text(row.get("sold_to_party")),
            "material_no": _text(row.get("material_no")),
            "old_material_no": _text(row.get("old_material_no")),
            "material_desc": _text(row.get("material_desc")),
            "customer_masked": _text(row.get("customer_name")),
            "distribution_channel_name": channel,
            "stage_name": "销售订单创建",
            "business_stage": "销售订单创建",
            "line_count": 1,
            "sales_order_qty": order_qty,
            "order_total_qty": order_qty,
            "posted_shipped_qty": 0,
            "shipped_qty": 0,
            "unshipped_qty": order_qty,
            "matched_unshipped_qty": 0,
            "finished_unshipped_qty": 0,
            "inventory_reserved_qty": 0,
            "blend_plan_reserved_qty": 0,
            "second_reserved_qty": 0,
            "first_match_second_unmatch_qty": 0,
            "delivery_notice_qty": 0,
            "unshipped_matched_qty": 0,
            "unshipped_unmatched_qty": order_qty,
            "has_inventory_location": 0,
            "has_blend_order": 0,
            "inventory_locations": "[]",
            "blend_order_nos": "[]",
            "batch_nos": "[]",
            "lot_nos": "[]",
            "match_date": "",
            "order_created_date": created,
            "event_tags": ["销售订单基准", "订单创建"],
            "shipping_channel_type": _channel_type(channel),
            "shipping_cycle_limit_days": 45 if "外贸" in channel else 30,
            "from_sales_baseline": 1,
        }
        snapshots.append(create_snap)

        delivery_timeline = _build_delivery_timeline_events(matched_dns)

        if matched_dns:
            # 优先用交货单创建日；若与过账日不同，轴上会分别打点
            anchor = (
                (created_dates[0] if created_dates else "")
                or (gi_dates[-1] if gi_dates else "")
                or (created or "发货")
            )
            ship_snap = dict(create_snap)
            ship_snap.update(
                {
                    "snapshot_date": anchor,
                    "stage_name": "已发货",
                    "business_stage": "已发货",
                    "posted_shipped_qty": effective_shipped,
                    "shipped_qty": effective_shipped,
                    "unshipped_qty": open_qty,
                    "unshipped_unmatched_qty": open_qty,
                    "batch_nos": json.dumps(batch_nos, ensure_ascii=False),
                    "lot_nos": json.dumps(lot_nos, ensure_ascii=False),
                    "event_tags": [
                        "销售订单基准",
                        "交货单命中，判定已发货" if closed else "交货单部分发货",
                        ("交货单 " + ",".join(delivery_nos[:4])) if delivery_nos else "交货单命中",
                    ],
                }
            )
            snapshots.append(ship_snap)
        elif closed and shipped_qty > 0:
            ship_snap = dict(create_snap)
            ship_snap.update(
                {
                    "snapshot_date": created or "发货",
                    "stage_name": "已发货",
                    "business_stage": "已发货",
                    "posted_shipped_qty": shipped_qty,
                    "shipped_qty": shipped_qty,
                    "unshipped_qty": 0,
                    "unshipped_unmatched_qty": 0,
                    "event_tags": ["销售订单基准", "销售订单已发货数量已满"],
                }
            )
            snapshots.append(ship_snap)

        track = {
            "order_key": _order_key(sales_doc, sales_line),
            "sales_document_no": sales_doc,
            "order_no": sales_line,
            "sold_to_party": _text(row.get("sold_to_party")),
            "material_no": _text(row.get("material_no")),
            "old_material_no": _text(row.get("old_material_no")),
            "material_desc": _text(row.get("material_desc")),
            "customer_masked": _text(row.get("customer_name")),
            "distribution_channel_name": channel,
            "match_date": "",
            "order_created_date": created,
            "snapshots": snapshots,
            "shipped_disappeared": 0,
            "stage_name": snapshots[-1]["stage_name"],
            "from_sales_baseline": 1,
            "baseline_delivery_nos": delivery_nos,
            "baseline_latest_gi_date": gi_dates[-1] if gi_dates else "",
            "baseline_delivery_created_date": created_dates[0] if created_dates else "",
            "delivery_timeline": delivery_timeline,
        }
        tracks.append(track)
    return tracks
