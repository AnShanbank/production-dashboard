"""临时导出脚本：启动 server → Playwright 登录导出 → 杀 server"""
import subprocess, os, time, sys

from playwright.sync_api import sync_playwright

proj = r'D:\曹金裕\供应链生产预警系统'
export_dir = os.path.join(proj, '导出')
os.makedirs(export_dir, exist_ok=True)

# 1. 启动 server
print('[1/4] 启动 node server.js ...')
server = subprocess.Popen(
    ['node', 'server.js'],
    cwd=proj,
    stdout=subprocess.PIPE,
    stderr=subprocess.PIPE
)
time.sleep(2)
print('   server PID:', server.pid)

# 2. Playwright 导出
print('[2/4] 启动 Playwright ...')
save_path = None
with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', headless=True)
    context = browser.new_context(accept_downloads=True)
    page = context.new_page()
    
    print('[3/4] 打开页面、登录、导出 ...')
    page.goto('http://localhost:5500', wait_until='networkidle', timeout=20000)
    page.fill('#loginPwd', 'gyl2026')
    page.click('.login-btn')
    page.wait_for_timeout(2500)
    page.wait_for_selector('.kpi-card', timeout=15000)
    page.wait_for_timeout(500)
    
    with page.expect_download(timeout=10000) as download_info:
        page.evaluate('exportData()')
    download = download_info.value
    save_path = os.path.join(export_dir, download.suggested_filename)
    download.save_as(save_path)
    
    browser.close()

# 3. 杀 server
print('[4/4] 清理 server ...')
server.terminate()
server.wait(timeout=5)
print(f'\n✅ 导出完成: {save_path}')
print(f'   文件大小: {round(os.path.getsize(save_path)/1024, 1)} KB')
