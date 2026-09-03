"""Export HTML using Playwright from local server"""
import os
from playwright.sync_api import sync_playwright

EXPORT_DIR = r"D:\曹金裕\供应链生产预警系统\导出"

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(accept_downloads=True)

    with page.expect_download() as download_info:
        page.goto("http://localhost:5500", wait_until="networkidle")
        page.fill("#loginPwd", "gyl2026")
        page.click(".login-btn")
        # Wait for login overlay to disappear
        page.wait_for_function(
            "() => document.getElementById('loginOverlay').classList.contains('hidden')",
            timeout=10000
        )
        page.wait_for_timeout(1000)  # let render settle
        page.evaluate("exportData()")

    download = download_info.value
    fname = download.suggested_filename
    dest = os.path.join(EXPORT_DIR, fname)
    download.save_as(dest)
    browser.close()
    print(f"Saved: {dest}")
