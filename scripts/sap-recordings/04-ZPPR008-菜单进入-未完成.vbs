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
session.findById("wnd[0]").resizeWorkingPane 163,28,false
session.findById("wnd[0]/usr/cntlIMAGE_CONTAINER/shellcont/shell/shellcont[0]/shell").doubleClickNode "F00015"
session.findById("wnd[0]/usr/ctxtS_BUDAT-LOW").setFocus
session.findById("wnd[0]/usr/ctxtS_BUDAT-LOW").caretPosition = 0
session.findById("wnd[0]").sendVKey 4
session.findById("wnd[1]/usr/cmbWORKFLDS-MONTH").setFocus
session.findById("wnd[1]/usr/cmbWORKFLDS-MONTH").key = "1"
session.findById("wnd[1]/usr/sub:SAPLSHLC:0200[0]/txtIOWORKFLDS-DAY04[0,9]").setFocus
session.findById("wnd[1]/usr/sub:SAPLSHLC:0200[0]/txtIOWORKFLDS-DAY04[0,9]").caretPosition = 1
session.findById("wnd[1]/usr/btnPUSHB_PICK").press
session.findById("wnd[0]/usr/ctxtS_BUDAT-HIGH").setFocus
session.findById("wnd[0]/usr/ctxtS_BUDAT-HIGH").caretPosition = 0
session.findById("wnd[0]").sendVKey 4
session.findById("wnd[1]/usr/sub:SAPLSHLC:0200[0]/txtIOWORKFLDS-DAY07[1,18]").setFocus
session.findById("wnd[1]/usr/sub:SAPLSHLC:0200[0]/txtIOWORKFLDS-DAY07[1,18]").caretPosition = 0
session.findById("wnd[1]/usr/btnPUSHB_PICK").press
session.findById("wnd[0]/tbar[1]/btn[8]").press
session.findById("wnd[0]/tbar[1]/btn[33]").press
session.findById("wnd[1]").close
session.findById("wnd[0]").close
