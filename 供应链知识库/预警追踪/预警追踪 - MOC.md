---
tags:
  - MOC
  - 预警追踪
cssclass: moc
---

# 预警追踪 — 索引

> ⚠️ 供应链风险预警的集中跟踪系统
> 每项预警 = 一张独立卡片，从识别到关闭全生命周期管理

## 活跃预警

```dataview
TABLE severity AS "等级", source_dept AS "来源部门", status, source_meeting AS "来源会议"
FROM "预警追踪"
WHERE status != "已关闭" AND date != null
SORT severity DESC, date DESC
```

## 按等级统计

```dataview
TABLE count(file.name) AS "数量"
FROM "预警追踪"
WHERE status != "已关闭"
GROUP BY severity
```

## 按部门统计

```dataview
TABLE count(file.name) AS "数量"
FROM "预警追踪"
WHERE status != "已关闭"
GROUP BY source_dept
```

## 已关闭预警

```dataview
TABLE severity AS "等级", source_dept AS "来源部门", date
FROM "预警追踪"
WHERE status = "已关闭"
SORT date DESC
LIMIT 20
```

## 使用说明

1. **创建预警**：在周会纪要的预警汇总表中，为需要长期跟踪的预警 `[[预警追踪/YYYY-MM-DD 描述|创建独立追踪页]]`
2. **更新进展**：每次周会回顾活跃预警，更新处理进展表
3. **关闭预警**：确认根因已找到、措施已落地、效果已验证后，状态改为"已关闭"

## 关联

- 📋 [[_模板/模板索引|模板索引]] · [[_模板/预警追踪模板|预警追踪模板]]
- 📅 [[供应链周会/供应链周会 - MOC|供应链周会索引]]
- 🏢 [[部门/销售部|各部门主页]]

---
*创建于 2026-06-22*
