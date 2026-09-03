Option Explicit

' One-session export:
'   1) ZSDR005 ship sample (open)     -> nested ALV shell (shellcont[1])
'   2) ZSDR005 ship sample (shipped)  -> same screen + chkP_ZWQFH/chkP_ZBFFH
'   3) ZSDR004 sales order            -> choose layout DD/东东 (含销售数量) then XXL
'   4) ZSDR004 delivery               -> choose layout (Script11) then right-click XXL
' Sales order uses DD/东东 so order qty is present; delivery switches to CC/QUAN.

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

WScript.Echo "[1/4] ZSDR005 ship sample (open)..."
ExportShipSample False
AssertExportExists "ship_sample_" & fileDate & ".XLSX"

WScript.Echo "[2/4] ZSDR005 ship sample (shipped view)..."
ExportShipSample True
AssertExportExists "ship_sample_shipped_" & fileDate & ".XLSX"

WScript.Echo "[3/4] ZSDR004 sales order (layout DD/东东 + right-click XXL)..."
ExportSalesOrder
AssertExportExists "sales_order_" & fileDate & ".XLSX"

WScript.Echo "[4/4] ZSDR004 delivery note (choose layout + right-click XXL)..."
ExportDeliveryNote
AssertExportExists "delivery_note_" & fileDate & ".XLSX"

WScript.Echo "[OK] All ship exports finished"
WScript.Quit 0

' shippedView=True  -> 勾选「完全匹配且完全发货」「部分匹配已发货」
' shippedView=False -> 明确取消勾选，导出日常未发船样
Sub ExportShipSample(shippedView)
  Dim outName
  session.findById("wnd[0]").maximize
  session.findById("wnd[0]/tbar[0]/okcd").text = "/nZSDR005"
  session.findById("wnd[0]").sendVKey 0
  WScript.Sleep 1500

  On Error Resume Next
  session.findById("wnd[0]/usr/ctxtS_ZPPRQ-LOW").text = sapDateStart
  session.findById("wnd[0]/usr/ctxtS_ZPPRQ-HIGH").text = sapDate
  Err.Clear
  On Error GoTo 0

  session.findById("wnd[0]/usr/radR_2").select
  session.findById("wnd[0]/usr/radR_2").setFocus

  ' 录制控件：chkP_ZWQFH=完全匹配且完全发货，chkP_ZBFFH=部分匹配已发货
  On Error Resume Next
  session.findById("wnd[0]/usr/chkP_ZWQFH").selected = shippedView
  session.findById("wnd[0]/usr/chkP_ZBFFH").selected = shippedView
  If Err.Number <> 0 Then
    WScript.Echo "[WARN] shipped checkboxes not found (chkP_ZWQFH/chkP_ZBFFH): " & Err.Description
    Err.Clear
  End If
  On Error GoTo 0

  session.findById("wnd[0]/tbar[1]/btn[8]").press
  WaitForGridReady
  If shippedView Then
    outName = "ship_sample_shipped_" & fileDate & ".XLSX"
  Else
    outName = "ship_sample_" & fileDate & ".XLSX"
  End If
  ' ZSDR005 needs nested shellcont[1] grid
  ExportGridToXlsx outName, True
End Sub

Sub ExportSalesOrder()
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
  ' 布局 DD/东东：含销售数量（默认布局无订单量）
  ChooseSalesOrderLayout
  ExportGridToXlsx "sales_order_" & fileDate & ".XLSX", False
End Sub

Sub ExportDeliveryNote()
  session.findById("wnd[0]").maximize
  session.findById("wnd[0]/tbar[0]/okcd").text = "/nZSDR004"
  session.findById("wnd[0]").sendVKey 0
  WScript.Sleep 1500

  ' Report type: delivery note (not ALV layout)
  On Error Resume Next
  session.findById("wnd[0]/usr/radP2").select
  Err.Clear
  On Error GoTo 0

  On Error Resume Next
  session.findById("wnd[0]/usr/ctxtS_WADAT-LOW").text = sapDateStart
  session.findById("wnd[0]/usr/ctxtS_WADAT-HIGH").text = sapDate
  Err.Clear
  On Error GoTo 0

  session.findById("wnd[0]/tbar[1]/btn[8]").press
  WaitForGridReady
  WScript.Sleep 1000
  ' From Script11.vbs: open layout chooser and pick the recorded row
  ChooseDeliveryPackLayout
  ExportGridToXlsx "delivery_note_" & fileDate & ".XLSX", False
End Sub

' Select ALV layout by name: VARIANT=DD (TEXT=东东; match code only to avoid encoding issues)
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
  WScript.Echo "[INFO] Choosing sales-order ALV layout by name: DD ..."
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
    ' Prefer layout code DD (东东). Avoid Chinese string literal for cscript ANSI safety.
    If UCase(layoutCode) = "DD" Then
      hitRow = r
      WScript.Echo "[INFO] Found layout row=" & r & " VARIANT=" & layoutCode & " TEXT=" & textVal
      Exit For
    End If
  Next

  If hitRow < 0 Then
    WScript.Echo "[FAIL] Layout DD not found in chooser (expected TEXT=dongdong layout)"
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

' Select ALV layout by name: VARIANT=CC / TEXT=QUAN (NOT by row index)
Sub ChooseDeliveryPackLayout()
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
  WScript.Echo "[INFO] Choosing delivery ALV layout by name: CC / QUAN ..."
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
    WScript.Echo "[FAIL] Layout dialog not found (delivery)"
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
    If UCase(layoutCode) = "CC" Or UCase(textVal) = "QUAN" Then
      hitRow = r
      WScript.Echo "[INFO] Found layout row=" & r & " VARIANT=" & layoutCode & " TEXT=" & textVal
      Exit For
    End If
  Next

  If hitRow < 0 Then
    WScript.Echo "[FAIL] Layout CC/QUAN not found in chooser"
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
  WScript.Echo "[OK] Delivery layout selected: CC/QUAN (row " & hitRow & ")"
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

Function IsEasyAccessSession(sess)
  Dim t, p
  On Error Resume Next
  t = UCase(Trim(CStr(sess.Info.Transaction)))
  p = UCase(Trim(CStr(sess.Info.Program)))
  Err.Clear
  On Error GoTo 0
  IsEasyAccessSession = (t = "SESSION_MANAGER") Or (InStr(p, "SAPLSMTR_NAVIGATION") > 0)
End Function

Sub AttachSapSession()
  On Error Resume Next
  Dim SapGuiAuto
  Dim requiredUser
  Dim envUser
  Dim fileUser
  Dim connCount
  Dim i
  Dim j
  Dim sc
  Dim cand
  Dim connObj
  Dim matched
  Dim userFile
  Dim sessFile
  Dim ts
  Dim line
  Dim firstConn
  Dim firstSess
  Dim firstUser
  Dim easyConn
  Dim easySess
  Dim easyUser
  Dim matchConn
  Dim matchSess
  Dim matchEasy
  Dim candUser
  Dim candClient
  Dim candTx
  Dim wantConn
  Dim wantSess
  Dim envConn
  Dim envSess
  Dim parts
  Dim tag

  requiredUser = ""
  fileUser = ""
  envUser = ""
  wantConn = -1
  wantSess = -1
  Set firstConn = Nothing
  Set firstSess = Nothing
  Set easyConn = Nothing
  Set easySess = Nothing
  Set matchConn = Nothing
  Set matchSess = Nothing
  firstUser = ""
  easyUser = ""
  matchEasy = False
  matched = False

  ' 1) 本轮环境变量优先（pipeline 当次写入，避免旧 .required_user 抢先）
  envUser = Trim(shell.ExpandEnvironmentStrings("%SAP_REQUIRED_USER%"))
  If envUser = "%SAP_REQUIRED_USER%" Then envUser = ""
  If envUser = "" Then
    envUser = Trim(shell.ExpandEnvironmentStrings("%SAP_SHIP_USER%"))
    If envUser = "%SAP_SHIP_USER%" Then envUser = ""
  End If

  envConn = Trim(shell.ExpandEnvironmentStrings("%SAP_CONN_INDEX%"))
  If envConn = "%SAP_CONN_INDEX%" Then envConn = ""
  envSess = Trim(shell.ExpandEnvironmentStrings("%SAP_SESSION_INDEX%"))
  If envSess = "%SAP_SESSION_INDEX%" Then envSess = ""
  If IsNumeric(envConn) And IsNumeric(envSess) Then
    wantConn = CInt(envConn)
    wantSess = CInt(envSess)
  End If

  ' 2) 文件兜底（pipeline 双保险）
  userFile = fso.GetParentFolderName(WScript.ScriptFullName) & "\.required_user"
  If fso.FileExists(userFile) Then
    Set ts = fso.OpenTextFile(userFile, 1)
    If Err.Number = 0 Then
      If Not ts.AtEndOfStream Then
        line = Trim(ts.ReadLine)
        If Len(line) > 0 Then
          If AscW(Left(line, 1)) = &HFEFF Then line = Mid(line, 2)
        End If
        line = Trim(line)
        If line <> "" Then fileUser = line
      End If
      ts.Close
    End If
    Err.Clear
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
          line = Trim(line)
          parts = Split(line, ",")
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

  If envUser <> "" Then
    requiredUser = envUser
  Else
    requiredUser = fileUser
  End If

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

  WScript.Echo "[INFO] SAP sessions:"
  If requiredUser <> "" Then
    WScript.Echo "[INFO] Looking for SAP user: " & requiredUser & " (env=" & envUser & " file=" & fileUser & ")"
  Else
    WScript.Echo "[INFO] No required user set; will use first logged-in session"
  End If
  If wantConn >= 0 Then
    WScript.Echo "[INFO] Preferred session index: " & wantConn & "." & wantSess
  End If

  ' 优先：Python 已选好的精确会话（绝不用登录屏）
  If wantConn >= 0 Then
    Err.Clear
    Set connObj = application.Children(CInt(wantConn))
    If Err.Number = 0 Then
      Set cand = connObj.Children(CInt(wantSess))
      If Err.Number = 0 Then
        If Not IsLoginSession(cand) Then
          Set connection = connObj
          Set session = cand
          WScript.Echo "[OK] Attached preferred session [" & wantConn & "." & wantSess & "] user=" & session.Info.User
          Err.Clear
          session.findById("wnd[0]").maximize
          Err.Clear
          On Error GoTo 0
          Exit Sub
        Else
          WScript.Echo "[WARN] Preferred session [" & wantConn & "." & wantSess & "] is login screen; scanning..."
        End If
      End If
    End If
    Err.Clear
  End If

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
          candUser = Trim(CStr(cand.Info.User))
          candClient = Trim(CStr(cand.Info.Client))
          candTx = Trim(CStr(cand.Info.Transaction))
          If IsLoginSession(cand) Then
            tag = "LOGIN"
          ElseIf IsEasyAccessSession(cand) Then
            tag = "EASY"
          Else
            tag = "OK"
          End If
          WScript.Echo "       [" & i & "." & j & "] " & tag & " user=" & candUser & " client=" & candClient & " tx=" & candTx
          If Not IsLoginSession(cand) Then
            If firstUser = "" Then
              Set firstConn = connObj
              Set firstSess = cand
              firstUser = candUser
            End If
            If IsEasyAccessSession(cand) And easyUser = "" Then
              Set easyConn = connObj
              Set easySess = cand
              easyUser = candUser
            End If
            If requiredUser <> "" Then
              If UCase(candUser) = UCase(Trim(requiredUser)) Then
                If (Not matched) Or IsEasyAccessSession(cand) Then
                  Set matchConn = connObj
                  Set matchSess = cand
                  matched = True
                  matchEasy = IsEasyAccessSession(cand)
                End If
              End If
            End If
          End If
        End If
      Next
    End If
  Next

  If matched Then
    Set connection = matchConn
    Set session = matchSess
    WScript.Echo "[OK] Attached SAP session user=" & session.Info.User
    Err.Clear
    session.findById("wnd[0]").maximize
    Err.Clear
    On Error GoTo 0
    Exit Sub
  End If

  If requiredUser <> "" Then
    WScript.Echo "[WARN] Required user not found among logged-in sessions: " & requiredUser
  End If

  If easyUser <> "" Then
    Set connection = easyConn
    Set session = easySess
    WScript.Echo "[OK] Attached Easy Access session user=" & session.Info.User
    Err.Clear
    session.findById("wnd[0]").maximize
    Err.Clear
    On Error GoTo 0
    Exit Sub
  End If

  If firstUser <> "" Then
    Set connection = firstConn
    Set session = firstSess
    WScript.Echo "[OK] Attached SAP session user=" & session.Info.User
    Err.Clear
    session.findById("wnd[0]").maximize
    Err.Clear
    On Error GoTo 0
    Exit Sub
  End If

  WScript.Echo "[FAIL] No logged-in SAP session found (only login screens?)."
  WScript.Echo "       Log in and open Easy Access, then retry."
  WScript.Quit 1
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

' useNestedShell=True  -> ZSDR005 path
' useNestedShell=False -> ZSDR004 path (same as 物流月看板)
Sub ExportGridToXlsx(fileName, useNestedShell)
  Dim grid
  Dim colName

  WaitForGridReady
  Set grid = ResolveAlvGrid(useNestedShell)
  If grid Is Nothing Then
    WScript.Echo "[FAIL] ALV grid not found: " & fileName
    WScript.Quit 1
  End If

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

Function ResolveAlvGrid(useNestedShell)
  Dim grid
  Set grid = Nothing
  On Error Resume Next
  If useNestedShell Then
    Set grid = session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell/shellcont[1]/shell")
    If Err.Number <> 0 Or grid Is Nothing Then
      Err.Clear
      Set grid = session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell")
    End If
  Else
    Set grid = session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell")
  End If
  If Err.Number <> 0 Then
    Set grid = Nothing
  End If
  Err.Clear
  On Error GoTo 0
  Set ResolveAlvGrid = grid
End Function

Sub HandleIntermediateDialog()
  Dim i
  For i = 1 To 8
    On Error Resume Next
    ' Save dialog already up?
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
      WScript.Echo "[OK] File ready: " & fileName & " (" & fso.GetFile(fullPath).Size & " bytes)"
      Exit Sub
    End If
    WScript.Sleep 500
  Next
  WScript.Echo "[FAIL] Export file missing after save: " & fullPath
  WScript.Quit 1
End Sub

Sub CreateFolderIfMissing(folderPath)
  If Not fso.FolderExists(folderPath) Then
    fso.CreateFolder folderPath
  End If
End Sub
