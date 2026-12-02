# -*- coding: utf-8 -*-
"""
SAP 导出测试 — 通过生成 VBS 脚本并调用 cscript 执行
此方案与手动录制完全兼容，避免 Python COM 调用差异
"""
import sys, io, os, subprocess, tempfile, time
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

PROJECT_DIR = r'D:\曹金裕\供应链生产预警系统'
OUTPUT_DIR = os.path.join(PROJECT_DIR, r'1.数据源\SAP导出')
os.makedirs(OUTPUT_DIR, exist_ok=True)
DATE_FROM = os.environ.get('SAP_DATE_FROM') or (time.strftime('%Y') + '.01.01')
DATE_TO = os.environ.get('SAP_DATE_TO') or time.strftime('%Y.%m.%d')

# ============================================================
# VBS 模板 — 与 SAP 录制格式完全一致
# ============================================================
VBS_TEMPLATE = r'''If Not IsObject(application) Then
   Set SapGuiAuto  = GetObject("SAPGUI")
   Set application = SapGuiAuto.GetScriptingEngine
End If
If Not IsObject(connection) Then
   Set connection = application.Children(0)
End If
If Not IsObject(session) Then
   Set session    = connection.Children(0)
End If
If IsObject(WScript) Then
   WScript.ConnectObject session,     "on"
   WScript.ConnectObject application, "on"
End If

session.findById("wnd[0]/tbar[0]/okcd").text = "/n{tcode}"
session.findById("wnd[0]").sendVKey 0

{body}

' ====== EXPORT (common for all) ======
' Right-click any cell to open context menu, then export
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").setCurrentCell 0,"{first_col}"
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").contextMenu
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").selectContextMenuItem "&XXL"
session.findById("wnd[1]/tbar[0]/btn[0]").press
session.findById("wnd[1]/usr/ctxtDY_FILENAME").text = "{filename}"
session.findById("wnd[1]/tbar[0]/btn[0]").press
'''


def run_vbs(tcode, body, filename, first_col="TEXT", timeout=60):
    """生成 VBS 并执行"""
    vbs_content = VBS_TEMPLATE.format(tcode=tcode, body=body, filename=filename, first_col=first_col)
    vbs_path = os.path.join(tempfile.gettempdir(), f'sap_{tcode}.vbs')
    with open(vbs_path, 'w', encoding='utf-8') as f:
        f.write(vbs_content)

    print(f"   Running VBS: {vbs_path}")
    result = subprocess.run(['cscript', '//Nologo', vbs_path],
                          capture_output=True, text=True, timeout=timeout,
                          cwd=OUTPUT_DIR)
    if result.returncode != 0:
        print(f"   [WARN] VBS stderr: {result.stderr}")
    return result.returncode == 0


def test_zppu008():
    """ZPPU008: 拼混单"""
    print("=" * 50)
    print("ZPPU008 — 拼混单导出测试")
    print("=" * 50)

    body = f'''session.findById("wnd[0]/usr/ctxtS_WERKS-LOW").text = "1010"
session.findById("wnd[0]/usr/ctxtS_GLTRP-LOW").text = "{DATE_FROM}"
session.findById("wnd[0]/usr/ctxtS_GLTRP-HIGH").text = "{DATE_TO}"
session.findById("wnd[0]/tbar[1]/btn[8]").press

' Change layout
session.findById("wnd[0]/tbar[1]/btn[33]").press
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").setCurrentCell 2,"TEXT"
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").selectedRows = "2"
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").clickCurrentCell
'''

    ok = run_vbs("ZPPU008", body, "PINHUN_TEST.XLSX", first_col="CHARG")
    if ok:
        print("   [OK] ZPPU008 export triggered")
        print(f"   Check: {OUTPUT_DIR}\\PINHUN_TEST.XLSX")
    else:
        print("   [FAIL] ZPPU008 export failed")
    return ok


def test_zppr008_chanliang():
    """ZPPR008: 产量数据"""
    print("\n" + "=" * 50)
    print("ZPPR008 — 产量数据导出测试")
    print("=" * 50)

    body = f'''session.findById("wnd[0]/usr/ctxtS_BUDAT-LOW").text = "{DATE_FROM}"
session.findById("wnd[0]/usr/ctxtS_BUDAT-HIGH").text = "{DATE_TO}"
session.findById("wnd[0]/tbar[1]/btn[8]").press

' Change layout (row 10 = production)
session.findById("wnd[0]/tbar[1]/btn[33]").press
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").setCurrentCell 10,"TEXT"
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").selectedRows = "10"
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").clickCurrentCell
'''

    ok = run_vbs("ZPPR008", body, "CHANLIANG_TEST.XLSX", first_col="ERFMG")
    if ok:
        print("   [OK] ZPPR008 (production) export triggered")
    else:
        print("   [FAIL] ZPPR008 (production) export failed")
    return ok


def test_zppr008_fahuo():
    """ZPPR008: 发货数据（默认布局）"""
    print("\n" + "=" * 50)
    print("ZPPR008 — 发货数据导出测试")
    print("=" * 50)

    body = f'''session.findById("wnd[0]/usr/ctxtS_BUDAT-LOW").text = "{DATE_FROM}"
session.findById("wnd[0]/usr/ctxtS_BUDAT-HIGH").text = "{DATE_TO}"
session.findById("wnd[0]/tbar[1]/btn[8]").press
'''

    ok = run_vbs("ZPPR008", body, "FAHUO_TEST.XLSX", first_col="TEXT")
    if ok:
        print("   [OK] ZPPR008 (shipment) export triggered")
    else:
        print("   [FAIL] ZPPR008 (shipment) export failed")
    return ok


def test_zsdr016():
    """ZSDR016: 销售发货数据"""
    print("\n" + "=" * 50)
    print("ZSDR016 — 销售发货数据导出测试")
    print("=" * 50)

    body = f'''session.findById("wnd[0]/usr/btn%_S_VKORG_%_APP_%-VALU_PUSH").press
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").text = "1010"
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,2]").text = "1110"
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,3]").text = "1210"
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,4]").text = "1310"
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,5]").text = "5110"
session.findById("wnd[1]/tbar[0]/btn[8]").press

session.findById("wnd[0]/usr/ctxtS_WADAT-LOW").text = "{DATE_FROM}"
session.findById("wnd[0]/usr/ctxtS_WADAT-HIGH").text = "{DATE_TO}"
session.findById("wnd[0]/tbar[1]/btn[8]").press

' Change layout
session.findById("wnd[0]/tbar[1]/btn[33]").press
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").setCurrentCell 1,"TEXT"
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").selectedRows = "1"
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").clickCurrentCell
'''

    ok = run_vbs("ZSDR016", body, "XIAOSHOU_TEST.XLSX", first_col="ZBEZEI_M1T")
    if ok:
        print("   [OK] ZSDR016 export triggered")
    else:
        print("   [FAIL] ZSDR016 export failed")
    return ok


if __name__ == '__main__':
    print("SAP Auto Export Test (VBS-based)")
    print(f"Output dir: {OUTPUT_DIR}")
    print(f"SAP user: checking...")

    # Quick connection check
    try:
        import win32com.client
        SapGuiAuto = win32com.client.GetObject("SAPGUI")
        app = SapGuiAuto.GetScriptingEngine
        conn = app.Children(0)
        session = conn.Children(0)
        print(f"   [OK] SAP connected, user: {session.info.User}")
    except Exception as e:
        print(f"   [FAIL] Cannot connect to SAP: {e}")
        print("   Make sure SAP GUI is running and logged in")
        sys.exit(1)

    # Run tests one by one
    results = []
    results.append(("ZPPU008 拼混单", test_zppu008()))
    results.append(("ZPPR008 产量", test_zppr008_chanliang()))
    results.append(("ZPPR008 发货", test_zppr008_fahuo()))
    results.append(("ZSDR016 销售", test_zsdr016()))

    print("\n" + "=" * 50)
    print("SUMMARY")
    print("=" * 50)
    for name, ok in results:
        status = "OK" if ok else "FAIL"
        print(f"  [{status}] {name}")
    print(f"\nCheck output folder: {OUTPUT_DIR}")
