# Stops ChordCatch's backend (8001) and web app (8081), then starts both again.
#   -Update : first get the latest main and install what it needs.
param([switch]$Update)

$root = Split-Path $PSScriptRoot -Parent

function Stop-Server($port, $marker) {
    $listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if (-not $listener) { return }
    $top = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
    # Climb to the window that launched it, so no empty window is left behind.
    while ($true) {
        $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($top.ParentProcessId)"
        if (-not $parent -or $parent.CommandLine -notmatch $marker) { break }
        $top = $parent
    }
    taskkill /PID $top.ProcessId /T /F | Out-Null
}

# Keeps the window open so the error can be read.
function Stop-WithError($message) {
    Write-Host "`n$message" -ForegroundColor Red
    Read-Host 'Press Enter to close'
    exit 1
}

function Invoke-Step($label, $folder, [scriptblock]$command) {
    Write-Host "`n== $label" -ForegroundColor Cyan
    Push-Location (Join-Path $root $folder)
    # Cleared first: a command that can't launch sets no exit code, which counts as failed.
    $global:LASTEXITCODE = $null
    & $command
    $code = $LASTEXITCODE
    Pop-Location
    if ($code -ne 0) { Stop-WithError "$label failed. See the messages above." }
}

# Get the code before stopping anything, so a failure here leaves the app running.
if ($Update) {
    $branch = git -C $root branch --show-current
    if ($branch -ne 'main') {
        Stop-WithError "This folder is on '$branch', not main, so nothing was updated."
    }
    Invoke-Step 'Getting the latest code' '.' { git pull --ff-only origin main }
}

Stop-Server 8001 'uvicorn server:app'
Stop-Server 8081 'yarn(\.js)?"? start|expo"? start'

# Installed while stopped: Windows can't replace files a running server holds open.
if ($Update) {
    Invoke-Step 'Installing backend packages' 'backend' { .\.venv\Scripts\python.exe -m pip install --quiet -r requirements.txt }
    Invoke-Step 'Installing web app packages' 'frontend' { yarn install --frozen-lockfile }
    Remove-Item (Join-Path $root 'frontend\.metro-cache') -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host "`n== Starting ChordCatch" -ForegroundColor Cyan
& (Join-Path $PSScriptRoot 'start-chordcatch.ps1')
if ($Update -and $LASTEXITCODE -eq 1) { Stop-WithError "ChordCatch didn't start." }
