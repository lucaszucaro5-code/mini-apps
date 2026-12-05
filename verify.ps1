$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

$py = "C:\Users\lucas\AppData\Local\Programs\Python\Python313\python.exe"
$secAuditor = "C:\Users\lucas\.gemini\config\skills\ingenieria-agentica\scripts\audit_repo_security.py"

Write-Host "=== [1/2] Forma by Luxx: Auditoria de seguridad e higiene Git ===" -ForegroundColor Cyan
& $py $secAuditor $PSScriptRoot --require-git
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "=== [2/2] Forma by Luxx: Suite de integridad PWA, sintaxis JS y protocolo v7.1 ===" -ForegroundColor Cyan
& $py (Join-Path $PSScriptRoot "tests\test_forma_integrity.py") -v
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "VERIFY PASS: Forma by Luxx aprobada sin errores." -ForegroundColor Green
exit 0
