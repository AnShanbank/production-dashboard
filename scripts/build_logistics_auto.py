import os
import sys
import time
import win32com.client
import pythoncom
from openpyxl import load_workbook

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGISTICS_DIR = os.path.join(ROOT, "1.数据源", "物流")
EXPORT_DIR = os.path.join(ROOT, "1.数据源", "SAP导出", "物流月看板")


def find_latest_file(directory, prefix):
    files = [
        f for f in os.listdir(directory)
        if f.startswith(prefix) and f.lower().endswith((".xlsx", ".xls"))
    ]
    if not files:
        return None
    files.sort(key=lambda x: os.path.getmtime(os.path.join(directory, x)), reverse=True)
    return os.path.join(directory, files[0])


def build_logistics_auto():
    print("=" * 50)
    print("  物流月看板自动版生成")
    print("=" * 50)
    print()

    # Find latest target file
    target_file = find_latest_file(LOGISTICS_DIR, "事业部供应链各环节效率数据月看板-")
    if not target_file:
        print("[错误] 未找到物流月看板文件！")
        return 1
    print(f"[目标文件] {target_file}")

    # Create auto file path
    auto_file = target_file.replace(".xlsx", "_auto.xlsx").replace(".XLSX", "_auto.XLSX")
    print(f"[自动版输出] {auto_file}")
    print()

    # Copy target to auto
    print("[1/3] 复制目标文件到自动版...")
    import shutil
    try:
        shutil.copy2(target_file, auto_file)
    except Exception as e:
        print(f"[错误] 复制文件失败: {e}")
        return 1
    print("[OK] 文件已复制")
    print()

    # Find exported SAP files
    print("[2/3] 查找SAP导出文件...")
    neimao_file = find_latest_file(EXPORT_DIR, "neimao_")
    waimao_file = find_latest_file(EXPORT_DIR, "waimao_")
    layout21_file = find_latest_file(EXPORT_DIR, "ZSDR004_Layout21_")

    if not neimao_file:
        print("[警告] 未找到neimao文件")
    else:
        print(f"  找到neimao: {os.path.basename(neimao_file)}")
    if not waimao_file:
        print("[警告] 未找到waimao文件")
    else:
        print(f"  找到waimao: {os.path.basename(waimao_file)}")
    if not layout21_file:
        print("[警告] 未找到Layout21文件")
    else:
        print(f"  找到Layout21: {os.path.basename(layout21_file)}")
    print()

    # Now we need to import the data into the auto file
    # TODO: Add code to import data from SAP files into the auto Excel
    # For now, we'll just keep the copied file as is

    print("[3/3] 完成！")
    print(f"  自动版已生成: {auto_file}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(build_logistics_auto())
    except Exception as e:
        print(f"[错误] {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)
