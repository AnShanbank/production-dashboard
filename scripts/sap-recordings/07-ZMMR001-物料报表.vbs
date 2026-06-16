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
session.findById("wnd[0]/usr/ctxtS_WERKS-HIGH").text = "1040"
session.findById("wnd[0]/usr/ctxtS_LGORT-LOW").text = ""
session.findById("wnd[0]/usr/ctxtS_LGORT-LOW").setFocus
session.findById("wnd[0]/usr/ctxtS_LGORT-LOW").caretPosition = 1
session.findById("wnd[0]").sendVKey 4
session.findById("wnd[1]/usr").verticalScrollbar.position = 1
session.findById("wnd[1]/usr").verticalScrollbar.position = 2
session.findById("wnd[1]/usr").verticalScrollbar.position = 1
session.findById("wnd[1]/usr").verticalScrollbar.position = 0
session.findById("wnd[1]/usr/lbl[11,9]").setFocus
session.findById("wnd[1]/usr/lbl[11,9]").caretPosition = 0
session.findById("wnd[1]").sendVKey 2
session.findById("wnd[0]/usr/ctxtS_BKLAS-LOW").text = ""
session.findById("wnd[0]/usr/ctxtS_BKLAS-LOW").setFocus
session.findById("wnd[0]/usr/ctxtS_BKLAS-LOW").caretPosition = 1
session.findById("wnd[0]").sendVKey 4
session.findById("wnd[1]/usr").verticalScrollbar.position = 1
session.findById("wnd[1]/usr").verticalScrollbar.position = 2
session.findById("wnd[1]/usr").verticalScrollbar.position = 3
session.findById("wnd[1]/usr/lbl[8,22]").setFocus
session.findById("wnd[1]/usr/lbl[8,22]").caretPosition = 5
session.findById("wnd[1]").sendVKey 2
session.findById("wnd[0]/usr/btn%_S_LGORT_%_APP_%-VALU_PUSH").press
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").caretPosition = 0
session.findById("wnd[1]").sendVKey 4
session.findById("wnd[2]/usr/lbl[11,9]").setFocus
session.findById("wnd[2]/usr/lbl[11,9]").caretPosition = 2
session.findById("wnd[2]").sendVKey 2
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,2]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,2]").caretPosition = 0
session.findById("wnd[1]").sendVKey 4
session.findById("wnd[2]").close
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").caretPosition = 3
session.findById("wnd[1]").sendVKey 4
session.findById("wnd[2]/usr/lbl[11,10]").setFocus
session.findById("wnd[2]/usr/lbl[11,10]").caretPosition = 6
session.findById("wnd[2]").sendVKey 2
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,2]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,2]").caretPosition = 0
session.findById("wnd[1]").sendVKey 4
session.findById("wnd[2]/usr/lbl[6,15]").setFocus
session.findById("wnd[2]/usr/lbl[6,15]").caretPosition = 3
session.findById("wnd[2]").sendVKey 2
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,3]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,3]").caretPosition = 0
session.findById("wnd[1]").sendVKey 4
session.findById("wnd[2]/usr/lbl[11,16]").setFocus
session.findById("wnd[2]/usr/lbl[11,16]").caretPosition = 0
session.findById("wnd[2]").sendVKey 2
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,4]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,4]").caretPosition = 0
session.findById("wnd[1]").sendVKey 4
session.setFocus
session.findById("wnd[2]").sendVKey 2
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,5]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,5]").caretPosition = 0
session.findById("wnd[1]").sendVKey 4
session.findById("wnd[2]/usr/lbl[6,21]").setFocus
session.findById("wnd[2]/usr/lbl[6,21]").caretPosition = 3
session.findById("wnd[2]").sendVKey 2
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,6]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,6]").caretPosition = 0
session.findById("wnd[1]").sendVKey 4
session.findById("wnd[2]/usr").verticalScrollbar.position = 1
session.findById("wnd[2]/usr").verticalScrollbar.position = 2
session.findById("wnd[2]/usr").verticalScrollbar.position = 3
session.findById("wnd[2]/usr").verticalScrollbar.position = 4
session.findById("wnd[2]/usr").verticalScrollbar.position = 5
session.findById("wnd[2]/usr").verticalScrollbar.position = 6
session.findById("wnd[2]/usr").verticalScrollbar.position = 7
session.findById("wnd[2]/usr").verticalScrollbar.position = 8
session.findById("wnd[2]/usr").verticalScrollbar.position = 9
session.findById("wnd[2]/usr").verticalScrollbar.position = 10
session.findById("wnd[2]/usr").verticalScrollbar.position = 11
session.findById("wnd[2]/usr").verticalScrollbar.position = 12
session.findById("wnd[2]/usr").verticalScrollbar.position = 13
session.findById("wnd[2]/usr").verticalScrollbar.position = 14
session.findById("wnd[2]/usr").verticalScrollbar.position = 15
session.findById("wnd[2]/usr").verticalScrollbar.position = 16
session.setFocus
session.findById("wnd[2]").sendVKey 2
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,7]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,7]").caretPosition = 0
session.findById("wnd[1]").sendVKey 4
session.findById("wnd[2]/usr").verticalScrollbar.position = 1
session.findById("wnd[2]/usr").verticalScrollbar.position = 2
session.findById("wnd[2]/usr").verticalScrollbar.position = 3
session.findById("wnd[2]/usr").verticalScrollbar.position = 4
session.findById("wnd[2]/usr").verticalScrollbar.position = 5
session.findById("wnd[2]/usr").verticalScrollbar.position = 6
session.findById("wnd[2]/usr").verticalScrollbar.position = 7
session.findById("wnd[2]/usr").verticalScrollbar.position = 8
session.findById("wnd[2]/usr").verticalScrollbar.position = 9
session.findById("wnd[2]/usr").verticalScrollbar.position = 10
session.findById("wnd[2]/usr").verticalScrollbar.position = 11
session.findById("wnd[2]/usr").verticalScrollbar.position = 12
session.findById("wnd[2]/usr").verticalScrollbar.position = 13
session.findById("wnd[2]/usr").verticalScrollbar.position = 14
session.findById("wnd[2]/usr").verticalScrollbar.position = 15
session.findById("wnd[2]/usr").verticalScrollbar.position = 16
session.findById("wnd[2]/usr").verticalScrollbar.position = 17
session.findById("wnd[2]/usr/lbl[11,29]").setFocus
session.findById("wnd[2]/usr/lbl[11,29]").caretPosition = 6
session.findById("wnd[2]").sendVKey 2
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,0]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,0]").caretPosition = 4
session.findById("wnd[1]").sendVKey 4
session.findById("wnd[2]/usr/lbl[11,17]").setFocus
session.findById("wnd[2]/usr/lbl[11,17]").caretPosition = 8
session.findById("wnd[2]").sendVKey 2
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").setFocus
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").caretPosition = 3
session.findById("wnd[1]").sendVKey 4
session.findById("wnd[2]/usr/lbl[11,15]").setFocus
session.findById("wnd[2]/usr/lbl[11,15]").caretPosition = 8
session.findById("wnd[2]").sendVKey 2
session.findById("wnd[1]").sendVKey 4
session.findById("wnd[2]/usr").verticalScrollbar.position = 1
session.findById("wnd[2]/usr").verticalScrollbar.position = 2
session.findById("wnd[2]/usr").verticalScrollbar.position = 3
session.findById("wnd[2]/usr").verticalScrollbar.position = 4
session.findById("wnd[2]/usr").verticalScrollbar.position = 5
session.findById("wnd[2]/usr").verticalScrollbar.position = 6
session.findById("wnd[2]/usr").verticalScrollbar.position = 7
session.findById("wnd[2]/usr").verticalScrollbar.position = 8
session.findById("wnd[2]/usr").verticalScrollbar.position = 9
session.findById("wnd[2]/usr").verticalScrollbar.position = 10
session.findById("wnd[2]/usr").verticalScrollbar.position = 9
session.findById("wnd[2]/usr").verticalScrollbar.position = 8
session.findById("wnd[2]").close
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").caretPosition = 4
session.findById("wnd[1]").sendVKey 2
session.findById("wnd[2]").close
session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1,1]").text = ""
session.findById("wnd[1]").sendVKey 4
session.setFocus
session.findById("wnd[2]").sendVKey 2
session.findById("wnd[1]/tbar[0]/btn[8]").press
session.findById("wnd[0]/tbar[1]/btn[8]").press
session.findById("wnd[0]/tbar[1]/btn[33]").press
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").setCurrentCell 47,"TEXT"
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").firstVisibleRow = 35
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").selectedRows = "47"
session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell").clickCurrentCell
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").setCurrentCell 10,"CUMLM"
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").selectedRows = "10"
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").contextMenu
session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell").selectContextMenuItem "&XXL"
session.findById("wnd[1]/tbar[0]/btn[0]").press
session.findById("wnd[1]/tbar[0]/btn[0]").press
session.findById("wnd[1]/tbar[0]/btn[0]").press
session.findById("wnd[1]/usr/ctxtDY_FILENAME").text = "300LSX"
session.findById("wnd[1]/usr/ctxtDY_FILENAME").caretPosition = 3
session.findById("wnd[1]/tbar[0]/btn[0]").press
