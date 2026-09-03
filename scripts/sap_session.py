# -*- coding: utf-8 -*-
"""
SAP GUI 会话选择（多账号时按用户名选取）。

默认行为与原来一致：不指定账号时，使用第一个可用会话。
指定方式（任选，优先级从高到低）：
  1. connect_sap(required_user=...) 参数
  2. 环境变量（见 resolve_required_user）
  3. 不指定 → 第一个已登录会话

环境变量示例（不设则不影响现有一键导出）：
  set SAP_EXPORT_USER=原账号
  set SAP_SHIP_USER=SD010
  set SAP_LOGISTICS_USER=SD010
  set SAP_REQUIRED_USER=...   # 通用覆盖（VBS 也读这个）
"""
from __future__ import annotations

import os
from typing import Any


def _get_scripting_engine():
    import win32com.client

    try:
        sap = win32com.client.GetObject("SAPGUI")
    except Exception:
        raise Exception(
            "未找到 SAP GUI 窗口。\n"
            "  1. 请先打开 SAP Logon 并登录到 SAP 系统\n"
            "  2. SAP 窗口必须显示 Easy Access 菜单（已登录状态）\n"
            "  3. 确认脚本已启用：Alt+F12 → 选项 → 辅助功能与脚本 → 勾选\"启用脚本\""
        )
    try:
        return sap.GetScriptingEngine
    except Exception:
        raise Exception("无法获取 SAP 脚本引擎。请在 SAP GUI 中启用脚本。")


def _is_login_session(user: str, client: str, transaction: str, program: str) -> bool:
    """识别未登录/登录屏会话，避免脚本绑到登录界面。"""
    u = (user or "").strip()
    c = (client or "").strip()
    t = (transaction or "").strip().upper()
    p = (program or "").strip().upper()
    if not u:
        return True
    if c == "000":
        return True
    if t in {"S000", "LOGIN", "LOGON"}:
        return True
    if "SAPMSYST" in p:
        return True
    return False


def _is_easy_access(transaction: str, program: str) -> bool:
    t = (transaction or "").strip().upper()
    p = (program or "").strip().upper()
    return t == "SESSION_MANAGER" or "SAPLSMTR_NAVIGATION" in p


def list_sap_sessions(*, include_login: bool = True) -> list[dict[str, Any]]:
    """列出所有活跃会话。默认包含登录屏，便于排查；筛选请用 list_logged_in_sessions。"""
    app = _get_scripting_engine()
    try:
        conn_count = app.Children.Count
    except Exception as ce:
        raise Exception(
            "SAP GUI 已打开但无法读取连接。请确认已登录到系统。\n"
            f"  原始错误: {ce}"
        )

    found: list[dict[str, Any]] = []
    for i in range(conn_count):
        try:
            conn = app.Children(i)
            sc = conn.Children.Count
        except Exception:
            continue
        if sc == 0:
            continue
        for j in range(sc):
            try:
                session = conn.Children(j)
                info = session.Info
                user = str(info.User or "").strip()
                system = str(getattr(info, "SystemName", "") or "").strip()
                client = str(getattr(info, "Client", "") or "").strip()
                transaction = str(getattr(info, "Transaction", "") or "").strip()
                program = str(getattr(info, "Program", "") or "").strip()
                is_login = _is_login_session(user, client, transaction, program)
                if is_login and not include_login:
                    continue
                wnd_title = ""
                try:
                    wnd_title = str(session.findById("wnd[0]").Text or "").strip()
                except Exception:
                    wnd_title = ""
                found.append(
                    {
                        "user": user,
                        "system": system,
                        "client": client,
                        "transaction": transaction,
                        "program": program,
                        "is_login": is_login,
                        "is_easy_access": _is_easy_access(transaction, program),
                        "window_title": wnd_title,
                        "conn_index": i,
                        "session_index": j,
                        "session": session,
                        "connection": conn,
                    }
                )
            except Exception:
                continue
    return found


def list_logged_in_sessions() -> list[dict[str, Any]]:
    """仅已登录会话（排除登录屏 / 空用户 / client 000）。"""
    return [s for s in list_sap_sessions(include_login=True) if not s.get("is_login")]


def pick_best_session(
    sessions: list[dict[str, Any]],
    required_user: str | None = None,
) -> dict[str, Any] | None:
    """在候选中选最优：指定用户优先，其次 Easy Access，再按连接顺序。"""
    if not sessions:
        return None
    want = (required_user or "").strip().upper()
    pool = sessions
    if want:
        matched = [s for s in sessions if str(s.get("user") or "").strip().upper() == want]
        if matched:
            pool = matched
        else:
            return None
    easy = [s for s in pool if s.get("is_easy_access")]
    if easy:
        return easy[0]
    return pool[0]


def resolve_required_user(*env_keys: str) -> str | None:
    """从环境变量解析目标账号；都未设则返回 None（保持旧行为）。"""
    keys = env_keys + ("SAP_REQUIRED_USER",)
    for key in keys:
        val = (os.environ.get(key) or "").strip()
        if val:
            return val
    return None


def connect_sap(required_user: str | None = None, *, env_keys: tuple[str, ...] = ()):
    """
    连接 SAP GUI 会话。

    required_user 为空且环境变量也未设时：使用第一个已登录会话。
    required_user 有值时：必须匹配到对应用户，否则报错并列出当前已登录账号。
    绝不绑定登录界面会话。
    """
    print("  [INFO] 正在连接 SAP GUI...")
    want = (required_user or "").strip() or resolve_required_user(*env_keys)
    # 一次 GetScriptingEngine 即可；勿再调 list_logged_in_sessions（会二次 attach 弹窗）
    all_sessions = list_sap_sessions(include_login=True)
    sessions = [s for s in all_sessions if not s.get("is_login")]
    if not sessions:
        raise Exception(
            "未找到已登录的 SAP 会话（检测到的窗口可能是登录界面）。\n"
            "  请登录 SAP 系统并进入 Easy Access 菜单后再试。"
        )

    print(f"  [INFO] 发现 {len(all_sessions)} 个窗口 / {len(sessions)} 个已登录会话:")
    for s in all_sessions:
        mark = ""
        if s.get("is_login"):
            mark = "  <- 登录屏(跳过)"
        elif want and s["user"].upper() == want.upper():
            mark = "  <- 候选"
        print(
            f"         [{s['conn_index']}.{s['session_index']}] "
            f"用户={s['user'] or '(空)'} 系统={s['system']} 客户端={s['client']} "
            f"事务={s.get('transaction') or '-'}{mark}"
        )

    chosen = pick_best_session(sessions, want or None)
    if not chosen:
        users = ", ".join(sorted({s["user"] for s in sessions if s["user"]})) or "(无)"
        raise Exception(
            f"未找到已登录账号「{want}」。\n"
            f"  当前已登录用户: {users}\n"
            f"  请先用该账号登录 SAP，或取消环境变量 / --user 后重试。"
        )

    print(
        f"  [OK] 已选取会话: 用户={chosen['user']} "
        f"conn={chosen['conn_index']}.{chosen['session_index']} "
        f"事务={chosen.get('transaction') or '-'}"
    )
    return chosen["session"]
