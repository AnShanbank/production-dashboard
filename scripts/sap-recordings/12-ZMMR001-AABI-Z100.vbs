' 录制自 Script12.vbs：ZMMR001 AABI 库存
' 修正：文件名不要 AABISX，日更写成 AABI_Z100_MMDD.XLSX
' 物料：1200000000880（LOW）+ 1200000000886（多选第 2 行）
' 自动化脚本另加 1200000000885（潮品）和评估类 Z100，工厂 1010~1899
If Not IsObject(application) Then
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
session.findById("wnd[0]").maximize
session.findById("wnd[0]/usr/ctxtS_WERKS-LOW").text = "1010"
session.findById("wnd[0]/usr/ctxtS_WERKS-HIGH").text = "1899"
session.findById("wnd[0]/usr/ctxtS_MATNR-LOW").text = "1200000000880"
session.findById("wnd[0]/usr/btn%_S_MATNR_%_APP_%-VALU_PUSH").press
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").text = "1200000000886"
session.findById("wnd[1]/tbar[0]/btn[8]").press
session.findById("wnd[0]/tbar[1]/btn[8]").press
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").contextMenu
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").selectContextMenuItem "&XXL"
session.findById("wnd[1]/tbar[0]/btn[0]").press
session.findById("wnd[1]/tbar[0]/btn[0]").press
session.findById("wnd[1]/usr/ctxtDY_FILENAME").text = "AABI_Z100"
session.findById("wnd[1]/tbar[0]/btn[0]").press
