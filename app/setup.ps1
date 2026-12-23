param([string]$Python = '', [switch]$RebuildFrontend)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$env:PYTHONUTF8='1'
if (!(Test-Path -LiteralPath '.venv\Scripts\python.exe')) {
    if (!$Python) {
        $bundle = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
        if (Test-Path -LiteralPath $bundle) { $Python=$bundle }
        else { $Python='python' }
    }
    & $Python -c "import sys,struct; assert sys.version_info[:2] == (3,12) and struct.calcsize('P') == 8, 'Python 3.12 x64 is required'"
    if ($LASTEXITCODE -ne 0) { throw 'Install Python 3.12 x64, or pass -Python with its executable path.' }
    & $Python -m venv .venv
    if ($LASTEXITCODE -ne 0) { throw 'Python 3.12+ is required; pass -Python with its executable path.' }
}
& .venv\Scripts\python.exe -m pip install --cache-dir .pip-cache -r requirements.lock
if ($LASTEXITCODE -ne 0) { throw 'Python dependency installation failed.' }
if ($RebuildFrontend -or !(Test-Path -LiteralPath 'frontend/dist/index.html')) {
Push-Location frontend
try {
    & npm.cmd ci --cache ..\.npm-cache --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
} finally { Pop-Location }
}
Set-Content -LiteralPath '.venv\setup-complete' -Value 'ready'
Write-Host 'Ready. Double-click start.cmd; stop with stop.cmd.'
