' ZMMR001 AABI 库存（评估类 Z100）
' 来源：%APPDATA%\SAP\SAP GUI\Scripts\Script12.vbs
' 工厂 1010~1899；物料 1200000000880 / 1200000000886（日导另加 0885）
' 文件名日更：AABI_Z100_MMDD.XLSX（不要用录制里的 AABISX）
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
