# dev-start.ps1
# If the Boardwalk local server is already running on port 3000, just open it
# in Chrome. Otherwise build the site (incremental, so it's quick) and serve
# dist/ in its own window, wait for it to come up, then open Chrome.

$ErrorActionPreference = 'Stop'

$projectDir = Split-Path -Parent $PSScriptRoot
$port       = 3000
$url        = "http://localhost:$port"

function Test-ServerUp {
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $client.Connect('127.0.0.1', $port)
        $client.Close()
        return $true
    } catch {
        return $false
    }
}

function Open-InChrome {
    param([string]$Target)
    # Prefer Chrome; fall back to the default browser if Chrome isn't found.
    $chrome = @(
        "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
        "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
        "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1

    if ($chrome) {
        Start-Process -FilePath $chrome -ArgumentList $Target
    } else {
        Write-Warning "Chrome not found; opening in the default browser."
        Start-Process $Target
    }
}

Set-Location $projectDir

if (Test-ServerUp) {
    Write-Host "Boardwalk server already running on port $port - opening $url"
    Open-InChrome $url
    exit 0
}

Write-Host "Boardwalk server not running. Building and starting it..."

# Server gets its own cmd window (kept open with /k so you can read output).
Start-Process -FilePath 'cmd.exe' `
    -ArgumentList '/k', "title Boardwalk Server & npm run build & npm run preview -- -l $port" `
    -WorkingDirectory $projectDir

Write-Host "Waiting for the server to come up..."
$maxWaitSeconds = 180
for ($i = 0; $i -lt $maxWaitSeconds; $i++) {
    if (Test-ServerUp) {
        Write-Host "Server is up - opening $url"
        Open-InChrome $url
        exit 0
    }
    Start-Sleep -Seconds 1
}

Write-Warning "Server did not come up within $maxWaitSeconds seconds. Check the Boardwalk Server window."
Open-InChrome $url
