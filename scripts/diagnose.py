# -*- coding: utf-8 -*-
"""Check what's on screen after ZPPU008 query"""
import sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
import win32com.client, time

SapGuiAuto = win32com.client.GetObject("SAPGUI")
app = SapGuiAuto.GetScriptingEngine
conn = app.Children(0)
session = conn.Children(0)
print(f"Connected: {session.info.User}")

# Enter ZPPU008
session.findById("wnd[0]/tbar[0]/okcd").text = "/nZPPU008"
session.findById("wnd[0]").sendVKey(0)
time.sleep(2)

# Fill params
session.findById("wnd[0]/usr/ctxtS_WERKS-LOW").text = "1010"
session.findById("wnd[0]/usr/ctxtS_GLTRP-LOW").text = (__import__("time").strftime("%Y") + ".01.01")
session.findById("wnd[0]/usr/ctxtS_GLTRP-HIGH").text = "2026.06.15"
session.findById("wnd[0]/tbar[1]/btn[8]").press()
time.sleep(3)

# Try layout change
try:
    session.findById("wnd[0]/tbar[1]/btn[33]").press()
    time.sleep(1)
    g = session.findById("wnd[1]/usr/subSUB_CONFIGURATION:SAPLSALV_CUL_LAYOUT_CHOOSE:0500/cntlD500_CONTAINER/shellcont/shell")
    g.setCurrentCell(2, "TEXT")
    g.selectedRows = "2"
    g.clickCurrentCell
    time.sleep(1)
    print("Layout changed OK")
except Exception as e:
    print(f"Layout error: {e}")
    try: session.findById("wnd[1]").close()
    except: pass

# Now find all possible grid/toolbar controls
print("\n=== Looking for grid and toolbar ===")
usr = session.findById("wnd[0]/usr")
for i in range(usr.Children.Count):
    try:
        child = usr.Children(i)
        print(f"usr child[{i}]: id={child.Id}, type={child.Type}")
    except:
        pass

# Try toolbar buttons
print("\n=== Toolbar buttons ===")
for tbar_idx in range(2):
    try:
        tbar = session.findById(f"wnd[0]/tbar[{tbar_idx}]")
        for i in range(tbar.Children.Count):
            try:
                btn = tbar.Children(i)
                tooltip = ""
                try: tooltip = btn.Tooltip
                except: pass
                print(f"tbar[{tbar_idx}] btn[{i}]: id={btn.Id}, type={btn.Type}, tooltip={tooltip}")
            except:
                pass
    except:
        pass

# Try to find grid and right-click it, then see menu items
print("\n=== Trying grid right-click ===")
try:
    grid = session.findById("wnd[0]/usr/cntlGRID1/shellcont/shell")
    print(f"Grid found, type: {grid.Type}")
    # Try to open context menu and catch the error
    grid.contextMenu
    time.sleep(0.5)
    print("Context menu opened (or tried to)")
except Exception as e:
    print(f"Grid/contextMenu error: {e}")

# Try other possible grid paths
for grid_id in ["wnd[0]/usr/cntlGRID1", "wnd[0]/usr/cntlGRID1/shellcont", "wnd[0]/usr/cntlGRID1/shellcont/shell"]:
    try:
        obj = session.findById(grid_id)
        print(f"Found: {grid_id}, type={obj.Type}")
        for i in range(obj.Children.Count):
            c = obj.Children(i)
            print(f"  child[{i}]: id={c.Id}, type={c.Type}")
    except Exception as e:
        print(f"Not found: {grid_id}: {e}")
