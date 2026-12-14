$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

Write-Host 'Checking required software...'
$pyCmd = Get-Command python -ErrorAction SilentlyContinue
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$npmCmd = Get-Command npm -ErrorAction SilentlyContinue
if (-not $pyCmd -or -not $nodeCmd -or -not $npmCmd) {
    throw 'Python, Node.js, and npm must be installed and available in PATH.'
}
& python --version
& node --version
& npm --version

if (!(Test-Path backend/.venv)) {
    Write-Host 'Creating Python virtual environment at backend/.venv...'
    python -m venv backend/.venv
    if ($LASTEXITCODE) { throw 'venv creation failed' }
} else {
    Write-Host 'Existing backend/.venv found; preserving it.'
}

$py = Join-Path $PSScriptRoot 'backend/.venv/Scripts/python.exe'
& $py -m pip install -r backend/requirements.txt
if ($LASTEXITCODE) { throw 'Python dependency installation failed' }

if (!(Test-Path backend/.env)) {
    Copy-Item backend/.env.example backend/.env
    $secret = & $py -c "import secrets; print(secrets.token_urlsafe(48))"
    Add-Content backend/.env "SECRET_KEY=$secret"
    Add-Content backend/.env "DJANGO_SECRET_KEY=$secret"
    Write-Host 'Created backend/.env with generated SECRET_KEY.'
} else {
    Write-Host 'Existing backend/.env found; preserving existing credentials.'
}

Push-Location backend
& $py manage.py check
if ($LASTEXITCODE) { throw 'Django system check failed' }
& $py manage.py migrate
if ($LASTEXITCODE) { throw 'Django migration failed' }
Pop-Location

Push-Location frontend
npm install
if ($LASTEXITCODE) { throw 'Frontend npm install failed' }
Pop-Location

Write-Host 'Setup complete. Run start.ps1 to start backend (http://localhost:8000) and frontend (http://localhost:5173).'
