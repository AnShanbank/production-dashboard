# -*- coding: utf-8 -*-
"""
SAP 数据自动导出脚本
用法：py sap_export.py [事务码...]
      py sap_export.py              # 默认日常基础表（不含 Z400/Z500，省时间）
      py sap_export.py BASE         # 同上（显式基础集）
      py sap_export.py ALL          # 导出全部（含 Z400、Z500 各一次）
      py sap_export.py ZMMR001_Z400 ZMMR001_Z500  # 按需：评估类分开导（真正可用深挖）
      py sap_export.py ZMMR001_Z100               # 原料监控：评估类 Z100，库位见原料安全库存表
      py sap_export.py ZMMR001_AABI               # 只导 AABI/BI（评估类*，四颗料，工厂1010~1899）
      py sap_export.py ZMMR001_Z100_AABI          # 同上（兼容旧名）
      py sap_export.py ZMMR001_Z500_AABI          # 同上（兼容旧名；已与 Z100 合并）
      py sap_export.py ZPPR008_INTER              # 只导中间体入库（加氢/氨氧化，不混进 CHANLIANG）
      py sap_export.py ZPPU008      # 只导出拼混单
      py sap_export.py --user SD010 # 指定账号（多会话时）
      py sap_export.py --list-users # 仅列出当前已登录账号

真正可用深挖请用专项：一键导出Z400Z500并更新库存报表auto.bat
（一键内部仍两次查询：Z400 / Z500 各带全库位 8301+4101+4301）

账号选择（可选，不设则与原来一样用第一个会话）：
  --user XXX  或  环境变量 SAP_EXPORT_USER / SAP_REQUIRED_USER
"""
import sys, io, os, time, shutil
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

from sap_preflight import suppress_sap_security_popups
from sap_session import connect_sap, list_sap_sessions

# Keep pywin32 generated COM wrappers in the project instead of %TEMP%.
# Some machines clean or lock %TEMP%\gen_py, which makes win32com fail on import.
import win32com
WIN32COM_GEN_PATH = os.path.join(
    os.path.dirname(__file__),
    '__pycache__',
    'gen_py',
    f'{sys.version_info.major}.{sys.version_info.minor}',
)
os.makedirs(WIN32COM_GEN_PATH, exist_ok=True)
win32com.__gen_path__ = WIN32COM_GEN_PATH
import win32com.client


# ============================================================
# 配置
# ============================================================
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, '..'))
SAP_TEMP = r'C:\TEMP'
OUTPUT_DIR = os.path.join(PROJECT_DIR, r'1.数据源\SAP导出')
os.makedirs(OUTPUT_DIR, exist_ok=True)
os.makedirs(SAP_TEMP, exist_ok=True)

TODAY = time.strftime('%m%d')
# 默认当年 1/1；可用环境变量 SAP_DATE_FROM=YYYY.MM.DD 覆盖
DATE_FROM = os.environ.get('SAP_DATE_FROM') or (time.strftime('%Y') + '.01.01')
DATE_TO = time.strftime('%Y.%m.%d')


def _parse_cli(argv):
    """解析 --user / --list-users，其余位置参数保持原样。"""
    user = None
    list_only = False
    rest = []
    i = 0
    while i < len(argv):
        a = argv[i]
        if a in ("--user", "-u") and i + 1 < len(argv):
            user = argv[i + 1]
            i += 2
            continue
        if a.startswith("--user="):
            user = a.split("=", 1)[1]
            i += 1
            continue
        if a in ("--list-users", "--list-user"):
            list_only = True
            i += 1
            continue
        rest.append(a)
        i += 1
    return user, list_only, rest


def back_to_menu(session):
    """返回到 SAP 主菜单"""
    for _ in range(5):
        try:
            session.findById('wnd[0]/tbar[0]/btn[3]').press()
            time.sleep(0.2)
        except:
            break
    time.sleep(0.5)


def enter_tcode(session, tcode):
    """输入事务码并等待加载"""
    session.findById('wnd[0]/tbar[0]/okcd').text = f'/n{tcode}'
    session.findById('wnd[0]').sendVKey(0)
    time.sleep(3)


def enter_via_menu(session, node_id):
    """通过 SAP Easy Access 菜单树进入事务"""
    back_to_menu(session)
    tree = session.findById(
        'wnd[0]/usr/cntlIMAGE_CONTAINER/shellcont/shell/shellcont[0]/shell'
    )
    tree.selectedNode = node_id
    tree.doubleClickNode(node_id)
    time.sleep(3)


def fill_field(session, field_id, value):
    """填写筛选字段"""
    try:
        session.findById(f'wnd[0]/usr/ctxt{field_id}').text = value
    except:
        pass  # 非关键字段，跳过


def execute(session):
    """按 F8 执行查询"""
    session.findById('wnd[0]/tbar[1]/btn[8]').press()
    time.sleep(5)


def change_layout(session, layout_row=None, layout_name=None):
    """切换 ALV 布局变式。优先按名称匹配，否则用行号。

    layout_name 可为字符串，或若干别名列表（如 ['CCKUCUN','CC']）。
    会在布局网格多列中查找（TEXT / VARIANT 等）。
    """
    try:
        session.findById('wnd[0]/tbar[1]/btn[33]').press()
        time.sleep(1)
        grid = session.findById(
            'wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/'
            'cntlD500_CONTAINER/shellcont/shell'
        )
        chosen = None
        matched_text = ''
        names = []
        if layout_name:
            if isinstance(layout_name, (list, tuple)):
                names = [str(x).strip() for x in layout_name if str(x).strip()]
            else:
                names = [str(layout_name).strip()]
        if names:
            try:
                row_count = int(grid.RowCount)
            except Exception:
                row_count = 120
            col_names = ['TEXT', 'VARIANT', 'HANDLE', 'DEFAULT', 'USER']
            try:
                col_count = int(grid.ColumnCount)
                for ci in range(col_count):
                    try:
                        cn = str(grid.GetColumnName(ci) or '').strip()
                    except Exception:
                        cn = ''
                    if cn and cn not in col_names:
                        col_names.append(cn)
            except Exception:
                pass
            exact = None
            partial = None
            best_both = None  # 多别名同属一套布局时，优先整行同时命中
            best_score = None  # (exact_hits, partial_hits, row, joined)
            names_u = [n.upper() for n in names]
            for i in range(max(row_count, 0)):
                cell_vals = []
                for cn in col_names:
                    try:
                        v = str(grid.getCellValue(i, cn) or '').strip()
                    except Exception:
                        v = ''
                    if v:
                        cell_vals.append(v)
                if not cell_vals:
                    continue
                joined = ' | '.join(cell_vals)
                vals_u = [v.upper() for v in cell_vals]
                exact_hits = sum(1 for n in names_u if any(v == n for v in vals_u))
                partial_hits = sum(
                    1 for n in names_u
                    if any(n in v or v in n for v in vals_u)
                )
                score = (exact_hits, partial_hits, i, joined)
                if best_score is None or score[0] > best_score[0] or (
                    score[0] == best_score[0] and score[1] > best_score[1]
                ):
                    best_score = score
                hit_exact = [n for n in names if any(v.upper() == n.upper() for v in cell_vals)]
                if len(hit_exact) >= 2 and (best_both is None or len(hit_exact) > best_both[0]):
                    best_both = (len(hit_exact), i, joined)
                for name_norm in names:
                    nu = name_norm.upper()
                    if any(v.upper() == nu for v in cell_vals):
                        if exact is None:
                            exact = (i, joined)
                        break
                    if partial is None and any(nu in v.upper() or v.upper() in nu for v in cell_vals):
                        partial = (i, joined)
            # 优先：同行同时命中多个别名（如 KC + cccc）> 评分最高 > 单点精确/模糊
            if best_both:
                chosen, matched_text = best_both[1], best_both[2]
            elif best_score and (best_score[0] + best_score[1]) >= 2:
                chosen, matched_text = best_score[2], best_score[3]
            else:
                picked = exact or partial
                if picked:
                    chosen, matched_text = picked
                else:
                    print(f'  [WARN] 布局列表未找到 {names}，回退行号 {layout_row}')
        if chosen is None:
            if layout_row is None:
                raise RuntimeError('change_layout 需要 layout_name 或 layout_row')
            try:
                row_count = int(grid.RowCount)
            except Exception:
                row_count = 0
            if layout_row == 'last' or int(layout_row) < 0:
                chosen = max(row_count - 1, 0)
            else:
                chosen = int(layout_row)
            try:
                matched_text = str(grid.getCellValue(chosen, 'TEXT') or '').strip()
            except Exception:
                matched_text = ''
        # 优先点 TEXT 列；失败则点第 0 列
        try:
            grid.setCurrentCell(chosen, 'TEXT')
        except Exception:
            try:
                grid.setCurrentCell(chosen, grid.GetColumnName(0))
            except Exception:
                pass
        grid.selectedRows = str(chosen)
        grid.clickCurrentCell()  # 必须用 () 调用
        time.sleep(1.5)
        label = matched_text or (names[0] if names else '')
        print(f'  [INFO] 已选布局 row={chosen}' + (f'「{label}」' if label else ''))
    except Exception as e:
        print(f'  [WARN] change_layout failed: {e}')
    finally:
        # 确保布局弹窗关闭
        for _ in range(3):
            try:
                session.findById('wnd[1]').close()
                time.sleep(0.3)
            except Exception:
                break
        time.sleep(0.5)


def remove_existing_export_file(filename):
    """导出前删掉 SAP 临时目录里的同名文件，减少「是否替换」弹窗。"""
    for search_dir in (SAP_TEMP, OUTPUT_DIR):
        path = os.path.join(search_dir, filename)
        if os.path.exists(path):
            try:
                os.remove(path)
                print(f'  [INFO] 已删除旧文件: {path}')
            except OSError as e:
                print(f'  [WARN] 无法删除旧文件 {path}: {e}')


def confirm_overwrite_if_needed(session):
    """保存后若弹出「文件已存在/是否替换」，点确认（替换）。"""
    for _ in range(12):
        time.sleep(0.4)
        try:
            session.findById('wnd[2]')
            # 仍是保存对话框则跳过
            try:
                session.findById('wnd[2]/usr/ctxtDY_FILENAME')
            except Exception:
                session.findById('wnd[2]/tbar[0]/btn[0]').press()
                print('  [INFO] 已确认替换现有文件 (wnd[2])')
                time.sleep(1)
                return True
        except Exception:
            pass
        for wi in (2, 1):
            try:
                wnd = session.findById(f'wnd[{wi}]')
                title = str(getattr(wnd, 'Text', '') or getattr(wnd, 'text', '') or '')
                if any(k in title for k in ('已存在', '替换', '覆盖', 'overwrite', 'exist')):
                    session.findById(f'wnd[{wi}]/tbar[0]/btn[0]').press()
                    print(f'  [INFO] 已确认替换现有文件 (wnd[{wi}])')
                    time.sleep(1)
                    return True
            except Exception:
                pass
    return False


def export_alv(session, filename):
    """
    通过 ALV 网格右键菜单导出（匹配所有 SAP 录制文件）
    录制文件流程: setCurrentCell → contextMenu → selectContextMenuItem &XXL
    → 用户手动点安全弹窗"允许" → btn[0](格式确认) → DY_FILENAME → btn[0](保存)
    """
    remove_existing_export_file(filename)
    # 1. 获取 ALV 网格引用
    grid = session.findById('wnd[0]/usr/cntlGRID1/shellcont/shell')

    # 2. 选中一个数据行（与录制文件一致）
    try:
        col_name = grid.GetColumnName(0)
    except:
        col_name = 'MATNR'
    try:
        grid.setCurrentCell(0, col_name)
        grid.selectedRows = '0'
    except:
        pass

    # 3. 右键菜单 → Excel 导出（&XXL）
    print(f'  [INFO] 通过 ALV 右键菜单触发导出...')
    grid.contextMenu()
    grid.selectContextMenuItem("&XXL")

    # 4. 等待并处理后续对话框
    time.sleep(2)
    for i in range(5):
        try:
            # 检查保存对话框是否已出现
            session.findById('wnd[1]/usr/ctxtDY_FILENAME')
            break
        except:
            pass
        try:
            # 按 btn[0] 关闭中间对话框（格式确认等）
            session.findById('wnd[1]/tbar[0]/btn[0]').press()
            print(f'  [INFO] 关闭中间对话框 ({i+1}/5)')
            time.sleep(2)
        except:
            time.sleep(1)

    # 5. 输入文件名并保存
    for retry in range(5):
        try:
            f = session.findById('wnd[1]/usr/ctxtDY_FILENAME')
            f.text = filename
            f.setFocus()
            f.caretPosition = len(filename)
            time.sleep(0.5)
            session.findById('wnd[1]/tbar[0]/btn[0]').press()
            time.sleep(1)
            confirm_overwrite_if_needed(session)
            time.sleep(2)
            print(f'  [INFO] 文件已保存: {filename}')
            return
        except:
            time.sleep(1)

    raise Exception('保存对话框未出现，导出失败')


def list_toolbar_buttons(tbar):
    """诊断：列出工具栏所有按钮的提示文字"""
    buttons = []
    for i in range(tbar.Children.Count):
        try:
            tt = tbar.Children(i).Tooltip or ''
            name = tbar.Children(i).Name or ''
            itype = tbar.Children(i).Type or ''
            buttons.append(f'  [{i}] type={itype} name="{name}" tip="{tt}"')
        except:
            buttons.append(f'  [{i}] (error reading)')
    return '\n'.join(buttons)


def enum_dialog(session, wnd_id=1):
    """诊断：枚举对话框内所有控件（包括子容器）"""
    lines = []
    wnd_prefix = f'wnd[{wnd_id}]'
    # 枚举 usr 下的子控件
    try:
        usr = session.findById(f'{wnd_prefix}/usr')
        for i in range(usr.Children.Count):
            try:
                c = usr.Children(i)
                lines.append(f'  usr/[{i}] type={c.Type} name="{c.Name}"')
                # 如果是容器，递归枚举子控件
                if 'Container' in str(c.Type):
                    _enum_children(c, lines, f'  usr/[{i}]', depth=2)
            except:
                lines.append(f'  usr/[{i}] (error)')
    except:
        lines.append(f'  (no usr)')
    # 枚举工具栏按钮
    try:
        tbar = session.findById(f'{wnd_prefix}/tbar[0]')
        for i in range(tbar.Children.Count):
            try:
                c = tbar.Children(i)
                lines.append(f'  tbar[0]/[{i}] type={c.Type} name="{c.Name}"')
            except:
                pass
    except:
        lines.append(f'  (no tbar[0])')
    return '\n'.join(lines)


def _enum_children(parent, lines, path, depth=0):
    if depth <= 0:
        return
    try:
        for i in range(parent.Children.Count):
            try:
                c = parent.Children(i)
                ctype = c.Type
                cname = c.Name or ''
                cid = c.ID or ''
                lines.append(f'{path}/[{i}] type={ctype} name="{cname}"')
                # 如果是文本框，尝试读 text
                if 'TextField' in str(ctype) or 'Textedit' in str(ctype) or 'CText' in str(ctype):
                    try:
                        lines[-1] += f' text="{c.Text}"'
                    except:
                        pass
                if 'Container' in str(ctype):
                    _enum_children(c, lines, f'{path}/[{i}]', depth - 1)
            except Exception as e:
                lines.append(f'{path}/[{i}] error: {e}')
    except:
        pass


def export_via_okcd(session, filename):
    """
    通过命令栏发送功能码 &XXL 异步触发 Excel 导出
    不通过工具栏按钮（按钮 Press() 会同步阻塞，大数据量时卡几分钟）
    流程：okcd=&XXL → Enter → 轮询等对话框 → 确认格式 → 输入文件名 → 保存
    """
    print(f'  [INFO] 通过功能码 &XXL 异步触发导出...')
    try:
        session.findById('wnd[0]/tbar[0]/okcd').text = '&XXL'
        session.findById('wnd[0]').sendVKey(0)  # Enter，异步触发
    except Exception as e:
        print(f'  [WARN] 功能码触发失败: {e}，回退到工具栏按钮')
        export_spreadsheet(session, filename)
        return

    # 轮询等待对话框出现（异步，不阻塞）
    print(f'  [INFO] 等待对话框出现（最多 600 秒）...')
    waited = 0
    while waited < 600:
        time.sleep(10)
        waited += 10
        for wi in range(1, 5):
            try:
                session.findById(f'wnd[{wi}]')
                print(f'  [INFO] 等待 {waited}s 后检测到对话框 wnd[{wi}]')
                break
            except:
                continue
        else:
            print(f'  [INFO] 已等待 {waited}s...')
            continue
        break
    else:
        print(f'  [WARN] 等待超时，未检测到对话框')
        return

    # 处理格式选择对话框
    try:
        session.findById('wnd[1]/usr/radRB_1')
        print(f'  [INFO] 检测到格式选择对话框，确认默认格式')
        session.findById('wnd[1]/tbar[0]/btn[0]').press()
        time.sleep(3)
    except:
        pass

    # 输入文件名并保存
    for attempt in range(5):
        try:
            f = session.findById('wnd[1]/usr/ctxtDY_FILENAME')
            f.text = filename
            f.setFocus()
            f.caretPosition = len(filename)
            time.sleep(0.5)
            session.findById('wnd[1]/tbar[0]/btn[0]').press()
            time.sleep(3)
            print(f'  [INFO] 保存对话框已确认')
            return
        except:
            time.sleep(1)

    print(f'  [WARN] 保存对话框处理失败')


def export_spreadsheet(session, filename):
    """
    通过工具栏"电子表格"按钮导出
    流程：点击按钮 → 确认格式 → 输入文件名 → 保存
    """
    # 1. 按优先级搜索导出按钮（不同事务码按钮文字不同）
    #    优先级: 电子表格 > 本地文件 > Microsoft Excel > Spreadsheet
    export_keywords = ['电子表格', 'Microsoft Excel', '本地文件', 'Spreadsheet']
    found_btn = False
    for kw in export_keywords:
        try:
            tbar = session.findById('wnd[0]/tbar[1]')
            btn_count = tbar.Children.Count
        except:
            time.sleep(2)
            try:
                tbar = session.findById('wnd[0]/tbar[1]')
                btn_count = tbar.Children.Count
            except:
                continue
        for i in range(btn_count):
            try:
                tt = tbar.Children(i).Tooltip or ''
                if kw in tt:
                    print(f'  [INFO] 点击导出按钮: "{tt.strip()}"')
                    tbar.Children(i).Press()
                    found_btn = True
                    time.sleep(1)
                    break
            except:
                pass
        if found_btn:
            break
    if not found_btn:
        print('  [WARN] 未找到导出按钮，列出全部工具栏按钮:')
        try:
            tbar = session.findById('wnd[0]/tbar[1]')
            print(list_toolbar_buttons(tbar))
        except:
            pass
        return

    # 2. 检测对话框类型并处理
    time.sleep(1.5)
    # 诊断：列出所有打开的窗口
    wnd_ids = []
    for wi in range(10):
        try:
            session.findById(f'wnd[{wi}]')
            wnd_ids.append(wi)
        except:
            pass
    if wnd_ids:
        print(f'  [DEBUG] 当前打开窗口: wnd{list(wnd_ids)}')
    has_wnd1 = 1 in wnd_ids

    if has_wnd1:
        # 先检测对话框类型
        is_spool = False
        try:
            session.findById('wnd[1]/usr/subSUBSCREEN_STEPLOOP:SAPLSPO5:0150')
            is_spool = True
        except:
            pass

        if is_spool:
            # SAP 假脱机对话框：直接按 Enter 确认 → 弹出保存对话框
            # 注意：radio.select() 会卡住 COM，跳过格式选择直接用默认
            print('  [INFO] 检测到假脱机对话框，直接确认...')
            saved = False
            session.findById('wnd[1]/tbar[0]/btn[0]').press()
            time.sleep(3)
            # 现在应该弹出保存对话框了 (假脱机 → 保存对话框)
            for attempt in range(5):
                try:
                    f = session.findById('wnd[1]/usr/ctxtDY_FILENAME')
                    # 读取默认路径，只替换文件名不替换目录
                    default_path = f.text
                    print(f'  [DEBUG] SAP 默认保存路径: "{default_path}"')
                    # 只设文件名，让 SAP 用默认目录
                    f.text = filename
                    f.setFocus()
                    f.caretPosition = len(filename)
                    time.sleep(0.5)
                    session.findById('wnd[1]/tbar[0]/btn[0]').press()
                    time.sleep(3)
                    saved = True
                    print(f'  [INFO] 保存对话框已确认: {filename}')
                    break
                except:
                    time.sleep(1)
            if not saved:
                # 如果 DY_FILENAME 还没出现，尝试用 btn[0] 和 btn[11]
                for attempt in range(3):
                    try:
                        session.findById('wnd[1]/tbar[0]/btn[11]').press()
                        time.sleep(3)
                        saved = True
                        print(f'  [INFO] 使用 btn[11] 替代保存')
                        break
                    except:
                        try:
                            session.findById('wnd[1]/tbar[0]/btn[0]').press()
                            time.sleep(3)
                            saved = True
                            break
                        except:
                            time.sleep(1)
        else:
            # 非假脱机对话框：可能是格式选择或直接保存对话框
            try:
                # 如果是格式选择对话框，先确认格式
                session.findById('wnd[1]/usr/radRB_1')
                print('  [INFO] 检测到格式选择对话框，确认默认格式')
                session.findById('wnd[1]/tbar[0]/btn[0]').press()
                time.sleep(3)
            except:
                pass  # 已经是保存对话框，跳过

            # 输入文件名
            saved = False
            for attempt in range(5):
                try:
                    f = session.findById('wnd[1]/usr/ctxtDY_FILENAME')
                    f.text = filename
                    f.setFocus()
                    f.caretPosition = len(filename)
                    time.sleep(0.5)
                    session.findById('wnd[1]/tbar[0]/btn[0]').press()
                    time.sleep(3)
                    saved = True
                    print(f'  [INFO] 保存对话框已确认')
                    break
                except:
                    time.sleep(1)

            if not saved:
                try:
                    session.findById('wnd[1]/tbar[0]/btn[11]').press()
                    time.sleep(3)
                    saved = True
                except:
                    pass

        if not saved:
            print(f'  [WARN] 保存对话框未出现或已自动关闭')
            print(f'  [DEBUG] wnd[1] 对话框内容:')
            print(enum_dialog(session, 1))
    else:
        # 没有 wnd[1]，可能是慢速导出（如 Microsoft Excel），等待并轮询
        print(f'  [INFO] 无对话框弹出，等待 SAP 生成文件（最多 600 秒）...')
        waited = 0
        dialog_handled = False
        while waited < 600:
            time.sleep(10)
            waited += 10
            # 检查是否有对话框出现了
            dialog_found = False
            for wi in range(1, 5):
                try:
                    session.findById(f'wnd[{wi}]')
                    dialog_found = True
                    print(f'  [INFO] 等待 {waited}s 后检测到对话框 wnd[{wi}]')
                    # 尝试处理格式选择对话框
                    try:
                        session.findById('wnd[1]/usr/radRB_1')
                        print(f'  [INFO] 检测到格式选择对话框，确认默认格式')
                        session.findById('wnd[1]/tbar[0]/btn[0]').press()
                        time.sleep(2)
                    except:
                        pass
                    # 尝试输入文件名并保存
                    for fa in range(5):
                        try:
                            f = session.findById('wnd[1]/usr/ctxtDY_FILENAME')
                            f.text = filename
                            f.setFocus()
                            f.caretPosition = len(filename)
                            time.sleep(0.5)
                            session.findById('wnd[1]/tbar[0]/btn[0]').press()
                            time.sleep(3)
                            dialog_handled = True
                            print(f'  [INFO] 保存对话框已确认')
                            break
                        except:
                            time.sleep(1)
                    break
                except:
                    continue
            if dialog_found:
                break
            print(f'  [INFO] 已等待 {waited}s，继续...')
        if waited >= 600 and not dialog_handled:
            print(f'  [INFO] 等待超时，尝试文件收集...')


def collect_file(filename):
    """从 SAP 临时目录复制文件到项目目录，自动搜索多个可能位置"""
    dst = os.path.join(OUTPUT_DIR, filename)
    # 搜索多个可能的 SAP 下载目录
    search_dirs = [
        SAP_TEMP,
        os.path.expandvars(r'%USERPROFILE%\Documents'),
        os.path.expandvars(r'%USERPROFILE%\Downloads'),
        os.path.expandvars(r'%USERPROFILE%\Desktop'),
        r'C:\Users\Public\Documents',
        os.path.join(os.path.expandvars(r'%APPDATA%'), 'SAP'),
        os.path.join(PROJECT_DIR, '1.数据源'),
        PROJECT_DIR,
    ]
    found = False
    for search_dir in search_dirs:
        src = os.path.join(search_dir, filename)
        if os.path.exists(src):
            # 如果目标文件存在且被锁定，先尝试删除
            if os.path.exists(dst):
                try:
                    os.remove(dst)
                except:
                    # 删除失败则用时间戳重命名
                    ts = time.strftime('%H%M%S')
                    base, ext = os.path.splitext(filename)
                    dst = os.path.join(OUTPUT_DIR, f'{base}_{ts}{ext}')
            shutil.copy2(src, dst)
            size_kb = os.path.getsize(dst) / 1024
            print(f'  -> {dst} ({size_kb:.1f} KB) [来自 {search_dir}]')
            found = True
            break
    if not found:
        # 如果按文件名找不到，搜索 SAP_TEMP 下最新创建的 XLSX
        try:
            xlsx_files = [f for f in os.listdir(SAP_TEMP) if f.endswith('.XLSX')]
            if xlsx_files:
                latest = max(xlsx_files, key=lambda f: os.path.getmtime(os.path.join(SAP_TEMP, f)))
                src = os.path.join(SAP_TEMP, latest)
                shutil.copy2(src, dst)
                size_kb = os.path.getsize(dst) / 1024
                print(f'  -> {dst} ({size_kb:.1f} KB) [来自最新文件 {latest}]')
                found = True
        except:
            pass
    if not found:
        print(f'  [WARN] 未找到文件: {filename} (已搜索 {len(search_dirs)} 个目录)')
    return found


# ============================================================
# 各事务码导出函数
# ============================================================

def export_zppu008(session):
    """ZPPU008 — 拼混单数据"""
    name = 'ZPPU008 拼混单'
    filename = f'PINHUN_{TODAY}.XLSX'
    print('\n' + '=' * 50)
    print(f'  {name}')
    print(f'  {DATE_FROM} ~ {DATE_TO}')
    print('=' * 50)

    enter_tcode(session, 'ZPPU008')
    fill_field(session, 'S_WERKS-LOW', '1010')
    fill_field(session, 'S_GLTRP-LOW', DATE_FROM)
    fill_field(session, 'S_GLTRP-HIGH', DATE_TO)
    execute(session)
    change_layout(session, 2)
    export_alv(session, filename)
    collect_file(filename)
    print(f'  [OK] {name} 完成')


def export_zppr008_chanliang(session):
    """ZPPR008 — 产量数据（产量布局）"""
    name = 'ZPPR008 产量'
    filename = f'CHANLIANG_{TODAY}.XLSX'
    print('\n' + '=' * 50)
    print(f'  {name}')
    print(f'  {DATE_FROM} ~ {DATE_TO}')
    print('=' * 50)

    enter_tcode(session, 'ZPPR008')
    fill_field(session, 'S_BUDAT-LOW', DATE_FROM)
    fill_field(session, 'S_BUDAT-HIGH', DATE_TO)
    execute(session)
    change_layout(session, 10)
    export_alv(session, filename)
    collect_file(filename)
    print(f'  [OK] {name} 完成')


def export_zppr008_inter(session):
    """ZPPR008 — 染颜料关键中间体入库（产量布局，工厂 1010~1040）。

    与日常 CHANLIANG_ 分开，避免把 1020 氨氧化 / 1040 加氢产量混进染颜料日更。
    物料：AABI 干/潮 + AMBI + 邻苯二腈。
    """
    name = 'ZPPR008 中间体入库'
    filename = f'CHANLIANG_INTER_{TODAY}.XLSX'
    print('\n' + '=' * 50)
    print(f'  {name}')
    print(f'  工厂: 1010~1040')
    print(f'  物料: {", ".join(KEY_INTER_MATNRS)}')
    print(f'  {DATE_FROM} ~ {DATE_TO}')
    print('=' * 50)

    enter_tcode(session, 'ZPPR008')
    fill_field(session, 'S_BUDAT-LOW', DATE_FROM)
    fill_field(session, 'S_BUDAT-HIGH', DATE_TO)
    fill_field(session, 'S_WERKS-LOW', '1010')
    fill_field(session, 'S_WERKS-HIGH', '1040')
    _fill_matnr_multi(session, KEY_INTER_MATNRS)
    execute(session)
    change_layout(session, 10)
    export_alv(session, filename)
    collect_file(filename)
    print(f'  [OK] {name} 完成')


def export_zppr008_fahuo(session):
    """ZPPR008 — 发货数据（默认布局）"""
    name = 'ZPPR008 发货'
    filename = f'FAHUO_{TODAY}.XLSX'
    print('\n' + '=' * 50)
    print(f'  {name}')
    print(f'  {DATE_FROM} ~ {DATE_TO}')
    print('*' * 50)

    enter_tcode(session, 'ZPPR008')
    fill_field(session, 'S_BUDAT-LOW', DATE_FROM)
    fill_field(session, 'S_BUDAT-HIGH', DATE_TO)
    execute(session)
    # 不切换布局，用默认（发货视图）
    export_alv(session, filename)
    collect_file(filename)
    print(f'  [OK] {name} 完成')


def export_zsdr016(session):
    """ZSDR016 — 销售发货数据"""
    name = 'ZSDR016 销售发货'
    filename = f'XIAOSHOU_{TODAY}.XLSX'
    print('\n' + '=' * 50)
    print(f'  {name}')
    print(f'  销售组织: 1010,1110,1210,1310,5110')
    print(f'  {DATE_FROM} ~ {DATE_TO}')
    print('=' * 50)

    enter_tcode(session, 'ZSDR016')

    # 销售组织多选
    time.sleep(1)
    try:
        session.findById("wnd[0]/usr/btn%_S_VKORG_%_APP_%-VALU_PUSH").press()
        time.sleep(0.5)
        orgs = ['1010', '1110', '1210', '1310', '5110']
        for idx, org in enumerate(orgs):
            try:
                session.findById(
                    f'wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/'
                    f'ssubSCREEN_HEADER:SAPLALDB:3010/'
                    f'tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,{idx+1}]'
                ).text = org
            except:
                pass
        session.findById('wnd[1]/tbar[0]/btn[8]').press()
        time.sleep(0.5)
    except Exception as e:
        print(f'  [WARN] Sales org selection: {e}')

    fill_field(session, 'S_WADAT-LOW', DATE_FROM)
    fill_field(session, 'S_WADAT-HIGH', DATE_TO)
    execute(session)
    change_layout(session, 1)
    export_alv(session, filename)
    collect_file(filename)
    print(f'  [OK] {name} 完成')


def export_zppr013(session):
    """ZPPR013 — 库存报表（成品/半成品）

    布局选 CC（描述列 CCKUCUN，同一布局）；下游清洗按列头名映射。
    """
    name = 'ZPPR013 库存'
    filename = f'KUCUN_{TODAY}.XLSX'
    print('\n' + '=' * 50)
    print(f'  {name}')
    print(f'  工厂: 1010')
    print('  布局: CC（CCKUCUN）— 同一布局；找不到则回退原 row=5')
    print('=' * 50)

    enter_tcode(session, 'ZPPR013')
    fill_field(session, 'S_WERKS-LOW', '1010')
    execute(session)

    # ZPPR013 执行后有中间确认弹窗
    time.sleep(1)
    try:
        session.findById('wnd[1]/tbar[0]/btn[0]').press()
        time.sleep(1)
    except:
        pass

    # 同一布局两列：键名 CC、描述 CCKUCUN（不是两套布局）
    change_layout(session, layout_row=5, layout_name=['CCKUCUN', 'CC'])
    export_alv(session, filename)
    collect_file(filename)
    # 表头自检
    try:
        from openpyxl import load_workbook
        dest = os.path.join(OUTPUT_DIR, filename)
        if not os.path.exists(dest):
            raise FileNotFoundError(dest)
        wb = load_workbook(dest, read_only=True, data_only=True)
        hs = [str(x).strip() if x is not None else '' for x in next(wb.active.iter_rows(values_only=True, max_row=1))]
        wb.close()
        print(f'  [INFO] 导出列数={len([h for h in hs if h])}')
        for key in ('船样数量', '七彩成品库存', '鞍山成品总和', '七彩成品可用库存'):
            mark = 'Y' if key in hs else 'N'
            print(f'  [CHECK] {key}: {mark}')
        if '船样数量' not in hs:
            print('  [WARN] 未见到「船样数量」列：请确认已选中布局 CC（CCKUCUN）')
    except Exception as e:
        print(f'  [WARN] 表头自检跳过: {e}')
    print(f'  [OK] {name} 完成')


# 深挖库位：8301+4101 对齐真正可用；4301 计入鞍山/七彩非限制（匹配时再踢）
ZMMR001_DEEP_LGORTS = ['8301', '4101', '4301']

# 原料监控库位：来自《原料安全库存》Sheet1「原料库存」列（与 Z400/Z500 深挖库位分开）
ZMMR001_Z100_LGORTS = [
    '1101', '1102', '1103', '1104', '1105',
    '1201', '1302', '1303', '2101', '8301', '8302',
]

# 染颜料关键中间体物料（AABI 干品/AX0903/潮品 + BI + AMBI + 邻苯 MZ30010/MZ30012）
# 邻苯 MZ30015 不导出、不统计
# AABI 专用：评估类 *（一次导全评估类），含天正 Z500；不再拆 Z100/Z500 两份
AABI_MATNRS = [
    '1200000000880',  # AX0900 AABI 干品
    '1200000000886',  # AX0903
    '1200000000885',  # MAX0900 AABI 潮品
    '2200000040520',  # AXH6401 BI
]
AABI_Z100_MATNRS = AABI_MATNRS  # 兼容旧引用
KEY_INTER_MATNRS = AABI_MATNRS + [
    '1200000020720',  # MZ90330 AMBI
    '1200000020721',  # MZ90330 受托加工
    '2100000020020',  # MZ30010 邻苯二腈
    '2100000020110',  # MZ30012 邻苯二腈 AT0100
]


def _clear_select_option(session, field_prefix):
    """清空选择屏幕上的单个 select-option（含多值/区间），避免上次导出残留。"""
    fill_field(session, f'{field_prefix}-LOW', '')
    fill_field(session, f'{field_prefix}-HIGH', '')
    time.sleep(0.3)
    try:
        session.findById(f"wnd[0]/usr/btn%_{field_prefix}_%_APP_%-VALU_PUSH").press()
        time.sleep(0.5)
        # 单值 / 区间 / 排除 等页签都清一遍（残留常藏在区间页）
        for tab in ('tabpSIVA', 'tabpINTL', 'tabpNOSI', 'tabpNEIN'):
            try:
                session.findById(f'wnd[1]/usr/tabsTAB_STRIP/{tab}').select()
                time.sleep(0.2)
            except Exception:
                continue
            try:
                session.findById('wnd[1]/tbar[0]/btn[16]').press()  # 全部删除
                time.sleep(0.2)
            except Exception:
                pass
        try:
            # 回到单值页再确认
            session.findById('wnd[1]/usr/tabsTAB_STRIP/tabpSIVA').select()
        except Exception:
            pass
        try:
            session.findById('wnd[1]/tbar[0]/btn[8]').press()  # 采用
            time.sleep(0.3)
        except Exception:
            try:
                session.findById('wnd[1]/tbar[0]/btn[12]').press()
            except Exception:
                pass
        fill_field(session, f'{field_prefix}-LOW', '')
        fill_field(session, f'{field_prefix}-HIGH', '')
        print(f'  [INFO] 已清空 {field_prefix} 多值/区间')
    except Exception as e:
        print(f'  [WARN] Clear {field_prefix} multi-select: {e}')


def _fill_matnr_multi(session, matnrs):
    """物料编码多选。对照 Script12：LOW 填第一个，多值弹窗从第 2 行起补其余。"""
    if not matnrs:
        return
    fill_field(session, 'S_MATNR-LOW', matnrs[0])
    if len(matnrs) < 2:
        return
    time.sleep(1)
    try:
        session.findById("wnd[0]/usr/btn%_S_MATNR_%_APP_%-VALU_PUSH").press()
        time.sleep(0.5)
        # 弹窗第 0 行会带上 LOW；其余从行 1 起写（与销售组织/库位多选一致）
        for offset, mat in enumerate(matnrs[1:], start=1):
            session.findById(
                'wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/'
                'ssubSCREEN_HEADER:SAPLALDB:3010/'
                f'tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,{offset}]'
            ).text = mat
        session.findById('wnd[1]/tbar[0]/btn[8]').press()
        time.sleep(0.5)
    except Exception as e:
        print(f'  [WARN] Material multi-select: {e}')


def _fill_lgort_multi(session, lgorts):
    """库存地点多选弹窗填写。"""
    if not lgorts:
        return
    time.sleep(1)
    try:
        session.findById("wnd[0]/usr/btn%_S_LGORT_%_APP_%-VALU_PUSH").press()
        time.sleep(0.5)
        for idx, lgort in enumerate(lgorts):
            session.findById(
                'wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/'
                'ssubSCREEN_HEADER:SAPLALDB:3010/'
                f'tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,{idx+1}]'
            ).text = lgort
        session.findById('wnd[1]/tbar[0]/btn[8]').press()
        time.sleep(0.5)
    except Exception as e:
        print(f'  [WARN] Storage location selection: {e}')


def _lgort_to_ranges(lgorts):
    """把离散库位压成 LOW-HIGH 区间，减少多选行数（可见行通常不足 10）。"""
    nums = []
    for g in lgorts:
        s = str(g).strip()
        if s.isdigit():
            nums.append(s)
    nums = sorted(set(nums), key=lambda x: (len(x), x))
    if not nums:
        return []
    ranges = []
    start = prev = nums[0]
    for cur in nums[1:]:
        if len(cur) == len(prev) and int(cur) == int(prev) + 1:
            prev = cur
            continue
        ranges.append((start, prev if prev != start else ''))
        start = prev = cur
    ranges.append((start, prev if prev != start else ''))
    return ranges


def _fill_lgort_ranges(session, lgorts):
    """逐库位写入多选（不依赖 HIGH 区间；可见行不够时插行）。"""
    vals = [str(g).strip() for g in (lgorts or []) if str(g).strip()]
    if not vals:
        return
    time.sleep(1)
    session.findById("wnd[0]/usr/btn%_S_LGORT_%_APP_%-VALU_PUSH").press()
    time.sleep(0.5)
    try:
        session.findById('wnd[1]/tbar[0]/btn[16]').press()
        time.sleep(0.3)
    except Exception:
        pass
    base = (
        'wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/'
        'ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/'
    )
    for idx, lgort in enumerate(vals):
        # 行不够时尝试插行（常见工具栏 btn[13]）
        wrote = False
        for _try in range(3):
            try:
                session.findById(base + f'ctxtRSCSEL_255-SLOW_I[1,{idx}]').text = lgort
                wrote = True
                break
            except Exception:
                try:
                    session.findById('wnd[1]/tbar[0]/btn[13]').press()
                    time.sleep(0.15)
                except Exception:
                    pass
        if not wrote:
            # 回退：与深挖一致从第 1 行起写（最多约 7~8 个可见行）
            try:
                session.findById(base + f'ctxtRSCSEL_255-SLOW_I[1,{idx + 1}]').text = lgort
                wrote = True
            except Exception as e:
                print(f'  [WARN] 库位写入失败 {lgort} @row{idx}: {e}')
                break
    session.findById('wnd[1]/tbar[0]/btn[8]').press()
    time.sleep(0.5)
    print(f'  [INFO] 库位条件(逐值): {"+".join(vals)}')


def _export_zmmr001_deep_bklas(session, bklas, filename, lgorts=None, lgort_mode='deep',
                               layout_row=47, layout_name=None):
    """ZMMR001 单评估类导出（工厂1010 + 指定库位）。

    评估类分开查，避免 Z400+Z500+Z100 同一次 ALV 过大过慢；
    Z400/Z500 下游合并进库存报表「（四）ZMMR001」；Z100 供原料监控单独使用。
    lgort_mode:
      - deep: 沿用深挖三库位写法（Z400/Z500）
      - ranges: 多库位逐值写入
      - none: 不限库位（仅评估类；下游清洗）
    """
    locs = list(lgorts) if lgorts is not None else list(ZMMR001_DEEP_LGORTS)
    name = f'ZMMR001 库存({bklas})'
    print('\n' + '=' * 50)
    print(f'  {name}')
    print(f'  工厂: 1010, 评估类: {bklas}（单独查询）')
    if lgort_mode == 'none' or not locs:
        print('  库位: *（不限，下游再按原料监控库位过滤）')
    else:
        print(f'  库位: {"+".join(locs)}')
    print('=' * 50)

    enter_tcode(session, 'ZMMR001')
    # 清掉上一笔（AABI/中间体/库位）残留多值，否则深挖会串条件
    _clear_select_option(session, 'S_MATNR')
    _clear_select_option(session, 'S_LGORT')
    fill_field(session, 'S_WERKS-LOW', '1010')
    fill_field(session, 'S_WERKS-HIGH', '')
    fill_field(session, 'S_BKLAS-LOW', bklas)
    fill_field(session, 'S_BKLAS-HIGH', '')
    fill_field(session, 'S_LGORT-LOW', '')
    fill_field(session, 'S_LGORT-HIGH', '')
    if lgort_mode == 'ranges' and locs:
        _fill_lgort_ranges(session, locs)
    elif lgort_mode != 'none' and locs:
        _fill_lgort_multi(session, locs)

    execute(session)
    change_layout(session, layout_row=layout_row, layout_name=layout_name)
    export_alv(session, filename)
    collect_file(filename)
    print(f'  [OK] {name} 完成')


def export_zmmr001_aabi(session):
    """ZMMR001 — AABI/BI 专用（一份）。

    工厂 1010~1899，评估类 *（全评估类，含原 Z100 七彩/新利 + Z500 天正），
    物料：AX0900 / AX0903 / MAX0900 / AXH6401(BI)。
    文件名日更 AABI_MMDD.XLSX（不再拆 Z100/Z500）。
    """
    filename = f'AABI_{TODAY}.XLSX'
    title = 'ZMMR001 AABI/BI库存(评估类*)'
    print('\n' + '=' * 50)
    print(f'  {title}')
    print(f'  工厂: 1010~1899, 评估类: *')
    print(f'  物料: {", ".join(AABI_MATNRS)}')
    print('=' * 50)

    enter_tcode(session, 'ZMMR001')
    fill_field(session, 'S_WERKS-LOW', '1010')
    fill_field(session, 'S_WERKS-HIGH', '1899')
    fill_field(session, 'S_BKLAS-LOW', '*')
    _fill_matnr_multi(session, AABI_MATNRS)
    execute(session)
    change_layout(session, 47)
    export_alv(session, filename)
    collect_file(filename)
    print(f'  [OK] {title} 完成')


def export_zmmr001_z100_aabi(session):
    """兼容旧命令名 → 统一 AABI/BI 导出。"""
    export_zmmr001_aabi(session)


def export_zmmr001_z500_aabi(session):
    """兼容旧命令名 → 统一 AABI/BI 导出（已与 Z100 合并，不再单独导）。"""
    print('  [INFO] ZMMR001_Z500_AABI 已合并进 ZMMR001_AABI，跳过重复导出')


def export_zmmr001_z400(session):
    """ZMMR001 — 产成品评估类 Z400（库位 8301+4101+4301）"""
    _export_zmmr001_deep_bklas(session, 'Z400', f'ZHONGJT_Z400_{TODAY}.XLSX')


def export_zmmr001_z500(session):
    """ZMMR001 — 半成品评估类 Z500（库位 8301+4101+4301）"""
    _export_zmmr001_deep_bklas(session, 'Z500', f'ZHONGJT_Z500_{TODAY}.XLSX')


def export_zmmr001_z100(session):
    """ZMMR001 — 原料监控评估类 Z100（不与 Z400/Z500 混导）。

    不限库位全量导出；监控库位在 build-data 侧按 ZMMR001_Z100_LGORTS 过滤。
    布局：VARIANT=KC / 描述含 cccc（找不到则回退最后一行）。
    """
    _export_zmmr001_deep_bklas(
        session,
        'Z100',
        f'YUANLIAO_Z100_{TODAY}.XLSX',
        lgorts=[],
        lgort_mode='none',
        layout_row='last',
        layout_name=['KC', 'cccc', 'CCCC'],
    )
    print(f'  [INFO] 监控库位下游过滤: {"+".join(ZMMR001_Z100_LGORTS)}')


def export_zmmr001(session):
    """ZMMR001 — 中间体库存报表 (评估类 Z300, 工厂1010~1040)"""
    name = 'ZMMR001 中间体库存(Z300)'
    filename = f'ZHONGJT_{TODAY}.XLSX'
    print('\n' + '=' * 50)
    print(f'  {name}')
    print(f'  工厂: 1010~1040, 评估类: Z300, 库位: 2101/8301/8302')
    print('=' * 50)

    enter_tcode(session, 'ZMMR001')
    fill_field(session, 'S_WERKS-LOW', '1010')
    fill_field(session, 'S_WERKS-HIGH', '1040')
    # 评估类: Z300（录制中通过 F4 搜索帮助选中 lbl[8,22]）
    fill_field(session, 'S_BKLAS-LOW', 'Z300')

    # 库存地点多选
    time.sleep(1)
    try:
        session.findById("wnd[0]/usr/btn%_S_LGORT_%_APP_%-VALU_PUSH").press()
        time.sleep(0.5)
        lgorts = ['2101', '8301', '8302']
        for idx, lgort in enumerate(lgorts):
            try:
                session.findById(
                    f'wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/'
                    f'ssubSCREEN_HEADER:SAPLALDB:3010/'
                    f'tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,{idx+1}]'
                ).text = lgort
            except:
                pass
        session.findById('wnd[1]/tbar[0]/btn[8]').press()
        time.sleep(0.5)
    except Exception as e:
        print(f'  [WARN] Storage location selection: {e}')

    execute(session)
    change_layout(session, 47)
    export_alv(session, filename)
    collect_file(filename)
    print(f'  [OK] {name} 完成')


# ============================================================
# MAIN
# ============================================================
TCodes = {
    'ZPPU008': export_zppu008,
    'ZPPR008_CL': export_zppr008_chanliang,
    'ZPPR008_FH': export_zppr008_fahuo,
    'ZPPR008_INTER': export_zppr008_inter,
    'ZSDR016': export_zsdr016,
    'ZPPR013': export_zppr013,
    'ZMMR001': export_zmmr001,
    'ZMMR001_AABI': export_zmmr001_aabi,
    'ZMMR001_Z100_AABI': export_zmmr001_z100_aabi,
    'ZMMR001_Z500_AABI': export_zmmr001_z500_aabi,
    'ZMMR001_Z400': export_zmmr001_z400,
    'ZMMR001_Z500': export_zmmr001_z500,
    'ZMMR001_Z100': export_zmmr001_z100,
}

# 日常默认：不含 Z400/Z500（太慢；真正可用改专项按需导）
DEFAULT_TCODE_ORDER = [
    'ZPPU008',
    'ZPPR008_CL',
    'ZPPR008_FH',
    'ZPPR008_INTER',      # 加氢/氨氧化入库，与 CHANLIANG_ 分开
    'ZSDR016',
    'ZPPR013',
    'ZMMR001',            # 中间体 Z300：AMBI / 邻苯 / MAX0900 潮品
    'ZMMR001_AABI',       # AABI+BI（评估类*，一份含七彩/新利/天正）
    'ZMMR001_Z100',       # 原料监控 Z100（全库位，布局 KC/ccccc；下游按监控库位清洗）
]

# 专项深挖：评估类分开、库位全套
DEEP_Z400_Z500_ORDER = ['ZMMR001_Z400', 'ZMMR001_Z500']

# 显式基础集（与默认相同；保留 BASE 兼容旧命令）
BASE_TCODE_ORDER = list(DEFAULT_TCODE_ORDER)


def run_export_targets(session, targets, required_user=None):
    for code in targets:
        func = TCodes[code]
        try:
            func(session)
        except Exception as e:
            err_msg = str(e)
            print(f'  [FAIL] {func.__name__}: {err_msg}')
            # COM 断连则重连
            if '断开' in err_msg or 'RPC' in err_msg or 'disconnected' in err_msg.lower():
                print(f'  [INFO] COM 已断开，尝试重连 SAP...')
                try:
                    session = connect_sap(required_user, env_keys=("SAP_EXPORT_USER",))
                    print(f'  [OK] 已重连')
                except Exception as re:
                    print(f'  [FAIL] 重连失败: {re}')
                    break


def main():
    cli_user, list_only, rest = _parse_cli(sys.argv[1:])

    print('=' * 50)
    print('  供应链数据 — SAP 自动导出')
    print(f'  时间: {time.strftime("%Y-%m-%d %H:%M:%S")}')
    print(f'  输出: {OUTPUT_DIR}')
    print('=' * 50)

    # 关闭 SAP GUI 脚本安全弹窗（仅通知设置，不影响脚本功能）
    suppress_sap_security_popups()

    if list_only:
        try:
            sessions = list_sap_sessions()
        except Exception as e:
            print(f'  [FAIL] {e}')
            sys.exit(1)
        if not sessions:
            print('  (无活跃会话)')
            sys.exit(1)
        print('  当前已登录:')
        for s in sessions:
            print(
                f"    [{s['conn_index']}.{s['session_index']}] "
                f"{s['user']} @ {s['system']} / {s['client']}"
            )
        sys.exit(0)

    # 连接 SAP（未指定 --user / SAP_EXPORT_USER 时与原来一样用第一个会话）
    try:
        session = connect_sap(cli_user, env_keys=("SAP_EXPORT_USER",))
        print(f'  [OK] 已连接 SAP, 用户: {session.info.User}')
    except Exception as e:
        print(f'  [FAIL] 连接失败: {e}')
        sys.exit(1)

    active_user = cli_user or (session.info.User if session else None)

    # 确定要导出哪些（支持一次传多个事务码，同一会话顺序执行）
    if rest:
        upper0 = str(rest[0]).upper()
        if len(rest) == 1 and upper0 == 'ALL':
            run_export_targets(session, list(TCodes.keys()), required_user=active_user)
        elif len(rest) == 1 and upper0 == 'BASE':
            run_export_targets(session, BASE_TCODE_ORDER, required_user=active_user)
        elif len(rest) == 1 and upper0 in ('ZMMR001_Z400_Z500', 'Z400_Z500', 'DEEP'):
            print('  [INFO] 深挖：Z400 / Z500 评估类分开导出，库位均为 8301+4101+4301')
            run_export_targets(session, DEEP_Z400_Z500_ORDER, required_user=active_user)
        elif all(t in TCodes for t in rest):
            run_export_targets(session, rest, required_user=active_user)
        else:
            bad = [t for t in rest if t not in TCodes]
            print(f'未知事务码: {bad}')
            print(f'可选: {list(TCodes.keys())} / ALL / BASE / ZMMR001_Z400_Z500 / ZMMR001_Z100')
            sys.exit(1)
    else:
        print('  [INFO] 默认日常导出（不含 Z400/Z500）。含原料 Z100；真正可用请跑：一键导出Z400Z500并更新库存报表auto.bat')
        run_export_targets(session, DEFAULT_TCODE_ORDER, required_user=active_user)

    print('\n' + '=' * 50)
    print(f'  完成！文件输出目录: {OUTPUT_DIR}')
    print('=' * 50)

    # 列出导出文件
    files = os.listdir(OUTPUT_DIR)
    if files:
        print('  已导出文件:')
        for f in sorted(files):
            if f.endswith('.XLSX'):
                print(f'    {f}')
    else:
        print('  (无文件)')


if __name__ == '__main__':
    main()
