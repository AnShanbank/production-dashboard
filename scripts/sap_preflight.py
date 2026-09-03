import os
import sys
import threading
import time
import winreg


SECURITY_KEY = r"Software\SAP\SAPGUI Front\SAP Frontend Server\Security"
SCRIPTING_KEY = r"Software\SAP\SAPGUI Front\SAP Frontend Server\Scripting"

# SecurityLevel: 0=Disabled；DefaultAction: 0=Allow / 1=Ask / 2=Deny
SECURITY_SETTINGS = {
    "SecurityLevel": 0,
    "DefaultAction": 0,
    "NotifyOnScriptAttach": 0,
    "NotifyOnScriptOpenConnection": 0,
    "NotifyOnScriptError": 0,
    "Scripting": 1,
}

SCRIPTING_SETTINGS = {
    "UserScripting": 1,
    "WarnOnAttach": 0,
    "WarnOnConnection": 0,
}


def _set_dword_values(root, key_path: str, settings: dict[str, int]) -> tuple[bool, str]:
    try:
        key = winreg.CreateKeyEx(root, key_path, 0, winreg.KEY_SET_VALUE | winreg.KEY_QUERY_VALUE)
    except Exception as e:
        return False, str(e)
    try:
        for name, value in settings.items():
            winreg.SetValueEx(key, name, 0, winreg.REG_DWORD, int(value))
        winreg.CloseKey(key)
        return True, ""
    except Exception as e:
        try:
            winreg.CloseKey(key)
        except Exception:
            pass
        return False, str(e)


def suppress_sap_security_popups() -> bool:
    """关掉一点导出就弹的「脚本要连接 SAP / 安全性」确认。

    以前会连弹多次，因为预检 Python、选会话 Python、cscript 各连一次 SAP。
    根治：SecurityLevel=0 + WarnOnAttach=0；并尽量只连 SAP 一次。
    """
    ok = True
    roots = [
        ("HKCU", winreg.HKEY_CURRENT_USER),
        ("HKLM", winreg.HKEY_LOCAL_MACHINE),
        ("HKLM\\Wow6432Node", winreg.HKEY_LOCAL_MACHINE),
    ]
    hklm_sec = {
        "HKLM": SECURITY_KEY,
        "HKLM\\Wow6432Node": r"SOFTWARE\Wow6432Node\SAP\SAPGUI Front\SAP Frontend Server\Security",
    }
    hklm_scr = {
        "HKLM": SCRIPTING_KEY,
        "HKLM\\Wow6432Node": r"SOFTWARE\Wow6432Node\SAP\SAPGUI Front\SAP Frontend Server\Scripting",
    }

    print("[INFO] Suppressing SAP GUI Security / script-attach dialogs...")
    for label, root in roots:
        if label == "HKCU":
            sec_path, scr_path = SECURITY_KEY, SCRIPTING_KEY
        else:
            sec_path, scr_path = hklm_sec[label], hklm_scr[label]

        success, err = _set_dword_values(root, sec_path, SECURITY_SETTINGS)
        if success:
            print(f"  [OK] {label} SecurityLevel=0 DefaultAction=0 NotifyOnScriptAttach=0")
        else:
            if label == "HKCU":
                ok = False
            print(f"  [WARN] {label}\\Security: {err}")

        success, err = _set_dword_values(root, scr_path, SCRIPTING_SETTINGS)
        if success:
            print(f"  [OK] {label} WarnOnAttach=0 WarnOnConnection=0")
        else:
            print(f"  [WARN] {label}\\Scripting: {err}")

    if ok:
        print("[OK] Script-attach notifications disabled in registry.")
        print("     若 SAP 已开着仍弹窗：请完全退出 SAP Logon 再开一次，然后重跑导出。")
    else:
        print("[WARN] HKCU registry update failed.")
        print("       手动: SAP Logon → 选项 → 安全性 → 状态=已停用")
        print("       以及: 选项 → 辅助功能与脚本 → 取消「脚本连接到 SAP GUI 时通知」")
    return ok


def _click_sap_security_dialogs_once() -> int:
    """自动点「允许 / Always Allow」（脚本连接确认 + 文件安全性确认）。"""
    try:
        import ctypes
        from ctypes import wintypes
    except Exception:
        return 0

    user32 = ctypes.windll.user32
    clicked = 0
    EnumWindowsProc = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)
    BM_CLICK = 0x00F5
    deny_needles = ("拒绝", "Deny", "取消", "Cancel", "No", "否")
    btn_needles = ("始终允许", "Always Allow", "允许", "Allow", "确定", "OK", "是", "Yes")

    def _window_title(hwnd: int) -> str:
        n = user32.GetWindowTextLengthW(hwnd)
        if n <= 0:
            return ""
        buf = ctypes.create_unicode_buffer(n + 1)
        user32.GetWindowTextW(hwnd, buf, n + 1)
        return buf.value or ""

    def _class_name(hwnd: int) -> str:
        buf = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(hwnd, buf, 256)
        return buf.value or ""

    def _enum_children(parent: int):
        kids = []

        def _child(hwnd, _lp):
            kids.append(hwnd)
            return True

        user32.EnumChildWindows(parent, EnumWindowsProc(_child), 0)
        return kids

    def _is_target(hwnd: int, title: str) -> bool:
        t = title or ""
        tl = t.lower()
        if "sap gui security" in tl or "sap gui 安全性" in t or t == "安全性":
            return True
        if ("脚本" in t or "script" in tl) and ("sap" in tl or "SAP" in t or "连接" in t or "attach" in tl):
            return True
        if "SAP" not in t.upper():
            return False
        joined = " ".join(_window_title(c) for c in _enum_children(hwnd))
        return (("允许" in joined) or ("Allow" in joined)) and (("拒绝" in joined) or ("Deny" in joined))

    def _top(hwnd, _lp):
        nonlocal clicked
        if not user32.IsWindowVisible(hwnd):
            return True
        title = _window_title(hwnd)
        if not _is_target(hwnd, title):
            return True
        preferred, others = [], []
        for child in _enum_children(hwnd):
            if "button" not in _class_name(child).lower():
                continue
            txt = _window_title(child)
            if not txt or any(d in txt for d in deny_needles):
                continue
            if any(b.lower() == txt.lower() or b in txt for b in btn_needles):
                if ("始终" in txt) or ("Always" in txt):
                    preferred.append(child)
                else:
                    others.append(child)
        target = preferred or others
        if not target:
            return True
        user32.SendMessageW(target[0], BM_CLICK, 0, 0)
        user32.PostMessageW(target[0], BM_CLICK, 0, 0)
        clicked += 1
        return True

    user32.EnumWindows(EnumWindowsProc(_top), 0)
    return clicked


def watch_sap_security_dialogs(*, seconds: float = 120.0, interval: float = 0.35) -> threading.Thread:
    """导出全程后台自动点「允许」。"""

    def _loop():
        end = time.time() + max(1.0, seconds)
        total = 0
        while time.time() < end:
            try:
                n = _click_sap_security_dialogs_once()
                if n:
                    total += n
                    print(f"[INFO] Auto-allowed SAP dialog x{n} (total={total})", flush=True)
            except Exception:
                pass
            time.sleep(interval)

    t = threading.Thread(target=_loop, name="sap-security-allow", daemon=True)
    t.start()
    return t


def _print_header():
    print("=" * 60)
    print("SAP Export Preflight")
    print(time.strftime("%Y-%m-%d %H:%M:%S"))
    print("=" * 60)


def _check_python():
    print(f"[INFO] Python: {sys.version.split()[0]}")
    if sys.version_info < (3, 8):
        print("[FAIL] Python 3.8+ is required.")
        return False
    return True


def _check_project_paths():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    project_dir = os.path.abspath(os.path.join(script_dir, ".."))
    output_dir = os.path.join(project_dir, r"1.数据源\SAP导出")
    sap_temp = r"C:\TEMP"

    print(f"[INFO] Project: {project_dir}")
    print(f"[INFO] Output : {output_dir}")
    print(f"[INFO] SAP tmp : {sap_temp}")

    ok = True
    try:
        os.makedirs(output_dir, exist_ok=True)
    except Exception as e:
        print(f"[FAIL] Cannot create output dir: {e}")
        ok = False

    try:
        os.makedirs(sap_temp, exist_ok=True)
    except Exception as e:
        print(f"[WARN] Cannot create SAP temp dir (may be OK): {e}")

    return ok


def _check_pywin32():
    try:
        import win32com.client  # noqa: F401
        print("[OK] pywin32 / win32com is available.")
        return True
    except Exception as e:
        print("[FAIL] pywin32 is not available.")
        print(f"       Error: {e}")
        print("       Fix  : pip install pywin32")
        return False


def _check_sap_gui():
    try:
        import win32com.client
    except Exception:
        return False

    try:
        win32com.client.GetObject("SAPGUI")
        print("[OK] SAP GUI object found.")
        return True
    except Exception as e:
        print("[FAIL] SAP GUI object not found.")
        print("       Make sure SAP Logon is open and you are logged into a system.")
        print("       SAP window should show Easy Access (after login).")
        print(f"       Error: {e}")
        return False


def run_preflight_checks(*, check_sap: bool = True, do_suppress: bool = True) -> int:
    """同进程预检。船样导出请用 check_sap=False，避免开头多弹一次连接确认。"""
    _print_header()
    ok = True
    if do_suppress:
        suppress_sap_security_popups()
    ok = _check_python() and ok
    ok = _check_project_paths() and ok
    ok = _check_pywin32() and ok
    if check_sap:
        ok = _check_sap_gui() and ok
    else:
        print("[INFO] Skip early SAP probe (connect once when selecting session / VBS).")

    print("-" * 60)
    if ok:
        print("[PASS] Preflight OK.")
        return 0
    print("[FAIL] Preflight failed. Fix the items above and retry.")
    return 1


def main():
    return run_preflight_checks(check_sap=True, do_suppress=True)


if __name__ == "__main__":
    raise SystemExit(main())
