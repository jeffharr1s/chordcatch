# Starts whatever isn't running (engine on 8001, web app on 8081), then opens ChordCatch.
$root = Split-Path $PSScriptRoot -Parent

function Test-Port($port) {
    [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

function Start-Server($folder, $command) {
    Start-Process powershell -WindowStyle Minimized -WorkingDirectory (Join-Path $root $folder) `
        -ArgumentList '-NoProfile', '-NoExit', '-Command', $command
}

# 0.0.0.0 because frontend\.env reaches the engine by this PC's network address.
if (-not (Test-Port 8001)) {
    Start-Server 'backend' '.\.venv\Scripts\python.exe -m uvicorn server:app --host 0.0.0.0 --port 8001'
}
if (-not (Test-Port 8081)) {
    Start-Server 'frontend' 'yarn start --lan'
}

$deadline = (Get-Date).AddMinutes(3)
while (-not ((Test-Port 8001) -and (Test-Port 8081))) {
    if ((Get-Date) -gt $deadline) {
        (New-Object -ComObject WScript.Shell).Popup(
            "ChordCatch didn't start. Look in the minimized PowerShell windows for the error.",
            0, 'ChordCatch', 16) | Out-Null
        exit 1
    }
    Start-Sleep -Seconds 1
}

Start-Process chrome -ArgumentList '--app=http://localhost:8081'
