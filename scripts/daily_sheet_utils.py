"""日更页签解析（不绑死年份）。供校验/对比脚本复用。"""
from __future__ import annotations

import re
from datetime import datetime
from typing import Iterable, Optional


def resolve_daily_sheet_name(sheetnames: Iterable[str], kind: str) -> Optional[str]:
    names = [str(n or "") for n in (sheetnames or [])]
    year = datetime.now().year
    exact = {
        "产量": f"{year}年产量（日更）",
        "发货": f"{year}年发货情况（日更）",
        "拼混": f"{year}年拼混单（日更）",
    }.get(kind)
    if exact and exact in names:
        return exact
    re_any = {
        "产量": re.compile(r"^\d{4}年产量（日更）$"),
        "发货": re.compile(r"^\d{4}年发货情况（日更）$"),
        "拼混": re.compile(r"^\d{4}年拼混单（日更）$"),
    }.get(kind)
    if re_any:
        for n in names:
            if re_any.match(n):
                return n
    fuzzy = {
        "产量": lambda n: "产量" in n and "日更" in n,
        "发货": lambda n: "发货" in n and "日更" in n,
        "拼混": lambda n: "拼混" in n and "日更" in n,
    }.get(kind)
    if not fuzzy:
        return None
    for n in names:
        if fuzzy(n):
            return n
    return None
