# Windows demo launcher. Run from any directory, with Docker Desktop installed.
param([string]$Address)
$ErrorActionPreference = 'Stop'
function Test-DockerReady {
    try {
        docker info --format '{{.ServerVersion}}' 2>$null | Out-Null
        return ($LASTEXITCODE -eq 0)
    } catch { return $false }
}
Push-Location $PSScriptRoot
$previousIp = $env:NAVIGATOR_LAN_IP
try {
    $physical = @(Get-NetAdapter -Physical | Where-Object Status -eq 'Up')
    $candidates = foreach ($nic in $physical) {
        $cfg = Get-NetIPConfiguration -InterfaceIndex $nic.ifIndex
        foreach ($ip in $cfg.IPv4Address) {
            if ($ip.IPAddress -like '169.254.*') { continue }
            [pscustomobject]@{
                IP = $ip.IPAddress
                Gateway = [bool]$cfg.IPv4DefaultGateway
                Wireless = ($nic.PhysicalMediaType -match '802\.11|Wireless')
                Index = $nic.ifIndex
            }
        }
    }
    if (!$Address) {
        $choice = $candidates | Sort-Object @{Expression='Gateway';Descending=$true}, @{Expression='Wireless';Descending=$true}, Index | Select-Object -First 1
        if (!$choice) { throw 'No active LAN IPv4 found. Connect the laptop to Wi-Fi or Ethernet.' }
        $Address = $choice.IP
    } elseif ($Address -notin @((Get-NetIPAddress -AddressFamily IPv4).IPAddress)) {
        throw 'The supplied IPv4 address is not assigned to this computer.'
    }
    $env:NAVIGATOR_LAN_IP = $Address
    $url = "http://${Address}:8081/"
    $null = Get-Command docker -ErrorAction Stop
    if (!(Test-DockerReady)) {
        $desktop = Join-Path $env:ProgramFiles 'Docker/Docker/Docker Desktop.exe'
        if (Test-Path $desktop) { Start-Process -FilePath $desktop -WindowStyle Hidden }
        else { docker desktop start; if ($LASTEXITCODE) { throw 'Start Docker Desktop and retry.' } }
        $deadline = (Get-Date).AddMinutes(2)
        do {
            Start-Sleep -Seconds 2
            $running = Test-DockerReady
        } until ($running -or (Get-Date) -gt $deadline)
        if (!$running) { throw 'Docker Desktop is not ready.' }
    }
    if (!(Test-Path -LiteralPath .env)) {
        $secret = [guid]::NewGuid().ToString('N')
        [IO.File]::WriteAllText((Join-Path $PSScriptRoot '.env'),"ADMIN_LOGIN=admin`nADMIN_PASSWORD=$secret`n")
        Write-Host 'Created .env with a random administrator password.'
    }
    # The classic builder also supports Windows checkout paths containing Cyrillic.
    $builder = $env:DOCKER_BUILDKIT
    try {
        docker build -t tulsu-navigator-local .
        if ($LASTEXITCODE) {
            $env:DOCKER_BUILDKIT = '0'
            docker build -t tulsu-navigator-local .
            if ($LASTEXITCODE) { throw 'Docker build failed.' }
        }
    } finally { $env:DOCKER_BUILDKIT = $builder }
    $compose = @('compose','-f','compose.yaml','-f','compose.demo.yaml')
    docker @compose up -d --no-build
    if ($LASTEXITCODE) { throw 'Docker Compose failed.' }
    $ready = $false
    for ($i=0; $i -lt 30; $i++) {
        try {
            $null = Invoke-RestMethod ($url+'api/buildings') -TimeoutSec 2
            $null = Invoke-WebRequest -UseBasicParsing "http://${Address}:8091/" -TimeoutSec 2
            $ready = $true
            break
        } catch { Start-Sleep -Seconds 1 }
    }
    if (!$ready) { throw "Navigator or admin did not become ready at $Address." }
    $output = docker @compose exec -T navigator node scripts/demo-qr.cjs $url
    if ($LASTEXITCODE) { throw 'QR generation failed.' }
    $qr = $output | ConvertFrom-Json
    $dir = [IO.Directory]::CreateDirectory((Join-Path $PSScriptRoot 'build'))
    $svg = Join-Path $dir.FullName 'demo-qr.svg'
    [IO.File]::WriteAllText($svg,$qr.svg)
    Write-Host "Navigator: $url"
    Write-Host "QR image: $svg"
    foreach ($row in $qr.rows) {
        foreach ($run in [regex]::Matches($row,'0+|1+')) {
            $color = if ($run.Value[0] -eq '1') { 'Black' } else { 'White' }
            Write-Host (' ' * (2*$run.Length)) -BackgroundColor $color -NoNewline
        }
        Write-Host ''
    }
} finally {
    $env:NAVIGATOR_LAN_IP = $previousIp
    Pop-Location
}
