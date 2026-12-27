# Stops ChordCatch's backend (8001) and web app (8081), then starts both again.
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

Stop-Server 8001 'uvicorn server:app'
Stop-Server 8081 'yarn(\.js)?"? start|expo"? start'
& (Join-Path $PSScriptRoot 'start-chordcatch.ps1')
