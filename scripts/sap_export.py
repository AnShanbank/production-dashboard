# -*- coding: utf-8 -*-
"""
SAP 数据自动导出脚本
用法：py sap_export.py [事务码]
      py sap_export.py              # 导出全部
      py sap_export.py ZPPU008      # 只导出拼混单
"""
import sys, io, os, time, shutil
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

import win32com.client

# ============================================================
# 配置
# ============================================================
PROJECT_DIR = r'D:\曹金裕\供应链生产预警系统'
SAP_TEMP = r'C:\TEMP'                              # SAP 默认下载目录
OUTPUT_DIR = os.path.join(PROJECT_DIR, r'1.数据源\SAP导出')
os.makedirs(OUTPUT_DIR, exist_ok=True)

TODAY = time.strftime('%m%d')
DATE_FROM = '2026.01.01'
DATE_TO = time.strftime('%Y.%m.%d')


def connect_sap():
    """连接 SAP GUI"""
    sap = win32com.client.GetObject('SAPGUI')
    app = sap.GetScriptingEngine
    conn = app.Children(0)
    session = conn.Children(0)
    return session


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


def change_layout(session, layout_row):
    """切换 ALV 布局变式"""
    try:
        session.findById('wnd[0]/tbar[1]/btn[33]').press()
        time.sleep(1)
        grid = session.findById(
            'wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/'
            'cntlD500_CONTAINER/shellcont/shell'
        )
        grid.setCurrentCell(layout_row, 'TEXT')
        grid.selectedRows = str(layout_row)
        grid.clickCurrentCell()  # 必须用 () 调用
        time.sleep(1.5)
    except:
        pass
    finally:
        # 确保布局弹窗关闭
        for _ in range(3):
            try:
                session.findById('wnd[1]').close()
                time.sleep(0.3)
            except:
                break
        time.sleep(0.5)


def export_spreadsheet(session, filename):
    """
    通过工具栏"电子表格"按钮导出
    流程：点击按钮 → 确认格式 → 输入文件名 → 保存
    """
    # 1. 找到并点击"电子表格"按钮
    tbar = session.findById('wnd[0]/tbar[1]')
    for i in range(tbar.Children.Count):
        try:
            tt = tbar.Children(i).Tooltip
            if tt and ('电子表格' in tt or 'Spreadsheet' in tt):
                tbar.Children(i).Press()
                time.sleep(1)
                break
        except:
            pass

    # 2. 检测对话框类型并处理
    time.sleep(1.5)
    try:
        # 如果是格式选择对话框，先确认格式
        session.findById('wnd[1]/usr/radRB_1')
        session.findById('wnd[1]/tbar[0]/btn[0]').press()
        time.sleep(2)
    except:
        pass  # 已经是保存对话框，跳过

    # 3. 输入文件名（必须 setFocus + caretPosition 才生效）
    for attempt in range(3):
        try:
            f = session.findById('wnd[1]/usr/ctxtDY_FILENAME')
            f.text = filename
            f.setFocus()
            f.caretPosition = len(filename)
            time.sleep(0.5)
            break
        except:
            time.sleep(1)

    # 4. 确认保存
    session.findById('wnd[1]/tbar[0]/btn[0]').press()
    time.sleep(3)


def collect_file(filename):
    """从 SAP 临时目录复制文件到项目目录"""
    src = os.path.join(SAP_TEMP, filename)
    dst = os.path.join(OUTPUT_DIR, filename)
    if os.path.exists(src):
        shutil.copy2(src, dst)
        size_kb = os.path.getsize(dst) / 1024
        print(f'  -> {dst} ({size_kb:.1f} KB)')
        return True
    else:
        print(f'  [WARN] File not found: {src}')
        return False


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
    export_spreadsheet(session, filename)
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
    export_spreadsheet(session, filename)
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
    export_spreadsheet(session, filename)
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
    export_spreadsheet(session, filename)
    collect_file(filename)
    print(f'  [OK] {name} 完成')


def export_zppr013(session):
    """ZPPR013 — 库存报表（成品/半成品）"""
    name = 'ZPPR013 库存'
    filename = f'KUCUN_{TODAY}.XLSX'
    print('\n' + '=' * 50)
    print(f'  {name}')
    print(f'  工厂: 1010')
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

    change_layout(session, 5)
    export_spreadsheet(session, filename)
    collect_file(filename)
    print(f'  [OK] {name} 完成')


def export_zmmr001(session):
    """ZMMR001 — 中间体库存报表"""
    name = 'ZMMR001 中间体库存'
    filename = f'ZHONGJT_{TODAY}.XLSX'
    print('\n' + '=' * 50)
    print(f'  {name}')
    print(f'  工厂: 1010~1040, 库位: 2101/8301/8302')
    print('=' * 50)

    enter_tcode(session, 'ZMMR001')
    fill_field(session, 'S_WERKS-LOW', '1010')
    fill_field(session, 'S_WERKS-HIGH', '1040')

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
    export_spreadsheet(session, filename)
    collect_file(filename)
    print(f'  [OK] {name} 完成')


def export_zmmr001_z400(session):
    """ZMMR001 — 中间体库存报表 (评估类 Z400)"""
    name = 'ZMMR001 中间体库存(Z400)'
    filename = f'ZHONGJT_Z400_{TODAY}.XLSX'
    print('\n' + '=' * 50)
    print(f'  {name}')
    print(f'  工厂: 1010, 评估类: Z400, 库位: 8302')
    print('=' * 50)

    enter_tcode(session, 'ZMMR001')
    fill_field(session, 'S_WERKS-LOW', '1010')
    fill_field(session, 'S_BKLAS-LOW', 'Z400')

    # 库存地点多选 (8302)
    time.sleep(1)
    try:
        session.findById("wnd[0]/usr/btn%_S_LGORT_%_APP_%-VALU_PUSH").press()
        time.sleep(0.5)
        session.findById(
            'wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/'
            'ssubSCREEN_HEADER:SAPLALDB:3010/'
            'tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]'
        ).text = '8302'
        session.findById('wnd[1]/tbar[0]/btn[8]').press()
        time.sleep(0.5)
    except Exception as e:
        print(f'  [WARN] Storage location selection: {e}')

    execute(session)
    change_layout(session, 47)
    export_spreadsheet(session, filename)
    collect_file(filename)
    print(f'  [OK] {name} 完成')


# ============================================================
# MAIN
# ============================================================
TCodes = {
    'ZPPU008': export_zppu008,
    'ZPPR008_CL': export_zppr008_chanliang,
    'ZPPR008_FH': export_zppr008_fahuo,
    'ZSDR016': export_zsdr016,
    'ZPPR013': export_zppr013,
    'ZMMR001': export_zmmr001,
    'ZMMR001_Z400': export_zmmr001_z400,
}


def main():
    print('=' * 50)
    print('  供应链数据 — SAP 自动导出')
    print(f'  时间: {time.strftime("%Y-%m-%d %H:%M:%S")}')
    print(f'  输出: {OUTPUT_DIR}')
    print('=' * 50)

    # 连接 SAP
    try:
        session = connect_sap()
        print(f'  [OK] 已连接 SAP, 用户: {session.info.User}')
    except Exception as e:
        print(f'  [FAIL] 连接失败: {e}')
        sys.exit(1)

    # 确定要导出哪些
    target = sys.argv[1] if len(sys.argv) > 1 else None

    if target:
        if target in TCodes:
            TCodes[target](session)
        else:
            print(f'未知事务码: {target}')
            print(f'可选: {list(TCodes.keys())} / ALL')
            sys.exit(1)
    else:
        # 全部导出
        for func in TCodes.values():
            try:
                func(session)
            except Exception as e:
                print(f'  [FAIL] {func.__name__}: {e}')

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
