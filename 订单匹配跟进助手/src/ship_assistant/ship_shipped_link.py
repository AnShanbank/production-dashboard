# -*- coding: utf-8 -*-
"""船样「已发货视图」入库，并与交货单做双重核对。"""
from __future__ import annotations

import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Any

from .core import COLUMN_SPECS, connect, load_sheet_rows

SHIPPED_RAW_TABLE = "ship_sample_shipped_raw"
SHIPPED_MATCH_TABLE = "ship_shipped_dn_match"
SHIPPED_META_TABLE = "ship_shipped_import_meta"

# 与日常船样共用列；另加入库元数据
_KEEP_FIELDS = [spec.field_name for spec in COLUMN_SPECS]


def ensure_shipped_tables(conn: sqlite3.Connection) -> None:
    field_defs = []
    for spec in COLUMN_SPECS:
        if spec.value_type == "real":
            field_defs.append(f"{spec.field_name} REAL")
        else:
            field_defs.append(f"{spec.field_name} TEXT")
    fields_sql = ",\n                ".join(field_defs)
    conn.executescript(
        f"""
        CREATE TABLE IF NOT EXISTS {SHIPPED_META_TABLE} (
            snapshot_date TEXT PRIMARY KEY,
            source_file_name TEXT,
            source_mtime REAL,
            imported_at TEXT,
            row_count INTEGER DEFAULT 0,
            match_both INTEGER DEFAULT 0,
            match_export_only INTEGER DEFAULT 0,
            match_dn_only INTEGER DEFAULT 0,
            match_miss INTEGER DEFAULT 0,
            notes TEXT
        );

        CREATE TABLE IF NOT EXISTS {SHIPPED_RAW_TABLE} (
            snapshot_date TEXT NOT NULL,
            source_file_name TEXT,
            source_row_no INTEGER,
            row_sha1 TEXT,
            {fields_sql},
            PRIMARY KEY (snapshot_date, source_row_no)
        );

        CREATE INDEX IF NOT EXISTS idx_shipped_raw_doc
            ON {SHIPPED_RAW_TABLE}(snapshot_date, sales_document_no);
        CREATE INDEX IF NOT EXISTS idx_shipped_raw_bl
            ON {SHIPPED_RAW_TABLE}(snapshot_date, batch_no, lot_no);

        CREATE TABLE IF NOT EXISTS {SHIPPED_MATCH_TABLE} (
            snapshot_date TEXT NOT NULL,
            source_row_no INTEGER NOT NULL,
            sales_document_no TEXT,
            order_no TEXT,
            material_no TEXT,
            old_material_no TEXT,
            batch_no TEXT,
            lot_no TEXT,
            posted_shipped_qty REAL DEFAULT 0,
            unshipped_qty REAL DEFAULT 0,
            dn_match_level TEXT,
            dn_qty REAL DEFAULT 0,
            dn_count INTEGER DEFAULT 0,
            dn_nos TEXT,
            gi_dates TEXT,
            dual_verdict TEXT,
            PRIMARY KEY (snapshot_date, source_row_no)
        );

        CREATE INDEX IF NOT EXISTS idx_shipped_match_doc
            ON {SHIPPED_MATCH_TABLE}(snapshot_date, sales_document_no);
        CREATE INDEX IF NOT EXISTS idx_shipped_match_verdict
            ON {SHIPPED_MATCH_TABLE}(snapshot_date, dual_verdict);
        """
    )


def replace_shipped_snapshot(
    main_db_path: str | Path,
    xlsx_path: str | Path,
    snapshot_date: str,
    *,
    rebuild_match: bool = True,
) -> dict[str, Any]:
    xlsx_path = Path(xlsx_path)
    rows = load_sheet_rows(xlsx_path)
    imported_at = datetime.now().isoformat(timespec="seconds")
    source_mtime = xlsx_path.stat().st_mtime if xlsx_path.exists() else None

    with connect(main_db_path) as conn:
        ensure_shipped_tables(conn)
        conn.execute(f"DELETE FROM {SHIPPED_RAW_TABLE} WHERE snapshot_date=?", (snapshot_date,))
        conn.execute(f"DELETE FROM {SHIPPED_MATCH_TABLE} WHERE snapshot_date=?", (snapshot_date,))

        insert_cols = [
            "snapshot_date",
            "source_file_name",
            "source_row_no",
            "row_sha1",
            *_KEEP_FIELDS,
        ]
        placeholders = ",".join(["?"] * len(insert_cols))
        sql = f"INSERT INTO {SHIPPED_RAW_TABLE} ({','.join(insert_cols)}) VALUES ({placeholders})"
        for record in rows:
            values = [
                snapshot_date,
                xlsx_path.name,
                record.get("_source_row_no"),
                record.get("_row_sha1"),
                *[record.get(name) for name in _KEEP_FIELDS],
            ]
            conn.execute(sql, values)

        summary = {
            "snapshot_date": snapshot_date,
            "source_file_name": xlsx_path.name,
            "row_count": len(rows),
            "imported_at": imported_at,
        }
        if rebuild_match:
            match_stats = rebuild_shipped_dn_match(conn, snapshot_date)
            summary.update(match_stats)

        conn.execute(
            f"""
            INSERT OR REPLACE INTO {SHIPPED_META_TABLE} (
                snapshot_date, source_file_name, source_mtime, imported_at, row_count,
                match_both, match_export_only, match_dn_only, match_miss, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                snapshot_date,
                xlsx_path.name,
                source_mtime,
                imported_at,
                len(rows),
                summary.get("match_both", 0),
                summary.get("match_export_only", 0),
                summary.get("match_dn_only", 0),
                summary.get("match_miss", 0),
                "shipped view + delivery dual verify",
            ),
        )
        conn.commit()
    return summary


def rebuild_shipped_dn_match(conn: sqlite3.Connection, snapshot_date: str) -> dict[str, int]:
    ensure_shipped_tables(conn)
    # delivery index by doc
    dn_by_doc: dict[str, list[sqlite3.Row]] = {}
    has_dn_table = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='delivery_note_raw'"
    ).fetchone()
    if has_dn_table:
        for row in conn.execute(
            """
            SELECT sales_document_no, delivery_no, delivery_line, batch_no, lot_no,
                   delivery_qty, actual_gi_date, material_no, old_material_no
            FROM delivery_note_raw
            """
        ):
            doc = str(row["sales_document_no"] or "").strip()
            if not doc:
                continue
            dn_by_doc.setdefault(doc, []).append(row)

    conn.execute(f"DELETE FROM {SHIPPED_MATCH_TABLE} WHERE snapshot_date=?", (snapshot_date,))

    stats = {"match_both": 0, "match_export_only": 0, "match_dn_only": 0, "match_miss": 0}
    # match_dn_only 对「已发货视图行」不适用（行本身来自 EXPORT）；保留字段兼容汇总
    insert_sql = f"""
        INSERT INTO {SHIPPED_MATCH_TABLE} (
            snapshot_date, source_row_no, sales_document_no, order_no,
            material_no, old_material_no, batch_no, lot_no,
            posted_shipped_qty, unshipped_qty,
            dn_match_level, dn_qty, dn_count, dn_nos, gi_dates, dual_verdict
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """

    shipped_rows = conn.execute(
        f"SELECT * FROM {SHIPPED_RAW_TABLE} WHERE snapshot_date=? ORDER BY source_row_no",
        (snapshot_date,),
    ).fetchall()

    for row in shipped_rows:
        doc = str(row["sales_document_no"] or "").strip()
        batch = str(row["batch_no"] or "").strip()
        lot = str(row["lot_no"] or "").strip()
        mat = str(row["material_no"] or "").strip()
        old = str(row["old_material_no"] or "").strip()
        posted = float(row["posted_shipped_qty"] or 0)
        unship = float(row["unshipped_qty"] or 0)
        dns = dn_by_doc.get(doc, [])

        level = "dn_miss"
        hits: list[sqlite3.Row] = []
        if dns and (batch or lot):
            exact = []
            for d in dns:
                db = str(d["batch_no"] or "").strip()
                dl = str(d["lot_no"] or "").strip()
                if batch and lot:
                    if db == batch and dl == lot:
                        exact.append(d)
                elif batch and db == batch:
                    exact.append(d)
                elif lot and dl == lot:
                    exact.append(d)
            if exact:
                hits = exact
                level = "dn_batch_lot"
        if not hits and dns:
            mats = {m for m in (mat, old) if m}
            mat_hits = [
                d
                for d in dns
                if str(d["material_no"] or "").strip() in mats
                or str(d["old_material_no"] or "").strip() in mats
            ]
            if mat_hits:
                hits = mat_hits
                level = "dn_doc_mat"
            else:
                hits = dns
                level = "dn_doc_only"

        dn_qty = round(sum(float(d["delivery_qty"] or 0) for d in hits), 3) if hits else 0.0
        dn_nos = ",".join(sorted({str(d["delivery_no"] or "") for d in hits if d["delivery_no"]}))
        gi_dates = ",".join(
            sorted(
                {
                    str(d["actual_gi_date"] or "")[:10]
                    for d in hits
                    if d["actual_gi_date"]
                }
            )
        )

        # 行来自已发货 EXPORT：有 DN 硬/物料命中 → 双重确认；否则仅 EXPORT
        if level == "dn_batch_lot":
            verdict = "两边硬对上"
            stats["match_both"] += 1
        elif level in ("dn_doc_mat", "dn_doc_only"):
            verdict = "EXPORT+DN弱匹配"
            stats["match_both"] += 1
        elif posted > 0:
            verdict = "仅已发货EXPORT"
            stats["match_export_only"] += 1
        else:
            verdict = "两边都无"
            stats["match_miss"] += 1

        conn.execute(
            insert_sql,
            (
                snapshot_date,
                row["source_row_no"],
                doc,
                row["order_no"],
                mat,
                old,
                batch,
                lot,
                posted,
                unship,
                level,
                dn_qty,
                len(hits),
                dn_nos,
                gi_dates,
                verdict,
            ),
        )

    return stats


def get_shipped_match_summary(main_db_path: str | Path, snapshot_date: str) -> dict[str, Any]:
    with connect(main_db_path) as conn:
        ensure_shipped_tables(conn)
        meta = conn.execute(
            f"SELECT * FROM {SHIPPED_META_TABLE} WHERE snapshot_date=?",
            (snapshot_date,),
        ).fetchone()
        by_verdict = {
            str(r["dual_verdict"]): int(r["c"])
            for r in conn.execute(
                f"""
                SELECT dual_verdict, COUNT(*) c
                FROM {SHIPPED_MATCH_TABLE}
                WHERE snapshot_date=?
                GROUP BY dual_verdict
                """,
                (snapshot_date,),
            )
        }
        by_level = {
            str(r["dn_match_level"]): int(r["c"])
            for r in conn.execute(
                f"""
                SELECT dn_match_level, COUNT(*) c
                FROM {SHIPPED_MATCH_TABLE}
                WHERE snapshot_date=?
                GROUP BY dn_match_level
                """,
                (snapshot_date,),
            )
        }
    return {
        "meta": dict(meta) if meta else None,
        "by_verdict": by_verdict,
        "by_level": by_level,
    }
