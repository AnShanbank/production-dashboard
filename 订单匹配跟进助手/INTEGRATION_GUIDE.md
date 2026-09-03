# 订单匹配跟进助手 与 供应链预警系统 集成指南

## 📋 目录

- [概述](#概述)
- [系统架构](#系统架构)
- [集成步骤](#集成步骤)
- [API 接口](#api-接口)
- [使用示例](#使用示例)

---

## 概述

本指南说明如何将订单匹配跟进助手集成到现有的供应链预警系统中，实现船样数据的持久化存储、对比分析和动态追踪。

### 核心优势

1. **数据共享**：共用 `1.数据源/船样/` 目录，避免数据重复
2. **技术兼容**：预警系统的 Node.js 轻量架构与我们的方案完美契合
3. **渐进式集成**：Phase 1 先做轻量集成，Phase 2 再深度整合
4. **隐私隔离**：客户敏感数据与主业务数据分离存储

---

## 系统架构

### 集成后的目录结构

```
供应链生产预警系统/
├── 1.数据源/
│   └── 船样/                          # 共用数据源目录
│       ├── 船样.xlsx
│       └── 船样2.xlsx
├── ship_assistant/                    # 订单匹配助手模块（新增）
│   ├── data/
│   │   ├── ship_tracking.db          # 主业务数据库
│   │   └── customer_secure.db        # 客户敏感数据库（隔离）
│   ├── docs/
│   ├── scripts/
│   ├── src/
│   └── requirements.txt
├── server.js                          # 扩展了船样分析 API
└── ...
```

### 技术栈

- **后端**：Node.js (扩展现有 server.js)
- **数据处理**：Python + openpyxl + SQLite
- **前端**：集成到现有 HTML 看板

---

## 集成步骤

### Phase 1：轻量集成（推荐先做）

#### 步骤 1：复制代码文件

在供应链预警系统目录下执行：

```bash
# 创建目录结构
mkdir -p ship_assistant/{data,docs,scripts,src/ship_assistant}

# 复制文件
cp 订单匹配跟进助手/requirements.txt ship_assistant/
cp 订单匹配跟进助手/README.md ship_assistant/
cp -r 订单匹配跟进助手/src/ship_assistant/* ship_assistant/src/ship_assistant/
cp -r 订单匹配跟进助手/scripts/* ship_assistant/scripts/
cp -r 订单匹配跟进助手/docs/* ship_assistant/docs/
```

#### 步骤 2：安装 Python 依赖

```bash
cd ship_assistant
pip install -r requirements.txt
```

#### 步骤 3：初始化数据库

```bash
cd ship_assistant
python scripts/init_secure_databases.py
```

#### 步骤 4：导入船样数据

```bash
# 使用预警系统中的船样数据
python scripts/import_ship_sample.py \
    --file ../1.数据源/船样/船样.xlsx \
    --snapshot-date 2026-06-25

python scripts/import_ship_sample.py \
    --file ../1.数据源/船样/船样2.xlsx \
    --snapshot-date 2026-06-26
```

#### 步骤 5：扩展 server.js

用提供的 `server_with_ship.js` 替换或扩展原有的 `server.js`

---

## API 接口

### 新增的 API 端点

#### 1. 导入船样数据

```
POST /api/ship/import
```

**请求体：**
```json
{
  "file": "1.数据源/船样/船样.xlsx",
  "snapshot_date": "2026-06-25"
}
```

**响应：**
```json
{
  "ok": true,
  "snapshot_id": 1,
  "imported_count": 150
}
```

#### 2. 分析订单变化

```
POST /api/ship/analyze
```

**请求体：**
```json
{
  "from_date": "2026-06-25",
  "to_date": "2026-06-26"
}
```

**响应：**
```json
{
  "ok": true,
  "changes": {
    "new_orders": 5,
    "completed_secondary_matching": 3,
    "inventory_location_updates": 8
  }
}
```

#### 3. 获取订单状态

```
GET /api/ship/orders?snapshot_date=2026-06-26
```

---

## 使用示例

### 启动集成后的服务

```bash
# 在供应链预警系统目录下
node server.js
```

访问：http://localhost:5500

### 导入新的船样报表

```bash
cd ship_assistant
python scripts/import_ship_sample.py \
    --file ../1.数据源/船样/船样_20260706.xlsx \
    --snapshot-date 2026-07-06
```

### 生成对比报告

```bash
python scripts/analyze_order_changes.py \
    --from-date 2026-06-25 \
    --to-date 2026-07-06 \
    --output ../export/order_change_20260706.csv
```

---

## Phase 2：深度集成（后续）

### 计划中的功能

1. **看板集成**：在现有 HTML 看板中添加"订单匹配追踪"模块
2. **预警联动**：将订单匹配异常接入统一预警中心
3. **订单全链路**：与 SAP 销售订单、生产订单关联
4. **统一待办**：订单匹配任务进入统一待办中心

---

## 注意事项

1. **数据隔离**：`customer_secure.db` 包含客户真实名称，需要单独管理权限
2. **日期格式**：使用 `YYYY-MM-DD` 格式作为快照日期
3. **备份**：定期备份 `ship_assistant/data/` 目录下的数据库文件

---

## 技术支持

如有问题，请参考：
- [订单匹配助手 README](./README.md)
- [安全设计文档](./docs/security_design.md)
- [SCM 升级方案](../docs/SCM升级方案.md)
