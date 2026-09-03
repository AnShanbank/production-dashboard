# Windows 开发环境搭建指南

## 一、基础环境安装

### 1. Node.js
- 下载：https://nodejs.org/zh-cn/
- 装 LTS 版本（目前 22.x）
- 安装后验证：
```cmd
node -v
npm -v
```

### 2. Python
- 下载：https://www.python.org/downloads/
- **安装时勾选「Add Python to PATH」**
- 安装后验证：
```cmd
python --version
```

### 3. VS Code
- 下载：https://code.visualstudio.com/
- 推荐插件：Chinese Language Pack、Live Server

### 4. Git（可选，代码版本管理）
- 下载：https://git-scm.com/download/win

---

## 二、Python 依赖库

```cmd
pip install pywin32 requests openpyxl
```

| 库 | 用途 |
|---|---|
| pywin32 | SAP GUI Scripting（COM 接口） |
| requests | 泛微 OA HTTP 请求 |
| openpyxl | Excel 辅助处理 |

---

## 三、项目目录结构

```
D:\供应链生产预警系统\
├── 1.数据源\
│   ├── 制造一部\
│   ├── 制造二部\
│   ├── 物流\
│   └── 生产计划\
├── scripts\              ← 新增：自动化脚本
│   ├── run_all.py        ← 总调度脚本
│   ├── sap_export.py     ← SAP GUI 自动导出
│   └── oa_download.py    ← 泛微 OA 自动下载
├── build-data.js         ← Excel → data.js
├── data.js               ← 自动生成
├── server.js             ← 本地开发服务器
├── production-assistant.html ← 主应用
├── package.json
└── CLAUDE.md
```

---

## 四、启动项目

```cmd
cd D:\供应链生产预警系统
npm install
node server.js
```

浏览器打开 `http://localhost:5500`

---

## 五、SAP GUI Scripting 录制步骤

### 5.1 开启脚本支持
1. 打开 SAP Logon，登录
2. 菜单：**定制本地布局 → 选项**
3. 左侧 **辅助功能与脚本 → 脚本**
4. 勾选 **「启用脚本」**
5. 取消勾选 **「脚本录制时显示进度」**（避免干扰）

### 5.2 录制导出操作
1. 菜单：**定制本地布局 → 脚本录制和回放**
2. 点击红色录制按钮
3. 按日常方式操作：
   - 输入事务码 `ZPPUO` → 回车
   - 填写选择条件（工厂、日期范围）
   - 执行（F8）
   - 导出为 Excel（菜单 → 列表 → 导出 → 电子表格）
   - 保存到 `D:\供应链生产预警系统\1.数据源\制造一部\生产中心运营看板.xlsx`
4. 停止录制 → 保存脚本为 `ZPPUO.vbs`

### 5.3 重复录制以下事务码
| 事务码 | 导出文件名 | Sheet 内容 |
|---|---|---|
| ZPPUO | 生产中心运营看板.xlsx | 生产运营(月/日产量)、预期人效、月度生产计划、ZPPR013库存 |
| ZPPRO | (同上文件内) | 生产进度表(工段数据) |
| ZMMR | 26年库存报表.xlsx | 库存报表（一） |

> 备注：ZPPUO 和 ZPPRO 的数据可能在同一个 Excel 的不同 Sheet 里，具体情况看你的导出流程。如果 SAP 导出时可以把多个 Sheet 一次导出，那就合并成一个操作。

---

## 六、待确认的关键信息

在开始写自动化脚本之前，请补充：

### SAP 侧
- [ ] **ZPPUO / ZPPRO / ZMMR 各自对应的 Excel 和 Sheet 是什么？**
- [ ] **导出时填写了哪些选择条件？**（工厂代码？日期范围？）
- [ ] **SAP 系统信息**（登录时的 System ID、Client、用户名格式）
- [ ] **把录制的 .vbs 文件保存下来**，放到 `scripts\` 目录

### OA 侧
- [ ] **泛微 OA 里供应链效率报表的菜单路径截图**
- [ ] **6月生产计划的导出路径截图**
- [ ] **OA 登录用户名格式**

---

## 七、自动化脚本骨架

### run_all.py（总调度）
```python
# -*- coding: utf-8 -*-
"""
供应链数据自动采集 - 总调度脚本
每天运行一次，依次从 SAP 和 OA 拉取数据，然后构建 data.js
"""
import subprocess
import sys
import os
from datetime import datetime

PROJECT_DIR = r'D:\供应链生产预警系统'
DATA_DIR = os.path.join(PROJECT_DIR, '1.数据源')

def run(script_name):
    """运行子脚本"""
    path = os.path.join(PROJECT_DIR, 'scripts', script_name)
    print(f'>>> 执行: {script_name}')
    result = subprocess.run([sys.executable, path], capture_output=True, text=True)
    print(result.stdout)
    if result.returncode != 0:
        print(f'❌ 错误: {result.stderr}')
    return result.returncode == 0

def main():
    print(f'===== 供应链数据采集开始 {datetime.now()} =====')
    
    # 1. 从 SAP 导出生产运营数据
    if not run('sap_export.py'):
        print('SAP 导出失败，跳过后续步骤')
        return
    
    # 2. 从 OA 下载报表
    run('oa_download.py')
    
    # 3. 重建 data.js
    print('>>> 执行: node build-data.js')
    result = subprocess.run(['node', 'build-data.js'], cwd=PROJECT_DIR,
                          capture_output=True, text=True)
    print(result.stdout)
    
    print(f'===== 完成 {datetime.now()} =====')

if __name__ == '__main__':
    main()
```

### sap_export.py（SAP 导出骨架）
```python
# -*- coding: utf-8 -*-
"""通过 SAP GUI Scripting 自动导出 Excel 报表"""
import win32com.client
import time
import os

SAP_USER = '你的用户名'
SAP_PASS = '你的密码'
OUTPUT_DIR = r'D:\供应链生产预警系统\1.数据源\制造一部'

def get_session():
    """连接 SAP GUI 会话"""
    SapGuiAuto = win32com.client.GetObject("SAPGUI")
    application = SapGuiAuto.GetScriptingEngine
    connection = application.Children(0)
    session = connection.Children(0)
    return session

def export_transaction(session, tcode, output_path, selection_params=None):
    """
    执行事务码并导出 Excel
    selection_params: dict, 如 {'P_WERKS': '1000', 'P_DATUM': '20260601'}
    """
    # 输入事务码
    session.findById("wnd[0]/tbar[0]/okcd").text = tcode
    session.findById("wnd[0]").sendVKey(0)
    time.sleep(2)
    
    # 填写选择条件（根据录制结果调整）
    if selection_params:
        for field, value in selection_params.items():
            try:
                session.findById(f"wnd[0]/usr/ctxt{field}").text = value
            except:
                print(f'  跳过字段 {field}')
    
    # 执行 F8
    session.findById("wnd[0]/tbar[1]/btn[8]").press()
    time.sleep(3)
    
    # 导出 Excel（具体按钮根据录制结果调整）
    # 菜单: 列表 → 导出 → 电子表格
    # ... 具体代码等录制结果再补充
    
    print(f'  ✓ {tcode} → {output_path}')

def main():
    session = get_session()
    print('已连接到 SAP GUI')
    
    # 导出 ZPPUO
    export_transaction(session, 'ZPPUO',
        os.path.join(OUTPUT_DIR, '生产中心运营看板.xlsx'))
    
    # TODO: 根据录制结果补充 ZPPRO、ZMMR 等

if __name__ == '__main__':
    main()
```

### oa_download.py（OA 下载骨架）
```python
# -*- coding: utf-8 -*-
"""从泛微 e-cology OA 自动下载报表 Excel"""
import requests
import os

BASE_URL = 'http://192.168.50.26:7001'
OA_USER = '你的OA用户名'
OA_PASS = '你的OA密码'
OUTPUT_DIR = r'D:\供应链生产预警系统\1.数据源'

def login():
    """登录泛微 OA，返回带 cookie 的 session"""
    session = requests.Session()
    resp = session.post(f'{BASE_URL}/defaultroot/login.jsp', data={
        'loginid': OA_USER,
        'userpassword': OA_PASS,
        'logintype': '1'
    })
    if resp.status_code == 200:
        print('✓ OA 登录成功')
    else:
        print(f'✗ OA 登录失败: {resp.status_code}')
    return session

def download_report(session, report_url, output_path):
    """下载报表 Excel"""
    resp = session.get(report_url)
    if resp.status_code == 200:
        with open(output_path, 'wb') as f:
            f.write(resp.content)
        print(f'  ✓ 下载完成: {output_path}')
    else:
        print(f'  ✗ 下载失败: {resp.status_code}')

def main():
    session = login()
    
    # TODO: 根据 OA 报表路径补充实际的 URL
    # 供应链效率数据
    # download_report(session, f'{BASE_URL}/...', 
    #     os.path.join(OUTPUT_DIR, '物流', '事业部供应链各环节效率数据月看板.xlsx'))
    
    # 生产计划
    # download_report(session, f'{BASE_URL}/...',
    #     os.path.join(OUTPUT_DIR, '生产计划', '6月生产计划.xlsx'))

if __name__ == '__main__':
    main()
```

---

## 八、设置 Windows 定时任务

```powershell
# 以管理员身份运行 PowerShell，创建每天早上 8:00 的定时任务
$action = New-ScheduledTaskAction -Execute "python" -Argument "D:\供应链生产预警系统\scripts\run_all.py"
$trigger = New-ScheduledTaskTrigger -Daily -At "08:00"
Register-ScheduledTask -TaskName "供应链数据自动采集" -Action $action -Trigger $trigger
```

或者用图形界面：`taskschd.msc` → 创建基本任务 → 每天 8:00 → 启动程序 `python` → 参数 `D:\供应链生产预警系统\scripts\run_all.py`

---

## 九、下一步

1. 在 Windows 机器上装好 Node.js + Python + VS Code
2. 把项目整体拷到 `D:\供应链生产预警系统\`
3. 在 SAP GUI 里录制导出操作的 .vbs 脚本，放到 `scripts\` 目录
4. 截 OA 报表导出路径的图
5. 把录制的 .vbs 和截图发给我，我来完成剩下的 Python 脚本
