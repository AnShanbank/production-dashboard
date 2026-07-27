# -*- coding: utf-8 -*-
"""从船样「客户拿货品质」推导：同产品不同客户的色相/强度偏好差异清单（给销售校准）。"""
from __future__ import annotations

import math
import sqlite3
import sys
from collections import defaultdict
from pathlib import Path
from statistics import mean, median, pstdev

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "订单匹配跟进助手" / "src"))

DB = ROOT / "订单匹配跟进助手" / "data" / "ship_tracking.db"
OUT = ROOT / ".dbg" / "customer_quality_pref_checklist.md"
OUT_CSV = ROOT / ".dbg" / "customer_quality_pref_checklist.csv"

# 最少交货批次数 / 客户数才纳入「可校准」清单
MIN_LOTS_PER_CUST = 2
MIN_CUSTOMERS = 2
MIN_LOTS_PRODUCT = 4

# 色相平面距离阈值（同产品客户均值之间）
SEP_DA_DB = 0.35  # 客户间均值距离 > 此值视为「偏好分化」
SEP_STRENGTH = 2.0  # 强度均值差（百分点）
SEP_DE = 0.25  # 平均 ΔE 差


def _f(v):
    if v is None:
        return None
    try:
        return float(v)
    except Exception:
        return None


def _dir_label(da, db):
    """把 (Δa,Δb) 均值翻译成业务可读方向。"""
    if da is None and db is None:
        return "色相数据不足"
    da = da or 0.0
    db = db or 0.0
    parts = []
    if abs(da) >= 0.15:
        parts.append("偏红" if da > 0 else "偏绿")
    if abs(db) >= 0.15:
        parts.append("偏黄" if db > 0 else "偏蓝")
    if not parts:
        if math.hypot(da, db) < 0.2:
            return "近标样中心"
        return "轻微偏移"
    return "+".join(parts)


def _band(de):
    if de is None:
        return "-"
    v = abs(de)
    if v <= 0.5:
        return "优"
    if v <= 1.0:
        return "良"
    if v <= 1.5:
        return "可"
    if v <= 2.0:
        return "关注"
    return "偏超"


def main():
    if not DB.exists():
        raise SystemExit(f"DB not found: {DB}")

    conn = sqlite3.connect(str(DB))
    conn.row_factory = sqlite3.Row

    sql = """
    SELECT
      d.customer_name,
      d.sold_to_party,
      d.old_material_no AS product,
      d.material_desc,
      d.lot_no,
      d.delivery_qty,
      d.actual_gi_date,
      d.sales_document_no,
      q.strength_dilution,
      q.da_dilution, q.db_dilution, q.de_dilution, q.dl_dilution,
      q.da_isodepth, q.db_isodepth, q.de_isodepth,
      q.da_mass, q.db_mass, q.de_mass,
      q.product_grade, q.moisture
    FROM delivery_note_raw d
    INNER JOIN batch_quality q ON q.lot_no = d.lot_no
    WHERE TRIM(COALESCE(d.lot_no,'')) != ''
      AND TRIM(COALESCE(d.sales_document_no,'')) != ''
      AND TRIM(COALESCE(d.old_material_no,'')) != ''
    """
    rows = [dict(r) for r in conn.execute(sql)]
    conn.close()
    print(f"joined rows: {len(rows)}")

    # 按 (product, customer) 聚合；优先冲淡色相
    groups = defaultdict(list)
    for r in rows:
        cust = (r.get("customer_name") or r.get("sold_to_party") or "").strip()
        prod = (r.get("product") or "").strip()
        if not cust or not prod:
            continue
        da = _f(r.get("da_dilution"))
        db = _f(r.get("db_dilution"))
        de = _f(r.get("de_dilution"))
        if da is None and db is None:
            da = _f(r.get("da_isodepth"))
            db = _f(r.get("db_isodepth"))
            de = _f(r.get("de_isodepth")) if de is None else de
        if da is None and db is None:
            da = _f(r.get("da_mass"))
            db = _f(r.get("db_mass"))
            de = _f(r.get("de_mass")) if de is None else de
        groups[(prod, cust)].append(
            {
                "lot": r.get("lot_no"),
                "qty": _f(r.get("delivery_qty")) or 0,
                "date": r.get("actual_gi_date") or "",
                "so": r.get("sales_document_no"),
                "desc": r.get("material_desc") or "",
                "da": da,
                "db": db,
                "de": de,
                "dl": _f(r.get("dl_dilution")),
                "strength": _f(r.get("strength_dilution")),
                "grade": r.get("product_grade") or "",
                "moisture": _f(r.get("moisture")),
            }
        )

    # 客户级统计
    cust_stats = {}
    for (prod, cust), items in groups.items():
        lots = sorted({i["lot"] for i in items if i["lot"]})
        das = [i["da"] for i in items if i["da"] is not None]
        dbs = [i["db"] for i in items if i["db"] is not None]
        des = [i["de"] for i in items if i["de"] is not None]
        sts = [i["strength"] for i in items if i["strength"] is not None]
        qty = sum(i["qty"] for i in items)
        dates = [i["date"] for i in items if i["date"]]
        desc = next((i["desc"] for i in items if i["desc"]), "")
        cust_stats[(prod, cust)] = {
            "product": prod,
            "customer": cust,
            "desc": desc,
            "n_rows": len(items),
            "n_lots": len(lots),
            "qty": qty,
            "date_min": min(dates) if dates else "",
            "date_max": max(dates) if dates else "",
            "avg_da": mean(das) if das else None,
            "avg_db": mean(dbs) if dbs else None,
            "avg_de": mean(des) if des else None,
            "med_de": median(des) if des else None,
            "avg_strength": mean(sts) if sts else None,
            "std_da": pstdev(das) if len(das) >= 2 else 0.0,
            "std_db": pstdev(dbs) if len(dbs) >= 2 else 0.0,
            "lots": lots[:8],
        }

    # 按产品汇总：找出多客户分化
    by_prod = defaultdict(list)
    for key, st in cust_stats.items():
        if st["n_lots"] >= MIN_LOTS_PER_CUST and (
            st["avg_da"] is not None or st["avg_db"] is not None or st["avg_strength"] is not None
        ):
            by_prod[st["product"]].append(st)

    differentiated = []
    special_single = []  # 单客户但色相明显偏离中心 / 高强度偏好
    for prod, clist in by_prod.items():
        if len(clist) < MIN_CUSTOMERS:
            # 单客户极端偏好也记一笔「潜在特殊需求」
            for st in clist:
                da = st["avg_da"] or 0
                db = st["avg_db"] or 0
                r = math.hypot(da, db)
                if r >= 0.6 or (st["avg_de"] or 0) >= 1.2:
                    special_single.append(st)
            continue

        total_lots = sum(c["n_lots"] for c in clist)
        if total_lots < MIN_LOTS_PRODUCT:
            continue

        # 客户两两距离
        max_sep = 0.0
        pair = None
        for i in range(len(clist)):
            for j in range(i + 1, len(clist)):
                a, b = clist[i], clist[j]
                if a["avg_da"] is None or b["avg_da"] is None:
                    continue
                sep = math.hypot(
                    (a["avg_da"] or 0) - (b["avg_da"] or 0),
                    (a["avg_db"] or 0) - (b["avg_db"] or 0),
                )
                if sep > max_sep:
                    max_sep = sep
                    pair = (a, b)

        strength_spread = 0.0
        sts = [c["avg_strength"] for c in clist if c["avg_strength"] is not None]
        if len(sts) >= 2:
            strength_spread = max(sts) - min(sts)

        de_spread = 0.0
        des = [c["avg_de"] for c in clist if c["avg_de"] is not None]
        if len(des) >= 2:
            de_spread = max(des) - min(des)

        if max_sep < SEP_DA_DB and strength_spread < SEP_STRENGTH and de_spread < SEP_DE:
            continue

        # 产品中心（全客户均值）
        all_da = [c["avg_da"] for c in clist if c["avg_da"] is not None]
        all_db = [c["avg_db"] for c in clist if c["avg_db"] is not None]
        center_da = mean(all_da) if all_da else 0
        center_db = mean(all_db) if all_db else 0

        # 标注每个客户相对中心的方向
        cust_notes = []
        for c in sorted(clist, key=lambda x: -(x["qty"] or 0)):
            da = c["avg_da"]
            db = c["avg_db"]
            offset = None
            if da is not None and db is not None:
                offset = math.hypot(da - center_da, db - center_db)
            note = {
                **c,
                "offset_from_center": offset,
                "dir": _dir_label(da, db),
                "de_band": _band(c["avg_de"]),
            }
            cust_notes.append(note)

        # 推断「潜在特殊需求」文案
        reasons = []
        if max_sep >= SEP_DA_DB:
            reasons.append(f"客户间色相均值距离 {max_sep:.2f}（阈值 {SEP_DA_DB}）")
        if strength_spread >= SEP_STRENGTH:
            reasons.append(f"强度均值跨度 {strength_spread:.1f}pt")
        if de_spread >= SEP_DE:
            reasons.append(f"平均ΔE跨度 {de_spread:.2f}")

        # 特殊需求候选：离中心最远的客户
        outliers = [
            c
            for c in cust_notes
            if c["offset_from_center"] is not None and c["offset_from_center"] >= SEP_DA_DB
        ]
        outliers.sort(key=lambda x: -(x["offset_from_center"] or 0))

        differentiated.append(
            {
                "product": prod,
                "desc": clist[0]["desc"],
                "n_customers": len(clist),
                "n_lots": total_lots,
                "max_sep": max_sep,
                "strength_spread": strength_spread,
                "de_spread": de_spread,
                "reasons": reasons,
                "customers": cust_notes,
                "outliers": outliers,
                "pair": pair,
                "center": (center_da, center_db),
            }
        )

    differentiated.sort(key=lambda x: (-x["max_sep"], -x["n_lots"]))

    # 写 Markdown
    lines = []
    lines.append("# 客户潜在需求 / 特殊需求校准清单（船样品质推导）")
    lines.append("")
    lines.append("> 口径：交货单 × FAHUO 批次品质（默认冲淡 Δa*/Δb*/ΔE*、强度）。")
    lines.append("> 方法：同产品按客户聚合拿货批次均值；客户间色相距离或强度/ΔE 跨度超阈值 → 列入「需销售确认」。")
    lines.append("> **这是历史拿货偏好推断，不是客户书面规格；请销售逐条确认「是否真实要求」还是「碰巧批次」。**")
    lines.append("")
    lines.append("## 判定阈值（可调）")
    lines.append("")
    lines.append(f"- 单客户最少批次数：{MIN_LOTS_PER_CUST}")
    lines.append(f"- 产品至少客户数：{MIN_CUSTOMERS}")
    lines.append(f"- 客户间色相均值距离 ≥ {SEP_DA_DB} → 色相偏好分化")
    lines.append(f"- 强度均值跨度 ≥ {SEP_STRENGTH} pt → 强度偏好分化")
    lines.append(f"- 平均 ΔE 跨度 ≥ {SEP_DE} → 公差松紧分化")
    lines.append("")
    lines.append(f"## 一、同产品多客户品质分化（共 {len(differentiated)} 个产品）")
    lines.append("")

    if not differentiated:
        lines.append("_当前数据未检出明显分化（可能批次少或品质未齐）。_")
    else:
        for idx, item in enumerate(differentiated[:40], 1):
            lines.append(f"### {idx}. {item['product']}  {item['desc'] or ''}".rstrip())
            lines.append("")
            lines.append(
                f"- 客户数 {item['n_customers']} · 交货批次数 {item['n_lots']} · "
                f"最大色相距离 **{item['max_sep']:.2f}** · "
                f"强度跨度 {item['strength_spread']:.1f} · ΔE跨度 {item['de_spread']:.2f}"
            )
            lines.append(f"- 检出原因：{'；'.join(item['reasons'])}")
            cda, cdb = item["center"]
            lines.append(f"- 产品拿货中心（全客户均值）：Δa*={cda:.2f}, Δb*={cdb:.2f}")
            lines.append("")
            lines.append("| 客户 | 批次数 | 量kg | 均Δa* | 均Δb* | 均ΔE* | 档 | 均强度 | 色相方向 | 离中心 | 销售确认 |")
            lines.append("|---|---:|---:|---:|---:|---:|---|---:|---|---:|---|")
            for c in item["customers"]:
                off = f"{c['offset_from_center']:.2f}" if c["offset_from_center"] is not None else "-"
                flag = "⚠️特殊?" if c in item["outliers"][:3] and (c["offset_from_center"] or 0) >= SEP_DA_DB else ""
                lines.append(
                    "| {cust} | {nl} | {qty:.0f} | {da} | {db} | {de} | {band} | {st} | {dir} | {off} {flag} | ☐ |".format(
                        cust=c["customer"][:28],
                        nl=c["n_lots"],
                        qty=c["qty"] or 0,
                        da=f"{c['avg_da']:.2f}" if c["avg_da"] is not None else "-",
                        db=f"{c['avg_db']:.2f}" if c["avg_db"] is not None else "-",
                        de=f"{c['avg_de']:.2f}" if c["avg_de"] is not None else "-",
                        band=c["de_band"],
                        st=f"{c['avg_strength']:.1f}" if c["avg_strength"] is not None else "-",
                        dir=c["dir"],
                        off=off,
                        flag=flag,
                    )
                )
            lines.append("")
            # 建议话术
            if item["outliers"]:
                o = item["outliers"][0]
                lines.append(
                    f"**建议与销售确认：**「{o['customer']}」拿该产品是否明确要求"
                    f"「{o['dir']}」（相对中心偏移 {o['offset_from_center']:.2f}）？"
                    f"还是历史批次碰巧集中？若确认是硬性偏好，请登记为特殊需求并同步计划/质检。"
                )
                lines.append("")
            lines.append(
                f"<sub>样本期 {min(c['date_min'] for c in item['customers'] if c['date_min']) or '-'} "
                f"~ {max(c['date_max'] for c in item['customers'] if c['date_max']) or '-'}</sub>"
            )
            lines.append("")

    lines.append("## 二、潜在特殊需求摘要（优先校准）")
    lines.append("")
    lines.append("| 优先级 | 产品 | 客户 | 推断偏好 | 证据 | 销售结论 |")
    lines.append("|---|---|---|---|---|---|")
    prio_rows = []
    for item in differentiated:
        for o in item["outliers"][:2]:
            evidence = (
                f"{o['n_lots']}批, Δa={o['avg_da']:.2f}, Δb={o['avg_db']:.2f}, "
                f"ΔE={o['avg_de']:.2f}" if o["avg_de"] is not None else
                f"{o['n_lots']}批, Δa={o['avg_da']:.2f}, Δb={o['avg_db']:.2f}"
            )
            if o["avg_strength"] is not None:
                evidence += f", 强度{o['avg_strength']:.1f}"
            prio = "高" if (o["offset_from_center"] or 0) >= 0.7 and o["n_lots"] >= 3 else "中"
            prio_rows.append(
                {
                    "prio": prio,
                    "product": item["product"],
                    "customer": o["customer"],
                    "pref": o["dir"],
                    "evidence": evidence,
                    "sep": o["offset_from_center"] or 0,
                }
            )
    prio_rows.sort(key=lambda x: (0 if x["prio"] == "高" else 1, -x["sep"]))
    for r in prio_rows[:50]:
        lines.append(
            f"| {r['prio']} | {r['product']} | {r['customer'][:24]} | {r['pref']} | {r['evidence']} | ☐真实要求 / ☐碰巧 / ☐需再观察 |"
        )
    if not prio_rows:
        lines.append("| - | - | - | - | - | - |")
    lines.append("")

    if special_single:
        lines.append("## 三、单客户但色相偏离较大（次优先）")
        lines.append("")
        lines.append("| 产品 | 客户 | 批次数 | 均Δa* | 均Δb* | 均ΔE* | 方向 | 确认 |")
        lines.append("|---|---|---:|---:|---:|---:|---|---|")
        for st in sorted(special_single, key=lambda x: -math.hypot(x["avg_da"] or 0, x["avg_db"] or 0))[:20]:
            lines.append(
                "| {p} | {c} | {n} | {da:.2f} | {db:.2f} | {de} | {d} | ☐ |".format(
                    p=st["product"],
                    c=st["customer"][:24],
                    n=st["n_lots"],
                    da=st["avg_da"] or 0,
                    db=st["avg_db"] or 0,
                    de=f"{st['avg_de']:.2f}" if st["avg_de"] is not None else "-",
                    d=_dir_label(st["avg_da"], st["avg_db"]),
                )
            )
        lines.append("")

    lines.append("## 四、使用说明（给销售会）")
    lines.append("")
    lines.append("1. 先看「第二节摘要」高优先级：同产品下该客户色相均值明显偏离其他客户。")
    lines.append("2. 每条让销售勾：真实要求 / 碰巧批次 / 需再观察。")
    lines.append("3. 勾「真实要求」的，补进客户特殊需求台账（色相方向、是否卡强度、可接受 ΔE 上限）。")
    lines.append("4. 勾「碰巧」的，后续发货不必刻意按该色相挑批，避免把偶然当规格。")
    lines.append("5. 本清单可复跑：同步最新 FAHUO + 交货单后执行本脚本。")
    lines.append("")

    OUT.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {OUT}")

    # CSV 扁平
    import csv

    with OUT_CSV.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(
            [
                "优先级",
                "产品",
                "品名",
                "客户",
                "批次数",
                "交货量kg",
                "均Δa*",
                "均Δb*",
                "均ΔE*",
                "ΔE档",
                "均强度",
                "色相方向",
                "离产品中心",
                "产品最大客户间距",
                "推断类型",
                "销售结论",
            ]
        )
        for item in differentiated:
            for c in item["customers"]:
                is_out = c in item["outliers"] and (c["offset_from_center"] or 0) >= SEP_DA_DB
                prio = ""
                if is_out:
                    prio = "高" if (c["offset_from_center"] or 0) >= 0.7 and c["n_lots"] >= 3 else "中"
                w.writerow(
                    [
                        prio,
                        item["product"],
                        item["desc"],
                        c["customer"],
                        c["n_lots"],
                        round(c["qty"] or 0, 1),
                        round(c["avg_da"], 3) if c["avg_da"] is not None else "",
                        round(c["avg_db"], 3) if c["avg_db"] is not None else "",
                        round(c["avg_de"], 3) if c["avg_de"] is not None else "",
                        c["de_band"],
                        round(c["avg_strength"], 2) if c["avg_strength"] is not None else "",
                        c["dir"],
                        round(c["offset_from_center"], 3) if c["offset_from_center"] is not None else "",
                        round(item["max_sep"], 3),
                        "特殊需求候选" if is_out else "同品对照",
                        "",
                    ]
                )
    print(f"wrote {OUT_CSV}")
    print(f"differentiated products: {len(differentiated)}")
    print(f"priority rows: {len(prio_rows)}")
    if differentiated[:5]:
        for item in differentiated[:5]:
            print(
                f"  TOP {item['product']} cust={item['n_customers']} sep={item['max_sep']:.2f} "
                f"out={[o['customer'][:16] for o in item['outliers'][:2]]}"
            )


if __name__ == "__main__":
    main()
