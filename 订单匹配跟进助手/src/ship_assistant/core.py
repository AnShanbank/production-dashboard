from __future__ import annotations

import argparse
import csv
import hashlib
import json
import sqlite3
import urllib.request
import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Any, Iterable

from openpyxl import load_workbook


@dataclass(frozen=True)
class ColumnSpec:
    source_name: str
    field_name: str
    value_type: str


COLUMN_SPECS: list[ColumnSpec] = [
    ColumnSpec("序列号", "serial_no", "text"),
    ColumnSpec("建单人", "document_creator_code", "text"),
    ColumnSpec("库存地点", "inventory_location", "text"),
    ColumnSpec("拼混单号", "blend_order_no", "text"),
    ColumnSpec("匹配日期", "match_date", "date"),
    ColumnSpec("工厂", "plant_code", "text"),
    ColumnSpec("销售和分销凭证号", "sales_document_no", "text"),
    ColumnSpec("订单创建日期", "order_created_date", "date"),
    ColumnSpec("客户脱敏", "customer_masked", "text"),
    ColumnSpec("旧物料号", "old_material_no", "text"),
    ColumnSpec("批号", "batch_no", "text"),
    ColumnSpec("批次号", "lot_no", "text"),
    ColumnSpec("销售订单数量(3)", "sales_order_qty", "real"),
    ColumnSpec("匹配人", "matcher_code", "text"),
    ColumnSpec("拼混计划占用数量", "blend_plan_reserved_qty", "real"),
    ColumnSpec("拼混计划可用数量", "blend_plan_available_qty", "real"),
    ColumnSpec("库存占用数量", "inventory_reserved_qty", "real"),
    ColumnSpec("未匹配数量", "unmatched_qty_primary", "real"),
    ColumnSpec("未匹配数量", "unmatched_qty_secondary", "real"),
    ColumnSpec("未发货数量", "unshipped_qty", "real"),
    ColumnSpec("成品未发货数量", "finished_unshipped_qty", "real"),
    ColumnSpec("已匹配未发货数量", "matched_unshipped_qty", "real"),
    ColumnSpec("物料描述", "material_desc", "text"),
    ColumnSpec("包装规格描述", "package_spec_desc", "text"),
    ColumnSpec("检测体系", "testing_system", "text"),
    ColumnSpec("检测标样", "testing_standard_sample", "text"),
    ColumnSpec("销售组织", "sales_org_code", "text"),
    ColumnSpec("销售员", "salesperson_code", "text"),
    ColumnSpec("制单人名称", "document_creator_name", "text"),
    ColumnSpec("分销渠道", "distribution_channel_code", "text"),
    ColumnSpec("分销渠道名称", "distribution_channel_name", "text"),
    ColumnSpec("订单号", "order_no", "text"),
    ColumnSpec("二次占用数量", "second_reserved_qty", "real"),
    ColumnSpec("拼混单数量", "blend_order_qty", "real"),
    ColumnSpec("同批号拼混单总量", "same_batch_blend_total_qty", "real"),
    ColumnSpec("已发货过账数量", "posted_shipped_qty", "real"),
    ColumnSpec("通知发货数量", "delivery_notice_qty", "real"),
    ColumnSpec("一次匹配二次未匹配数量", "first_match_second_unmatch_qty", "real"),
    ColumnSpec("销售员", "salesperson_name", "text"),
    ColumnSpec("销售区域", "sales_region_name", "text"),
    ColumnSpec("销售区域", "sales_region_code", "text"),
    ColumnSpec("船样订单", "ship_sample_order_flag", "text"),
    ColumnSpec("英文品名", "english_material_name", "text"),
    ColumnSpec("所有凭证项目的总体拒绝状态", "overall_rejection_status", "text"),
    ColumnSpec("订单原因（业务交易原因）", "order_reason", "text"),
    ColumnSpec("售达方", "sold_to_party", "text"),
    ColumnSpec("物料编号", "material_no", "text"),
]

MAIN_DB_DEFAULT = "data/ship_tracking.db"
SECURE_DB_DEFAULT = "data/customer_secure.db"
SOURCE_HEADER_ALIASES: dict[str, list[str]] = {
    "customer_masked": ["客户脱敏", "客户名称"],
}


# #region debug-point A:reporter
def _debug_report(hypothesis_id: str, location: str, msg: str, data: dict[str, Any] | None = None) -> None:
    env_path = Path(".dbg/ship-report-decoding.env")
    debug_url = "http://127.0.0.1:7777/event"
    session_id = "ship-report-decoding"
    try:
        content = env_path.read_text(encoding="utf-8")
        for line in content.splitlines():
            if line.startswith("DEBUG_SERVER_URL="):
                debug_url = line.split("=", 1)[1].strip() or debug_url
            elif line.startswith("DEBUG_SESSION_ID="):
                session_id = line.split("=", 1)[1].strip() or session_id
    except Exception:
        pass
    payload = {
        "sessionId": session_id,
        "runId": "pre-fix",
        "hypothesisId": hypothesis_id,
        "location": location,
        "msg": msg,
        "data": data or {},
        "ts": int(datetime.now().timestamp() * 1000),
    }
    try:
        request = urllib.request.Request(
            debug_url,
            data=json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        urllib.request.urlopen(request, timeout=2).read()
    except Exception:
        pass


def _header_index_map(headers: list[str]) -> dict[str, int]:
    index_map: dict[str, int] = {}
    for idx, header in enumerate(headers):
        key = str(header or "").strip()
        if key and key not in index_map:
            index_map[key] = idx
    return index_map


def _header_positions(headers: list[str]) -> dict[str, list[int]]:
    positions: dict[str, list[int]] = defaultdict(list)
    for idx, header in enumerate(headers):
        key = str(header or "").strip()
        if key:
            positions[key].append(idx)
    return positions


def _resolve_column_indexes(headers: list[str]) -> tuple[list[int | None], list[dict[str, Any]]]:
    header_positions = _header_positions(headers)
    header_usage: dict[str, int] = defaultdict(int)
    resolved_indexes: list[int | None] = []
    resolved_meta: list[dict[str, Any]] = []
    for spec in COLUMN_SPECS:
        candidates = SOURCE_HEADER_ALIASES.get(spec.field_name, [spec.source_name])
        chosen_header = None
        chosen_index = None
        for candidate in candidates:
            indexes = header_positions.get(candidate, [])
            usage = header_usage.get(candidate, 0)
            if usage < len(indexes):
                chosen_header = candidate
                chosen_index = indexes[usage]
                header_usage[candidate] = usage + 1
                break
        resolved_indexes.append(chosen_index)
        resolved_meta.append(
            {
                "field_name": spec.field_name,
                "source_name": spec.source_name,
                "resolved_header": chosen_header,
                "resolved_index": chosen_index,
            }
        )
    return resolved_indexes, resolved_meta


def _row_value_by_header(row: tuple[Any, ...], header_index_map: dict[str, int], header_name: str) -> Any:
    idx = header_index_map.get(header_name)
    if idx is None or idx >= len(row):
        return None
    return row[idx]


# #endregion


def _normalize_value(raw: Any, value_type: str) -> Any:
    if raw is None:
        return None
    if value_type == "real":
        if raw == "":
            return None
        return float(raw)
    if value_type == "date":
        if isinstance(raw, datetime):
            return raw.date().isoformat()
        if isinstance(raw, date):
            return raw.isoformat()
        text = str(raw).strip()
        return text or None
    text = str(raw).strip()
    return text or None


def _sorted_json(values: Iterable[str]) -> str:
    clean = sorted({value for value in values if value})
    return json.dumps(clean, ensure_ascii=False)


def _sha1_from_row(values: list[Any]) -> str:
    payload = json.dumps(values, ensure_ascii=False, default=str)
    return hashlib.sha1(payload.encode("utf-8")).hexdigest()


def _key_part(value: Any) -> str:
    return str(value or "").strip()


def _business_order_key(record: dict[str, Any]) -> str:
    """稳定唯一凭证（订单主线键）。

    设计目标：船样报表中一个销售订单会展开成多行（批号/批次号多个），
    全链图要按“订单行/物料”追踪，而不是按批号抖动切成新单。

    若 key 含批号/批次号：占用释放、换批、批次从空填上时，旧 key 会被当成
    “消失”（is_missing_order），新 key 当成“新订单”，从而误判已发货、并放大消失行数。

    因此：
    - 有订单号（SAP 行）→「销售单号 + 订单号」
    - 无订单号 →「销售单号 + 旧物料号/物料号」（同单同产品多批合并，批号进 batch_nos）
    - 键中绝不包含批号/批次号
    """
    so = _key_part(record.get("sales_document_no"))
    order_no = _key_part(record.get("order_no"))
    if so and order_no:
        return so + "|" + order_no
    mat = _key_part(record.get("old_material_no")) or _key_part(record.get("material_no"))
    if so and mat:
        # 中间空段表示无订单行，便于与「销售单|订单行」区分
        return so + "||" + mat
    return so


def _is_blank_order_key(order_key: str) -> bool:
    """Excel 合计行等会生成全空组合键（|||||），不能当作订单主线。"""
    return not any(part.strip() for part in str(order_key or "").split("|"))


def _is_identifiable_order_row(record: dict[str, Any]) -> bool:
    """至少具备销售单/订单号/物料之一，才视为有效船样明细行。"""
    return bool(
        _key_part(record.get("sales_document_no"))
        or _key_part(record.get("order_no"))
        or _key_part(record.get("material_no"))
        or _key_part(record.get("old_material_no"))
    )


def _build_stage(record: dict[str, Any]) -> str:
    if (record.get("delivery_notice_qty") or 0) > 0:
        return "已通知发货"
    if (record.get("finished_unshipped_qty") or 0) > 0 and record.get("inventory_locations"):
        return "成品待发货"
    if (record.get("second_reserved_qty") or 0) > 0:
        return "已二次匹配"
    if (record.get("first_match_second_unmatch_qty") or 0) > 0:
        return "一次匹配未完成"
    if record.get("blend_order_nos"):
        return "已匹配待落库"
    if (record.get("inventory_reserved_qty") or 0) > 0:
        return "库存占用待匹配"
    return "待匹配"


def _table_columns_sql() -> str:
    fixed = [
        "snapshot_date TEXT NOT NULL",
        "import_batch_id TEXT NOT NULL",
        "source_file_name TEXT NOT NULL",
        "source_row_no INTEGER NOT NULL",
        "row_sha1 TEXT NOT NULL",
    ]
    dynamic = []
    for spec in COLUMN_SPECS:
        if spec.value_type == "real":
            sql_type = "REAL"
        else:
            sql_type = "TEXT"
        dynamic.append(f"{spec.field_name} {sql_type}")
    return ",\n            ".join(fixed + dynamic)


def connect(db_path: str | Path) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    return conn


def init_databases(main_db_path: str | Path, secure_db_path: str | Path) -> None:
    Path(main_db_path).parent.mkdir(parents=True, exist_ok=True)
    Path(secure_db_path).parent.mkdir(parents=True, exist_ok=True)

    with connect(main_db_path) as conn:
        conn.executescript(
            f"""
            PRAGMA journal_mode=WAL;

            CREATE TABLE IF NOT EXISTS import_batch (
                import_batch_id TEXT PRIMARY KEY,
                snapshot_date TEXT NOT NULL,
                source_file_name TEXT NOT NULL,
                imported_at TEXT NOT NULL,
                row_count INTEGER NOT NULL,
                notes TEXT
            );

            CREATE TABLE IF NOT EXISTS ship_sample_raw (
                {_table_columns_sql()},
                PRIMARY KEY (snapshot_date, source_row_no, source_file_name)
            );

            CREATE TABLE IF NOT EXISTS order_daily_status (
                snapshot_date TEXT NOT NULL,
                order_key TEXT NOT NULL,
                sales_document_no TEXT,
                order_no TEXT,
                sold_to_party TEXT,
                material_no TEXT,
                old_material_no TEXT,
                material_desc TEXT,
                sales_region_name TEXT,
                sales_region_code TEXT,
                sales_org_code TEXT,
                distribution_channel_code TEXT,
                distribution_channel_name TEXT,
                testing_system TEXT,
                package_spec_desc TEXT,
                customer_masked TEXT,
                inventory_locations TEXT,
                blend_order_nos TEXT,
                batch_nos TEXT,
                lot_nos TEXT,
                line_count INTEGER NOT NULL,
                sales_order_qty REAL NOT NULL,
                blend_plan_reserved_qty REAL NOT NULL,
                blend_plan_available_qty REAL NOT NULL,
                inventory_reserved_qty REAL NOT NULL,
                unmatched_qty_primary REAL NOT NULL,
                unmatched_qty_secondary REAL NOT NULL,
                unshipped_qty REAL NOT NULL,
                finished_unshipped_qty REAL NOT NULL,
                matched_unshipped_qty REAL NOT NULL,
                second_reserved_qty REAL NOT NULL,
                blend_order_qty REAL NOT NULL,
                same_batch_blend_total_qty REAL NOT NULL,
                posted_shipped_qty REAL NOT NULL,
                delivery_notice_qty REAL NOT NULL,
                first_match_second_unmatch_qty REAL NOT NULL,
                has_inventory_location INTEGER NOT NULL,
                has_blend_order INTEGER NOT NULL,
                stage_name TEXT NOT NULL,
                PRIMARY KEY (snapshot_date, order_key)
            );

            CREATE TABLE IF NOT EXISTS order_change_event (
                from_snapshot_date TEXT NOT NULL,
                to_snapshot_date TEXT NOT NULL,
                order_key TEXT NOT NULL,
                sales_document_no TEXT,
                order_no TEXT,
                sold_to_party TEXT,
                material_no TEXT,
                old_stage_name TEXT,
                new_stage_name TEXT,
                is_new_order INTEGER NOT NULL,
                is_missing_order INTEGER NOT NULL,
                entered_second_match INTEGER NOT NULL,
                resolved_second_gap INTEGER NOT NULL,
                entered_inventory_location INTEGER NOT NULL,
                line_count_before INTEGER NOT NULL,
                line_count_after INTEGER NOT NULL,
                second_reserved_qty_before REAL NOT NULL,
                second_reserved_qty_after REAL NOT NULL,
                first_match_second_unmatch_qty_before REAL NOT NULL,
                first_match_second_unmatch_qty_after REAL NOT NULL,
                matched_unshipped_qty_before REAL NOT NULL,
                matched_unshipped_qty_after REAL NOT NULL,
                finished_unshipped_qty_before REAL NOT NULL,
                finished_unshipped_qty_after REAL NOT NULL,
                unshipped_qty_before REAL NOT NULL,
                unshipped_qty_after REAL NOT NULL,
                inventory_locations_before TEXT,
                inventory_locations_after TEXT,
                blend_order_nos_before TEXT,
                blend_order_nos_after TEXT,
                PRIMARY KEY (from_snapshot_date, to_snapshot_date, order_key)
            );
            """
        )
        from .production_link import ensure_production_tables

        ensure_production_tables(conn)

    with connect(secure_db_path) as conn:
        conn.executescript(
            """
            PRAGMA journal_mode=WAL;

            CREATE TABLE IF NOT EXISTS customer_secure_map (
                sold_to_party TEXT PRIMARY KEY,
                customer_name TEXT NOT NULL,
                customer_short_name TEXT,
                sensitivity_level TEXT NOT NULL DEFAULT 'confidential',
                notes TEXT,
                updated_at TEXT NOT NULL
            );
            """
        )


def load_sheet_rows(xlsx_path: str | Path) -> list[dict[str, Any]]:
    workbook = load_workbook(filename=str(xlsx_path), data_only=True)
    worksheet = workbook["Sheet1"]
    rows = list(worksheet.iter_rows(values_only=True))
    if not rows:
        return []
    actual_headers = [str(value or "").strip() for value in rows[0]]
    expected_headers = [spec.source_name for spec in COLUMN_SPECS]
    header_index_map = _header_index_map(actual_headers)
    resolved_indexes, resolved_meta = _resolve_column_indexes(actual_headers)
    missing_headers = sorted({name for name in expected_headers if name not in actual_headers})
    extra_headers = sorted({name for name in actual_headers if name and name not in expected_headers})
    header_mismatch = actual_headers != expected_headers
    # #region debug-point B:sheet-header
    _debug_report(
        "B",
        "core.py:load_sheet_rows:header",
        "[DEBUG] 船样表头检查",
        {
            "file": str(xlsx_path),
            "sheet": worksheet.title,
            "header_count": len(actual_headers),
            "header_mismatch": header_mismatch,
            "missing_headers": missing_headers,
            "extra_headers": extra_headers,
            "actual_headers": actual_headers,
            "resolved_meta": resolved_meta,
        },
    )
    # #endregion

    data_rows: list[dict[str, Any]] = []
    suspicious_rows = 0
    for source_row_no, row in enumerate(rows[1:], start=2):
        if not row:
            continue
        record: dict[str, Any] = {}
        normalized_values: list[Any] = []
        has_value = False
        for idx, spec in enumerate(COLUMN_SPECS):
            source_idx = resolved_indexes[idx]
            raw_value = row[source_idx] if source_idx is not None and source_idx < len(row) else None
            value = _normalize_value(raw_value, spec.value_type)
            if value not in (None, "", 0.0):
                has_value = True
            record[spec.field_name] = value
            normalized_values.append(value)
        if not has_value:
            continue
        # 跳过仅含合计数量、无销售单/订单号/物料的报表尾部汇总行
        if not _is_identifiable_order_row(record):
            continue
        record["_source_row_no"] = source_row_no
        record["_row_sha1"] = _sha1_from_row(normalized_values)
        data_rows.append(record)
        row_has_zero_qty_gap = (record.get("sales_order_qty") or 0) == 0 and (
            (record.get("matched_unshipped_qty") or 0) > 0
            or (record.get("finished_unshipped_qty") or 0) > 0
            or (record.get("first_match_second_unmatch_qty") or 0) > 0
        )
        row_missing_customer = not record.get("customer_masked")
        if suspicious_rows < 5 and (header_mismatch or row_has_zero_qty_gap or row_missing_customer):
            suspicious_rows += 1
            # #region debug-point C:row-parse
            _debug_report(
                "C",
                "core.py:load_sheet_rows:row-parse",
                "[DEBUG] 船样行解析样本",
                {
                    "file": str(xlsx_path),
                    "source_row_no": source_row_no,
                    "raw_customer_name": _row_value_by_header(row, header_index_map, "客户名称"),
                    "raw_customer_masked": _row_value_by_header(row, header_index_map, "客户脱敏"),
                    "parsed_customer_masked": record.get("customer_masked"),
                    "raw_channel_name": _row_value_by_header(row, header_index_map, "分销渠道名称"),
                    "parsed_channel_name": record.get("distribution_channel_name"),
                    "raw_sales_order_qty": _row_value_by_header(row, header_index_map, "销售订单数量(3)"),
                    "parsed_sales_order_qty": record.get("sales_order_qty"),
                    "raw_finished_unshipped_qty": _row_value_by_header(row, header_index_map, "成品未发货数量"),
                    "parsed_finished_unshipped_qty": record.get("finished_unshipped_qty"),
                    "raw_order_no": _row_value_by_header(row, header_index_map, "订单号"),
                    "parsed_order_no": record.get("order_no"),
                    "raw_sold_to_party": _row_value_by_header(row, header_index_map, "售达方"),
                    "parsed_sold_to_party": record.get("sold_to_party"),
                },
            )
            # #endregion
    # #region debug-point D:load-summary
    _debug_report(
        "D",
        "core.py:load_sheet_rows:summary",
        "[DEBUG] 船样原始明细读取完成",
        {
            "file": str(xlsx_path),
            "row_count": len(data_rows),
            "suspicious_row_samples": suspicious_rows,
        },
    )
    # #endregion
    return data_rows


def replace_snapshot(main_db_path: str | Path, xlsx_path: str | Path, snapshot_date: str) -> dict[str, Any]:
    snapshot_rows = load_sheet_rows(xlsx_path)
    import_batch_id = str(uuid.uuid4())
    source_file_name = Path(xlsx_path).name
    imported_at = datetime.now().isoformat(timespec="seconds")

    with connect(main_db_path) as conn:
        # 先查询历史上已有客户名称的售达方映射（取最新日期的优先）
        sold_to_name_map = {}
        for row in conn.execute(
            """
            SELECT sold_to_party, customer_masked
            FROM ship_sample_raw
            WHERE customer_masked IS NOT NULL AND customer_masked != ''
            ORDER BY snapshot_date DESC, source_row_no
            """
        ):
            sold_to = row["sold_to_party"]
            name = row["customer_masked"]
            if sold_to and sold_to not in sold_to_name_map:
                sold_to_name_map[sold_to] = name

        conn.execute("DELETE FROM ship_sample_raw WHERE snapshot_date = ?", (snapshot_date,))
        conn.execute("DELETE FROM order_daily_status WHERE snapshot_date = ?", (snapshot_date,))
        conn.execute(
            "DELETE FROM order_change_event WHERE from_snapshot_date = ? OR to_snapshot_date = ?",
            (snapshot_date, snapshot_date),
        )
        conn.execute("DELETE FROM import_batch WHERE snapshot_date = ?", (snapshot_date,))

        insert_columns = [
            "snapshot_date",
            "import_batch_id",
            "source_file_name",
            "source_row_no",
            "row_sha1",
            *[spec.field_name for spec in COLUMN_SPECS],
        ]
        placeholders = ",".join(["?"] * len(insert_columns))
        insert_sql = f"INSERT INTO ship_sample_raw ({','.join(insert_columns)}) VALUES ({placeholders})"

        filled_count = 0
        for record in snapshot_rows:
            sold_to = record.get("sold_to_party")
            # 如果当前记录客户名称为空但历史有，优先用历史的
            if (not record.get("customer_masked")) and sold_to and sold_to in sold_to_name_map:
                record["customer_masked"] = sold_to_name_map[sold_to]
                filled_count += 1

            row_values = [
                snapshot_date,
                import_batch_id,
                source_file_name,
                record["_source_row_no"],
                record["_row_sha1"],
                *[record.get(spec.field_name) for spec in COLUMN_SPECS],
            ]
            conn.execute(insert_sql, row_values)

        conn.execute(
            """
            INSERT INTO import_batch (
                import_batch_id, snapshot_date, source_file_name, imported_at, row_count, notes
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            (import_batch_id, snapshot_date, source_file_name, imported_at, len(snapshot_rows),
             f"replace import{', auto-filled ' + str(filled_count) + ' customer names from history' if filled_count else ''}"),
        )

    rebuild_daily_status(main_db_path, snapshot_date)
    return {
        "snapshot_date": snapshot_date,
        "import_batch_id": import_batch_id,
        "row_count": len(snapshot_rows),
        "source_file_name": source_file_name,
        "filled_customer_names": filled_count,
    }


def rebuild_daily_status(main_db_path: str | Path, snapshot_date: str) -> None:
    with connect(main_db_path) as conn:
        raw_rows = conn.execute(
            "SELECT * FROM ship_sample_raw WHERE snapshot_date = ? ORDER BY source_row_no",
            (snapshot_date,),
        ).fetchall()

        grouped: dict[str, list[sqlite3.Row]] = defaultdict(list)
        for row in raw_rows:
            grouped[_business_order_key(dict(row))].append(row)

        conn.execute("DELETE FROM order_daily_status WHERE snapshot_date = ?", (snapshot_date,))
        suspicious_orders: list[dict[str, Any]] = []
        missing_customer_orders = 0
        zero_qty_orders = 0

        for order_key, rows in grouped.items():
            # 历史误写为 "|||"；实际全空键为 "|||||"（6 段空值）
            if _is_blank_order_key(order_key):
                continue
            if not _is_identifiable_order_row(dict(rows[0])):
                continue

            sums = {
                "sales_order_qty": 0.0,
                "blend_plan_reserved_qty": 0.0,
                "blend_plan_available_qty": 0.0,
                "inventory_reserved_qty": 0.0,
                "unmatched_qty_primary": 0.0,
                "unmatched_qty_secondary": 0.0,
                "unshipped_qty": 0.0,
                "finished_unshipped_qty": 0.0,
                "matched_unshipped_qty": 0.0,
                "second_reserved_qty": 0.0,
                "blend_order_qty": 0.0,
                "same_batch_blend_total_qty": 0.0,
                "posted_shipped_qty": 0.0,
                "delivery_notice_qty": 0.0,
                "first_match_second_unmatch_qty": 0.0,
            }
            locations: set[str] = set()
            blend_orders: set[str] = set()
            batch_nos: set[str] = set()
            lot_nos: set[str] = set()

            for row in rows:
                row_dict = dict(row)
                for metric_name in sums:
                    sums[metric_name] += float(row_dict.get(metric_name) or 0)
                if row["inventory_location"]:
                    locations.add(row["inventory_location"])
                if row["blend_order_no"]:
                    blend_orders.add(row["blend_order_no"])
                if row["batch_no"]:
                    batch_nos.add(row["batch_no"])
                if row["lot_no"]:
                    lot_nos.add(row["lot_no"])

            first_row = rows[0]
            status_record = {
                "snapshot_date": snapshot_date,
                "order_key": order_key,
                "sales_document_no": first_row["sales_document_no"],
                "order_no": first_row["order_no"],
                "sold_to_party": first_row["sold_to_party"],
                "material_no": first_row["material_no"],
                "old_material_no": first_row["old_material_no"],
                "material_desc": first_row["material_desc"],
                "sales_region_name": first_row["sales_region_name"],
                "sales_region_code": first_row["sales_region_code"],
                "sales_org_code": first_row["sales_org_code"],
                "distribution_channel_code": first_row["distribution_channel_code"],
                "distribution_channel_name": first_row["distribution_channel_name"],
                "testing_system": first_row["testing_system"],
                "package_spec_desc": first_row["package_spec_desc"],
                "customer_masked": first_row["customer_masked"],
                "inventory_locations": _sorted_json(locations),
                "blend_order_nos": _sorted_json(blend_orders),
                "batch_nos": _sorted_json(batch_nos),
                "lot_nos": _sorted_json(lot_nos),
                "line_count": len(rows),
                **sums,
                "has_inventory_location": 1 if locations else 0,
                "has_blend_order": 1 if blend_orders else 0,
            }
            status_record["stage_name"] = _build_stage(status_record)
            if not status_record["customer_masked"]:
                missing_customer_orders += 1
            if (status_record["sales_order_qty"] or 0) == 0 and (
                (status_record["matched_unshipped_qty"] or 0) > 0
                or (status_record["finished_unshipped_qty"] or 0) > 0
                or (status_record["first_match_second_unmatch_qty"] or 0) > 0
            ):
                zero_qty_orders += 1
            if len(suspicious_orders) < 5 and (
                not status_record["customer_masked"]
                or (
                    (status_record["sales_order_qty"] or 0) == 0
                    and (
                        (status_record["matched_unshipped_qty"] or 0) > 0
                        or (status_record["finished_unshipped_qty"] or 0) > 0
                        or (status_record["first_match_second_unmatch_qty"] or 0) > 0
                    )
                )
            ):
                suspicious_orders.append(
                    {
                        "order_key": order_key,
                        "customer_masked": status_record["customer_masked"],
                        "distribution_channel_name": status_record["distribution_channel_name"],
                        "sales_order_qty": status_record["sales_order_qty"],
                        "matched_unshipped_qty": status_record["matched_unshipped_qty"],
                        "finished_unshipped_qty": status_record["finished_unshipped_qty"],
                        "first_match_second_unmatch_qty": status_record["first_match_second_unmatch_qty"],
                        "batch_nos": status_record["batch_nos"],
                        "lot_nos": status_record["lot_nos"],
                    }
                )

            conn.execute(
                """
                INSERT INTO order_daily_status (
                    snapshot_date, order_key, sales_document_no, order_no, sold_to_party, material_no,
                    old_material_no, material_desc, sales_region_name, sales_region_code, sales_org_code,
                    distribution_channel_code, distribution_channel_name, testing_system, package_spec_desc,
                    customer_masked, inventory_locations, blend_order_nos, batch_nos, lot_nos, line_count,
                    sales_order_qty, blend_plan_reserved_qty, blend_plan_available_qty, inventory_reserved_qty,
                    unmatched_qty_primary, unmatched_qty_secondary, unshipped_qty, finished_unshipped_qty,
                    matched_unshipped_qty, second_reserved_qty, blend_order_qty, same_batch_blend_total_qty,
                    posted_shipped_qty, delivery_notice_qty, first_match_second_unmatch_qty,
                    has_inventory_location, has_blend_order, stage_name
                ) VALUES (
                    :snapshot_date, :order_key, :sales_document_no, :order_no, :sold_to_party, :material_no,
                    :old_material_no, :material_desc, :sales_region_name, :sales_region_code, :sales_org_code,
                    :distribution_channel_code, :distribution_channel_name, :testing_system, :package_spec_desc,
                    :customer_masked, :inventory_locations, :blend_order_nos, :batch_nos, :lot_nos, :line_count,
                    :sales_order_qty, :blend_plan_reserved_qty, :blend_plan_available_qty, :inventory_reserved_qty,
                    :unmatched_qty_primary, :unmatched_qty_secondary, :unshipped_qty, :finished_unshipped_qty,
                    :matched_unshipped_qty, :second_reserved_qty, :blend_order_qty, :same_batch_blend_total_qty,
                    :posted_shipped_qty, :delivery_notice_qty, :first_match_second_unmatch_qty,
                    :has_inventory_location, :has_blend_order, :stage_name
                )
                """,
                status_record,
            )
        # #region debug-point E:aggregate-summary
        _debug_report(
            "E",
            "core.py:rebuild_daily_status:summary",
            "[DEBUG] 船样订单主线聚合完成",
            {
                "snapshot_date": snapshot_date,
                "raw_row_count": len(raw_rows),
                "order_count": len(grouped),
                "missing_customer_orders": missing_customer_orders,
                "zero_qty_orders": zero_qty_orders,
                "samples": suspicious_orders,
            },
        )
        # #endregion


def _empty_status(snapshot_date: str, order_key: str) -> dict[str, Any]:
    return {
        "snapshot_date": snapshot_date,
        "order_key": order_key,
        "sales_document_no": None,
        "order_no": None,
        "sold_to_party": None,
        "material_no": None,
        "stage_name": None,
        "line_count": 0,
        "second_reserved_qty": 0.0,
        "first_match_second_unmatch_qty": 0.0,
        "matched_unshipped_qty": 0.0,
        "finished_unshipped_qty": 0.0,
        "unshipped_qty": 0.0,
        "inventory_locations": json.dumps([], ensure_ascii=False),
        "blend_order_nos": json.dumps([], ensure_ascii=False),
        "has_inventory_location": 0,
    }


def rebuild_change_events(main_db_path: str | Path, from_snapshot_date: str, to_snapshot_date: str) -> dict[str, Any]:
    with connect(main_db_path) as conn:
        before_rows = conn.execute(
            "SELECT * FROM order_daily_status WHERE snapshot_date = ?",
            (from_snapshot_date,),
        ).fetchall()
        after_rows = conn.execute(
            "SELECT * FROM order_daily_status WHERE snapshot_date = ?",
            (to_snapshot_date,),
        ).fetchall()

        before_map = {row["order_key"]: dict(row) for row in before_rows}
        after_map = {row["order_key"]: dict(row) for row in after_rows}
        all_keys = sorted(set(before_map) | set(after_map))

        conn.execute(
            "DELETE FROM order_change_event WHERE from_snapshot_date = ? AND to_snapshot_date = ?",
            (from_snapshot_date, to_snapshot_date),
        )

        summary = {
            "new_orders": 0,
            "missing_orders": 0,
            "entered_second_match": 0,
            "resolved_second_gap": 0,
            "entered_inventory_location": 0,
            "stage_changed": 0,
        }

        for order_key in all_keys:
            before = before_map.get(order_key, _empty_status(from_snapshot_date, order_key))
            after = after_map.get(order_key, _empty_status(to_snapshot_date, order_key))

            is_new_order = 1 if order_key not in before_map else 0
            is_missing_order = 1 if order_key not in after_map else 0
            entered_second_match = 1 if float(before["second_reserved_qty"] or 0) == 0 and float(after["second_reserved_qty"] or 0) > 0 else 0
            resolved_second_gap = 1 if float(before["first_match_second_unmatch_qty"] or 0) > 0 and float(after["first_match_second_unmatch_qty"] or 0) <= 0 else 0
            entered_inventory_location = 1 if int(before["has_inventory_location"] or 0) == 0 and int(after["has_inventory_location"] or 0) == 1 else 0

            if is_new_order:
                summary["new_orders"] += 1
            if is_missing_order:
                summary["missing_orders"] += 1
            if entered_second_match:
                summary["entered_second_match"] += 1
            if resolved_second_gap:
                summary["resolved_second_gap"] += 1
            if entered_inventory_location:
                summary["entered_inventory_location"] += 1
            if before.get("stage_name") != after.get("stage_name"):
                summary["stage_changed"] += 1

            conn.execute(
                """
                INSERT INTO order_change_event (
                    from_snapshot_date, to_snapshot_date, order_key, sales_document_no, order_no, sold_to_party,
                    material_no, old_stage_name, new_stage_name, is_new_order, is_missing_order,
                    entered_second_match, resolved_second_gap, entered_inventory_location,
                    line_count_before, line_count_after, second_reserved_qty_before, second_reserved_qty_after,
                    first_match_second_unmatch_qty_before, first_match_second_unmatch_qty_after,
                    matched_unshipped_qty_before, matched_unshipped_qty_after,
                    finished_unshipped_qty_before, finished_unshipped_qty_after,
                    unshipped_qty_before, unshipped_qty_after, inventory_locations_before,
                    inventory_locations_after, blend_order_nos_before, blend_order_nos_after
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    from_snapshot_date,
                    to_snapshot_date,
                    order_key,
                    after.get("sales_document_no") or before.get("sales_document_no"),
                    after.get("order_no") or before.get("order_no"),
                    after.get("sold_to_party") or before.get("sold_to_party"),
                    after.get("material_no") or before.get("material_no"),
                    before.get("stage_name"),
                    after.get("stage_name"),
                    is_new_order,
                    is_missing_order,
                    entered_second_match,
                    resolved_second_gap,
                    entered_inventory_location,
                    int(before.get("line_count") or 0),
                    int(after.get("line_count") or 0),
                    float(before.get("second_reserved_qty") or 0),
                    float(after.get("second_reserved_qty") or 0),
                    float(before.get("first_match_second_unmatch_qty") or 0),
                    float(after.get("first_match_second_unmatch_qty") or 0),
                    float(before.get("matched_unshipped_qty") or 0),
                    float(after.get("matched_unshipped_qty") or 0),
                    float(before.get("finished_unshipped_qty") or 0),
                    float(after.get("finished_unshipped_qty") or 0),
                    float(before.get("unshipped_qty") or 0),
                    float(after.get("unshipped_qty") or 0),
                    before.get("inventory_locations"),
                    after.get("inventory_locations"),
                    before.get("blend_order_nos"),
                    after.get("blend_order_nos"),
                ),
            )

        return summary


def export_change_report(
    main_db_path: str | Path,
    from_snapshot_date: str,
    to_snapshot_date: str,
    output_csv_path: str | Path,
) -> dict[str, Any]:
    summary = rebuild_change_events(main_db_path, from_snapshot_date, to_snapshot_date)
    output_path = Path(output_csv_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    with connect(main_db_path) as conn, output_path.open("w", newline="", encoding="utf-8-sig") as handle:
        rows = conn.execute(
            """
            SELECT 
                e.*,
                COALESCE(a.customer_masked, b.customer_masked) AS customer_masked,
                COALESCE(a.material_desc, b.material_desc) AS material_desc
            FROM order_change_event e
            LEFT JOIN order_daily_status a ON e.order_key = a.order_key AND a.snapshot_date = e.to_snapshot_date
            LEFT JOIN order_daily_status b ON e.order_key = b.order_key AND b.snapshot_date = e.from_snapshot_date
            WHERE e.from_snapshot_date = ? AND e.to_snapshot_date = ?
            ORDER BY e.entered_second_match DESC, e.resolved_second_gap DESC, e.entered_inventory_location DESC, e.order_key
            """,
            (from_snapshot_date, to_snapshot_date),
        ).fetchall()
        writer = csv.writer(handle)
        writer.writerow(rows[0].keys() if rows else [])
        for row in rows:
            writer.writerow(list(row))

    summary["output_csv_path"] = str(output_path)
    return summary


def import_customer_secure_map(secure_db_path: str | Path, csv_path: str | Path) -> int:
    now = datetime.now().isoformat(timespec="seconds")
    imported = 0
    with connect(secure_db_path) as conn, Path(csv_path).open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        for row in reader:
            sold_to_party = (row.get("sold_to_party") or "").strip()
            customer_name = (row.get("customer_name") or "").strip()
            if not sold_to_party or not customer_name:
                continue
            conn.execute(
                """
                INSERT INTO customer_secure_map (
                    sold_to_party, customer_name, customer_short_name, sensitivity_level, notes, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(sold_to_party) DO UPDATE SET
                    customer_name = excluded.customer_name,
                    customer_short_name = excluded.customer_short_name,
                    sensitivity_level = excluded.sensitivity_level,
                    notes = excluded.notes,
                    updated_at = excluded.updated_at
                """,
                (
                    sold_to_party,
                    customer_name,
                    (row.get("customer_short_name") or "").strip() or None,
                    (row.get("sensitivity_level") or "confidential").strip(),
                    (row.get("notes") or "").strip() or None,
                    now,
                ),
            )
            imported += 1
    return imported


def backfill_customer_names(main_db_path: str | Path) -> dict[str, Any]:
    """回溯更新所有历史快照中的客户名称"""
    with connect(main_db_path) as conn:
        # 第一步：从所有快照中收集最全的售达方→客户名称映射（优先最新日期的）
        sold_to_name_map = {}
        for row in conn.execute(
            """
            SELECT sold_to_party, customer_masked
            FROM ship_sample_raw
            WHERE customer_masked IS NOT NULL AND customer_masked != ''
            ORDER BY snapshot_date DESC, source_row_no
            """
        ):
            sold_to = row["sold_to_party"]
            name = row["customer_masked"]
            if sold_to and sold_to not in sold_to_name_map:
                sold_to_name_map[sold_to] = name
        
        if not sold_to_name_map:
            return {"updated_rows": 0, "updated_orders": 0, "message": "no customer names available to backfill"}
        
        # 第二步：更新 ship_sample_raw 表中的缺失客户名称
        raw_update_count = 0
        for sold_to, name in sold_to_name_map.items():
            result = conn.execute(
                """
                UPDATE ship_sample_raw
                SET customer_masked = ?
                WHERE sold_to_party = ?
                AND (customer_masked IS NULL OR customer_masked = '')
                """,
                (name, sold_to)
            )
            raw_update_count += result.rowcount
        
        # 第三步：更新 order_daily_status 表中的缺失客户名称
        order_update_count = 0
        for sold_to, name in sold_to_name_map.items():
            result = conn.execute(
                """
                UPDATE order_daily_status
                SET customer_masked = ?
                WHERE sold_to_party = ?
                AND (customer_masked IS NULL OR customer_masked = '')
                """,
                (name, sold_to)
            )
            order_update_count += result.rowcount
        
        return {
            "updated_raw_rows": raw_update_count,
            "updated_order_rows": order_update_count,
            "sold_to_mappings": len(sold_to_name_map)
        }


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--main-db", default=MAIN_DB_DEFAULT)
    parser.add_argument("--secure-db", default=SECURE_DB_DEFAULT)
    return parser.parse_args(argv)
