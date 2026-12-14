$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$backendDir = Join-Path $PSScriptRoot 'backend'
$frontendDir = Join-Path $PSScriptRoot 'frontend'

Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$backendDir'; .\.venv\Scripts\python.exe manage.py runserver 8000"
Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$frontendDir'; npm run dev"
Write-Host 'Started Nexus AI backend (http://localhost:8000) and frontend (http://localhost:5173).'
