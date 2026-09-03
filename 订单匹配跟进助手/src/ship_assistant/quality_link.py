# -*- coding: utf-8 -*-
"""批次品质（FAHUO / ZPPR008 默认布局）与交货单联查。

关联键（已实测）：
- 交货单「批次」↔ FAHUO「批号」（SAP CHARG）

测色字段映射（CIE Lab / CIELAB 色差）：
- DA* = Δa*（绿 ← → 红）
- DB* = Δb*（蓝 ← → 黄）
- DL* = ΔL*（暗 ← → 亮）
- DC* = ΔC*（彩度差）
- DH* = ΔH*（色相差）
- DE* = ΔE*（总色差，≈ √(ΔL²+Δa²+Δb²)）

颜料检测常用三种「色调工况」：
- 冲淡（Tint）：白料冲淡后测色，商业对色最常用 → 默认环图
- 等深冲淡（Isodepth）：等色深度对比
- 本色（Mass tone）：未冲淡原色

环图：以 (Δa*, Δb*) 为坐标，到原点距离近似色相平面上的色差；
虚线圈标 ΔE≈0.5 / 1.0 / 1.5 / 2.0 参考公差带。
"""
from __future__ import annotations

import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Any

from openpyxl import load_workbook

from .production_link import find_latest_sap_file
from .sales_order_baseline import ensure_sales_baseline_tables

QUALITY_TABLE = "batch_quality"
META_TABLE = "quality_import_meta"

# 色调工况：冲淡优先（FAHUO 填报最完整）
TONES = ("dilution", "isodepth", "mass")
TONE_LABELS = {
    "dilution": "冲淡",
    "isodepth": "等深冲淡",
    "mass": "本色",
}

# ΔE* 参考分档（颜料行业常用目视可感阈值，非硬性国标）
DE_BANDS = (
    ("excellent", 0.0, 0.5, "优 ΔE≤0.5"),
    ("good", 0.5, 1.0, "良 0.5<ΔE≤1.0"),
    ("fair", 1.0, 1.5, "可 1.0<ΔE≤1.5"),
    ("watch", 1.5, 2.0, "关注 1.5<ΔE≤2.0"),
    ("risk", 2.0, None, "偏超 ΔE>2.0"),
)

# FAHUO 列名 → 内部字段
_QUALITY_COLUMNS = [
    ("产品等级", "product_grade"),
    ("检验方法", "test_method"),
    ("标准样品批次", "standard_sample_batch"),
    ("水分", "moisture"),
    ("强度（冲淡）", "strength_dilution"),
    ("遮盖", "hiding_power"),
    ("灰分", "ash"),
    ("DA（本色）", "da_mass"),
    ("DB（本色）", "db_mass"),
    ("DE（本色）", "de_mass"),
    ("DL（本色）", "dl_mass"),
    ("DC（本色）", "dc_mass"),
    ("DH（本色）", "dh_mass"),
    ("DA（冲淡）", "da_dilution"),
    ("DB（冲淡）", "db_dilution"),
    ("DE（冲淡）", "de_dilution"),
    ("DL（冲淡）", "dl_dilution"),
    ("DC（冲淡）", "dc_dilution"),
    ("DH（冲淡）", "dh_dilution"),
    ("DA（等深冲淡）", "da_isodepth"),
    ("DB（等深冲淡）", "db_isodepth"),
    ("DE（等深冲淡）", "de_isodepth"),
    ("DL（等深冲淡）", "dl_isodepth"),
    ("DC（等深冲淡）", "dc_isodepth"),
    ("DH（等深冲淡）", "dh_isodepth"),
]

_METRIC_COLS = [
    "product_grade",
    "test_method",
    "standard_sample_batch",
    "moisture",
    "strength_dilution",
    "hiding_power",
    "ash",
    "da_mass",
    "db_mass",
    "de_mass",
    "dl_mass",
    "dc_mass",
    "dh_mass",
    "da_dilution",
    "db_dilution",
    "de_dilution",
    "dl_dilution",
    "dc_dilution",
    "dh_dilution",
    "da_isodepth",
    "db_isodepth",
    "de_isodepth",
    "dl_isodepth",
    "dc_isodepth",
    "dh_isodepth",
]

_EXTRA_COLUMNS_SQL = [
    ("hiding_power", "REAL"),
    ("ash", "REAL"),
    ("dl_dilution", "REAL"),
    ("dc_dilution", "REAL"),
    ("dh_dilution", "REAL"),
    ("dl_isodepth", "REAL"),
    ("dc_isodepth", "REAL"),
    ("dh_isodepth", "REAL"),
]


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d")
    text = str(value).strip()
    if text.endswith(".0") and text[:-2].isdigit():
        return text[:-2]
    return text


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


def _sap_num(value: Any) -> float | None:
    """解析 SAP 导出数值，支持尾部负号（如 '0.050-'）。"""
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(",", "").replace(" ", "")
    if not text:
        return None
    neg = False
    if text.endswith("-"):
        neg = True
        text = text[:-1]
    elif text.startswith("-"):
        neg = True
        text = text[1:]
    text = text.replace("+", "")
    try:
        num = float(text)
    except Exception:
        return None
    return -num if neg else num


def _normalize_tone(tone: str | None) -> str:
    t = _text(tone).lower()
    aliases = {
        "冲淡": "dilution",
        "tint": "dilution",
        "dilution": "dilution",
        "等深": "isodepth",
        "等深冲淡": "isodepth",
        "isodepth": "isodepth",
        "本色": "mass",
        "mass": "mass",
        "masstone": "mass",
    }
    return aliases.get(t, "dilution")


def ensure_quality_tables(conn: sqlite3.Connection) -> None:
    conn.executescript(
        f"""
        CREATE TABLE IF NOT EXISTS {META_TABLE} (
            source_type TEXT PRIMARY KEY,
            source_file_name TEXT NOT NULL,
            source_file_path TEXT,
            imported_at TEXT NOT NULL,
            row_count INTEGER NOT NULL,
            source_mtime REAL,
            source_size INTEGER
        );

        CREATE TABLE IF NOT EXISTS {QUALITY_TABLE} (
            lot_no TEXT NOT NULL PRIMARY KEY,
            old_material_no TEXT,
            material_no TEXT,
            material_desc TEXT,
            prod_order_no TEXT,
            workshop TEXT,
            posting_date TEXT,
            product_grade REAL,
            test_method TEXT,
            standard_sample_batch TEXT,
            moisture REAL,
            strength_dilution REAL,
            hiding_power REAL,
            ash REAL,
            da_mass REAL,
            db_mass REAL,
            de_mass REAL,
            dl_mass REAL,
            dc_mass REAL,
            dh_mass REAL,
            da_dilution REAL,
            db_dilution REAL,
            de_dilution REAL,
            dl_dilution REAL,
            dc_dilution REAL,
            dh_dilution REAL,
            da_isodepth REAL,
            db_isodepth REAL,
            de_isodepth REAL,
            dl_isodepth REAL,
            dc_isodepth REAL,
            dh_isodepth REAL,
            has_color_metrics INTEGER NOT NULL DEFAULT 0,
            source_file_name TEXT,
            imported_at TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_quality_old_mat
            ON {QUALITY_TABLE}(old_material_no);
        CREATE INDEX IF NOT EXISTS idx_quality_has_color
            ON {QUALITY_TABLE}(has_color_metrics);
        """
    )
    existing = {
        row[1]
        for row in conn.execute(f"PRAGMA table_info({QUALITY_TABLE})")
    }
    for col, typ in _EXTRA_COLUMNS_SQL:
        if col not in existing:
            conn.execute(f"ALTER TABLE {QUALITY_TABLE} ADD COLUMN {col} {typ}")
    meta_cols = {
        row[1]
        for row in conn.execute(f"PRAGMA table_info({META_TABLE})")
    }
    if "source_mtime" not in meta_cols:
        conn.execute(f"ALTER TABLE {META_TABLE} ADD COLUMN source_mtime REAL")
    if "source_size" not in meta_cols:
        conn.execute(f"ALTER TABLE {META_TABLE} ADD COLUMN source_size INTEGER")
    # 联查交货批次加速
    try:
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_delivery_lot_no ON delivery_note_raw(lot_no)"
        )
    except sqlite3.OperationalError:
        pass
    conn.commit()


def _file_fingerprint(path: Path) -> tuple[float, int]:
    st = path.stat()
    return (float(st.st_mtime), int(st.st_size))


def _already_imported(conn: sqlite3.Connection, file_path: Path) -> dict[str, Any] | None:
    """同文件名+mtime+size 已入库则跳过重读。"""
    ensure_quality_tables(conn)
    row = conn.execute(
        f"SELECT * FROM {META_TABLE} WHERE source_type=?",
        ("FAHUO",),
    ).fetchone()
    if not row:
        return None
    item = dict(row)
    mtime, size = _file_fingerprint(file_path)
    if (
        _text(item.get("source_file_name")) == file_path.name
        and item.get("source_mtime") is not None
        and abs(float(item["source_mtime"]) - mtime) < 0.01
        and int(item.get("source_size") or -1) == size
        and int(item.get("row_count") or 0) > 0
    ):
        return item
    return None


def import_fahuo_file(conn: sqlite3.Connection, file_path: Path) -> dict[str, Any]:
    ensure_quality_tables(conn)
    file_path = Path(file_path)
    skipped = _already_imported(conn, file_path)
    if skipped:
        return {
            "source_type": "FAHUO",
            "source_file_name": file_path.name,
            "source_file_path": str(file_path),
            "row_count": int(skipped.get("row_count") or 0),
            "imported_at": skipped.get("imported_at"),
            "skipped": True,
            "reason": "文件未变更，跳过重读",
        }

    wb = load_workbook(str(file_path), read_only=True, data_only=True)
    ws = wb.active
    rows_iter = ws.iter_rows(values_only=True)
    try:
        header = next(rows_iter)
    except StopIteration:
        wb.close()
        return {"source_type": "FAHUO", "row_count": 0, "error": "空文件"}

    header_map: dict[str, int] = {}
    for idx, cell in enumerate(header or []):
        name = _text(cell)
        if name and name not in header_map:
            header_map[name] = idx

    def col(*names: str) -> int | None:
        for name in names:
            if name in header_map:
                return header_map[name]
        return None

    idx_lot = col("批号")
    idx_old = col("旧物料号", "旧物料编号")
    idx_mat = col("物料编号", "物料号")
    idx_desc = col("物料描述", "物料名称")
    idx_order = col("订单号")
    idx_ws = col("工段")
    idx_date = col("凭证中的过账日期", "过账日期")
    q_idxs = [(src, dst, col(src)) for src, dst in _QUALITY_COLUMNS]

    if idx_lot is None:
        wb.close()
        return {"source_type": "FAHUO", "row_count": 0, "error": "缺少批号列"}

    imported_at = datetime.now().isoformat(timespec="seconds")
    file_name = file_path.name
    by_lot: dict[str, tuple] = {}
    color_count = 0

    for row in rows_iter:
        if not row:
            continue
        lot_no = _text(row[idx_lot] if idx_lot < len(row) else None)
        if not lot_no:
            continue

        metrics: dict[str, Any] = {k: None for k in _METRIC_COLS}
        for _src, dst, idx in q_idxs:
            if idx is None or idx >= len(row):
                continue
            raw = row[idx]
            if dst in ("test_method", "standard_sample_batch"):
                metrics[dst] = _text(raw) or None
            else:
                metrics[dst] = _sap_num(raw)

        has_color = 1 if any(
            metrics.get(k) is not None
            for k in (
                "da_dilution",
                "db_dilution",
                "de_dilution",
                "da_isodepth",
                "db_isodepth",
                "de_isodepth",
                "da_mass",
                "db_mass",
                "de_mass",
            )
        ) else 0

        record = (
            lot_no,
            _text(row[idx_old]) if idx_old is not None and idx_old < len(row) else "",
            _text(row[idx_mat]) if idx_mat is not None and idx_mat < len(row) else "",
            _text(row[idx_desc]) if idx_desc is not None and idx_desc < len(row) else "",
            _text(row[idx_order]) if idx_order is not None and idx_order < len(row) else "",
            _text(row[idx_ws]) if idx_ws is not None and idx_ws < len(row) else "",
            _date_text(row[idx_date]) if idx_date is not None and idx_date < len(row) else "",
            metrics.get("product_grade"),
            metrics.get("test_method"),
            metrics.get("standard_sample_batch"),
            metrics.get("moisture"),
            metrics.get("strength_dilution"),
            metrics.get("hiding_power"),
            metrics.get("ash"),
            metrics.get("da_mass"),
            metrics.get("db_mass"),
            metrics.get("de_mass"),
            metrics.get("dl_mass"),
            metrics.get("dc_mass"),
            metrics.get("dh_mass"),
            metrics.get("da_dilution"),
            metrics.get("db_dilution"),
            metrics.get("de_dilution"),
            metrics.get("dl_dilution"),
            metrics.get("dc_dilution"),
            metrics.get("dh_dilution"),
            metrics.get("da_isodepth"),
            metrics.get("db_isodepth"),
            metrics.get("de_isodepth"),
            metrics.get("dl_isodepth"),
            metrics.get("dc_isodepth"),
            metrics.get("dh_isodepth"),
            has_color,
            file_name,
            imported_at,
        )
        prev = by_lot.get(lot_no)
        # 同批号多行：优先保留有色差指标的；同优先级后写覆盖
        if prev is None or (has_color and not prev[32]) or has_color == (prev[32] or 0):
            by_lot[lot_no] = record

    payload = list(by_lot.values())
    color_count = sum(1 for r in payload if r[32])

    wb.close()

    conn.execute(f"DELETE FROM {QUALITY_TABLE}")
    conn.executemany(
        f"""
        INSERT INTO {QUALITY_TABLE} (
            lot_no, old_material_no, material_no, material_desc, prod_order_no,
            workshop, posting_date, product_grade, test_method, standard_sample_batch,
            moisture, strength_dilution, hiding_power, ash,
            da_mass, db_mass, de_mass, dl_mass, dc_mass, dh_mass,
            da_dilution, db_dilution, de_dilution, dl_dilution, dc_dilution, dh_dilution,
            da_isodepth, db_isodepth, de_isodepth, dl_isodepth, dc_isodepth, dh_isodepth,
            has_color_metrics, source_file_name, imported_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        """,
        payload,
    )
    mtime, size = _file_fingerprint(file_path)
    conn.execute(
        f"""
        INSERT INTO {META_TABLE}(
            source_type, source_file_name, source_file_path, imported_at, row_count,
            source_mtime, source_size
        )
        VALUES (?,?,?,?,?,?,?)
        ON CONFLICT(source_type) DO UPDATE SET
            source_file_name=excluded.source_file_name,
            source_file_path=excluded.source_file_path,
            imported_at=excluded.imported_at,
            row_count=excluded.row_count,
            source_mtime=excluded.source_mtime,
            source_size=excluded.source_size
        """,
        ("FAHUO", file_name, str(file_path), imported_at, len(payload), mtime, size),
    )
    conn.commit()
    return {
        "source_type": "FAHUO",
        "source_file_name": file_name,
        "source_file_path": str(file_path),
        "row_count": len(payload),
        "color_row_count": color_count,
        "imported_at": imported_at,
        "skipped": False,
    }


def import_latest_quality(
    db_path: str | Path,
    repo_root: str | Path,
    fahuo_path: str | Path | None = None,
) -> dict[str, Any]:
    root = Path(repo_root)
    file_path = Path(fahuo_path) if fahuo_path else find_latest_sap_file(root, "FAHUO_")
    result: dict[str, Any] = {"ok": True, "imports": []}
    with sqlite3.connect(str(db_path)) as conn:
        conn.row_factory = sqlite3.Row
        ensure_quality_tables(conn)
        ensure_sales_baseline_tables(conn)
        if file_path and file_path.exists():
            result["imports"].append(import_fahuo_file(conn, file_path))
        else:
            result["imports"].append(
                {"source_type": "FAHUO", "row_count": 0, "error": "未找到 FAHUO 文件"}
            )
        result["meta"] = get_quality_meta(conn)
        result["latest_files"] = {
            "FAHUO": str(file_path) if file_path and file_path.exists() else "",
        }
    return result


def get_quality_meta(conn: sqlite3.Connection) -> dict[str, Any]:
    ensure_quality_tables(conn)
    sources: dict[str, Any] = {}
    for row in conn.execute(f"SELECT * FROM {META_TABLE}"):
        item = dict(row) if not isinstance(row, dict) else row
        sources[item["source_type"]] = item
    q_count = conn.execute(f"SELECT COUNT(*) FROM {QUALITY_TABLE}").fetchone()[0]
    color_count = conn.execute(
        f"SELECT COUNT(*) FROM {QUALITY_TABLE} WHERE has_color_metrics=1"
    ).fetchone()[0]
    return {
        "sources": sources,
        "quality_count": int(q_count or 0),
        "color_count": int(color_count or 0),
    }


def _tone_metrics(row: dict[str, Any], tone: str) -> dict[str, Any]:
    """按指定色调取出 Δa/Δb/ΔE/ΔL/ΔC/ΔH；缺 ΔE 时用 √(ΔL²+Δa²+Δb²) 补算。"""
    tone = _normalize_tone(tone)
    suffix = {"dilution": "dilution", "isodepth": "isodepth", "mass": "mass"}[tone]
    da = row.get(f"da_{suffix}")
    db = row.get(f"db_{suffix}")
    de = row.get(f"de_{suffix}")
    dl = row.get(f"dl_{suffix}")
    dc = row.get(f"dc_{suffix}")
    dh = row.get(f"dh_{suffix}")

    if de is None and (da is not None or db is not None or dl is not None):
        try:
            parts = [float(x) for x in (dl, da, db) if x is not None]
            if parts:
                de = round(sum(p * p for p in parts) ** 0.5, 4)
        except Exception:
            de = None

    band = _de_band(de)
    return {
        "tone": tone,
        "tone_label": TONE_LABELS[tone],
        "da": da,
        "db": db,
        "de": de,
        "dl": dl,
        "dc": dc,
        "dh": dh,
        "de_band": band["key"] if band else None,
        "de_band_label": band["label"] if band else None,
        "plottable": da is not None or db is not None,
    }


def _best_available_tone(row: dict[str, Any], preferred: str) -> dict[str, Any]:
    """preferred 有 Δa/Δb 则用；否则按冲淡→等深→本色回退。"""
    preferred = _normalize_tone(preferred)
    order = [preferred] + [t for t in TONES if t != preferred]
    for tone in order:
        metrics = _tone_metrics(row, tone)
        if metrics["plottable"] or metrics["de"] is not None:
            metrics["fallback"] = tone != preferred
            return metrics
    metrics = _tone_metrics(row, preferred)
    metrics["fallback"] = False
    return metrics


def _de_band(de: float | None) -> dict[str, Any] | None:
    if de is None:
        return None
    try:
        value = abs(float(de))
    except Exception:
        return None
    if value <= 0.5:
        key, lo, hi, label = DE_BANDS[0]
    elif value <= 1.0:
        key, lo, hi, label = DE_BANDS[1]
    elif value <= 1.5:
        key, lo, hi, label = DE_BANDS[2]
    elif value <= 2.0:
        key, lo, hi, label = DE_BANDS[3]
    else:
        key, lo, hi, label = DE_BANDS[4]
    return {"key": key, "label": label, "lo": lo, "hi": hi}


def query_delivery_quality(
    conn: sqlite3.Connection,
    *,
    keyword: str = "",
    product: str = "",
    customer: str = "",
    testing_system: str = "",
    tone: str = "dilution",
    sales_only: bool = True,
    limit: int = 2000,
) -> dict[str, Any]:
    """交货单 × 批次品质联查（不构链路，仅测色可视化）。"""
    ensure_quality_tables(conn)
    ensure_sales_baseline_tables(conn)
    preferred_tone = _normalize_tone(tone)

    has_order_daily = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='order_daily_status'"
    ).fetchone()

    testing_join = ""
    testing_select = "NULL AS testing_system"
    if has_order_daily:
        testing_select = "ods.testing_system AS testing_system"
        testing_join = """
        LEFT JOIN (
            SELECT sales_document_no, old_material_no,
                   MAX(testing_system) AS testing_system
            FROM order_daily_status
            WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM order_daily_status)
            GROUP BY sales_document_no, old_material_no
        ) ods
          ON ods.sales_document_no = d.sales_document_no
         AND ods.old_material_no = d.old_material_no
        """

    where = ["q.lot_no IS NOT NULL", "TRIM(COALESCE(d.lot_no,'')) != ''"]
    params: list[Any] = []
    if sales_only:
        where.append("TRIM(COALESCE(d.sales_document_no,'')) != ''")
    kw = _text(keyword)
    if kw:
        where.append(
            "("
            "d.sales_document_no LIKE ? OR d.customer_name LIKE ? OR d.sold_to_party LIKE ?"
            " OR d.old_material_no LIKE ? OR d.material_desc LIKE ? OR d.lot_no LIKE ?"
            " OR d.batch_no LIKE ? OR d.delivery_no LIKE ?"
            ")"
        )
        like = f"%{kw}%"
        params.extend([like] * 8)
    if _text(product):
        where.append("(d.old_material_no LIKE ? OR d.material_no LIKE ? OR d.material_desc LIKE ?)")
        like = f"%{_text(product)}%"
        params.extend([like, like, like])
    if _text(customer):
        where.append("(d.customer_name LIKE ? OR d.sold_to_party LIKE ?)")
        like = f"%{_text(customer)}%"
        params.extend([like, like])
    if _text(testing_system) and has_order_daily:
        where.append("ods.testing_system LIKE ?")
        params.append(f"%{_text(testing_system)}%")

    sql = f"""
        SELECT
            d.delivery_no,
            d.sales_document_no,
            d.customer_name,
            d.sold_to_party,
            d.old_material_no,
            d.lot_no,
            d.delivery_qty,
            d.actual_gi_date,
            {testing_select},
            q.product_grade,
            q.moisture,
            q.strength_dilution,
            q.da_mass, q.db_mass, q.de_mass, q.dl_mass, q.dc_mass, q.dh_mass,
            q.da_dilution, q.db_dilution, q.de_dilution, q.dl_dilution, q.dc_dilution, q.dh_dilution,
            q.da_isodepth, q.db_isodepth, q.de_isodepth, q.dl_isodepth, q.dc_isodepth, q.dh_isodepth
        FROM delivery_note_raw d
        INNER JOIN {QUALITY_TABLE} q ON q.lot_no = d.lot_no
        {testing_join}
        WHERE {" AND ".join(where)}
        ORDER BY d.actual_gi_date DESC, d.sales_document_no DESC, d.delivery_no DESC
        LIMIT ?
    """
    params.append(max(1, min(int(limit or 2000), 8000)))

    # matched_total：仅在结果触顶时才补一次 COUNT，避免常态双倍扫表
    matched_total = 0

    rows: list[dict[str, Any]] = []
    try:
        for raw in conn.execute(sql, params):
            full = dict(raw)
            ring = _best_available_tone(full, preferred_tone)
            # 前端仅需画图/列表字段，避免传回整行测色列（曾到 3MB+）
            rows.append(
                {
                    "delivery_no": full.get("delivery_no"),
                    "sales_document_no": full.get("sales_document_no"),
                    "customer_name": full.get("customer_name"),
                    "sold_to_party": full.get("sold_to_party"),
                    "old_material_no": full.get("old_material_no"),
                    "lot_no": full.get("lot_no"),
                    "delivery_qty": full.get("delivery_qty"),
                    "actual_gi_date": full.get("actual_gi_date"),
                    "testing_system": full.get("testing_system"),
                    "product_grade": full.get("product_grade"),
                    "moisture": full.get("moisture"),
                    "strength_dilution": full.get("strength_dilution"),
                    "ring_da": ring["da"],
                    "ring_db": ring["db"],
                    "ring_de": ring["de"],
                    "ring_dl": ring["dl"],
                    "ring_dc": ring["dc"],
                    "ring_dh": ring["dh"],
                    "ring_tone": ring["tone"],
                    "ring_tone_label": ring["tone_label"],
                    "ring_fallback": ring.get("fallback", False),
                    "ring_metric_source": ring["tone_label"],
                    "de_band": ring["de_band"],
                    "de_band_label": ring["de_band_label"],
                }
            )
    except sqlite3.OperationalError as exc:
        if "no such table" in str(exc).lower():
            return {
                "rows": [],
                "summary": _empty_summary(preferred_tone),
                "filters": {"products": [], "customers": [], "testing_systems": []},
                "error": "交货单基准尚未入库，请先同步销售/交货",
                "tone": preferred_tone,
                "tone_label": TONE_LABELS[preferred_tone],
            }
        if "no such column" in str(exc).lower():
            return {
                "rows": [],
                "summary": _empty_summary(preferred_tone),
                "filters": {"products": [], "customers": [], "testing_systems": []},
                "error": "品质表结构需升级，请重新同步 FAHUO 品质",
                "tone": preferred_tone,
                "tone_label": TONE_LABELS[preferred_tone],
            }
        raise

    limit_n = max(1, min(int(limit or 2000), 8000))
    if len(rows) >= limit_n:
        try:
            count_sql = f"""
                SELECT COUNT(*)
                FROM delivery_note_raw d
                INNER JOIN {QUALITY_TABLE} q ON q.lot_no = d.lot_no
                {testing_join}
                WHERE {" AND ".join(where)}
            """
            matched_total = int(conn.execute(count_sql, params[:-1]).fetchone()[0] or 0)
        except sqlite3.OperationalError:
            matched_total = len(rows)
    else:
        matched_total = len(rows)

    sales_docs: set[str] = set()
    products: set[str] = set()
    customers: set[str] = set()
    testing_systems: set[str] = set()
    with_ring = 0
    de_vals: list[float] = []
    band_counts = {b[0]: 0 for b in DE_BANDS}
    tone_plot_counts = {t: 0 for t in TONES}

    for item in rows:
        if item.get("sales_document_no"):
            sales_docs.add(item["sales_document_no"])
        if item.get("old_material_no"):
            products.add(item["old_material_no"])
        cust = item.get("customer_name") or item.get("sold_to_party")
        if cust:
            customers.add(cust)
        if item.get("testing_system"):
            testing_systems.add(item["testing_system"])
        if item.get("ring_da") is not None or item.get("ring_db") is not None:
            with_ring += 1
            tone_key = item.get("ring_tone")
            if tone_key in tone_plot_counts:
                tone_plot_counts[tone_key] += 1
        if item.get("ring_de") is not None:
            de_vals.append(float(item["ring_de"]))
        band = item.get("de_band")
        if band in band_counts:
            band_counts[band] += 1

    # 筛选选项直接从本页结果推导，避免再扫两遍交货单×品质联查
    filter_products = sorted(products)[:300]
    filter_customers = sorted(customers)[:300]
    filter_testing = sorted(testing_systems)[:100]
    if has_order_daily and not filter_testing:
        filter_testing = sorted(
            {
                _text(r[0])
                for r in conn.execute(
                    """
                    SELECT DISTINCT testing_system FROM order_daily_status
                    WHERE TRIM(COALESCE(testing_system,'')) != ''
                    ORDER BY 1 LIMIT 100
                    """
                )
                if _text(r[0])
            }
        )

    avg_de = round(sum(de_vals) / len(de_vals), 3) if de_vals else None
    return {
        "rows": rows,
        "tone": preferred_tone,
        "tone_label": TONE_LABELS[preferred_tone],
        "summary": {
            "row_count": len(rows),
            "matched_total": matched_total,
            "sales_doc_count": len(sales_docs),
            "product_count": len(products),
            "customer_count": len(customers),
            "with_ring_count": with_ring,
            "avg_de": avg_de,
            "de_bands": band_counts,
            "tone_plot_counts": tone_plot_counts,
        },
        "filters": {
            "products": filter_products,
            "customers": filter_customers,
            "testing_systems": filter_testing,
            "tones": [{"key": k, "label": TONE_LABELS[k]} for k in TONES],
        },
        "legend": {
            "axes": {
                "x": "Δa*（绿 ← → 红）",
                "y": "Δb*（蓝 ← → 黄）",
                "radius": "点大小 ≈ |ΔE*|",
            },
            "rings": [0.5, 1.0, 1.5, 2.0],
            "formula": "ΔE*ab ≈ √(ΔL*² + Δa*² + Δb*²)",
            "tones": TONE_LABELS,
            "bands": [
                {"key": k, "lo": lo, "hi": hi, "label": label}
                for k, lo, hi, label in DE_BANDS
            ],
        },
    }


def _empty_summary(tone: str = "dilution") -> dict[str, Any]:
    return {
        "row_count": 0,
        "matched_total": 0,
        "sales_doc_count": 0,
        "product_count": 0,
        "customer_count": 0,
        "with_ring_count": 0,
        "avg_de": None,
        "de_bands": {b[0]: 0 for b in DE_BANDS},
        "tone_plot_counts": {t: 0 for t in TONES},
        "tone": _normalize_tone(tone),
    }


# —— 客户需求清单（同产品不同客户拿货色相/强度偏好）——
# 色相/强度均相对「同品客户多数区」（中位数），突出少数每次都要特殊区的客户
PREF_SEP_DA_DB = 0.35
PREF_FLAG_HIGH = 0.7
PREF_COLOR_STABLE_SCATTER = 0.30  # 客户自身批次越稳（散度低）越像真实特殊需求
PREF_STRENGTH_SEP = 4.0
PREF_STRENGTH_HIGH = 7.0


def _pref_trade_from_channel(code: str, name: str) -> str:
    """分销渠道 → domestic / export / other。"""
    text = f"{_text(code)} {_text(name)}"
    if "外贸" in text or _text(code) == "20":
        return "export"
    if "内贸" in text or _text(code) == "10":
        return "domestic"
    if _text(code) or _text(name):
        return "other"
    return ""


def _pref_median(vals: list[float]) -> float | None:
    if not vals:
        return None
    s = sorted(float(v) for v in vals)
    mid = len(s) // 2
    if len(s) % 2 == 1:
        return s[mid]
    return (s[mid - 1] + s[mid]) / 2.0


def _pref_dir_label(da: float | None, db: float | None) -> str:
    """相对标样 (0,0) 的方向（兜底）。"""
    if da is None and db is None:
        return "色相数据不足"
    da_v = float(da or 0.0)
    db_v = float(db or 0.0)
    parts: list[str] = []
    if abs(da_v) >= 0.15:
        parts.append("偏红" if da_v > 0 else "偏绿")
    if abs(db_v) >= 0.15:
        parts.append("偏黄" if db_v > 0 else "偏蓝")
    if not parts:
        if (da_v * da_v + db_v * db_v) ** 0.5 < 0.2:
            return "近标样中心"
        return "轻微偏移"
    return "+".join(parts)


def _pref_color_peer_label(
    da: float | None,
    db: float | None,
    center_da: float | None,
    center_db: float | None,
    offset: float | None,
    *,
    stable: bool = False,
) -> str:
    """相对同品多数区（客户中位数）的色相偏好。"""
    if da is None or db is None or center_da is None or center_db is None:
        return _pref_dir_label(da, db)
    dda = float(da) - float(center_da)
    ddb = float(db) - float(center_db)
    parts: list[str] = []
    if abs(dda) >= 0.15:
        parts.append("偏红" if dda > 0 else "偏绿")
    if abs(ddb) >= 0.15:
        parts.append("偏黄" if ddb > 0 else "偏蓝")
    off = float(offset or 0.0)
    if not parts:
        if off < PREF_SEP_DA_DB:
            return "近同品多数区"
        return "轻微偏离同品"
    base = "+".join(parts)
    if off >= PREF_SEP_DA_DB:
        prefix = "稳定特殊·相对同品" if stable else "相对同品"
        return f"{prefix}{base}"
    # 仍在多数区内，附带标样方向作参考
    abs_dir = _pref_dir_label(da, db)
    if abs_dir and abs_dir not in ("近标样中心", "轻微偏移", "色相数据不足"):
        return f"多数区·{abs_dir}"
    return "近同品多数区"


def _pref_strength_label(delta: float | None) -> str:
    """相对同品中位数的强度偏好文案。"""
    if delta is None:
        return ""
    d = float(delta)
    ad = abs(d)
    if ad < 2.0:
        return ""
    sign = f"+{d:.0f}" if d > 0 else f"{d:.0f}"
    if ad >= PREF_STRENGTH_HIGH:
        return f"强度{'很高' if d > 0 else '很低'}({sign})"
    if ad >= PREF_STRENGTH_SEP:
        return f"强度{'偏高' if d > 0 else '偏低'}({sign})"
    return f"强度略{'高' if d > 0 else '低'}({sign})"


def _pref_combine_dir(color_dir: str, strength_label: str) -> str:
    color = (color_dir or "").strip()
    strength = (strength_label or "").strip()
    near_common = color in (
        "色相数据不足",
        "近标样中心",
        "轻微偏移",
        "近同品多数区",
        "轻微偏离同品",
        "",
    )
    if strength and color and not near_common:
        return f"{color} · {strength}"
    if strength and near_common:
        return strength
    return color or strength or "-"


def _pref_flag_rank(flag_key: str) -> int:
    return {"high": 3, "special": 2, "compare": 1, "normal": 0}.get(flag_key or "", 0)


# 特殊需求分类（供清单直接分组）
PREF_NEED_CLASS_ORDER = (
    "both",
    "color_stable",
    "color",
    "strength_high",
    "strength_low",
    "compare",
    "normal",
)
PREF_NEED_CLASS_LABEL = {
    "both": "色相+强度",
    "color_stable": "色相稳定特殊",
    "color": "色相偏离",
    "strength_high": "强度偏高",
    "strength_low": "强度偏低",
    "compare": "对照",
    "normal": "常规",
}


def _pref_need_class(c: dict[str, Any]) -> tuple[str, str, str]:
    """返回 (need_class, need_class_label, need_summary)。"""
    reasons = c.get("flag_reasons") or []
    has_color = "色相" in reasons
    has_strength = "强度" in reasons
    flag = c.get("flag") or "normal"
    if flag not in ("high", "special"):
        if flag == "compare":
            return "compare", PREF_NEED_CLASS_LABEL["compare"], "同品客户间有分化，本客户近多数区"
        return "normal", PREF_NEED_CLASS_LABEL["normal"], "近同品多数区"

    sd = c.get("strength_delta")
    parts: list[str] = []
    if has_color:
        parts.append(c.get("color_dir") or c.get("dir") or "色相偏离多数区")
        if c.get("offset") is not None:
            parts[-1] = f"{parts[-1]}（离多数区 {float(c['offset']):.2f}）"
    if has_strength and c.get("avg_strength") is not None:
        mid = c.get("center_strength")
        delta = f"{float(sd):+.1f}" if sd is not None else ""
        mid_s = f"{float(mid):.1f}" if mid is not None else "-"
        parts.append(f"强度 {float(c['avg_strength']):.1f}（同品中位 {mid_s}{('，' + delta) if delta else ''}）")

    summary = "；".join(parts) if parts else (c.get("dir") or "特殊候选")
    if has_color and has_strength:
        key = "both"
    elif has_strength:
        key = "strength_low" if (sd is not None and float(sd) < 0) else "strength_high"
    elif has_color and c.get("color_stable"):
        key = "color_stable"
    elif has_color:
        key = "color"
    else:
        key = "color"
    return key, PREF_NEED_CLASS_LABEL[key], summary


def _pref_band(de: float | None) -> str:
    band = _de_band(de)
    if not band:
        return "-"
    return band["label"].split(" ", 1)[0]


def query_customer_quality_prefs(
    conn: sqlite3.Connection,
    *,
    keyword: str = "",
    product: str = "",
    customer: str = "",
    trade: str = "",
    sales_group: str = "",
    testing_system: str = "",
    flag: str = "",
    limit: int = 5000,
) -> dict[str, Any]:
    """交货品质按「产品×客户」聚合，推断潜在特殊需求（供销售校准）。"""
    ensure_quality_tables(conn)
    ensure_sales_baseline_tables(conn)

    has_sales = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='sales_order_raw'"
    ).fetchone()
    has_ods = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='order_daily_status'"
    ).fetchone()

    channel_join = ""
    channel_select = (
        "'' AS channel_code, '' AS channel_name, '' AS sales_group, '' AS testing_system"
    )
    if has_sales:
        channel_select = (
            "COALESCE(so.distribution_channel_name,'') AS channel_code, "
            "COALESCE(ods.distribution_channel_name,'') AS channel_name, "
            "COALESCE(ods.sales_region_name,'') AS sales_group, "
            "COALESCE(ods.testing_system,'') AS testing_system"
        )
        channel_join = """
        LEFT JOIN (
            SELECT sales_document_no, old_material_no,
                   MAX(distribution_channel_name) AS distribution_channel_name
            FROM sales_order_raw
            GROUP BY sales_document_no, old_material_no
        ) so
          ON so.sales_document_no = d.sales_document_no
         AND so.old_material_no = d.old_material_no
        """
        if has_ods:
            channel_join += """
        LEFT JOIN (
            SELECT sales_document_no, old_material_no,
                   MAX(distribution_channel_name) AS distribution_channel_name,
                   MAX(sales_region_name) AS sales_region_name,
                   MAX(testing_system) AS testing_system
            FROM order_daily_status
            WHERE snapshot_date = (SELECT MAX(snapshot_date) FROM order_daily_status)
            GROUP BY sales_document_no, old_material_no
        ) ods
          ON ods.sales_document_no = d.sales_document_no
         AND ods.old_material_no = d.old_material_no
            """
        else:
            channel_select = (
                "COALESCE(so.distribution_channel_name,'') AS channel_code, "
                "'' AS channel_name, '' AS sales_group, '' AS testing_system"
            )

    sql = f"""
        SELECT
            d.customer_name,
            d.sold_to_party,
            d.old_material_no AS product,
            d.material_desc,
            d.lot_no,
            d.delivery_qty,
            d.actual_gi_date,
            d.sales_document_no,
            {channel_select},
            q.strength_dilution,
            q.da_dilution, q.db_dilution, q.de_dilution,
            q.da_isodepth, q.db_isodepth, q.de_isodepth,
            q.da_mass, q.db_mass, q.de_mass
        FROM delivery_note_raw d
        INNER JOIN {QUALITY_TABLE} q ON q.lot_no = d.lot_no
        {channel_join}
        WHERE TRIM(COALESCE(d.lot_no,'')) != ''
          AND TRIM(COALESCE(d.sales_document_no,'')) != ''
          AND TRIM(COALESCE(d.old_material_no,'')) != ''
    """
    try:
        raw_rows = [dict(r) for r in conn.execute(sql)]
    except sqlite3.OperationalError as exc:
        if "no such table" in str(exc).lower():
            return {
                "rows": [],
                "summary": {
                    "pair_count": 0,
                    "product_count": 0,
                    "customer_count": 0,
                    "special_count": 0,
                    "matched_total": 0,
                },
                "filters": {
                    "products": [],
                    "customers": [],
                    "sales_groups": [],
                    "testing_systems": [],
                    "trades": [
                        {"key": "all", "label": "全部"},
                        {"key": "domestic", "label": "内贸"},
                        {"key": "export", "label": "外贸"},
                    ],
                    "flags": [
                        {"key": "all", "label": "全部"},
                        {"key": "special", "label": "特殊候选"},
                        {"key": "high", "label": "高优先级"},
                    ],
                },
                "error": "交货单或品质表尚未入库，请先同步销售/交货与 FAHUO",
            }
        raise

    from collections import defaultdict
    from statistics import mean

    groups: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for r in raw_rows:
        cust = _text(r.get("customer_name") or r.get("sold_to_party"))
        prod = _text(r.get("product"))
        if not cust or not prod:
            continue
        da = r.get("da_dilution")
        db = r.get("db_dilution")
        de = r.get("de_dilution")
        if da is None and db is None:
            da = r.get("da_isodepth")
            db = r.get("db_isodepth")
            de = r.get("de_isodepth") if de is None else de
        if da is None and db is None:
            da = r.get("da_mass")
            db = r.get("db_mass")
            de = r.get("de_mass") if de is None else de
        trade_key = _pref_trade_from_channel(r.get("channel_code"), r.get("channel_name"))
        groups[(prod, cust)].append(
            {
                "lot": r.get("lot_no"),
                "qty": float(r.get("delivery_qty") or 0),
                "date": _text(r.get("actual_gi_date"))[:10],
                "desc": _text(r.get("material_desc")),
                "da": float(da) if da is not None else None,
                "db": float(db) if db is not None else None,
                "de": float(de) if de is not None else None,
                "strength": float(r["strength_dilution"])
                if r.get("strength_dilution") is not None
                else None,
                "trade": trade_key,
                "sales_group": _text(r.get("sales_group")),
                "testing_system": _text(r.get("testing_system")),
            }
        )

    cust_stats: list[dict[str, Any]] = []
    for (prod, cust), items in groups.items():
        lots = sorted({_text(i["lot"]) for i in items if _text(i.get("lot"))})
        das = [i["da"] for i in items if i["da"] is not None]
        dbs = [i["db"] for i in items if i["db"] is not None]
        des = [i["de"] for i in items if i["de"] is not None]
        sts = [i["strength"] for i in items if i["strength"] is not None]
        dates = [i["date"] for i in items if i["date"]]
        trades = [i["trade"] for i in items if i["trade"]]
        sgs = [i["sales_group"] for i in items if i["sales_group"]]
        tests = [i["testing_system"] for i in items if i["testing_system"]]
        trade_mode = max(set(trades), key=trades.count) if trades else ""
        sg_mode = max(set(sgs), key=sgs.count) if sgs else ""
        test_mode = max(set(tests), key=tests.count) if tests else ""
        avg_da = mean(das) if das else None
        avg_db = mean(dbs) if dbs else None
        # 客户自身批次散度：越低 = 每次都稳在同一色相区（更像真实特殊需求）
        color_scatter = None
        color_pts = [
            (float(i["da"]), float(i["db"]))
            for i in items
            if i["da"] is not None and i["db"] is not None
        ]
        if avg_da is not None and avg_db is not None and len(color_pts) >= 2:
            color_scatter = mean(
                [
                    ((p[0] - float(avg_da)) ** 2 + (p[1] - float(avg_db)) ** 2) ** 0.5
                    for p in color_pts
                ]
            )
        cust_stats.append(
            {
                "product": prod,
                "customer": cust,
                "desc": next((i["desc"] for i in items if i["desc"]), ""),
                "n_lots": len(lots),
                "n_rows": len(items),
                "qty": round(sum(i["qty"] for i in items), 1),
                "date_min": min(dates) if dates else "",
                "date_max": max(dates) if dates else "",
                "avg_da": round(avg_da, 3) if avg_da is not None else None,
                "avg_db": round(avg_db, 3) if avg_db is not None else None,
                "avg_de": round(mean(des), 3) if des else None,
                "avg_strength": round(mean(sts), 2) if sts else None,
                "color_scatter": round(color_scatter, 3) if color_scatter is not None else None,
                "trade": trade_mode,
                "sales_group": sg_mode,
                "testing_system": test_mode,
            }
        )

    by_prod: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for st in cust_stats:
        by_prod[st["product"]].append(st)

    for prod, clist in by_prod.items():
        # 同品多数区 = 客户均值的中位数（不被少数特殊客户拉偏）
        color_customers = [
            c for c in clist if c["avg_da"] is not None and c["avg_db"] is not None
        ]
        all_st = [c["avg_strength"] for c in clist if c["avg_strength"] is not None]
        center_da = _pref_median([c["avg_da"] for c in color_customers])
        center_db = _pref_median([c["avg_db"] for c in color_customers])
        center_strength = _pref_median(all_st)
        strength_span = (
            round(max(all_st) - min(all_st), 2) if len(all_st) >= 2 else 0.0
        )
        max_sep = 0.0
        for i in range(len(color_customers)):
            for j in range(i + 1, len(color_customers)):
                a, b = color_customers[i], color_customers[j]
                sep = (
                    (float(a["avg_da"]) - float(b["avg_da"])) ** 2
                    + (float(a["avg_db"]) - float(b["avg_db"])) ** 2
                ) ** 0.5
                if sep > max_sep:
                    max_sep = sep
        for c in clist:
            da, db = c["avg_da"], c["avg_db"]
            if (
                da is not None
                and db is not None
                and center_da is not None
                and center_db is not None
            ):
                offset = (
                    (float(da) - float(center_da)) ** 2
                    + (float(db) - float(center_db)) ** 2
                ) ** 0.5
            else:
                offset = None

            scatter = c.get("color_scatter")
            color_stable = (
                scatter is not None
                and float(scatter) <= PREF_COLOR_STABLE_SCATTER
                and c["n_lots"] >= 3
            )

            # 色相标记：相对同品多数区；至少 2 个客户才有对照
            color_flag = "normal"
            if offset is not None and len(color_customers) >= 2:
                if offset >= PREF_FLAG_HIGH and c["n_lots"] >= 3:
                    color_flag = "high"
                elif offset >= PREF_SEP_DA_DB:
                    color_flag = "special"
                elif max_sep >= PREF_SEP_DA_DB:
                    color_flag = "compare"
            elif max_sep >= PREF_SEP_DA_DB:
                color_flag = "compare"

            # 强度标记：相对同品客户中位数
            strength_delta = None
            strength_flag = "normal"
            if (
                center_strength is not None
                and c.get("avg_strength") is not None
                and len(all_st) >= 2
            ):
                strength_delta = float(c["avg_strength"]) - float(center_strength)
                ad = abs(strength_delta)
                if ad >= PREF_STRENGTH_HIGH and c["n_lots"] >= 3:
                    strength_flag = "high"
                elif ad >= PREF_STRENGTH_SEP:
                    strength_flag = "special"

            if _pref_flag_rank(strength_flag) > _pref_flag_rank(color_flag):
                flag_key = strength_flag
            else:
                flag_key = color_flag

            reasons: list[str] = []
            if color_flag in ("high", "special"):
                reasons.append("色相")
            if strength_flag in ("high", "special"):
                reasons.append("强度")
            if flag_key == "high":
                tag = "+".join(reasons) if reasons else "特殊候选"
                if color_stable and "色相" in reasons:
                    tag = tag.replace("色相", "色相稳定", 1)
                flag_label = "高·" + tag
            elif flag_key == "special":
                flag_label = "中·" + ("+".join(reasons) if reasons else "特殊候选")
            elif flag_key == "compare":
                flag_label = "对照"
            else:
                flag_label = "常规"

            strength_label = _pref_strength_label(strength_delta)
            color_dir = _pref_color_peer_label(
                da, db, center_da, center_db, offset, stable=color_stable
            )
            c["offset"] = round(offset, 3) if offset is not None else None
            c["strength_delta"] = round(strength_delta, 2) if strength_delta is not None else None
            c["strength_label"] = strength_label
            c["dir"] = _pref_combine_dir(color_dir, strength_label)
            c["color_dir"] = color_dir
            c["color_stable"] = bool(color_stable)
            c["de_band"] = _pref_band(c["avg_de"])
            c["flag"] = flag_key
            c["flag_label"] = flag_label
            c["flag_reasons"] = reasons
            c["n_customers_on_product"] = len(clist)
            c["product_max_sep"] = round(max_sep, 3)
            c["product_strength_span"] = strength_span
            c["center_da"] = round(center_da, 3) if center_da is not None else None
            c["center_db"] = round(center_db, 3) if center_db is not None else None
            c["center_strength"] = (
                round(center_strength, 2) if center_strength is not None else None
            )
            need_key, need_label, need_summary = _pref_need_class(c)
            c["need_class"] = need_key
            c["need_class_label"] = need_label
            c["need_summary"] = need_summary

    # 筛选
    kw = _text(keyword).lower()
    prod_f = _text(product).lower()
    cust_f = _text(customer).lower()
    trade_f = _text(trade).lower()
    if trade_f in ("内贸", "国内"):
        trade_f = "domestic"
    elif trade_f in ("外贸", "国际"):
        trade_f = "export"
    sg_f = _text(sales_group)
    test_f = _text(testing_system)
    flag_f = _text(flag).lower()
    if flag_f in ("特殊", "特殊候选", "specials"):
        flag_f = "special"
    elif flag_f in ("高", "高优先级"):
        flag_f = "high"

    need_class_keys = set(PREF_NEED_CLASS_LABEL.keys())
    filtered: list[dict[str, Any]] = []
    for c in cust_stats:
        if prod_f and prod_f not in (c["product"] or "").lower() and prod_f not in (c["desc"] or "").lower():
            continue
        if cust_f and cust_f not in (c["customer"] or "").lower():
            continue
        if trade_f and trade_f != "all" and c.get("trade") != trade_f:
            continue
        if sg_f and sg_f != (c.get("sales_group") or ""):
            continue
        if test_f and test_f not in (c.get("testing_system") or ""):
            continue
        if flag_f == "high" and c.get("flag") != "high":
            continue
        if flag_f == "special" and c.get("flag") not in ("high", "special"):
            continue
        if flag_f in need_class_keys and flag_f not in ("special", "high", "all", "normal", "compare"):
            if c.get("need_class") != flag_f:
                continue
        if kw:
            blob = " ".join(
                [
                    c.get("product") or "",
                    c.get("desc") or "",
                    c.get("customer") or "",
                    c.get("sales_group") or "",
                    c.get("testing_system") or "",
                    c.get("dir") or "",
                    c.get("strength_label") or "",
                    c.get("need_class_label") or "",
                    c.get("need_summary") or "",
                    " ".join(c.get("flag_reasons") or []),
                ]
            ).lower()
            if kw not in blob:
                continue
        filtered.append(c)

    class_rank = {k: i for i, k in enumerate(PREF_NEED_CLASS_ORDER)}
    filtered.sort(
        key=lambda x: (
            0 if x.get("flag") == "high" else 1 if x.get("flag") == "special" else 2,
            class_rank.get(x.get("need_class") or "normal", 99),
            -(x.get("offset") or 0),
            -(abs(x.get("strength_delta") or 0)),
            -(x.get("qty") or 0),
            x.get("product") or "",
            x.get("customer") or "",
        )
    )

    limit_n = max(1, min(int(limit or 5000), 8000))
    matched_total = len(filtered)
    page = filtered[:limit_n]

    products = sorted({c["product"] for c in cust_stats if c.get("product")})
    customers = sorted({c["customer"] for c in cust_stats if c.get("customer")})
    sales_groups = sorted({c["sales_group"] for c in cust_stats if c.get("sales_group")})
    testing_systems = sorted({c["testing_system"] for c in cust_stats if c.get("testing_system")})
    special_count = sum(1 for c in cust_stats if c.get("flag") in ("high", "special"))
    category_counts: dict[str, int] = {k: 0 for k in PREF_NEED_CLASS_ORDER if k not in ("normal", "compare")}
    for c in cust_stats:
        if c.get("flag") in ("high", "special"):
            ck = c.get("need_class") or "color"
            if ck in category_counts:
                category_counts[ck] += 1

    return {
        "rows": page,
        "summary": {
            "pair_count": len(cust_stats),
            "matched_total": matched_total,
            "row_count": len(page),
            "product_count": len(products),
            "customer_count": len(customers),
            "special_count": special_count,
            "by_need_class": category_counts,
        },
        "filters": {
            "products": products[:400],
            "customers": customers[:500],
            "sales_groups": sales_groups[:200],
            "testing_systems": testing_systems[:100],
            "trades": [
                {"key": "all", "label": "全部"},
                {"key": "domestic", "label": "内贸"},
                {"key": "export", "label": "外贸"},
            ],
            "flags": [
                {"key": "all", "label": "全部"},
                {"key": "special", "label": "特殊候选"},
                {"key": "high", "label": "高优先级"},
                {"key": "both", "label": "色相+强度"},
                {"key": "color_stable", "label": "色相稳定特殊"},
                {"key": "color", "label": "色相偏离"},
                {"key": "strength_high", "label": "强度偏高"},
                {"key": "strength_low", "label": "强度偏低"},
            ],
            "need_classes": [
                {"key": k, "label": PREF_NEED_CLASS_LABEL[k]}
                for k in PREF_NEED_CLASS_ORDER
                if k not in ("normal", "compare")
            ],
        },
        "legend": {
            "note": (
                "直接分类列出可能的特殊需求（历史拿货推断，非书面规格）。"
                "同品多数区=各客户均值中位数；少数客户稳定落在另一色相区，"
                "或强度相对中位偏高/偏低（如多数 98–102、个别 110+）会进清单。"
                "请销售确认「真实要求 / 碰巧 / 再观察」。"
            ),
            "sep_da_db": PREF_SEP_DA_DB,
            "flag_high": PREF_FLAG_HIGH,
            "color_stable_scatter": PREF_COLOR_STABLE_SCATTER,
            "strength_sep": PREF_STRENGTH_SEP,
            "strength_high": PREF_STRENGTH_HIGH,
        },
    }
