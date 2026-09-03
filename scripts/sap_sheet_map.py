# -*- coding: utf-8 -*-
"""SAP 导出 → 模板页签：按列头名映射（不依赖列位置）。"""
from __future__ import annotations


def norm_header(v) -> str:
    if v is None:
        return ""
    s = str(v).replace("\u3000", " ").strip()
    s = s.replace("(", "（").replace(")", "）")
    return s


def header_index_map(header_row) -> dict:
    out = {}
    for i, v in enumerate(header_row or []):
        key = norm_header(v)
        if key and key not in out:
            out[key] = i
    return out


def resolve_header_idx(hmap: dict, *aliases):
    for name in aliases:
        key = norm_header(name)
        if key in hmap:
            return hmap[key]
    return None


def map_rows_by_headers(sap_rows, target_headers, *, to_num=None):
    """把 SAP 二维表（首行表头）映射成 target_headers 列序。

    返回 (mapped_data_rows, missing_headers, used_headers)
    """
    if not sap_rows:
        return [], list(target_headers or []), []
    src_header = sap_rows[0] or []
    hmap = header_index_map(src_header)
    targets = [norm_header(h) for h in (target_headers or [])]
    missing = [h for h in targets if h and h not in hmap]
    used = [h for h in targets if h and h in hmap]

    def conv(v):
        if to_num is None:
            return v
        return to_num(v)

    out = []
    for src in sap_rows[1:]:
        if not src or all(v is None or str(v).strip() == "" for v in src):
            continue
        row = []
        for h in targets:
            if not h:
                row.append(None)
                continue
            idx = hmap.get(h)
            row.append(conv(src[idx]) if idx is not None and idx < len(src) else None)
        out.append(row)
    return out, missing, used


def append_extra_headers(target_headers, sap_header_row, prefer_extras=None):
    """模板列 + SAP 多出来的列（可选优先插入 prefer_extras）。"""
    base = [norm_header(h) for h in (target_headers or []) if norm_header(h)]
    sap_headers = [norm_header(h) for h in (sap_header_row or []) if norm_header(h)]
    extras = []
    prefer = [norm_header(h) for h in (prefer_extras or []) if norm_header(h)]
    for h in prefer:
        if h not in base and h in sap_headers and h not in extras:
            extras.append(h)
    for h in sap_headers:
        if h not in base and h not in extras:
            extras.append(h)
    return base + extras


# 库存深挖常用：全布局多出来时优先落到页签右侧
ZPPR_DEEP_EXTRA_HEADERS = [
    "七彩成品库存",
    "成品质检库存",
    "冻结库存",
    "船样数量",
    "七彩总船样",
    "七彩成品可用库存",
    "拼混计划占用成品数量",
    "半成品非限制库存",
    "半成品总库存",
    "总库存",
]
