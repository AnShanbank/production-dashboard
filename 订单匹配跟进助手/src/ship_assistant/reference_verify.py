
import json
import sqlite3
from functools import lru_cache
from pathlib import Path
from typing import Any

from openpyxl import load_workbook


def _text(value):
    return str(value or "").strip()


def _num(value):
    try:
        return float(value or 0)
    except Exception:
        return 0.0


def _parse_multi_value(value):
    if value is None:
        return []
    if isinstance(value, list):
        return [_text(item) for item in value if _text(item)]
    text = _text(value)
    if not text:
        return []
    if text.startswith("[") and text.endswith("]"):
        try:
            raw = json.loads(text)
            if isinstance(raw, list):
                return [_text(item) for item in raw if _text(item)]
        except Exception:
            pass
    return [text]


def _pick_header(header_map, *names):
    for name in names:
        if name in header_map:
            return header_map[name]
    return None


def _cell(row, idx):
    if idx is None or idx >= len(row):
        return None
    return row[idx]


def _latest_matching_file(base_dir, prefix):
    if not base_dir.exists():
        return None
    matches = sorted(
        [
            path
            for path in base_dir.iterdir()
            if path.is_file()
            and path.suffix.lower() in (".xlsx", ".xlsm", ".xls")
            and path.name.startswith(prefix)
        ],
        key=lambda item: item.stat().st_mtime,
        reverse=True,
    )
    return matches[0] if matches else None


def resolve_reference_files(
    repo_root,
    sales_path=None,
    delivery_path=None,
):
    root = Path(repo_root)
    ref_dir = root / "1.数据源" / "船样"
    sales_file = Path(sales_path) if sales_path else _latest_matching_file(ref_dir, "销售订单")
    delivery_file = Path(delivery_path) if delivery_path else _latest_matching_file(ref_dir, "交货单")
    return {
        "sales_path": str(sales_file) if sales_file and sales_file.exists() else "",
        "delivery_path": str(delivery_file) if delivery_file and delivery_file.exists() else "",
    }


@lru_cache(maxsize=8)
def _load_sales_reference(xlsx_path):
    result = {
        "file_name": Path(xlsx_path).name if xlsx_path else "",
        "by_doc": {},
        "by_doc_line": {},
    }
    if not xlsx_path:
        return result
    wb = load_workbook(filename=xlsx_path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = ws.iter_rows(values_only=True)
    headers = [str(value or "").strip() for value in next(rows, ())]
    header_map = {header: idx for idx, header in enumerate(headers) if header}
    idx_doc = _pick_header(header_map, "销售订单编号")
    idx_line = _pick_header(header_map, "销售订单行")
    idx_material = _pick_header(header_map, "物料编号")
    idx_old_material = _pick_header(header_map, "旧物料编号")
    idx_sold_to = _pick_header(header_map, "送达方编码")
    idx_customer = _pick_header(header_map, "客户名称")
    idx_shipped = _pick_header(header_map, "已发货数量")
    idx_reject = _pick_header(header_map, "拒绝原因", "拒绝原因描述")
    for row in rows:
        sales_doc = _text(_cell(row, idx_doc))
        if not sales_doc:
            continue
        item = {
            "sales_document_no": sales_doc,
            "sales_line": _text(_cell(row, idx_line)),
            "material_no": _text(_cell(row, idx_material)),
            "old_material_no": _text(_cell(row, idx_old_material)),
            "sold_to_party": _text(_cell(row, idx_sold_to)),
            "customer_name": _text(_cell(row, idx_customer)),
            "shipped_qty": _num(_cell(row, idx_shipped)),
            "reject_reason": _text(_cell(row, idx_reject)),
        }
        result["by_doc"].setdefault(sales_doc, []).append(item)
        result["by_doc_line"].setdefault((sales_doc, item["sales_line"]), []).append(item)
    wb.close()
    return result


@lru_cache(maxsize=8)
def _load_delivery_reference(xlsx_path):
    result = {
        "file_name": Path(xlsx_path).name if xlsx_path else "",
        "by_doc": {},
    }
    if not xlsx_path:
        return result
    wb = load_workbook(filename=xlsx_path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = ws.iter_rows(values_only=True)
    headers = [str(value or "").strip() for value in next(rows, ())]
    header_map = {header: idx for idx, header in enumerate(headers) if header}
    idx_doc = _pick_header(header_map, "销售订单编号")
    idx_material = _pick_header(header_map, "物料编号")
    idx_old_material = _pick_header(header_map, "旧物料编号")
    idx_batch = _pick_header(header_map, "批号")
    idx_lot = _pick_header(header_map, "批次")
    idx_gi = _pick_header(header_map, "实际发货过账日期")
    idx_line = _pick_header(header_map, "交货单行")
    idx_delivery_no = _pick_header(header_map, "发货单号")
    for row in rows:
        sales_doc = _text(_cell(row, idx_doc))
        if not sales_doc:
            continue
        item = {
            "sales_document_no": sales_doc,
            "material_no": _text(_cell(row, idx_material)),
            "old_material_no": _text(_cell(row, idx_old_material)),
            "batch_no": _text(_cell(row, idx_batch)),
            "lot_no": _text(_cell(row, idx_lot)),
            "actual_gi_date": _text(_cell(row, idx_gi)),
            "delivery_line": _text(_cell(row, idx_line)),
            "delivery_no": _text(_cell(row, idx_delivery_no)),
        }
        result["by_doc"].setdefault(sales_doc, []).append(item)
    wb.close()
    return result


def _empty_reference_result():
    return {"file_name": "", "by_doc": {}, "snapshot_date": "", "source": ""}


def _load_shipped_reference_from_xlsx(xlsx_path):
    result = {
        "file_name": Path(xlsx_path).name if xlsx_path else "",
        "by_doc": {},
        "snapshot_date": "",
        "source": "xlsx",
    }
    if not xlsx_path:
        return result
    wb = load_workbook(filename=xlsx_path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = ws.iter_rows(values_only=True)
    headers = [str(value or "").strip() for value in next(rows, ())]
    header_map = {header: idx for idx, header in enumerate(headers) if header}
    idx_doc = _pick_header(header_map, "销售和分销凭证号", "销售订单编号")
    idx_order = _pick_header(header_map, "订单号", "销售订单行")
    idx_material = _pick_header(header_map, "物料编号")
    idx_old_material = _pick_header(header_map, "旧物料号")
    idx_batch = _pick_header(header_map, "批号")
    idx_lot = _pick_header(header_map, "批次号", "批次")
    idx_posted = _pick_header(header_map, "已发货过账数量")
    for row in rows:
        sales_doc = _text(_cell(row, idx_doc))
        if not sales_doc:
            continue
        item = {
            "sales_document_no": sales_doc,
            "order_no": _text(_cell(row, idx_order)),
            "material_no": _text(_cell(row, idx_material)),
            "old_material_no": _text(_cell(row, idx_old_material)),
            "batch_no": _text(_cell(row, idx_batch)),
            "lot_no": _text(_cell(row, idx_lot)),
            "posted_shipped_qty": _num(_cell(row, idx_posted)),
        }
        result["by_doc"].setdefault(sales_doc, []).append(item)
    wb.close()
    return result


def _load_shipped_reference_from_db(db_path):
    return _load_shipped_reference_from_db_cached(str(Path(db_path).resolve()) if db_path else "")


@lru_cache(maxsize=4)
def _load_shipped_reference_from_db_cached(db_path_text):
    result = _empty_reference_result()
    result["source"] = "db"
    if not db_path_text:
        return result
    path = Path(db_path_text)
    if not path.exists():
        return result
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    try:
        has_table = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='ship_sample_shipped_raw'"
        ).fetchone()
        if not has_table:
            return result
        snapshot_date = conn.execute(
            "SELECT MAX(snapshot_date) FROM ship_sample_shipped_raw"
        ).fetchone()[0]
        if not snapshot_date:
            return result
        meta = conn.execute(
            "SELECT source_file_name FROM ship_shipped_import_meta WHERE snapshot_date=?",
            (snapshot_date,),
        ).fetchone()
        result["snapshot_date"] = str(snapshot_date)
        result["file_name"] = str(meta["source_file_name"] or "") if meta else ""
        for row in conn.execute(
            """
            SELECT sales_document_no, order_no, material_no, old_material_no,
                   batch_no, lot_no, posted_shipped_qty
            FROM ship_sample_shipped_raw
            WHERE snapshot_date=?
            """,
            (snapshot_date,),
        ):
            sales_doc = _text(row["sales_document_no"])
            if not sales_doc:
                continue
            item = {
                "sales_document_no": sales_doc,
                "order_no": _text(row["order_no"]),
                "material_no": _text(row["material_no"]),
                "old_material_no": _text(row["old_material_no"]),
                "batch_no": _text(row["batch_no"]),
                "lot_no": _text(row["lot_no"]),
                "posted_shipped_qty": _num(row["posted_shipped_qty"]),
            }
            result["by_doc"].setdefault(sales_doc, []).append(item)
    finally:
        conn.close()
    return result


def resolve_shipped_reference(db_root, db_path=None, shipped_path=None):
    if shipped_path:
        loaded = _load_shipped_reference_from_xlsx(shipped_path)
        loaded["source"] = "xlsx"
        return loaded
    if db_path:
        loaded = _load_shipped_reference_from_db(db_path)
        if loaded["by_doc"]:
            return loaded
    root = Path(db_root)
    ref_dir = root / "1.数据源" / "船样"
    for prefix in ("船样已发货", "ship_sample_shipped_"):
        shipped_file = _latest_matching_file(ref_dir, prefix)
        if shipped_file and shipped_file.exists():
            return _load_shipped_reference_from_xlsx(shipped_file)
    return _empty_reference_result()


def _load_delivery_reference_from_db(db_path):
    return _load_delivery_reference_from_db_cached(str(Path(db_path).resolve()) if db_path else "")


@lru_cache(maxsize=4)
def _load_delivery_reference_from_db_cached(db_path_text):
    result = _empty_reference_result()
    result["source"] = "db"
    if not db_path_text:
        return result
    path = Path(db_path_text)
    if not path.exists():
        return result
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    try:
        has_table = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='delivery_note_raw'"
        ).fetchone()
        if not has_table:
            return result
        meta = conn.execute(
            "SELECT source_file_name FROM sales_delivery_import_meta WHERE source_kind='delivery_note'"
        ).fetchone()
        result["file_name"] = str(meta["source_file_name"] or "") if meta else "delivery_note_raw"
        for row in conn.execute(
            """
            SELECT sales_document_no, material_no, old_material_no, batch_no, lot_no,
                   actual_gi_date, delivery_line, delivery_no
            FROM delivery_note_raw
            """
        ):
            sales_doc = _text(row["sales_document_no"])
            if not sales_doc:
                continue
            item = {
                "sales_document_no": sales_doc,
                "material_no": _text(row["material_no"]),
                "old_material_no": _text(row["old_material_no"]),
                "batch_no": _text(row["batch_no"]),
                "lot_no": _text(row["lot_no"]),
                "actual_gi_date": _text(row["actual_gi_date"]),
                "delivery_line": _text(row["delivery_line"]),
                "delivery_no": _text(row["delivery_no"]),
            }
            result["by_doc"].setdefault(sales_doc, []).append(item)
    finally:
        conn.close()
    return result


def _match_reference_rows(all_in_doc, material_candidates, batch_candidates, lot_candidates):
    material_rows = list(all_in_doc)
    if material_candidates:
        material_filtered = [
            row
            for row in all_in_doc
            if row.get("material_no") in material_candidates
            or row.get("old_material_no") in material_candidates
        ]
        if material_filtered:
            material_rows = material_filtered

    has_batch = bool(batch_candidates)
    has_lot = bool(lot_candidates)
    exact_rows = []
    if has_batch and has_lot:
        exact_rows = [
            row
            for row in material_rows
            if row.get("batch_no") in batch_candidates and row.get("lot_no") in lot_candidates
        ]
    elif has_batch:
        exact_rows = [row for row in material_rows if row.get("batch_no") in batch_candidates]
    elif has_lot:
        exact_rows = [row for row in material_rows if row.get("lot_no") in lot_candidates]

    material_only_rows = []
    if material_candidates and not exact_rows:
        material_only_rows = [
            row
            for row in material_rows
            if row.get("material_no") in material_candidates
            or row.get("old_material_no") in material_candidates
        ]

    if exact_rows:
        if has_batch and has_lot:
            tag = "batch_lot"
        elif has_batch:
            tag = "batch_only"
        else:
            tag = "lot_only"
    elif material_only_rows and (has_batch or has_lot):
        tag = "material_mismatch"
    elif material_only_rows:
        tag = "material_only"
    elif all_in_doc:
        tag = "doc_only"
    else:
        tag = "miss"

    chosen_rows = exact_rows or (material_only_rows if not has_batch and not has_lot else [])
    return {
        "tag": tag,
        "exact_rows": exact_rows,
        "material_only_rows": material_only_rows,
        "chosen_rows": chosen_rows,
        "all_in_doc": all_in_doc,
    }


def _resolve_dual_disappearance(
    export_cls,
    dn_cls,
    *,
    has_export_source,
    has_rematch_clue,
    sales_rows,
    shipped_qty,
    sales_order_qty,
    has_batch,
    has_lot,
):
    export_tag = export_cls["tag"]
    dn_tag = dn_cls["tag"]
    export_hard = export_tag in ("batch_lot", "batch_only", "lot_only")
    dn_hard = dn_tag in ("batch_lot", "batch_only", "lot_only")
    export_ok = export_tag in ("batch_lot", "batch_only", "lot_only", "material_only")
    dn_ok = dn_tag in ("batch_lot", "batch_only", "lot_only", "material_only")

    if has_export_source:
        if export_hard and dn_hard:
            dual_verdict = "两边硬对上"
            verdict = "已发货视图与交货单双重确认（批号批次命中），判定已发货"
            level = "dual_both"
            disposition = "shipped"
            auto_stage = "已发货"
            match_mode = "dual_batch_and_lot" if has_batch and has_lot else ("dual_batch_only" if has_batch else "dual_lot_only")
        elif export_hard and dn_ok:
            dual_verdict = "EXPORT硬+DN物料"
            verdict = "已发货视图批号批次命中，交货单物料级命中，判定已发货"
            level = "dual_export_dn_material"
            disposition = "shipped"
            auto_stage = "已发货"
            match_mode = "export_hard_dn_material"
        elif export_hard and dn_tag == "doc_only":
            dual_verdict = "EXPORT硬+DN仅同单"
            verdict = "已发货视图批号批次命中，交货单仅同单弱匹配，判定已发货"
            level = "dual_export_only_doc"
            disposition = "shipped"
            auto_stage = "已发货"
            match_mode = "export_hard_dn_doc_only"
        elif export_hard and dn_tag == "miss":
            dual_verdict = "仅EXPORT"
            verdict = "仅已发货视图命中（批号/批次），判定已发货"
            level = "export_only"
            disposition = "shipped"
            auto_stage = "已发货"
            match_mode = "export_only"
        elif dn_hard and export_tag == "miss":
            dual_verdict = "仅交货单"
            verdict = "仅交货单批号/批次命中，判定已发货"
            level = "delivery_only"
            disposition = "shipped"
            auto_stage = "已发货"
            match_mode = "delivery_only"
        elif dn_ok and export_tag == "miss":
            dual_verdict = "仅交货单物料"
            verdict = "仅交货单物料级命中，判定已发货"
            level = "delivery_material"
            disposition = "shipped"
            auto_stage = "已发货"
            match_mode = "delivery_material_only"
        elif export_tag == "material_mismatch" or dn_tag == "material_mismatch":
            dual_verdict = "批号批次冲突"
            verdict = "同销售单有记录但批号/批次未对上，需人工确认"
            level = "batch_mismatch"
            disposition = "needs_confirm"
            auto_stage = "快照消失待确认"
            match_mode = "material_mismatch"
        elif export_tag == "doc_only" or dn_tag == "doc_only":
            dual_verdict = "仅弱同单"
            verdict = "已发货视图/交货单仅同单弱匹配，需人工确认"
            level = "weak_doc_only"
            disposition = "needs_confirm"
            auto_stage = "快照消失待确认"
            match_mode = "doc_only"
        elif export_tag == "miss" and dn_tag == "miss":
            if sales_order_qty > 0 and shipped_qty >= sales_order_qty - 1e-6:
                dual_verdict = "两边无但销售满发"
                verdict = "已发货视图与交货单均未命中，但销售单已满发，判定已发货"
                level = "sales_full"
                disposition = "shipped"
                auto_stage = "已发货"
                match_mode = "sales_full"
            elif has_rematch_clue:
                dual_verdict = "两边都无(疑似重匹配)"
                verdict = "已发货视图与交货单均未命中，同一单号有其他行线索，判定释放重匹配"
                level = "not_found"
                disposition = "rematch"
                auto_stage = "释放重匹配"
                match_mode = "none"
            else:
                dual_verdict = "两边都无(疑似重匹配)"
                verdict = "已发货视图与交货单均未命中，判定释放重匹配"
                level = "not_found"
                disposition = "rematch"
                auto_stage = "释放重匹配"
                match_mode = "none"
        else:
            dual_verdict = "两边都无(其他)"
            verdict = "已发货视图与交货单对照无明确命中，判定释放重匹配"
            level = "not_found"
            disposition = "rematch"
            auto_stage = "释放重匹配"
            match_mode = "none"
        return {
            "verdict": verdict,
            "level": level,
            "disposition": disposition,
            "auto_stage": auto_stage,
            "match_mode": match_mode,
            "dual_verdict": dual_verdict,
            "export_tag": export_tag,
            "dn_tag": dn_tag,
        }

    # 无已发货视图参考时，沿用交货单主判
    exact_delivery_rows = dn_cls["exact_rows"]
    material_only_rows = dn_cls["material_only_rows"]
    all_delivery_in_doc = dn_cls["all_in_doc"]
    if exact_delivery_rows:
        if has_batch and has_lot:
            verdict = "交货单已找到（批号且批次命中），判定已发货"
            match_mode = "batch_and_lot"
        elif has_batch:
            verdict = "交货单已找到（批号命中），判定已发货"
            match_mode = "batch_only"
        else:
            verdict = "交货单已找到（批次命中），判定已发货"
            match_mode = "lot_only"
        return {
            "verdict": verdict,
            "level": "delivery_exact",
            "disposition": "shipped",
            "auto_stage": "已发货",
            "match_mode": match_mode,
            "dual_verdict": "仅交货单",
            "export_tag": "miss",
            "dn_tag": dn_tag,
        }
    if material_only_rows and (has_batch or has_lot):
        return {
            "verdict": "同销售单交货单有该物料，但批号/批次未对上，需人工确认",
            "level": "delivery_batch_mismatch",
            "disposition": "needs_confirm",
            "auto_stage": "快照消失待确认",
            "match_mode": "material_mismatch",
            "dual_verdict": "批号批次冲突",
            "export_tag": "miss",
            "dn_tag": dn_tag,
        }
    if material_only_rows and not has_batch and not has_lot:
        return {
            "verdict": "船样无批号/批次可对，仅物料命中交货单，需人工确认",
            "level": "delivery_found",
            "disposition": "needs_confirm",
            "auto_stage": "快照消失待确认",
            "match_mode": "material_only",
            "dual_verdict": "仅弱同单",
            "export_tag": "miss",
            "dn_tag": dn_tag,
        }
    if not all_delivery_in_doc and not sales_rows:
        if has_rematch_clue:
            verdict = "销售订单/交货单均未找到，同一单号有其他行线索，判定释放重匹配"
        else:
            verdict = "销售订单/交货单均未找到对应批号批次，判定释放重匹配"
        return {
            "verdict": verdict,
            "level": "not_found",
            "disposition": "rematch",
            "auto_stage": "释放重匹配",
            "match_mode": "none",
            "dual_verdict": "两边都无(疑似重匹配)",
            "export_tag": "miss",
            "dn_tag": dn_tag,
        }
    if has_rematch_clue:
        verdict = "交货单未命中本批号/批次，同一单号有其他行线索，判定释放重匹配"
    elif sales_rows and shipped_qty > 0:
        verdict = "交货单未命中本批号/批次（销售单显示有发货量），判定释放重匹配"
    elif sales_rows:
        verdict = "交货单未命中本批号/批次，销售订单仍在，判定释放重匹配"
    else:
        verdict = "交货单未命中本批号/批次，判定释放重匹配"
    return {
        "verdict": verdict,
        "level": "not_found",
        "disposition": "rematch",
        "auto_stage": "释放重匹配",
        "match_mode": "none",
        "dual_verdict": "两边都无(疑似重匹配)",
        "export_tag": "miss",
        "dn_tag": dn_tag,
    }


def _sales_doc_qty_from_db(db_path, sales_doc, material_candidates=None):
    return _sales_doc_qty_from_db_cached(
        str(Path(db_path).resolve()) if db_path else "",
        _text(sales_doc),
        tuple(sorted(material_candidates or ())),
    )


@lru_cache(maxsize=256)
def _sales_doc_qty_from_db_cached(db_path_text, sales_doc, material_key):
    material_candidates = set(material_key)
    if not db_path_text or not sales_doc:
        return 0.0, 0.0
    path = Path(db_path_text)
    if not path.exists():
        return 0.0, 0.0
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    try:
        has_table = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='sales_order_raw'"
        ).fetchone()
        if not has_table:
            return 0.0, 0.0
        rows = conn.execute(
            """
            SELECT order_qty, shipped_qty, material_no, old_material_no
            FROM sales_order_raw
            WHERE sales_document_no=?
            """,
            (sales_doc,),
        ).fetchall()
        if material_candidates:
            filtered = [
                row
                for row in rows
                if str(row["material_no"] or "") in material_candidates
                or str(row["old_material_no"] or "") in material_candidates
            ]
            if filtered:
                rows = filtered
        order_qty = round(sum(_num(row["order_qty"]) for row in rows), 3)
        shipped_qty = round(sum(_num(row["shipped_qty"]) for row in rows), 3)
        return order_qty, shipped_qty
    finally:
        conn.close()


def verify_disappearance(
    repo_root,
    sales_document_no,
    order_no="",
    material_no="",
    old_material_no="",
    sold_to_party="",
    batch_nos=None,
    lot_nos=None,
    sales_path=None,
    delivery_path=None,
    other_sales_lines_in_same_doc=None,
    db_path=None,
    shipped_path=None,
):
    refs = resolve_reference_files(repo_root, sales_path=sales_path, delivery_path=delivery_path)
    sales_ref = _load_sales_reference(refs["sales_path"]) if refs["sales_path"] else {"file_name": "", "by_doc": {}, "by_doc_line": {}}
    delivery_ref = _load_delivery_reference_from_db(db_path) if db_path else _empty_reference_result()
    if not delivery_ref["by_doc"]:
        delivery_ref = _load_delivery_reference(refs["delivery_path"]) if refs["delivery_path"] else _empty_reference_result()
    shipped_ref = resolve_shipped_reference(repo_root, db_path=db_path, shipped_path=shipped_path)
    has_export_source = bool(shipped_ref.get("by_doc"))

    sales_doc = _text(sales_document_no)
    order_line = _text(order_no)
    sold_to = _text(sold_to_party)
    material_candidates = {val for val in [_text(material_no), _text(old_material_no)] if val}
    batch_candidates = set(_parse_multi_value(batch_nos))
    lot_candidates = set(_parse_multi_value(lot_nos))

    # 1. 销售订单命中：优先用销售单号+订单行，无订单行时用全部
    sales_rows = list(sales_ref["by_doc_line"].get((sales_doc, order_line), [])) if order_line else []
    if not sales_rows:
        sales_rows = list(sales_ref["by_doc"].get(sales_doc, []))
    if material_candidates:
        exact_sales_rows = [
            row
            for row in sales_rows
            if row["material_no"] in material_candidates or row["old_material_no"] in material_candidates
        ]
        if exact_sales_rows:
            sales_rows = exact_sales_rows
    if sold_to:
        sold_to_rows = [row for row in sales_rows if not row["sold_to_party"] or row["sold_to_party"] == sold_to]
        if sold_to_rows:
            sales_rows = sold_to_rows

    # 2. 已发货视图 + 交货单双重对照（主键=销售单号 + 批号/批次，物料辅助）
    all_export_in_doc = list(shipped_ref["by_doc"].get(sales_doc, []))
    all_delivery_in_doc = list(delivery_ref["by_doc"].get(sales_doc, []))
    export_cls = _match_reference_rows(all_export_in_doc, material_candidates, batch_candidates, lot_candidates)
    dn_cls = _match_reference_rows(all_delivery_in_doc, material_candidates, batch_candidates, lot_candidates)
    exact_delivery_rows = dn_cls["exact_rows"]
    material_only_rows = dn_cls["material_only_rows"]
    chosen_delivery_rows = dn_cls["chosen_rows"]
    exact_export_rows = export_cls["exact_rows"]
    export_material_only_rows = export_cls["material_only_rows"]
    chosen_export_rows = export_cls["chosen_rows"]
    has_batch = bool(batch_candidates)
    has_lot = bool(lot_candidates)

    # 3. 推断逻辑：从交货单行反推可能的销售订单行（关键部分）
    inferred_sales_lines_from_delivery = []
    if chosen_delivery_rows and not order_line:
        delivery_materials = {
            (row["material_no"], row["old_material_no"])
            for row in chosen_delivery_rows
        }
        candidate_sales_rows = [
            row for row in sales_rows
            if (row["material_no"], row["old_material_no"]) in delivery_materials
            or row["shipped_qty"] > 0
        ]
        if not candidate_sales_rows:
            candidate_sales_rows = sales_rows
        inferred_sales_lines_from_delivery = sorted({row["sales_line"] for row in candidate_sales_rows if row["sales_line"]})

    # 4. 检查同一销售单号下的其他订单行（可能是重新匹配后的新行）
    other_sales_lines_info = []
    other_sales_lines_set = set(other_sales_lines_in_same_doc or [])
    if other_sales_lines_set:
        for line_no in other_sales_lines_set:
            if line_no == order_line:
                continue
            line_rows = sales_ref["by_doc_line"].get((sales_doc, line_no), [])
            if line_rows:
                for r in line_rows:
                    info = {
                        "sales_line": r["sales_line"],
                        "material_no": r["material_no"],
                        "old_material_no": r["old_material_no"],
                        "shipped_qty": r["shipped_qty"],
                        "sold_to_party": r["sold_to_party"],
                    }
                    if (material_candidates and (r["material_no"] in material_candidates or r["old_material_no"] in material_candidates)) or r["shipped_qty"] > 0:
                        info["high_likelihood"] = True
                    else:
                        info["high_likelihood"] = False
                    other_sales_lines_info.append(info)
    all_sales_rows_in_doc = sales_ref["by_doc"].get(sales_doc, [])
    for r in all_sales_rows_in_doc:
        line_no = r["sales_line"]
        if line_no == order_line:
            continue
        if line_no in other_sales_lines_set:
            continue
        info = {
            "sales_line": line_no,
            "material_no": r["material_no"],
            "old_material_no": r["old_material_no"],
            "shipped_qty": r["shipped_qty"],
            "sold_to_party": r["sold_to_party"],
        }
        if (material_candidates and (r["material_no"] in material_candidates or r["old_material_no"] in material_candidates)) or r["shipped_qty"] > 0:
            info["high_likelihood"] = True
        else:
            info["high_likelihood"] = False
        other_sales_lines_info.append(info)
    seen_lines = set()
    unique_other_lines = []
    for info in other_sales_lines_info:
        key = info["sales_line"]
        if key not in seen_lines:
            seen_lines.add(key)
            unique_other_lines.append(info)
    other_sales_lines_info = unique_other_lines

    # 5. 汇总指标
    sales_lines = sorted({row["sales_line"] for row in sales_rows if row["sales_line"]})
    display_delivery_rows = exact_delivery_rows or material_only_rows or chosen_delivery_rows
    display_export_rows = exact_export_rows or export_material_only_rows or chosen_export_rows
    delivery_lines = sorted({row["delivery_line"] for row in display_delivery_rows if row["delivery_line"]})
    delivery_nos = sorted({row["delivery_no"] for row in display_delivery_rows if row["delivery_no"]})
    shipped_qty = round(sum(_num(row["shipped_qty"]) for row in sales_rows), 3)
    db_order_qty, db_shipped_qty = _sales_doc_qty_from_db(db_path, sales_doc, material_candidates)
    sales_order_qty = db_order_qty if db_order_qty > 0 else shipped_qty
    if db_shipped_qty > shipped_qty:
        shipped_qty = db_shipped_qty
    export_posted_qty = round(
        sum(_num(row.get("posted_shipped_qty")) for row in display_export_rows),
        3,
    )
    gi_dates = sorted({row["actual_gi_date"] for row in display_delivery_rows if row["actual_gi_date"]})

    # 6. 双重验证判定 + 自动处置
    has_rematch_clue = len([i for i in other_sales_lines_info if i["high_likelihood"]]) > 0
    resolved = _resolve_dual_disappearance(
        export_cls,
        dn_cls,
        has_export_source=has_export_source,
        has_rematch_clue=has_rematch_clue,
        sales_rows=sales_rows,
        shipped_qty=shipped_qty,
        sales_order_qty=sales_order_qty,
        has_batch=has_batch,
        has_lot=has_lot,
    )
    verdict = resolved["verdict"]
    level = resolved["level"]
    disposition = resolved["disposition"]
    auto_stage = resolved["auto_stage"]
    match_mode = resolved["match_mode"]
    dual_verdict = resolved["dual_verdict"]
    if resolved["disposition"] == "needs_confirm" and material_only_rows:
        chosen_delivery_rows = material_only_rows

    summary = verdict
    if dual_verdict:
        summary += "（" + dual_verdict + "）"
    if exact_export_rows:
        summary += "，已发货视图命中 %d 行" % len(exact_export_rows)
    elif export_material_only_rows:
        summary += "，已发货视图同单物料线索 %d 行" % len(export_material_only_rows)
    if exact_delivery_rows:
        summary += "，交货单命中 %d 行" % len(exact_delivery_rows)
    elif material_only_rows:
        summary += "，同单物料交货线索 %d 行" % len(material_only_rows)
    elif sales_rows and not exact_export_rows:
        summary += "，销售订单命中 %d 行" % len(sales_rows)

    return {
        "verdict": verdict,
        "level": level,
        "disposition": disposition,
        "auto_stage": auto_stage,
        "match_mode": match_mode,
        "dual_verdict": dual_verdict,
        "export_tag": resolved["export_tag"],
        "dn_tag": resolved["dn_tag"],
        "summary": summary,
        "matched_by_order_line": bool(order_line and sales_rows),
        "inferred_sales_lines": inferred_sales_lines_from_delivery[:8],
        "sales_file_name": sales_ref["file_name"],
        "delivery_file_name": delivery_ref["file_name"],
        "shipped_file_name": shipped_ref.get("file_name") or "",
        "shipped_snapshot_date": shipped_ref.get("snapshot_date") or "",
        "sales_match_count": len(sales_rows),
        "delivery_match_count": len(chosen_delivery_rows),
        "export_match_count": len(chosen_export_rows),
        "sales_order_lines": sales_lines[:8],
        "delivery_lines": delivery_lines[:8],
        "delivery_nos": delivery_nos[:8],
        "latest_gi_date": gi_dates[-1] if gi_dates else "",
        "matched_batch": sorted(batch_candidates)[:8],
        "matched_lot": sorted(lot_candidates)[:8],
        "sales_shipped_qty": shipped_qty,
        "export_posted_qty": export_posted_qty,
        "other_sales_lines_in_same_doc": other_sales_lines_info[:8],
        "has_rematch_clue": has_rematch_clue,
        "has_export_source": has_export_source,
    }
