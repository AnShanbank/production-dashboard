import openpyxl
wb = openpyxl.load_workbook(r"D:\曹金裕\供应链生产预警系统\1.数据源\制造一部\生产中心运营看板260621.xlsx", data_only=True, read_only=True)
print("All sheets:", wb.sheetnames)
wb.close()
