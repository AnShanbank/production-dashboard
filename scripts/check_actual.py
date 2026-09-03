import openpyxl
wb = openpyxl.load_workbook(r"D:\曹金裕\供应链生产预警系统\1.数据源\制造一部\生产中心运营看板260621.xlsx", data_only=True, read_only=True)
for sn in ['入库明细', 'OA入库', '产品月度入库明细']:
    if sn in wb.sheetnames:
        ws = wb[sn]
        print(f"=== {sn} === (rows={ws.max_row}, cols={ws.max_column})")
        for r in range(1, min(5, ws.max_row+1)):
            vals = [str(ws.cell(r, c).value)[:25] if ws.cell(r, c).value is not None else "None" for c in range(1, min(15, ws.max_column+1))]
            print(f"  R{r}: {vals}")
        print()
wb.close()
