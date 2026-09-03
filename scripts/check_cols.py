import openpyxl
wb = openpyxl.load_workbook(r"D:\曹金裕\供应链生产预警系统\1.数据源\制造一部\生产中心运营看板260621.xlsx", data_only=True, read_only=True)
for sn in wb.sheetnames:
    if '产量' in sn:
        ws = wb[sn]
        print(f"=== {sn} ===")
        for r in range(1, min(5, ws.max_row+1)):
            vals = []
            for c in range(1, min(20, ws.max_column+1)):
                v = ws.cell(r, c).value
                vals.append(str(v)[:30] if v is not None else "None")
            print(f"  R{r}: {vals}")
wb.close()
