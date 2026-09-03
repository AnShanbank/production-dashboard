#!/bin/bash
# 订单匹配跟进助手 集成到 供应链预警系统 一键脚本

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCM_DIR="/Volumes/曹金裕/供应链生产预警系统"

echo "========================================="
echo "  订单匹配跟进助手 集成脚本"
echo "========================================="
echo ""

# 检查目录是否存在
if [ ! -d "$SCM_DIR" ]; then
    echo "错误: 供应链预警系统目录不存在: $SCM_DIR"
    exit 1
fi

echo "供应链预警系统目录: $SCM_DIR"
echo ""

# Step 1: 创建目录结构
echo "[1/6] 创建目录结构..."
cd "$SCM_DIR"
mkdir -p ship_assistant/{data,docs,scripts,src/ship_assistant,output}
echo "  ✓ 目录创建完成"
echo ""

# Step 2: 复制文件
echo "[2/6] 复制文件..."
cp "$SCRIPT_DIR/requirements.txt" ship_assistant/
cp "$SCRIPT_DIR/README.md" ship_assistant/
cp "$SCRIPT_DIR/src/ship_assistant/__init__.py" ship_assistant/src/ship_assistant/
cp "$SCRIPT_DIR/src/ship_assistant/core.py" ship_assistant/src/ship_assistant/
cp "$SCRIPT_DIR/scripts/"*.py ship_assistant/scripts/
cp "$SCRIPT_DIR/docs/"*.md ship_assistant/docs/
cp "$SCRIPT_DIR/server_with_ship.js" ship_assistant/
echo "  ✓ 文件复制完成"
echo ""

# Step 3: 备份原 server.js
echo "[3/6] 备份原 server.js..."
if [ -f "server.js" ]; then
    cp server.js server.js.backup.$(date +%Y%m%d_%H%M%S)
    echo "  ✓ 已备份为: server.js.backup.*"
else
    echo "  ⚠  未找到 server.js，跳过备份"
fi
echo ""

# Step 4: 安装 Python 依赖（可选）
echo "[4/6] 安装 Python 依赖..."
cd ship_assistant
if command -v pip &> /dev/null; then
    pip install -r requirements.txt || echo "  ⚠  依赖安装可能失败，请手动运行: pip install -r requirements.txt"
    echo "  ✓ 依赖安装完成"
else
    echo "  ⚠  未找到 pip，请手动安装 Python 依赖"
fi
echo ""

# Step 5: 初始化数据库
echo "[5/6] 初始化数据库..."
python scripts/init_secure_databases.py || echo "  ⚠  数据库初始化可能失败，请手动运行"
echo "  ✓ 数据库初始化完成"
echo ""

# Step 6: 导入示例数据
echo "[6/6] 导入示例船样数据..."
if [ -f "../1.数据源/船样/船样.xlsx" ]; then
    python scripts/import_ship_sample.py --file "../1.数据源/船样/船样.xlsx" --snapshot-date "2026-06-25" || echo "  ⚠  导入失败，请手动导入"
else
    echo "  ⚠  未找到船样.xlsx，跳过导入"
fi

if [ -f "../1.数据源/船样/船样2.xlsx" ]; then
    python scripts/import_ship_sample.py --file "../1.数据源/船样/船样2.xlsx" --snapshot-date "2026-06-26" || echo "  ⚠  导入失败，请手动导入"
else
    echo "  ⚠  未找到船样2.xlsx，跳过导入"
fi
echo "  ✓ 示例数据导入完成"
echo ""

echo "========================================="
echo "  集成完成！"
echo "========================================="
echo ""
echo "下一步操作："
echo "1. 查看 ship_assistant/server_with_ship.js"
echo "2. 根据需要替换或扩展原有的 server.js"
echo "3. 启动服务: cd $SCM_DIR && node server.js"
echo "4. 访问: http://localhost:5500"
echo ""
echo "详细文档请参考: $SCRIPT_DIR/INTEGRATION_GUIDE.md"
echo ""
