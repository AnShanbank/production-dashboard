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
session.findById("wnd[0]/tbar[0]/okcd").text = "ZMMR001"
session.findById("wnd[0]").sendVKey 0
session.findById("wnd[0]/usr/ctxtS_WERKS-LOW").text = "1010"
session.findById("wnd[0]/usr/ctxtS_LGORT-LOW").text = ""
session.findById("wnd[0]/usr/ctxtS_LGORT-LOW").setFocus
session.findById("wnd[0]/usr/ctxtS_LGORT-LOW").caretPosition = 1
session.findById("wnd[0]").sendVKey 4
session.findById("wnd[1]/usr").verticalScrollbar.position = 1
session.findById("wnd[1]/usr").verticalScrollbar.position = 2
session.findById("wnd[1]/usr").verticalScrollbar.position = 3
session.findById("wnd[1]/usr").verticalScrollbar.position = 4
session.findById("wnd[1]/usr").verticalScrollbar.position = 5
session.findById("wnd[1]/usr").verticalScrollbar.position = 6
session.findById("wnd[1]/usr").verticalScrollbar.position = 7
session.findById("wnd[1]/usr").verticalScrollbar.position = 8
session.findById("wnd[1]/usr").verticalScrollbar.position = 9
session.findById("wnd[1]/usr").verticalScrollbar.position = 10
session.findById("wnd[1]/usr").verticalScrollbar.position = 11
session.findById("wnd[1]/usr").verticalScrollbar.position = 12
session.findById("wnd[1]/usr").verticalScrollbar.position = 13
session.findById("wnd[1]/usr").verticalScrollbar.position = 14
session.findById("wnd[1]/usr").verticalScrollbar.position = 15
session.findById("wnd[1]/usr").verticalScrollbar.position = 16
session.findById("wnd[1]/usr").verticalScrollbar.position = 17
session.findById("wnd[1]/usr/lbl[11,28]").setFocus
session.findById("wnd[1]/usr/lbl[11,28]").caretPosition = 3
session.findById("wnd[1]").sendVKey 2
session.findById("wnd[0]/usr/ctxtS_BKLAS-LOW").text = "Z400"
session.findById("wnd[0]/usr/ctxtS_BKLAS-LOW").setFocus
session.findById("wnd[0]/usr/ctxtS_BKLAS-LOW").caretPosition = 4
session.findById("wnd[0]/usr/btn%_S_LGORT_%_APP_%-VALU_PUSH").press
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").text = "8302"
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").caretPosition = 4
session.findById("wnd[1]/tbar[0]/btn[8]").press
session.findById("wnd[0]/usr/btn%_S_BKLAS_%_APP_%-VALU_PUSH").press
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").text = ""
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").caretPosition = 1
session.findById("wnd[1]").sendVKey 4
session.findById("wnd[2]/usr").verticalScrollbar.position = 1
session.findById("wnd[2]/usr").verticalScrollbar.position = 2
session.findById("wnd[2]/usr").verticalScrollbar.position = 3
session.findById("wnd[2]/usr").verticalScrollbar.position = 4
session.findById("wnd[2]/usr/lbl[8,24]").setFocus
session.findById("wnd[2]/usr/lbl[8,24]").caretPosition = 3
session.findById("wnd[2]").sendVKey 2
session.findById("wnd[1]/tbar[0]/btn[8]").press
session.findById("wnd[0]/tbar[1]/btn[8]").press
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").setCurrentCell 9,"ZDJMS"
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").selectedRows = "9"
session.findById("wnd[0]/tbar[1]/btn[33]").press
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").setCurrentCell 47,"TEXT"
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").firstVisibleRow = 35
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").selectedRows = "47"
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").clickCurrentCell
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").setCurrentCell 12,"CSPEM"
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").selectedRows = "12"
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").contextMenu
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").selectContextMenuItem "&XXL"
session.findById("wnd[1]/tbar[0]/btn[0]").press
session.findById("wnd[1]/usr/ctxtDY_FILENAME").text = "400SX"
session.findById("wnd[1]/usr/ctxtDY_FILENAME").caretPosition = 3
session.findById("wnd[1]/tbar[0]/btn[0]").press
