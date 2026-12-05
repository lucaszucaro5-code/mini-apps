# Crea el venv local para los scripts de migración/análisis de Forma by Luxx.
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\setup_venv.ps1
$ErrorActionPreference = "Stop"
$venv = Join-Path $PSScriptRoot ".venv"
$py = "C:\Users\lucas\AppData\Local\Programs\Python\Python313\python.exe"
if (-not (Test-Path $venv)) { & $py -m venv $venv }
& (Join-Path $venv "Scripts\pip.exe") install --quiet --upgrade pip
& (Join-Path $venv "Scripts\pip.exe") install --quiet "psycopg[binary]"
Write-Host "VENV OK: $venv"
