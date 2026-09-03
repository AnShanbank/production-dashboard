# -*- coding: utf-8 -*-
"""Ship-sample one-click export + copy + DB import.

Keep the companion .bat ASCII-only. Chinese paths live here so editors
cannot break cmd.exe parsing with UTF-8/LF encoding.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path


SCRIPTS_DIR = Path(__file__).resolve().parent
ROOT = SCRIPTS_DIR.parent
SHIP_TARGET_DIR = ROOT / "1.数据源" / "船样"
SHIP_DB_DIR = ROOT / "订单匹配跟进助手"
SHIP_IMPORT_SCRIPT = SHIP_DB_DIR / "scripts" / "import_ship_sample.py"
RECORDINGS_DIR = SCRIPTS_DIR / "sap-recordings" / "船样"
EXPORT_DIR = ROOT / "1.数据源" / "SAP导出" / "船样"
SHIP_EXPORT_VBS = RECORDINGS_DIR / "00-run-all-exports.vbs"
PREFLIGHT = SCRIPTS_DIR / "sap_preflight.py"
REQUIRED_USER_FILE = RECORDINGS_DIR / ".required_user"
REQUIRED_SESSION_FILE = RECORDINGS_DIR / ".required_session"


def log(msg: str = "") -> None:
    print(msg, flush=True)


def run(cmd: list[str], *, cwd: Path | None = None, env: dict | None = None) -> int:
    log("[RUN] " + " ".join(str(c) for c in cmd))
    completed = subprocess.run(cmd, cwd=str(cwd) if cwd else None, env=env)
    return int(completed.returncode)


def require(path: Path, label: str) -> None:
    if not path.exists():
        raise FileNotFoundError(f"{label} not found:\n{path}")


def newest_with_prefix(folder: Path, prefix: str, *, exclude_substr: str | None = None) -> Path | None:
    matches = sorted(
        folder.glob(f"{prefix}*.XLSX"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    matches += sorted(
        [p for p in folder.glob(f"{prefix}*.xlsx") if p not in matches],
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    if exclude_substr:
        matches = [p for p in matches if exclude_substr not in p.name]
    return matches[0] if matches else None


def copy_exported(
    src_name: str,
    dest_name: str,
    prefix: str,
    *,
    exclude_substr: str | None = None,
) -> Path | None:
    src = EXPORT_DIR / src_name
    dest = SHIP_TARGET_DIR / dest_name
    log(f"[COPY] {src_name} -> {dest_name}")

    if not src.exists():
        log(f"[WARN] Missing {src_name}, looking for latest {prefix}*.XLSX ...")
        found = newest_with_prefix(EXPORT_DIR, prefix, exclude_substr=exclude_substr)
        if not found:
            log(f"[WARN] No file for {src_name}, skip.")
            return None
        log(f"[INFO] Using {found.name}")
        src = found

    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dest)
    log(f"[OK] Copied -> {dest}")
    return dest


def resolve_ship_user(cli_user: str = "") -> tuple[str, dict]:
    """Resolve SAP account + best logged-in session for ship export.

    Priority: --user > SAP_SHIP_USER > SAP_REQUIRED_USER > .required_user file hint
    > auto-detect (single logged-in account).
    Always skips login-screen sessions.
    Returns (user, session_meta).
    """
    want = (
        (cli_user or "").strip()
        or (os.environ.get("SAP_SHIP_USER") or "").strip()
        or (os.environ.get("SAP_REQUIRED_USER") or "").strip()
    )
    file_hint = ""
    if REQUIRED_USER_FILE.exists():
        try:
            file_hint = REQUIRED_USER_FILE.read_text(encoding="utf-8").strip().splitlines()[0].strip()
            if file_hint.startswith("\ufeff"):
                file_hint = file_hint.lstrip("\ufeff").strip()
        except Exception:
            file_hint = ""

    from sap_session import list_sap_sessions, pick_best_session

    # 只连一次 ScriptingEngine：以前 all + list_logged_in 各 list 一次，会连弹 2 次安全确认
    all_sessions = list_sap_sessions(include_login=True)
    sessions = [s for s in all_sessions if not s.get("is_login")]
    users = []
    for s in sessions:
        u = str(s.get("user") or "").strip()
        if u and u.upper() not in {x.upper() for x in users}:
            users.append(u)

    log(f"[SAP USER] windows={len(all_sessions)} logged-in={len(sessions)}")
    for s in all_sessions:
        tag = "LOGIN" if s.get("is_login") else ("EASY" if s.get("is_easy_access") else "OK")
        log(
            f"  [{s['conn_index']}.{s['session_index']}] {tag} "
            f"user={s.get('user') or '(空)'} client={s.get('client')} "
            f"tx={s.get('transaction') or '-'}"
        )
    log(f"[SAP USER] logged-in accounts: {', '.join(users) if users else '(none)'}")
    if not sessions:
        raise RuntimeError(
            "No logged-in SAP session found (only login screens?).\n"
            "  Log in to SAP GUI and open Easy Access, then retry."
        )

    if not want and file_hint:
        if any(u.upper() == file_hint.upper() for u in users):
            want = file_hint
            log(f"[SAP USER] reuse last account from .required_user: {want}")

    if want:
        hit = pick_best_session(sessions, want)
        if not hit:
            raise RuntimeError(
                f"Account {want} is not logged in.\n"
                f"  Current logged-in: {', '.join(users)}\n"
                f"  Log in that user, or rerun without --user to auto-detect."
            )
        log(
            f"[SAP USER] matched user={hit['user']} conn={hit['conn_index']}."
            f"{hit['session_index']} tx={hit.get('transaction') or '-'}"
        )
        return want, hit

    if len(users) == 1:
        chosen = users[0]
        hit = pick_best_session(sessions, chosen)
        assert hit is not None
        log(f"[SAP USER] auto-detected current account: {chosen}")
        log(
            f"[SAP USER] matched user={hit['user']} conn={hit['conn_index']}."
            f"{hit['session_index']} tx={hit.get('transaction') or '-'}"
        )
        return chosen, hit

    raise RuntimeError(
        "Multiple SAP accounts are logged in; please specify one.\n"
        f"  Current logged-in: {', '.join(users)}\n"
        f"  Example: 一键导出船样并入库.bat {users[0]}"
    )


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    dry_run = "--dry-run" in argv
    # --user SD010  /  --user=SD010
    cli_user = ""
    cleaned: list[str] = []
    i = 0
    while i < len(argv):
        a = argv[i]
        if a in ("--user", "-u") and i + 1 < len(argv):
            cli_user = str(argv[i + 1]).strip()
            i += 2
            continue
        if a.startswith("--user="):
            cli_user = a.split("=", 1)[1].strip()
            i += 1
            continue
        cleaned.append(a)
        i += 1
    argv = cleaned
    dry_run = "--dry-run" in argv

    today = datetime.now()
    today_iso = today.strftime("%Y-%m-%d")
    today_sap = today.strftime("%Y.%m.%d")
    today_short = today.strftime("%m%d")

    log("=" * 48)
    log("  Ship sample export + import")
    log(f"  {today.strftime('%Y-%m-%d %H:%M:%S')}")
    log("=" * 48)
    log(f"[DATE] snapshot={today_iso} sap={today_sap} short={today_short}")
    log(f"[SAP EXPORT] {EXPORT_DIR}")
    log(f"[TARGET]     {SHIP_TARGET_DIR}")
    log(f"[DB DIR]     {SHIP_DB_DIR}")
    log("")
    log("[INFO] Keep SAP GUI open and logged in.")
    log("[INFO] Do not operate the SAP GUI window during export.")
    log("[INFO] Script-attach prompts are disabled; watcher auto-clicks Allow if any remain.")
    log("")

    require(SHIP_TARGET_DIR, "Ship target dir")
    require(SHIP_IMPORT_SCRIPT, "Import script")
    require(SHIP_EXPORT_VBS, "Merged export VBS")
    require(PREFLIGHT, "Preflight script")
    EXPORT_DIR.mkdir(parents=True, exist_ok=True)

    if dry_run:
        log("[DRY-RUN] Paths OK. Exiting before SAP export.")
        return 0

    # 1) 先关注册表提示  2) 立刻开自动点允许  3) 同进程预检（不连 SAP）
    #    避免：预检子进程 + 选会话 + cscript 开头连弹 3 次「脚本连接确认」
    watch_sap_security_dialogs = None
    try:
        from sap_preflight import (
            run_preflight_checks,
            suppress_sap_security_popups,
            watch_sap_security_dialogs as _watch,
        )

        suppress_sap_security_popups()
        watch_sap_security_dialogs = _watch
        watch_sap_security_dialogs(seconds=1800.0, interval=0.3)
        log("[INFO] Security dialog auto-allow watcher started (before any SAP connect).")
    except Exception as e:
        log(f"[WARN] Security suppress/watcher failed: {e}")

    log("[1/5] SAP preflight (in-process, no early SAP attach)...")
    try:
        from sap_preflight import run_preflight_checks

        code = run_preflight_checks(check_sap=False, do_suppress=False)
    except Exception as e:
        log(f"[WARN] In-process preflight error: {e}; fallback to subprocess")
        code = run([sys.executable, str(PREFLIGHT)], cwd=SCRIPTS_DIR)
    if code != 0:
        log("[FAIL] Preflight failed.")
        return code
    log("")

    try:
        ship_user, ship_sess = resolve_ship_user(cli_user)
    except Exception as e:
        log(f"[FAIL] {e}")
        return 1

    env = os.environ.copy()
    env["SC_SHIP_DATE"] = today_sap
    env["SC_SHIP_EXPORT_DIR"] = str(EXPORT_DIR)
    env["SAP_REQUIRED_USER"] = ship_user
    env["SAP_SHIP_USER"] = ship_user
    env["SAP_CONN_INDEX"] = str(ship_sess.get("conn_index", 0))
    env["SAP_SESSION_INDEX"] = str(ship_sess.get("session_index", 0))
    try:
        REQUIRED_USER_FILE.write_text(ship_user + "\n", encoding="utf-8")
        REQUIRED_SESSION_FILE.write_text(
            f"{ship_sess.get('conn_index', 0)},{ship_sess.get('session_index', 0)}\n",
            encoding="utf-8",
        )
        log(f"[SAP USER] wrote {REQUIRED_USER_FILE.name}={ship_user}")
        log(
            f"[SAP USER] wrote {REQUIRED_SESSION_FILE.name}="
            f"{ship_sess.get('conn_index', 0)},{ship_sess.get('session_index', 0)}"
        )
    except Exception as e:
        log(f"[WARN] Cannot write session files: {e}")

    log(f"[SAP USER] required={ship_user}")
    log("[2/5] Running 00-run-all-exports.vbs (4 reports, one session)...")
    log(f"[2/5] env SAP_SHIP_USER={env.get('SAP_SHIP_USER')} SAP_REQUIRED_USER={env.get('SAP_REQUIRED_USER')}")
    code = run(["cscript", "//nologo", str(SHIP_EXPORT_VBS)], cwd=SCRIPTS_DIR, env=env)
    if code != 0:
        log(f"[FAIL] SAP export failed, exit={code}")
        return code

    expected = {
        "ship_sample": EXPORT_DIR / f"ship_sample_{today_short}.XLSX",
        "ship_sample_shipped": EXPORT_DIR / f"ship_sample_shipped_{today_short}.XLSX",
        "sales_order": EXPORT_DIR / f"sales_order_{today_short}.XLSX",
        "delivery_note": EXPORT_DIR / f"delivery_note_{today_short}.XLSX",
    }
    log("[CHECK] Export files:")
    missing = []
    for key, path in expected.items():
        if path.exists():
            log(f"  [OK] {path.name} ({path.stat().st_size} bytes)")
        else:
            log(f"  [MISSING] {path.name}")
            missing.append(key)
    if missing:
        log("[FAIL] VBS reported OK but these files are missing: " + ", ".join(missing))
        log("       Not treating as success. Fix SAP script / screen layout and retry.")
        return 2
    log("[OK] All 4 SAP export files present.")
    log("")

    log("[3/5] Copy to data source folder...")
    ship_copied = copy_exported(
        f"ship_sample_{today_short}.XLSX",
        f"船样{today_short}.XLSX",
        "ship_sample_",
        exclude_substr="shipped",
    )
    shipped_copied = copy_exported(
        f"ship_sample_shipped_{today_short}.XLSX",
        f"船样已发货{today_short}.XLSX",
        "ship_sample_shipped_",
    )
    sales_copied = copy_exported(
        f"sales_order_{today_short}.XLSX",
        f"销售订单{today_short}.XLSX",
        "sales_order_",
    )
    delivery_copied = copy_exported(
        f"delivery_note_{today_short}.XLSX",
        f"交货单{today_short}.XLSX",
        "delivery_note_",
    )
    if not ship_copied:
        log("[FAIL] Ship sample file was not copied.")
        return 3
    if not shipped_copied:
        log("[WARN] Shipped-view file was not copied (dual-verify source missing).")
    log("")

    log("[4/5] Import open ship sample into SQLite...")
    code = run(
        [
            sys.executable,
            str(SHIP_IMPORT_SCRIPT),
            "--file",
            str(ship_copied),
            "--snapshot-date",
            today_iso,
        ],
        cwd=SHIP_DB_DIR,
    )
    if code != 0:
        log("[FAIL] DB import failed.")
        return code

    if shipped_copied:
        log("[5/5] Import shipped view + dual-match delivery notes...")
        shipped_import = SHIP_DB_DIR / "scripts" / "import_ship_shipped.py"
        code = run(
            [
                sys.executable,
                str(shipped_import),
                "--file",
                str(shipped_copied),
                "--snapshot-date",
                today_iso,
            ],
            cwd=SHIP_DB_DIR,
        )
        if code != 0:
            log("[WARN] Shipped-view import/match failed (open snapshot already imported).")
        else:
            log("[OK] Shipped view imported with delivery dual-match.")
    else:
        log("[5/5] Skip shipped-view import (file missing).")

    # 销售订单 + 交货单基线（含订单数量）；一键导出后必须入库，否则看板仍是旧数据
    log("[6/6] Import sales order + delivery note baseline...")
    try:
        sys.path.insert(0, str(SHIP_DB_DIR / "src"))
        from ship_assistant.sales_order_baseline import import_sales_and_delivery

        main_db = SHIP_DB_DIR / "data" / "ship_tracking.db"
        baseline = import_sales_and_delivery(
            str(main_db),
            str(ROOT),
            sales_path=sales_copied,
            delivery_path=delivery_copied,
            force=True,
        )
        log(
            f"[OK] sales rows={baseline.get('sales_rows')} "
            f"delivery rows={baseline.get('delivery_rows')} "
            f"sales_file={Path(str(baseline.get('sales_path') or '')).name}"
        )
    except Exception as e:
        log(f"[WARN] Sales/delivery baseline import failed: {e}")
        log("       Excel already copied; import from 订单管理 UI or rerun later.")

    log("")
    log("=" * 48)
    log("  ALL DONE")
    log(f"  snapshot  {today_iso}")
    log(f"  ship      {ship_copied}")
    log(f"  shipped   {shipped_copied}")
    log(f"  sales     {sales_copied}")
    log(f"  delivery  {delivery_copied}")
    log("=" * 48)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        log(f"[FAIL] {exc}")
        raise SystemExit(1)
