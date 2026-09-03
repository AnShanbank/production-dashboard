Option Explicit

Dim application
Dim connection
Dim session

Dim shell
Set shell = CreateObject("WScript.Shell")

Dim exportDir
exportDir = shell.ExpandEnvironmentStrings("%SC_LOGISTICS_EXPORT_DIR%")
If exportDir = "%SC_LOGISTICS_EXPORT_DIR%" Then
  exportDir = "C:\TEMP"
End If

Dim dateFrom
dateFrom = shell.ExpandEnvironmentStrings("%SC_LOGISTICS_DATE_FROM%")
If dateFrom = "%SC_LOGISTICS_DATE_FROM%" Then
  dateFrom = "2026.07.01"
End If

Dim dateTo
dateTo = shell.ExpandEnvironmentStrings("%SC_LOGISTICS_DATE_TO%")
If dateTo = "%SC_LOGISTICS_DATE_TO%" Then
  dateTo = "2026.07.07"
End If

Dim fileDate
fileDate = Replace(Replace(dateTo, ".", ""), "-", "")
If Len(fileDate) >= 8 Then
  fileDate = Right(fileDate, 4)
Else
  fileDate = "0707"
End If

CreateFolderIfMissing exportDir
AttachSapSession

session.findById("wnd[0]").maximize
session.findById("wnd[0]/tbar[0]/okcd").text = "/nZSDR004"
session.findById("wnd[0]").sendVKey 0
WScript.Sleep 1500

FillSalesOrgs Array("6010", "1110", "5010", "5210", "1310", "5110", "1210")
SetDateRange dateFrom, dateTo
ExecuteQuery

ChooseLayout 21
ExportGridToXlsx "ZSDR004_Layout21_" & fileDate & ".XLSX"

ChooseLayout 24
ExportGridToXlsx "neimao_" & fileDate & ".XLSX"

ChooseLayout 25
ExportGridToXlsx "waimao_" & fileDate & ".XLSX"

WScript.Echo "[OK] ZSDR004 export finished"
WScript.Quit 0

Sub AttachSapSession()
  Dim SapGuiAuto
  Dim requiredUser
  Dim connCount
  Dim i
  Dim j
  Dim sc
  Dim cand
  Dim connObj
  Dim matched

  On Error Resume Next
  requiredUser = Trim(shell.ExpandEnvironmentStrings("%SAP_REQUIRED_USER%"))
  If requiredUser = "%SAP_REQUIRED_USER%" Then requiredUser = ""
  If requiredUser = "" Then
    requiredUser = Trim(shell.ExpandEnvironmentStrings("%SAP_LOGISTICS_USER%"))
    If requiredUser = "%SAP_LOGISTICS_USER%" Then requiredUser = ""
  End If

  If Not IsObject(application) Then
    Set SapGuiAuto = GetObject("SAPGUI")
    Set application = SapGuiAuto.GetScriptingEngine
  End If

  matched = False
  If requiredUser <> "" Then
    WScript.Echo "[INFO] Looking for SAP user: " & requiredUser
    connCount = application.Children.Count
    For i = 0 To connCount - 1
      Err.Clear
      Set connObj = application.Children(i)
      If Err.Number = 0 Then
        sc = connObj.Children.Count
        For j = 0 To sc - 1
          Err.Clear
          Set cand = connObj.Children(j)
          If Err.Number = 0 Then
            If UCase(Trim(CStr(cand.Info.User))) = UCase(requiredUser) Then
              Set connection = connObj
              Set session = cand
              matched = True
              WScript.Echo "[OK] Attached SAP session user=" & cand.Info.User
              Exit For
            End If
          End If
        Next
      End If
      If matched Then Exit For
    Next
    If Not matched Then
      WScript.Echo "[FAIL] SAP user not logged in: " & requiredUser
      WScript.Quit 1
    End If
  End If

  If Not matched Then
    If Not IsObject(connection) Then
      Set connection = application.Children(0)
    End If
    If Not IsObject(session) Then
      Set session = connection.Children(0)
    End If
    WScript.Echo "[OK] Attached first SAP session user=" & session.Info.User
  End If
  On Error GoTo 0
End Sub

Sub FillSalesOrgs(orgs)
  Dim i
  session.findById("wnd[0]/usr/btn%_S_VKORG_%_APP_%-VALU_PUSH").press
  WScript.Sleep 500
  For i = 0 To UBound(orgs)
    session.findById("wnd[1]/usr/tabsTAB_STRIP/tabpSIVA/ssubSCREEN_HEADER:SAPLALDB:3010/tblSAPLALDBSINGLE/ctxtRSCSEL_255-SLOW_I[1," & (i + 1) & "]").text = orgs(i)
  Next
  session.findById("wnd[1]/tbar[0]/btn[8]").press
  WScript.Sleep 500
End Sub

Sub SetDateRange(lowDate, highDate)
  session.findById("wnd[0]/usr/ctxtS_ERDAT-LOW").text = NormalizeSapDate(lowDate)
  session.findById("wnd[0]/usr/ctxtS_ERDAT-HIGH").text = NormalizeSapDate(highDate)
  WScript.Sleep 300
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

Sub ExecuteQuery()
  session.findById("wnd[0]/tbar[1]/btn[8]").press
  WaitForGridReady
End Sub

Sub ChooseLayout(layoutRow)
  Dim grid
  Dim i
  Set grid = Nothing
  WaitForGridReady
  For i = 1 To 3
    On Error Resume Next
    session.findById("wnd[0]/tbar[1]/btn[33]").press
    Err.Clear
    On Error GoTo 0
    Set grid = WaitForLayoutDialog()
    If Not grid Is Nothing Then
      Exit For
    End If
    WScript.Sleep 800
  Next
  If grid Is Nothing Then
    WScript.Echo "[FAIL] Layout dialog not found"
    WScript.Quit 1
  End If
  On Error Resume Next
  grid.setColumnWidth "VARIANT", 20
  If Err.Number <> 0 Then
    Err.Clear
  End If
  On Error GoTo 0
  grid.currentCellRow = layoutRow
  grid.firstVisibleRow = 14
  grid.selectedRows = CStr(layoutRow)
  grid.clickCurrentCell
  WScript.Sleep 1500
End Sub

Sub ExportGridToXlsx(fileName)
  Dim grid
  WaitForGridReady
  Set grid = session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell")

  On Error Resume Next
  grid.setCurrentCell 1, grid.GetColumnName(0)
  grid.selectedRows = "1"
  On Error GoTo 0

  grid.contextMenu
  grid.selectContextMenuItem "&XXL"
  WScript.Sleep 1200

  HandleIntermediateDialog
  SaveExportFile fileName
End Sub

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
