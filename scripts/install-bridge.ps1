param(
    [Parameter(Mandatory = $false)]
    [string]$ExtensionId
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$BridgeDir = Join-Path $RepoRoot "bridge"
$ExePath = Join-Path $BridgeDir "target\release\proxyex-bridge.exe"

Write-Host "=== ProxyEx Rust Helper Installer ===" -ForegroundColor Green
Write-Host ""

if (-not (Test-Path $ExePath)) {
    Write-Host "Building lightweight Rust helper (proxyex-bridge.exe)..." -ForegroundColor Cyan
    Push-Location $BridgeDir
    try {
        cargo build --release
        if ($LASTEXITCODE -ne 0) {
            throw "Cargo build failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "Found compiled helper: $ExePath" -ForegroundColor Cyan
}

if (-not $ExtensionId) {
    Write-Host ""
    Write-Host "Open chrome://extensions, find ProxyEx, and copy its ID (32 letters)." -ForegroundColor Yellow
    $ExtensionId = Read-Host "Paste your ProxyEx Chrome Extension ID"
}

$ExtensionId = $ExtensionId.Trim().ToLower()
if ($ExtensionId -notmatch "^[a-p]{32}$") {
    Write-Host "Warning: '$ExtensionId' does not look like a standard 32-character Chrome Extension ID, continuing anyway..." -ForegroundColor Yellow
}

$HostName = "com.proxyex.bridge"
$ConfigDir = Join-Path $env:LOCALAPPDATA "ProxyEx"
New-Item -ItemType Directory -Force -Path $ConfigDir | Out-Null

# Stop running helper if Chrome has it open so we can update the binary cleanly
Get-Process -Name "proxyex-bridge" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 250

# Copy binary into LocalAppData so moving the repo doesn't break Chrome
$InstalledExe = Join-Path $ConfigDir "proxyex-bridge.exe"
Copy-Item -Force $ExePath $InstalledExe

$ManifestPath = Join-Path $ConfigDir "$HostName.json"
$ManifestObj = @{
    name            = $HostName
    description     = "ProxyEx lightweight local proxy relay (RFC 1929 SOCKS5 auth + IP/ping prober)"
    path            = $InstalledExe
    type            = "stdio"
    allowed_origins = @("chrome-extension://$ExtensionId/")
}
$ManifestJson = $ManifestObj | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($ManifestPath, $ManifestJson, (New-Object System.Text.UTF8Encoding $false))

# Register for Chrome & Edge under current user (no Administrator privileges required)
$RegPaths = @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName",
    "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$HostName",
    "HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\$HostName"
)

foreach ($RegPath in $RegPaths) {
    New-Item -Path $RegPath -Force | Out-Null
    Set-ItemProperty -Path $RegPath -Name "(Default)" -Value $ManifestPath
}

Write-Host ""
Write-Host "Success! ProxyEx Rust helper is installed and registered." -ForegroundColor Green
Write-Host "  Helper binary : $InstalledExe"
Write-Host "  Host manifest : $ManifestPath"
Write-Host "  Allowed origin: chrome-extension://$ExtensionId/"
Write-Host ""
Write-Host "Open the ProxyEx extension -> Settings -> click the Refresh icon next to 'Rust SOCKS5 Helper'." -ForegroundColor Cyan
