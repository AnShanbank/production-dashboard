Option Explicit

' ZSDR005 已发货视图单独导出
' 勾选：完全匹配且完全发货(chkP_ZWQFH) + 部分匹配已发货(chkP_ZBFFH)
' 输出：ship_sample_shipped_MMDD.XLSX（勿用中文文件名，避免 SAP 脚本编码乱码）

Dim application
Dim connection
Dim session

Dim shell
Set shell = CreateObject("WScript.Shell")

Dim exportDir
exportDir = shell.ExpandEnvironmentStrings("%SC_SHIP_EXPORT_DIR%")
If exportDir = "%SC_SHIP_EXPORT_DIR%" Then
  exportDir = "C:\TEMP"
End If

Dim shipDate
shipDate = shell.ExpandEnvironmentStrings("%SC_SHIP_DATE%")
If shipDate = "%SC_SHIP_DATE%" Then
  shipDate = Year(Date) & "." & Right("0" & Month(Date), 2) & "." & Right("0" & Day(Date), 2)
End If

Dim fileDate
fileDate = Replace(Replace(shipDate, ".", ""), "-", "")
If Len(fileDate) >= 8 Then
  fileDate = Right(fileDate, 4)
Else
  fileDate = Right("0" & Month(Date), 2) & Right("0" & Day(Date), 2)
End If

CreateFolderIfMissing exportDir
AttachSapSession

session.findById("wnd[0]").maximize
session.findById("wnd[0]/tbar[0]/okcd").text = "/nZSDR005"
session.findById("wnd[0]").sendVKey 0
WScript.Sleep 1500

Dim sapDate
Dim sapDateStart
sapDate = NormalizeSapDate(shipDate)
' 起始固定 2025.01.01，结束为导出当天
sapDateStart = "2025.01.01"

On Error Resume Next
session.findById("wnd[0]/usr/ctxtS_ZPPRQ-LOW").text = sapDateStart
session.findById("wnd[0]/usr/ctxtS_ZPPRQ-HIGH").text = sapDate
Err.Clear
On Error GoTo 0

session.findById("wnd[0]/usr/radR_2").select
session.findById("wnd[0]/usr/radR_2").setFocus

' 录制自 Script10.vbs
session.findById("wnd[0]/usr/chkP_ZWQFH").selected = True
session.findById("wnd[0]/usr/chkP_ZBFFH").selected = True

session.findById("wnd[0]/tbar[1]/btn[8]").press
WaitForGridReady

ExportGridToXlsx "ship_sample_shipped_" & fileDate & ".XLSX"

WScript.Echo "[OK] ZSDR005 shipped-view export finished"
WScript.Quit 0

Function IsLoginSession(sess)
  Dim u, c, t, p
  On Error Resume Next
  u = Trim(CStr(sess.Info.User))
  c = Trim(CStr(sess.Info.Client))
  t = UCase(Trim(CStr(sess.Info.Transaction)))
  p = UCase(Trim(CStr(sess.Info.Program)))
  Err.Clear
  On Error GoTo 0
  IsLoginSession = False
  If u = "" Then IsLoginSession = True : Exit Function
  If c = "000" Then IsLoginSession = True : Exit Function
  If t = "S000" Or t = "LOGIN" Or t = "LOGON" Then IsLoginSession = True : Exit Function
  If InStr(p, "SAPMSYST") > 0 Then IsLoginSession = True : Exit Function
End Function

Sub AttachSapSession()
  On Error Resume Next
  Dim SapGuiAuto
  Dim connCount, i, j, sc, cand, connObj, wantConn, wantSess
  Dim envConn, envSess, sessFile, ts, line, parts, firstConn, firstSess, got

  wantConn = -1
  wantSess = -1
  got = False
  Set firstConn = Nothing
  Set firstSess = Nothing

  If Not IsObject(application) Then
    Set SapGuiAuto = GetObject("SAPGUI")
    If Err.Number <> 0 Then
      WScript.Echo "[FAIL] Cannot connect SAP GUI: " & Err.Description
      WScript.Quit 1
    End If
    Set application = SapGuiAuto.GetScriptingEngine
    If Err.Number <> 0 Then
      WScript.Echo "[FAIL] SAP scripting engine unavailable: " & Err.Description
      WScript.Quit 1
    End If
  End If

  envConn = Trim(shell.ExpandEnvironmentStrings("%SAP_CONN_INDEX%"))
  If envConn = "%SAP_CONN_INDEX%" Then envConn = ""
  envSess = Trim(shell.ExpandEnvironmentStrings("%SAP_SESSION_INDEX%"))
  If envSess = "%SAP_SESSION_INDEX%" Then envSess = ""
  If IsNumeric(envConn) And IsNumeric(envSess) Then
    wantConn = CInt(envConn)
    wantSess = CInt(envSess)
  End If
  If wantConn < 0 Then
    sessFile = fso.GetParentFolderName(WScript.ScriptFullName) & "\.required_session"
    If fso.FileExists(sessFile) Then
      Set ts = fso.OpenTextFile(sessFile, 1)
      If Err.Number = 0 Then
        If Not ts.AtEndOfStream Then
          line = Trim(ts.ReadLine)
          If Len(line) > 0 Then
            If AscW(Left(line, 1)) = &HFEFF Then line = Mid(line, 2)
          End If
          parts = Split(Trim(line), ",")
          If UBound(parts) >= 1 Then
            If IsNumeric(Trim(parts(0))) And IsNumeric(Trim(parts(1))) Then
              wantConn = CInt(Trim(parts(0)))
              wantSess = CInt(Trim(parts(1)))
            End If
          End If
        End If
        ts.Close
      End If
      Err.Clear
    End If
  End If

  If wantConn >= 0 Then
    Set connObj = application.Children(CInt(wantConn))
    If Err.Number = 0 Then
      Set cand = connObj.Children(CInt(wantSess))
      If Err.Number = 0 Then
        If Not IsLoginSession(cand) Then
          Set connection = connObj
          Set session = cand
          got = True
        End If
      End If
    End If
    Err.Clear
  End If

  If Not got Then
    connCount = application.Children.Count
    For i = 0 To connCount - 1
      Err.Clear
      Set connObj = application.Children(CInt(i))
      If Err.Number = 0 Then
        sc = connObj.Children.Count
        For j = 0 To sc - 1
          Err.Clear
          Set cand = connObj.Children(CInt(j))
          If Err.Number = 0 Then
            If Not IsLoginSession(cand) Then
              If Not got Then
                Set firstConn = connObj
                Set firstSess = cand
                got = True
              End If
            End If
          End If
        Next
      End If
    Next
    If got Then
      Set connection = firstConn
      Set session = firstSess
    End If
  End If

  If Not got Then
    WScript.Echo "[FAIL] No logged-in SAP session found (only login screens?)."
    WScript.Quit 1
  End If
  WScript.Echo "[OK] Attached SAP session user=" & session.Info.User
  Err.Clear
  session.findById("wnd[0]").maximize
  On Error GoTo 0
End Sub

Function NormalizeSapDate(rawText)
  Dim s
  s = Trim(CStr(rawText))
  s = Replace(s, "-", ".")
  If Len(s) = 8 And InStr(s, ".") = 0 Then
    NormalizeSapDate = Left(s, 4) & "." & Mid(s, 5, 2) & "." & Right(s, 2)
    Exit Function
  End If
  NormalizeSapDate = s
End Function

Sub WaitForGridReady()
  Dim i
  For i = 1 To 30
    On Error Resume Next
    session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell")
    If Err.Number = 0 Then
      On Error GoTo 0
      Exit Sub
    End If
    Err.Clear
    On Error GoTo 0
    WScript.Sleep 1000
  Next
  WScript.Echo "[FAIL] Result grid not ready"
  WScript.Quit 1
End Sub

Sub ExportGridToXlsx(fileName)
  Dim grid
  WaitForGridReady
  Set grid = session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell/shellcont[1]/shell")

  On Error Resume Next
  grid.setCurrentCell 1, "VBELN"
  grid.selectedRows = "1"
  On Error GoTo 0

  grid.contextMenu
  grid.selectContextMenuItem "&XXL"
  WScript.Sleep 1200

  HandleIntermediateDialog
  SaveExportFile fileName
End Sub

Sub HandleIntermediateDialog()
  On Error Resume Next
  session.findById("wnd[1]/usr/chkCB_ALWAYS").selected = True
  session.findById("wnd[1]/tbar[0]/btn[0]").press
  On Error GoTo 0
  WScript.Sleep 1200
End Sub

Sub SaveExportFile(fileName)
  Dim saveOk
  saveOk = False
  RemoveExistingExportFile fileName

  Dim i
  For i = 1 To 5
    On Error Resume Next
    session.findById("wnd[1]/usr/ctxtDY_PATH").text = exportDir
    session.findById("wnd[1]/usr/ctxtDY_FILENAME").text = fileName
    If Err.Number = 0 Then
      session.findById("wnd[1]/tbar[0]/btn[0]").press
      ConfirmOverwriteIfNeeded
      saveOk = True
      On Error GoTo 0
      Exit For
    End If
    Err.Clear
    On Error GoTo 0
    WScript.Sleep 800
  Next

  If Not saveOk Then
    WScript.Echo "[FAIL] Save dialog not found: " & fileName
    WScript.Quit 1
  End If

  WScript.Sleep 2500
End Sub

Sub ConfirmOverwriteIfNeeded()
  Dim i
  For i = 1 To 10
    On Error Resume Next
    If session.findById("wnd[1]").Text <> "" Then
      session.findById("wnd[1]/tbar[0]/btn[0]").press
      Err.Clear
      On Error GoTo 0
      WScript.Sleep 500
    Else
      Err.Clear
      On Error GoTo 0
      Exit Sub
    End If
    Err.Clear
    On Error GoTo 0
    WScript.Sleep 300
  Next
End Sub

Sub RemoveExistingExportFile(fileName)
  Dim fso
  Dim fullPath
  Set fso = CreateObject("Scripting.FileSystemObject")
  fullPath = exportDir & "\" & fileName
  If fso.FileExists(fullPath) Then
    On Error Resume Next
    fso.DeleteFile fullPath, True
    Err.Clear
    On Error GoTo 0
  End If
End Sub

Sub CreateFolderIfMissing(folderPath)
  Dim fso
  Set fso = CreateObject("Scripting.FileSystemObject")
  If Not fso.FolderExists(folderPath) Then
    fso.CreateFolder folderPath
  End If
End Sub
