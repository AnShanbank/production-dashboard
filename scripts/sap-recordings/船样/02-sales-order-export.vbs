Option Explicit

' ZSDR004 sales order — layout DD/东东 (含销售数量), right-click &XXL

Dim application
Dim connection
Dim session
Dim shell
Dim exportDir
Dim shipDate
Dim fileDate
Dim sapDate
Dim sapDateStart
Dim fso

Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

exportDir = shell.ExpandEnvironmentStrings("%SC_SHIP_EXPORT_DIR%")
If exportDir = "%SC_SHIP_EXPORT_DIR%" Then
  exportDir = "C:\TEMP"
End If

shipDate = shell.ExpandEnvironmentStrings("%SC_SHIP_DATE%")
If shipDate = "%SC_SHIP_DATE%" Then
  shipDate = Year(Date) & "." & Right("0" & Month(Date), 2) & "." & Right("0" & Day(Date), 2)
End If

fileDate = Replace(Replace(shipDate, ".", ""), "-", "")
If Len(fileDate) >= 8 Then
  fileDate = Right(fileDate, 4)
Else
  fileDate = Right("0" & Month(Date), 2) & Right("0" & Day(Date), 2)
End If

sapDate = NormalizeSapDate(shipDate)
' 起始固定 2025.01.01，结束为导出当天
sapDateStart = "2025.01.01"

CreateFolderIfMissing exportDir
AttachSapSession

session.findById("wnd[0]").maximize
session.findById("wnd[0]/tbar[0]/okcd").text = "/nZSDR004"
session.findById("wnd[0]").sendVKey 0
WScript.Sleep 1500

On Error Resume Next
session.findById("wnd[0]/usr/ctxtS_ERDAT-LOW").text = sapDateStart
session.findById("wnd[0]/usr/ctxtS_ERDAT-HIGH").text = sapDate
Err.Clear
On Error GoTo 0

session.findById("wnd[0]/tbar[1]/btn[8]").press
WaitForGridReady
WScript.Sleep 1000
ChooseSalesOrderLayout
ExportGridToXlsx "sales_order_" & fileDate & ".XLSX"
AssertExportExists "sales_order_" & fileDate & ".XLSX"

WScript.Echo "[OK] ZSDR004 sales order export finished"
WScript.Quit 0

' Select ALV layout by name: VARIANT=DD / TEXT=东东 (含销售数量)
Sub ChooseSalesOrderLayout()
  Dim grid
  Dim i
  Dim r
  Dim rowCount
  Dim layoutCode
  Dim textVal
  Dim hitRow
  Set grid = Nothing
  hitRow = -1
  WaitForGridReady
  WScript.Echo "[INFO] Choosing sales-order ALV layout by name: DD / 东东 ..."
  For i = 1 To 3
    On Error Resume Next
    session.findById("wnd[0]/tbar[1]/btn[33]").press
    Err.Clear
    On Error GoTo 0
    Set grid = WaitForLayoutDialog()
    If Not grid Is Nothing Then Exit For
    WScript.Sleep 800
  Next
  If grid Is Nothing Then
    WScript.Echo "[FAIL] Layout dialog not found (sales order)"
    WScript.Quit 1
  End If

  On Error Resume Next
  rowCount = grid.RowCount
  If Err.Number <> 0 Or rowCount <= 0 Then
    Err.Clear
    rowCount = 80
  End If
  On Error GoTo 0

  For r = 0 To rowCount - 1
    layoutCode = ""
    textVal = ""
    On Error Resume Next
    layoutCode = Trim(CStr(grid.GetCellValue(r, "VARIANT")))
    If Err.Number <> 0 Then
      Err.Clear
      layoutCode = Trim(CStr(grid.GetCellValue(r, "VARIANTE")))
    End If
    Err.Clear
    textVal = Trim(CStr(grid.GetCellValue(r, "TEXT")))
    Err.Clear
    On Error GoTo 0
    If UCase(layoutCode) = "DD" Then
      hitRow = r
      WScript.Echo "[INFO] Found layout row=" & r & " VARIANT=" & layoutCode & " TEXT=" & textVal
      Exit For
    End If
  Next

  If hitRow < 0 Then
    WScript.Echo "[FAIL] Layout DD not found in chooser"
    WScript.Quit 1
  End If

  On Error Resume Next
  grid.firstVisibleRow = hitRow
  grid.currentCellColumn = "TEXT"
  grid.currentCellRow = hitRow
  grid.selectedRows = CStr(hitRow)
  Err.Clear
  On Error GoTo 0
  grid.clickCurrentCell
  WScript.Sleep 1500
  WaitForGridReady
  WScript.Echo "[OK] Sales-order layout selected: DD (row " & hitRow & ")"
End Sub

Function WaitForLayoutDialog()
  Dim i
  Dim dlg
  Set dlg = Nothing
  For i = 1 To 20
    On Error Resume Next
    Set dlg = session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell")
    If Err.Number = 0 Then
      On Error GoTo 0
      Set WaitForLayoutDialog = dlg
      Exit Function
    End If
    Err.Clear
    On Error GoTo 0
    WScript.Sleep 500
  Next
  Set WaitForLayoutDialog = Nothing
End Function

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
  Dim connCount
  Dim i
  Dim j
  Dim sc
  Dim cand
  Dim connObj
  Dim candUser
  Dim wantConn
  Dim wantSess
  Dim envConn
  Dim envSess
  Dim sessFile
  Dim ts
  Dim line
  Dim parts
  Dim firstConn
  Dim firstSess
  Dim got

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
              candUser = Trim(CStr(cand.Info.User))
              WScript.Echo "       [" & i & "." & j & "] user=" & candUser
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
  For i = 1 To 60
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
  Dim colName
  WaitForGridReady
  Set grid = session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell")

  On Error Resume Next
  colName = grid.GetColumnName(0)
  If Err.Number <> 0 Or Trim(CStr(colName)) = "" Then
    Err.Clear
    colName = "VBELN"
  End If
  grid.setCurrentCell 1, colName
  If Err.Number <> 0 Then
    Err.Clear
    grid.setCurrentCell 0, colName
  End If
  grid.selectedRows = "1"
  Err.Clear
  On Error GoTo 0

  WScript.Echo "[INFO] contextMenu &XXL -> " & fileName
  grid.contextMenu
  grid.selectContextMenuItem "&XXL"
  WScript.Sleep 1500

  HandleIntermediateDialog
  SaveExportFile fileName
End Sub

Sub HandleIntermediateDialog()
  Dim i
  For i = 1 To 8
    On Error Resume Next
    session.findById("wnd[1]/usr/ctxtDY_FILENAME")
    If Err.Number = 0 Then
      On Error GoTo 0
      Exit Sub
    End If
    Err.Clear
    session.findById("wnd[1]/usr/chkCB_ALWAYS").selected = True
    session.findById("wnd[1]/tbar[0]/btn[0]").press
    If Err.Number = 0 Then
      On Error GoTo 0
      WScript.Sleep 1200
    Else
      Err.Clear
      On Error GoTo 0
      WScript.Sleep 800
    End If
  Next
End Sub

Sub SaveExportFile(fileName)
  Dim saveOk
  Dim i
  saveOk = False
  RemoveExistingExportFile fileName
  For i = 1 To 10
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
  WScript.Sleep 3000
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
  Dim fullPath
  fullPath = exportDir & "\" & fileName
  If fso.FileExists(fullPath) Then
    On Error Resume Next
    fso.DeleteFile fullPath, True
    Err.Clear
    On Error GoTo 0
  End If
End Sub

Sub AssertExportExists(fileName)
  Dim fullPath
  Dim i
  fullPath = exportDir & "\" & fileName
  For i = 1 To 20
    If fso.FileExists(fullPath) Then
      WScript.Echo "[OK] File ready: " & fileName
      Exit Sub
    End If
    WScript.Sleep 500
  Next
  WScript.Echo "[FAIL] Export file missing: " & fullPath
  WScript.Quit 1
End Sub

Sub CreateFolderIfMissing(folderPath)
  If Not fso.FolderExists(folderPath) Then
    fso.CreateFolder folderPath
  End If
End Sub
