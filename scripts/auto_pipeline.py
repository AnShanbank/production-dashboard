#!/usr/bin/env python3
"""供应链看板全自动流水线 — 存Excel→build→导出→推送"""
import subprocess, os, shutil, glob, time

DATA_SRC = r"D:\曹金裕\供应链生产预警系统\1.数据源"
PROJECT  = r"D:\曹金裕\供应链生产预警系统"
EXPORT   = r"D:\曹金裕\供应链生产预警系统\导出"
PYTHON   = r"C:\Users\ponny\AppData\Local\Programs\Python\Python313\python.exe"

# Step 1: 复制新文件到数据源
cache = r"C:\Users\ponny\AppData\Local\hermes\cache\documents"
for f in glob.glob(os.path.join(cache, "doc_*")):
    name = os.path.basename(f)
    # 识别文件类型并归类
    if "生产中心运营看板-制造二部" in name:
        shutil.copy2(f, os.path.join(DATA_SRC, "制造二部", "生产中心运营看板-制造二部0617.xlsx"))
    elif "生产中心运营看板" in name and "制造二部" not in name:
        shutil.copy2(f, os.path.join(DATA_SRC, "制造一部", "生产中心运营看板260617.xlsx"))
    elif "库存报表" in name:
        shutil.copy2(f, os.path.join(DATA_SRC, "制造一部", "26年库存报表0618.xlsx"))
    elif "供应链各环节" in name:
        shutil.copy2(f, os.path.join(DATA_SRC, "物流", "事业部供应链各环节效率数据月看板-2026年6月17日.xlsx"))

# Step 2: build data.js
subprocess.run(["node", "build-data.js"], cwd=PROJECT, check=True)

# Step 3: 启动 server
import socket
sock = socket.socket()
in_use = sock.connect_ex(('localhost', 5500)) == 0
sock.close()

server_proc = None
if not in_use:
    server_proc = subprocess.Popen(["node", "server.js"], cwd=PROJECT)
    time.sleep(2)

# Step 4: Playwright 导出
playwright_script = f"""
import os
from playwright.sync_api import sync_playwright
d = r'{EXPORT}'
os.makedirs(d, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', headless=True)
    ctx = browser.new_context(accept_downloads=True)
    page = ctx.new_page()
    page.goto('http://localhost:5500', wait_until='networkidle', timeout=15000)
    page.fill('#loginPwd', 'gyl2026')
    page.click('.login-btn')
    page.wait_for_timeout(2000)
    page.wait_for_selector('.kpi-card', timeout=10000)
    with page.expect_download(timeout=10000) as dl:
        page.evaluate('exportData()')
    download = dl.value
    sp = os.path.join(d, download.suggested_filename)
    download.save_as(sp)
    browser.close()
    print(f'EXPORTED:{{sp}}')

# Clean exit
import sys
sys.stdout.flush()
"""

result = subprocess.run([PYTHON, "-c", playwright_script], capture_output=True, text=True, timeout=30)
print(result.stdout)

# Step 5: 停止 server
if server_proc:
    server_proc.terminate()

# 输出文件路径供 cron 使用
for f in sorted(glob.glob(os.path.join(EXPORT, "供应链管理系统_*.html")), key=os.path.getmtime, reverse=True):
    print(f"FILE:{f}")
    break
