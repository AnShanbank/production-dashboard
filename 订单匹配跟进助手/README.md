# 订单匹配跟进助手

这个原型先按 `本地安全版` 设计，目标是把每天的船样报表沉淀成可追踪的订单过程数据，重点解决以下问题：

- 保留每天船样快照，不再只看单日 Excel
- 从订单主线看一次匹配、二次匹配、落库、待发货的动态过程
- 默认只分析 `售达方编码`，不直接暴露客户真实名称
- 把客户真实名称单独隔离到保密库，后续按权限再接入

## 目录结构

```text
docs/                      设计与安全说明
data/                      SQLite 数据库文件
output/                    分析导出结果
scripts/                   可直接运行的命令脚本
src/ship_assistant/        核心导入与分析逻辑
船样.xlsx / 船样2.xlsx      示例原始快照
```

## 数据库设计

- `data/ship_tracking.db`
  - 主业务库，保存原始快照、订单日状态、订单变化事件
- `data/customer_secure.db`
  - 保密库，只保存 `售达方 -> 客户真实名称` 映射

这样做的目的是避免把真实客户名称直接混进分析主库。

## 核心表

- `ship_sample_raw`
  - 每天导入的原始明细快照
- `order_daily_status`
  - 以 `销售和分销凭证号 + 订单号 + 售达方 + 物料编号` 为订单主线聚合后的日状态
- `order_change_event`
  - 两个快照日期之间的订单变化结果
- `customer_secure_map`
  - 客户保密映射，仅放在独立保密库

## 环境准备

- 建议 Python 3.11+
- 依赖：

```bash
python3 -m pip install openpyxl
```

## 使用步骤

### 1. 初始化数据库

```bash
python3 scripts/init_secure_databases.py
```

### 2. 导入单日船样快照

```bash
python3 scripts/import_ship_sample.py \
  --file "/Volumes/曹金裕/订单匹配跟进助手/船样.xlsx" \
  --snapshot-date 2026-07-05

python3 scripts/import_ship_sample.py \
  --file "/Volumes/曹金裕/订单匹配跟进助手/船样2.xlsx" \
  --snapshot-date 2026-07-06
```

### 3. 生成订单动态变化报告

```bash
python3 scripts/analyze_order_changes.py \
  --from-date 2026-07-05 \
  --to-date 2026-07-06 \
  --output "/Volumes/曹金裕/订单匹配跟进助手/output/order_change_report.csv"
```

导出结果里会包含这些重点标记：

- `entered_second_match`
  - 是否从 `二次占用数量 = 0` 变成 `> 0`
- `resolved_second_gap`
  - 是否从 `一次匹配二次未匹配数量 > 0` 变成 `<= 0`
- `entered_inventory_location`
  - 是否新出现库存地点

这三个信号放在一起，基本就能识别你关心的“二次匹配完成事件”。

### 4. 后续再导入客户保密映射

先准备 CSV，例如：

```csv
sold_to_party,customer_name,customer_short_name,sensitivity_level,notes
1000000087,示例客户A,客户A,confidential,仅授权查看
1000000117,示例客户B,客户B,confidential,
```

导入命令：

```bash
python3 scripts/import_customer_secure_map.py \
  --file "/你的路径/customer_secure_map.csv"
```

## 当前识别规则

系统当前把以下过程作为订单进展的重要节点：

- `待匹配`
- `库存占用待匹配`
- `已匹配待落库`
- `一次匹配未完成`
- `已二次匹配`
- `成品待发货`
- `已通知发货`

## 安全原则

- 默认分析只看 `售达方编码`
- 客户真实名称不进入主业务库
- 保密映射单独存放到 `customer_secure.db`
- 如果后面做多人访问，再升级为带权限控制的 `PostgreSQL`

更多说明见 [`security_design.md`](file:///Volumes/曹金裕/订单匹配跟进助手/docs/security_design.md)
