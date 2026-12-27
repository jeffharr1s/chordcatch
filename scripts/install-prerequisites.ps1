$ErrorActionPreference = 'Stop'

if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    throw 'Windows Package Manager (winget) is required. Install or update App Installer from the Microsoft Store.'
}

function Refresh-ProcessPath {
    $machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = "$env:Path;$machinePath;$userPath"
}

function Test-Python312 {
    if (-not (Get-Command py -ErrorAction SilentlyContinue)) { return $false }
    & py -3.12 --version 2>$null | Out-Null
    return $LASTEXITCODE -eq 0
}

function Test-CompatibleNode {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { return $false }
    $nodeVersion = & node --version
    if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v(\d+)\.(\d+)\.') { return $false }
    $major = [int]$Matches[1]
    $minor = [int]$Matches[2]
    return ($major -eq 22 -and $minor -ge 13) -or
        ($major -eq 24 -and $minor -ge 3) -or $major -ge 26
}

function Install-Package([string]$Id, [string]$Name) {
    Write-Host "`nInstalling $Name. Follow the installer and any agreement prompts."
    & winget install --id $Id --exact --source winget --interactive
    if ($LASTEXITCODE -ne 0) {
        throw "$Name installation did not complete successfully (winget exit code $LASTEXITCODE)."
    }
    Refresh-ProcessPath
}

if (Test-Python312) {
    Write-Host 'Python 3.12 is already available.'
} else {
    Install-Package 'Python.Python.3.12' 'Python 3.12'
    if (-not (Test-Python312)) {
        throw 'Python 3.12 could not be verified. Open a new PowerShell window and rerun this script.'
    }
}

if (Test-CompatibleNode) {
    Write-Host "A compatible Node.js is already available: $(& node --version)"
} else {
    Install-Package 'OpenJS.NodeJS.LTS' 'Node.js LTS'
    if (-not (Test-CompatibleNode)) {
        throw 'A compatible Node.js could not be verified. Check your PATH, open a new PowerShell window, and rerun this script.'
    }
}
if (-not (Get-Command corepack -ErrorAction SilentlyContinue)) {
    Write-Warning 'Corepack was not found. The frontend setup uses corepack yarn; install Corepack before running it.'
}

if (Get-Command ffmpeg -ErrorAction SilentlyContinue) {
    Write-Host 'ffmpeg is already available.'
} else {
    # Reads the browser's recordings; without it key, chord and BPM stay empty.
    Install-Package 'Gyan.FFmpeg' 'ffmpeg'
    if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
        throw 'ffmpeg could not be verified. Open a new PowerShell window and rerun this script.'
    }
}

$mongo = Get-Service -Name 'MongoDB' -ErrorAction SilentlyContinue
if (-not $mongo) {
    Write-Host "`nIn the MongoDB installer choose Complete, then select 'Install MongoD as a Service'."
    Install-Package 'MongoDB.Server' 'MongoDB Community Server'
    $mongo = Get-Service -Name 'MongoDB' -ErrorAction SilentlyContinue
    if (-not $mongo) {
        throw 'MongoDB service was not found. Configure MongoDB as a Windows service, then rerun this script.'
    }
}
if ($mongo.Status -ne 'Running') {
    Write-Host 'Starting the MongoDB service. Administrator permission may be required.'
    Start-Service -Name 'MongoDB'
    $mongo = Get-Service -Name 'MongoDB'
    $mongo.WaitForStatus([System.ServiceProcess.ServiceControllerStatus]::Running, [TimeSpan]::FromSeconds(30))
}
Write-Host 'MongoDB service is running.'

Write-Host "`nInstall Expo Go on your phone: https://expo.dev/go"
Write-Host 'Expo Go must support this project''s Expo SDK; a development build may otherwise be required.'
Write-Host 'Open a new PowerShell window before following the README setup instructions.'
