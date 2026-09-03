---
tags:
  - MOC
  - 供应链周会
cssclass: moc
---

# 供应链周会 — 会议索引

> 📅 每周三 14:00-15:00
> 🎯 信息拉通 · 风险预警 · 协同决策

## 会议记录

```dataview
TABLE week AS "周次", 主持, date
FROM "供应链周会"
WHERE date != null
SORT date DESC
```

## 按季度归档

```dataview
TABLE week AS "周次", 主持
FROM "供应链周会"
WHERE date != null
FLATTEN dateformat(date(date), "yyyy") + "-Q" + string(ceil(number(dateformat(date(date), "M")) / 3)) AS quarter
SORT date DESC
GROUP BY quarter
```

## 常用链接

- 📋 [[_模板/模板索引|模板索引]] · [[_模板/供应链周会纪要模板|周会纪要模板]]
- ⚠️ [[预警追踪/预警追踪 - MOC|预警追踪索引]]
- 🏢 [[部门/销售部|销售部]] · [[部门/制造一部|制造一部]] · [[部门/制造二部|制造二部]] · [[部门/采购部|采购部]] · [[部门/物流部|物流部]]
- 📊 [[供应链数据看板]]

## 会议制度

1. **会前**：各部门更新数据，准备重点信息和预警
2. **会中**：按议程逐部门汇报，聚焦异常和协同事项
3. **会后**：记录人整理纪要，预警事项创建追踪卡片，待办分配至人

---
*创建于 2026-06-22*
