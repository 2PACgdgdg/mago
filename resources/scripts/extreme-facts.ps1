# Mago - Modo Extremo: leitura (SOMENTE LEITURA) do que muda a receita ADAPTADA de cada PC.
# O que e lido e por que:
#   build          - CurrentBuildNumber: qual ReviOS aceita este Windows (26.04 ate 26200; 26.10 tambem 26300/28000).
#   portable       - chassi de notebook ou bateria: no notebook o Mago mantem a hibernacao.
#   ramGB          - RAM total: o nucleo do Windows so fica preso na memoria com 16 GB ou mais.
#   nvidia         - ha placa NVIDIA (o ajuste do clock da GPU so existe para NVIDIA).
#   monitors       - monitores ativos: com 2 ou mais, desligar o MPO costuma ajudar.
#   otherBrowsers  - navegadores registrados alem do Edge: sem outro, o Edge NAO sai.
#   oneDriveSignedIn - o OneDrive tem conta conectada neste usuario: ai ele NAO sai.
#   xboxInUse      - Gaming Services instalado ou pasta XboxGames: ai os apps do Xbox NAO saem (Game Pass).
#   teamsInUse     - Teams novo (trabalho/escola) instalado: o ReviOS removeria ele tambem.
#   otherAntivirus - antivirus de outras empresas (o AME exige que nao haja).
#   rebootPending  - atualizacao esperando reiniciar (o AME exige que nao haja).
#
# Modo: check (unico). Nao altera nada, nao acessa a rede, nao usa Invoke-Expression. Nomes de conta, e-mails e
# caminhos pessoais NAO saem daqui: so sim/nao e nomes de programas.
# Chamado por src/main/extreme, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check')][string]$Mode,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$script:commands = @()

function Test-Elevated {
    $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-SafeText([string]$Text) {
    if ([string]::IsNullOrWhiteSpace($Text)) { return '' }
    $line = ($Text -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -First 1)
    return ([regex]::Replace("$line", '[^\x20-\x7E]', '?')).Trim()
}

function Write-Result([System.Collections.Specialized.OrderedDictionary]$Data) {
    $Data['mode'] = $Mode
    $Data['dryRun'] = [bool]$DryRun
    $Data['commands'] = @($script:commands)
    $Data | ConvertTo-Json -Depth 6 -Compress
}

# Cada leitura e isolada: se uma falhar, o valor fica $null ("nao lido") e as outras seguem.
function Try-Read([scriptblock]$Block) {
    try { return (& $Block) } catch { return $null }
}

function Get-Build {
    $v = (Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -Name 'CurrentBuildNumber').CurrentBuildNumber
    return [int]$v
}

function Get-Portable {
    $portableTypes = @(8, 9, 10, 11, 12, 14, 18, 21, 30, 31, 32)
    $types = @((Get-CimInstance -ClassName Win32_SystemEnclosure).ChassisTypes)
    foreach ($t in $types) { if ($portableTypes -contains [int]$t) { return $true } }
    $battery = @(Get-CimInstance -ClassName Win32_Battery)
    return ($battery.Count -gt 0)
}

function Get-RamGB {
    $bytes = (Get-CimInstance -ClassName Win32_ComputerSystem).TotalPhysicalMemory
    return [math]::Round([double]$bytes / 1GB, 1)
}

function Get-Nvidia {
    $names = @(Get-CimInstance -ClassName Win32_VideoController | ForEach-Object { "$($_.Name)" })
    foreach ($n in $names) { if ($n -match 'NVIDIA') { return $true } }
    return $false
}

function Get-Monitors {
    $all = @(Get-CimInstance -Namespace 'root\wmi' -ClassName WmiMonitorBasicDisplayParams)
    $active = @($all | Where-Object { $_.Active })
    return $active.Count
}

function Get-OtherBrowsers {
    $found = @()
    foreach ($root in @('HKLM:\SOFTWARE\Clients\StartMenuInternet', 'HKCU:\SOFTWARE\Clients\StartMenuInternet', 'HKLM:\SOFTWARE\WOW6432Node\Clients\StartMenuInternet')) {
        if (-not (Test-Path -LiteralPath $root)) { continue }
        foreach ($k in (Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue)) {
            $name = ''
            try { $name = (Get-ItemProperty -LiteralPath $k.PSPath -ErrorAction Stop).'(default)' } catch { }
            if (-not $name) { $name = $k.PSChildName }
            $name = Get-SafeText "$name"
            if ($name -match 'Edge|Internet Explorer|IEXPLORE') { continue }
            # tira sufixos de instalacao (ex.: "Google Chrome" de "Google Chrome.ABC123")
            $name = ($name -replace '\.[A-Z0-9]{6,}$', '')
            if ($name -and ($found -notcontains $name)) { $found += $name }
        }
    }
    return @($found)
}

function Get-OneDriveSignedIn {
    $root = 'HKCU:\Software\Microsoft\OneDrive\Accounts'
    if (-not (Test-Path -LiteralPath $root)) { return $false }
    foreach ($k in (Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue)) {
        $p = $null
        try { $p = Get-ItemProperty -LiteralPath $k.PSPath -ErrorAction Stop } catch { }
        if ($p -and ("$($p.UserFolder)" -ne '' -or "$($p.UserEmail)" -ne '')) { return $true }
    }
    return $false
}

function Get-XboxInUse {
    $gs = @(Get-AppxPackage -Name 'Microsoft.GamingServices' -ErrorAction SilentlyContinue)
    if ($gs.Count -gt 0) { return $true }
    foreach ($d in @(Get-CimInstance -ClassName Win32_LogicalDisk -Filter 'DriveType=3')) {
        if (Test-Path -LiteralPath ("$($d.DeviceID)" + '\XboxGames')) { return $true }
    }
    return $false
}

function Get-TeamsInUse {
    $t = @(Get-AppxPackage -Name 'MSTeams' -ErrorAction SilentlyContinue)
    return ($t.Count -gt 0)
}

function Get-OtherAntivirus {
    $out = @()
    foreach ($p in @(Get-CimInstance -Namespace 'root\SecurityCenter2' -ClassName AntiVirusProduct)) {
        $n = Get-SafeText "$($p.displayName)"
        if ($n -and $n -notmatch 'Windows Defender|Microsoft Defender' -and ($out -notcontains $n)) { $out += $n }
    }
    return @($out)
}

function Get-RebootPending {
    if (Test-Path -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending') { return $true }
    if (Test-Path -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') { return $true }
    return $false
}

function Invoke-Main {
    $facts = [ordered]@{
        build            = (Try-Read { Get-Build })
        portable         = (Try-Read { Get-Portable })
        ramGB            = (Try-Read { Get-RamGB })
        nvidia           = (Try-Read { Get-Nvidia })
        monitors         = (Try-Read { Get-Monitors })
        otherBrowsers    = @(Try-Read { Get-OtherBrowsers })
        oneDriveSignedIn = (Try-Read { Get-OneDriveSignedIn })
        xboxInUse        = (Try-Read { Get-XboxInUse })
        teamsInUse       = (Try-Read { Get-TeamsInUse })
        otherAntivirus   = @(Try-Read { Get-OtherAntivirus })
        rebootPending    = (Try-Read { Get-RebootPending })
    }
    return [ordered]@{ ok = $true; isElevated = (Test-Elevated); state = $facts }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
