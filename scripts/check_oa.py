import openpyxl
wb = openpyxl.load_workbook(r"D:\曹金裕\供应链生产预警系统\1.数据源\制造一部\生产中心运营看板260621.xlsx", data_only=True, read_only=True)
ws = wb['OA入库']
# Check full row 1 for all column headers
vals = [str(ws.cell(1, c).value)[:20] if ws.cell(1, c).value is not None else "None" for c in range(1, ws.max_column+1)]
print("OA入库 headers:", vals)
# Check row 2 for all columns
vals2 = [str(ws.cell(2, c).value)[:20] if ws.cell(2, c).value is not None else "None" for c in range(1, ws.max_column+1)]
print("OA入库 row2:", vals2)
wb.close()
