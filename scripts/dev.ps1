# Local development launcher for Windows machines without Docker (see dev.cmd for usage).
# It uses the portable tools in .tools\ when they exist and changes nothing outside the repo:
#   .tools\node      Node.js 22 (zip from nodejs.org)
#   .tools\mysql     MySQL 8.4 (zip from dev.mysql.com); data lives in .tools\mysql-data
#   .tools\mailpit   Mailpit (zip from github.com/axllent/mailpit), optional
# Messages are ASCII on purpose: Windows PowerShell 5.1 misreads UTF-8 scripts without a BOM.

$ErrorActionPreference = 'Stop'
$command = if ($args.Count -gt 0) { $args[0] } else { 'start' }
$root = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $root '.tools'
$mysqlBin = Join-Path $tools 'mysql\bin'
$mysqlData = Join-Path $tools 'mysql-data'
$mailpitExe = Join-Path $tools 'mailpit\mailpit.exe'
Set-Location $root

function Test-Port([int]$port) {
  [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

function Wait-Port([int]$port, [int]$seconds, [string]$what) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while (-not (Test-Port $port)) {
    if ((Get-Date) -gt $deadline) { throw "$what khong khoi dong duoc trong $seconds giay." }
    Start-Sleep -Milliseconds 500
  }
}

function Invoke-Checked([string]$what, [scriptblock]$action) {
  & $action
  if ($LASTEXITCODE -ne 0) { throw "$what that bai (ma loi $LASTEXITCODE)." }
}

function Start-MySql {
  if (Test-Port 3306) { Write-Host '[mysql]   dang chay o cong 3306'; return }
  if (-not (Test-Path (Join-Path $mysqlBin 'mysqld.exe'))) {
    throw 'Khong co MySQL o cong 3306 va khong co .tools\mysql. Hay chay "docker compose up -d db mailpit" hoac giai nen MySQL 8.4 vao .tools\mysql.'
  }
  # Same settings as the db service of docker-compose.yml: loopback only, UTC, utf8mb4.
  $serverArgs = @(
    '--no-defaults',
    "--basedir=$(($tools -replace '\\', '/'))/mysql",
    "--datadir=$(($mysqlData -replace '\\', '/'))",
    '--port=3306', '--bind-address=127.0.0.1', '--mysqlx=OFF',
    '--character-set-server=utf8mb4', '--default-time-zone=+00:00', '--skip-log-bin',
    "--log-error=$(($mysqlData -replace '\\', '/'))/error.log"
  )
  $firstRun = -not (Test-Path (Join-Path $mysqlData 'mysql'))
  if ($firstRun) {
    Write-Host '[mysql]   khoi tao thu muc du lieu (lan dau)...'
    Invoke-Checked 'Khoi tao MySQL' { & (Join-Path $mysqlBin 'mysqld.exe') @serverArgs --initialize-insecure }
  }
  Start-Process -FilePath (Join-Path $mysqlBin 'mysqld.exe') -ArgumentList $serverArgs -WindowStyle Hidden
  Wait-Port 3306 60 'MySQL'
  if ($firstRun) {
    # Same accounts as docker-compose.yml; the app user may create the shadow and test databases.
    $sql = "CREATE DATABASE IF NOT EXISTS thi_trac_nghiem CHARACTER SET utf8mb4; " +
      "CREATE USER IF NOT EXISTS 'app'@'%' IDENTIFIED BY 'app'; " +
      "GRANT ALL PRIVILEGES ON *.* TO 'app'@'%'; " +
      "ALTER USER 'root'@'localhost' IDENTIFIED BY 'root'; FLUSH PRIVILEGES;"
    Invoke-Checked 'Tao tai khoan MySQL' {
      & (Join-Path $mysqlBin 'mysql.exe') --no-defaults --host=127.0.0.1 --port=3306 -u root -e $sql
    }
  }
  Write-Host '[mysql]   da chay o 127.0.0.1:3306 (app/app)'
}

function Start-Mailpit {
  if (Test-Port 1025) { Write-Host '[mailpit] dang chay (SMTP 1025, xem thu o http://localhost:8025)'; return }
  if (-not (Test-Path $mailpitExe)) {
    Write-Host '[mailpit] khong co .tools\mailpit: thu se duoc ghi ra log cua may chu'
    return
  }
  Start-Process -FilePath $mailpitExe -ArgumentList '--smtp', '127.0.0.1:1025', '--listen', '127.0.0.1:8025' -WindowStyle Hidden
  Wait-Port 1025 30 'Mailpit'
  Write-Host '[mailpit] da chay (SMTP 1025, xem thu o http://localhost:8025)'
}

function Stop-Services {
  if ((Test-Port 3306) -and (Test-Path (Join-Path $mysqlBin 'mysqladmin.exe'))) {
    # mysqladmin warns on stderr about the password argument; that must not abort the script.
    $ErrorActionPreference = 'Continue'
    & (Join-Path $mysqlBin 'mysqladmin.exe') --no-defaults --host=127.0.0.1 --port=3306 -u root -proot shutdown 2>&1 | Out-Null
    $ErrorActionPreference = 'Stop'
    Write-Host '[mysql]   da dung'
  }
  Get-Process -Name mailpit -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -eq $mailpitExe } |
    ForEach-Object { Stop-Process -Id $_.Id -Force; Write-Host '[mailpit] da dung' }
}

function Use-PortableNode {
  $nodeDir = Join-Path $tools 'node'
  if (Test-Path (Join-Path $nodeDir 'node.exe')) { $env:PATH = "$nodeDir;$mysqlBin;$env:PATH" }
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Khong tim thay Node.js. Cai Node.js 22 LTS (winget install OpenJS.NodeJS.LTS) hoac giai nen ban zip vao .tools\node.'
  }
  # Smart App Control blocks Playwright's unsigned WebKit build: run the iPhone profile on Chromium.
  $sac = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -ErrorAction SilentlyContinue).VerifiedAndReputablePolicyState
  if ($sac -eq 1 -and -not $env:E2E_WEBKIT) { $env:E2E_WEBKIT = 'off' }
}

try {
  switch ($command) {
    'stop' { Stop-Services }
    'services' { Start-MySql; Start-Mailpit }
    'exec' {
      if ($args.Count -lt 2) { throw 'Thieu lenh. Vi du: dev.cmd exec npm test' }
      Use-PortableNode
      if (-not (Test-Port 3306)) { Start-MySql }
      $rest = @($args | Select-Object -Skip 2)
      & $args[1] @rest
      exit $LASTEXITCODE
    }
    'start' {
      Use-PortableNode
      Start-MySql
      Start-Mailpit
      # npm.cmd, not npm: PowerShell would pick npm.ps1 and swallow the "--" separator.
      if (-not (Test-Path (Join-Path $root 'node_modules'))) {
        Invoke-Checked 'npm install' { npm.cmd install --no-audit --no-fund }
      }
      Invoke-Checked 'Cap nhat CSDL (prisma migrate deploy)' { npm.cmd run db:deploy --silent }
      Invoke-Checked 'Tao du lieu mau' { npm.cmd run seed --silent -w '@app/server' -- --if-empty }
      Write-Host ''
      Write-Host 'Web:  http://localhost:5173      API: http://localhost:3000/api/health'
      Write-Host 'Dung may chu: Ctrl+C.   Dung MySQL va Mailpit: dev.cmd stop'
      Write-Host ''
      npm.cmd run dev
    }
    default { throw "Lenh khong hop le: $command. Dung: dev.cmd [services | exec <lenh> | stop]" }
  }
} catch {
  Write-Host "LOI: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
