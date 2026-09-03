"""供应链看板一键导出：启server → Playwright导出 → 杀server"""
import subprocess, os, time, sys

PROJECT_DIR = r"D:\曹金裕\供应链生产预警系统"
EXPORT_DIR = os.path.join(PROJECT_DIR, "导出")
PASSWORD = "gyl2026"
PORT = 5500

os.makedirs(EXPORT_DIR, exist_ok=True)

# Kill any lingering node on port 5500
subprocess.run(["taskkill", "/F", "/IM", "node.exe"], capture_output=True)
time.sleep(1)

# Start server
print("[1/3] Starting server...")
server = subprocess.Popen(
    ["node", "server.js"],
    cwd=PROJECT_DIR,
    stdout=subprocess.DEVNULL,
    stderr=subprocess.DEVNULL
)
time.sleep(2)

try:
    from playwright.sync_api import sync_playwright

    print("[2/3] Exporting HTML via Playwright...")
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        context = browser.new_context(accept_downloads=True)
        page = context.new_page()

        page.goto(f"http://localhost:{PORT}", wait_until="networkidle", timeout=15000)

        # Login
        page.fill("#loginPwd", PASSWORD)
        page.click(".login-btn")
        time.sleep(2)

        # Wait for dashboard to load
        page.wait_for_function(
            "() => document.getElementById('loginOverlay').classList.contains('hidden')",
            timeout=10000
        )
        page.wait_for_selector(".kpi-card", timeout=10000)
        time.sleep(0.5)

        # Trigger export
        save_path = None
        with page.expect_download(timeout=15000) as download_info:
            page.evaluate("exportData()")
        download = download_info.value
        save_path = os.path.join(EXPORT_DIR, download.suggested_filename)
        download.save_as(save_path)
        size_kb = round(os.path.getsize(save_path) / 1024, 1)
        print(f"  ✅ Exported: {save_path} ({size_kb} KB)")

        browser.close()

finally:
    print("[3/3] Stopping server...")
    server.terminate()
    server.wait(timeout=5)
    print("  ✅ Server stopped")

print(f"\nDONE: {save_path}")
