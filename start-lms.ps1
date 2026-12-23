# Run SmartTutor locally from each service directory, without modifying .env or the database schema.
[CmdletBinding()]
param([switch]$CheckOnly, [switch]$ProductionFrontend)
$ErrorActionPreference = 'Stop'
$logDir = Join-Path $env:LOCALAPPDATA 'SmartTutor\logs'
if (!$CheckOnly) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }

function Start-LmsComponent($Name, $Folder, $Program, $Arguments) {
    $directory = Join-Path $PSScriptRoot $Folder
    $binary = if ($Program -eq 'node.exe') { (Get-Command node.exe).Source } else { Join-Path $directory $Program }
    if (!(Test-Path -LiteralPath $binary -PathType Leaf)) {
        throw "Missing $binary. See HUONG_DAN_CHAY.md."
    }
    $output = Join-Path $logDir "$Name-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
    Start-Process -FilePath $binary -ArgumentList $Arguments -WorkingDirectory $directory -WindowStyle Hidden -PassThru -RedirectStandardOutput "$output.out.log" -RedirectStandardError "$output.err.log"
}

function Test-LmsResponse($Name, $Url) {
    try {
        $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 8
        if ($Name -eq 'frontend') { return $response.Content -match 'SmartTutor' }
        $json = $response.Content | ConvertFrom-Json
        if ($Name -eq 'ai') { return $json.status -eq 'healthy' -and $json.vector_ready }
        return $json.status -eq 'ok' -and !!$json.version
    } catch { return $false }
}

function Start-LmsWeb($Name, $Port, $Folder, $App) {
    $url = "http://127.0.0.1:$Port/"
    if ($Name -ne 'frontend') { $url += 'health' }
    $server = $null
    if (!(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)) {
        if ($CheckOnly) { throw "$Name is not running on port $Port." }
        if ($Name -eq 'frontend') {
            $mode = 'dev'
            if ($ProductionFrontend) {
                if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'frontend\.next\BUILD_ID'))) {
                    throw 'Build the frontend first with npm.cmd --prefix frontend run build.'
                }
                $mode = 'start'
            }
            $server = Start-LmsComponent $Name $Folder 'node.exe' "node_modules\next\dist\bin\next $mode --hostname 127.0.0.1 --port 3000"
        } else {
            $server = Start-LmsComponent $Name $Folder 'venv\Scripts\python.exe' "-m uvicorn $App --host 127.0.0.1 --port $Port"
        }
    }
    $deadline = (Get-Date).AddSeconds(100)
    do {
        if (Test-LmsResponse $Name $url) { Write-Host "$Name ready  $url"; return $true }
        if (($server -and $server.HasExited) -or $CheckOnly) { break }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    Write-Warning "$Name unavailable or degraded on port $Port. Check $logDir. Existing processes were left running."
    return $false
}

$env:PYTHONUTF8 = '1'
$env:AI_SERVICE_URL = 'http://127.0.0.1:8001'
$env:DEBUG = 'false'
$failed = @()
foreach ($service in @(
    @{Name='api'; Port=8000; Folder='backend'; App='app.main:app'}
    @{Name='frontend'; Port=3000; Folder='frontend'; App=''}
    @{Name='ai'; Port=8001; Folder='ai-service'; App='main:app'}
)) {
    try { if (!(Start-LmsWeb @service)) { $failed += $service.Name } }
    catch { Write-Warning $_.Exception.Message; $failed += $service.Name }
}

$python = Join-Path $PSScriptRoot 'backend\venv\Scripts\python.exe'
$worker = Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object {
    $_.ExecutablePath -eq $python -and $_.CommandLine -match '\s-m\s+app\.media_worker(\s|$)'
} | Select-Object -First 1
if (!$worker -and !$CheckOnly -and 'ai' -notin $failed -and 'api' -notin $failed) {
    $process = Start-LmsComponent 'materials' 'backend' 'venv\Scripts\python.exe' '-m app.media_worker'
    Start-Sleep -Seconds 3
    if (!$process.HasExited) { $worker = $process }
}
if ($worker) { Write-Host 'Material worker running' } else { $failed += 'materials' }
if ($failed.Count) { throw "Check components: $($failed -join ', ')" }
