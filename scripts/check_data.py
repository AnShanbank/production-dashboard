import openpyxl

# Check 制造一部 0621
wb1 = openpyxl.load_workbook(r"D:\曹金裕\供应链生产预警系统\1.数据源\制造一部\生产中心运营看板260621.xlsx", data_only=True)
print("=== 制造一部 260621 ===")
print("Sheets:", wb1.sheetnames)

for sn in wb1.sheetnames:
    if '月' in sn or '产量' in sn or '汇总' in sn or '总' in sn or '概' in sn:
        print(f"\n--- {sn} (first 20 rows) ---")
        ws = wb1[sn]
        for r in range(1, min(ws.max_row+1, 25)):
            vals = [str(ws.cell(r, c).value)[:25] for c in range(1, min(ws.max_column+1, 15))]
            print(f"  R{r}: {vals}")

# Check 制造二部 0621
wb2 = openpyxl.load_workbook(r"D:\曹金裕\供应链生产预警系统\1.数据源\制造二部\生产中心运营看板-制造二部0621.xlsx", data_only=True)
print("\n=== 制造二部 0621 ===")
print("Sheets:", wb2.sheetnames)

for sn in wb2.sheetnames:
    if '月' in sn or '产量' in sn or '汇总' in sn or '总' in sn:
        print(f"\n--- {sn} (first 20 rows) ---")
        ws = wb2[sn]
        for r in range(1, min(ws.max_row+1, 25)):
            vals = [str(ws.cell(r, c).value)[:25] for c in range(1, min(ws.max_column+1, 15))]
            print(f"  R{r}: {vals}")
