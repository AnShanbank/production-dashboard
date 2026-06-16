@echo off
chcp 65001 >nul
cd /d "%~dp0"
py sap_export.py
pause
