# 供应链数据可视化看板 — AGENTS.md

## 项目概览
HTML 壳 + 模块化 JS/CSS。CDN 依赖：Chart.js v4.4.0, XLSX v0.18.5, GSAP v3.12.5。
数据流：Excel 源文件 → `build-data.js` (Node) → `data.js` (window.INITIAL_DATA) → `production-assistant.html` + `js/*` (store + localStorage)

## 常用命令

```bash
# 重建 data.js（Excel → 浏览器初始数据）
node build-data.js

# 启动开发服务器（端口 5500）
node server.js

# 验证 data.js 数据（不能用 require，必须 eval + fakeWindow）
node -e "var fs=require('fs');var w={};eval(fs.readFileSync('data.js','utf8').replace('window.INITIAL_DATA','w.INITIAL_DATA'));var d=w.INITIAL_DATA;/* 检查 d */"
```

## 文件结构

```
1.数据源/          Excel 源文件
build-data.js      Excel 解析 + data.js 生成
data.js            自动生成，window.INITIAL_DATA
server.js          http 静态服务器 :5500
production-assistant.html  页面壳（HTML + 引入模块）
css/app.css        样式
js/                按功能拆分的业务脚本（经典 script，共享全局）
  auth / theme / store / utils / charts / drawer
  view-*           各页面渲染
  ship-sample / ship-db-*  船样模块
  import-parse / folder-import / export / app
```

加载顺序见 HTML 底部 `<script src="js/...">` 与 `js/module-manifest.json`。
导出离线 HTML 时会自动把 css/js 内联进单文件。

## 更新数据源流程

1. 确认 `1.数据源/` 目录下有新文件
2. 修改 `build-data.js` 第 644-648 行的文件路径，指向最新版本
3. 运行 `node build-data.js`
4. 检查控制台输出的 Summary（工段数、产品数、指标数）
5. 刷新浏览器即可（cache buster 自动更新）

## 关键数据结构

### store 顶层
- `dept1`, `dept2`: 各部门生产数据
- `sc`: 供应链效率指标 `{current, allMonths}`
- `inv`: 库存报表
- `plan6`: 物流部月计划
- `_savedAt`, `_version`: 持久化标记

### 月度数据 (monthly)
```
{month, dye, actual, mix, powder, logistics, sales}
```
- `dye` = SAP入库（Excel col[1] 原值，不要覆盖）
- `actual` = 实际入库（daily actualIn 按月加和，build-data.js 自动计算）
- **不要** 把 dye 覆盖成 actualIn —— 它们是两个不同列

### 日数据 (daily)
```
{date(serial), sapIn, actualIn, planIn, ship, cumActual, cumPlan, diff}
```
- col[2]=SAP入库, col[3]=实际入库, col[4]=计划入库

### 库存报表 (inv)
- `summary`: 顶部汇总（七彩产成品, 半成品, 粉料在产, 上海库, 广州库, 天津库）
- `dyeProducts`, `interProducts`: 染颜料/中间体产品列表
- `dyeSubtotal`, `interSubtotal`, `grandTotal`: 三组合计行
- 产品分类: PP/APP/PS 开头 → 染颜料, PZ/APZ/PAX → 中间体
- 库存 stock = col[22]（Excel 公式加和 = 七彩成品+粉料在产+半成品总库存+上海+广州+天津+寄售）

### 工段数据 (workshops)
```
{id, planned, actual, deviation, category, zone, reason, deviationRate}
```
- `category` 来自 col[2], `zone` 来自 col[3]（注意不要混淆）

## 合并视图 (合计)
`getActiveData()` 当 `activeDept==='all'` 时合并 dept1 + dept2：
- monthly: 逐月 dye/actual/mix/powder/logistics/sales 相加
- daily: 数组拼接
- workshops: 数组拼接

## 关键陷阱

1. **`</script>` 在 HTML 内联 JS 中**：必须拆成 `</scr'+'ipt>`，否则 HTML 解析器提前关闭 script 标签导致黑屏
2. **data.js 不能 require**：它用 `window.INITIAL_DATA`，Node 下需要 fakeWindow 包装
3. **月产量字段混用**：`dye` = SAP入库，`actual` = 实际入库，两列不同值，不要用一个覆盖另一个
4. **库存在产分类**：所有 PP/APP/PS/PZ/APZ/PAX 开头的产品都要解析，不能只解析 PPY
5. **合计行来自 Excel**：`summary['上海库']`, `dyeSubtotal.stock` 等直接从 Excel 行读取，不是产品加总
6. **category vs zone**：生产进度表中 col[2]=category(系列), col[3]=zone(部门)，web 端导入和 build-data.js 都要保持一致
7. **Cache buster**：`build-data.js` 自动更新 `production-assistant.html` 中的版本参数

## 页面视图
- `renderDashboard()` — 本月总览 KPI 卡片 + 趋势图
- `renderProduction()` — 生产监控（工段卡片 + 偏差分析）
- `renderInventory()` — 库存预警（染颜料/中间体分组 + 合计行）
- `renderPlan6()` — 生产计划（物流计划 + 制造部分解）
- `renderEff()` — 人效分析
- Nav: dashboard, production, inventory, plan6, efficiency
