# Mago - coleta do estado do Windows (SOMENTE LEITURA)
#
# Finalidade: ler versao do Windows, plano de energia, seguranca, programas de
# inicializacao, servicos e processos e devolver um unico JSON na saida padrao.
# O que NAO faz: nao altera nada, nao grava arquivos, nao acessa a rede.
# Privacidade: de cada programa de inicializacao guarda so nome e caminho do executavel
# (nunca os argumentos da linha de comando); nao coleta nome de usuario nem do computador.
#
# Chamado por src/main/scan/runner.ts, que confere o hash SHA-256 deste arquivo
# antes de executa-lo. Mantenha este arquivo somente em ASCII.

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$result = [ordered]@{ errors = @() }

function Invoke-Section([string]$Name, [scriptblock]$Block) {
    try {
        $result[$Name] = & $Block
    } catch {
        $result.errors += [ordered]@{ section = $Name; message = $_.Exception.Message }
    }
}

function Format-Date($Value) {
    if ($null -eq $Value) { return $null }
    try { return ([datetime]$Value).ToUniversalTime().ToString('o') } catch { return $null }
}

function Get-RegValue([string]$Path, [string]$Name) {
    try { return (Get-ItemProperty -Path $Path -Name $Name -ErrorAction Stop).$Name } catch { return $null }
}

# Extrai so o caminho do executavel de uma linha de comando (sem argumentos).
function Get-ExePath([string]$Command) {
    if ([string]::IsNullOrWhiteSpace($Command)) { return '' }
    $c = [Environment]::ExpandEnvironmentVariables($Command.Trim())
    if ($c.StartsWith('"')) {
        $end = $c.IndexOf('"', 1)
        if ($end -gt 1) { return $c.Substring(1, $end - 1) }
        return $c.Trim('"')
    }
    $m = [regex]::Match($c, '^(.+?\.(exe|bat|cmd|com|lnk|msc|cpl))(\s|$)', 'IgnoreCase')
    if ($m.Success) { return $m.Groups[1].Value }
    return $c
}

# Le o valor "atual" (CA) de um ajuste do powercfg sem depender do idioma:
# a saida termina com dois valores hexadecimais, o penultimo e CA e o ultimo e CC.
function Get-PowerSettingAC([string]$SubGroup, [string]$Setting) {
    try {
        $text = (& "$env:SystemRoot\System32\powercfg.exe" /query SCHEME_CURRENT $SubGroup $Setting) -join "`n"
        $hex = @([regex]::Matches($text, '0x[0-9a-fA-F]{8}') | ForEach-Object { $_.Value })
        if ($hex.Count -ge 2) { return [Convert]::ToInt32($hex[$hex.Count - 2], 16) }
    } catch { }
    return $null
}

# Mede o tamanho de uma pasta sem seguir atalhos/junctions e com limite de arquivos e de tempo
# (a medida e, no minimo, o que foi contado quando 'truncated' e verdadeiro). Nao devolve o caminho.
function Measure-Folder([string]$Path, [int]$MaxFiles = 60000, [int]$MaxSeconds = 6) {
    $r = [ordered]@{ exists = $false; bytes = [long]0; oldBytes = [long]0; files = 0; truncated = $false }
    if ([string]::IsNullOrWhiteSpace($Path) -or -not (Test-Path -LiteralPath $Path -PathType Container)) { return $r }
    $r.exists = $true
    $limit = (Get-Date).AddDays(-7)
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $pending = New-Object System.Collections.Generic.Stack[string]
    $pending.Push($Path)
    while ($pending.Count -gt 0) {
        if ($r.files -ge $MaxFiles -or $clock.Elapsed.TotalSeconds -ge $MaxSeconds) { $r.truncated = $true; break }
        $current = $pending.Pop()
        try {
            $info = New-Object System.IO.DirectoryInfo($current)
            foreach ($entry in $info.EnumerateFileSystemInfos()) {
                if (($entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { continue }
                if (($entry.Attributes -band [System.IO.FileAttributes]::Directory) -ne 0) {
                    $pending.Push($entry.FullName)
                } else {
                    $r.files++
                    $r.bytes += $entry.Length
                    if ($entry.LastWriteTime -lt $limit) { $r.oldBytes += $entry.Length }
                }
            }
        } catch { }
    }
    return $r
}

Invoke-Section 'context' {
    $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
    [ordered]@{
        isElevated        = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
        powershellVersion = $PSVersionTable.PSVersion.ToString()
    }
}

Invoke-Section 'os' {
    $os = Get-CimInstance Win32_OperatingSystem
    $cv = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
    $bootSeconds = $null
    $bootEventAt = $null
    try {
        # Evento 100 do Diagnostics-Performance: duracao da ultima inicializacao medida pelo proprio Windows.
        $evt = Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Diagnostics-Performance/Operational'; Id = 100 } -MaxEvents 1 -ErrorAction Stop
        $xml = [xml]$evt.ToXml()
        $ms = ($xml.Event.EventData.Data | Where-Object { $_.Name -eq 'BootTime' }).'#text'
        if ($ms) { $bootSeconds = [math]::Round([double]$ms / 1000, 1) }
        $bootEventAt = Format-Date $evt.TimeCreated
    } catch { }
    [ordered]@{
        caption        = $os.Caption
        version        = $os.Version
        buildNumber    = $os.BuildNumber
        ubr            = $cv.UBR
        displayVersion = $(if ($cv.DisplayVersion) { $cv.DisplayVersion } else { $cv.ReleaseId })
        editionId      = $cv.EditionID
        architecture   = $os.OSArchitecture
        installDate    = Format-Date $os.InstallDate
        lastBoot       = Format-Date $os.LastBootUpTime
        locale         = (Get-UICulture).Name
        fastStartup    = Get-RegValue 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Power' 'HiberbootEnabled'
        bootSeconds    = $bootSeconds
        bootEventAt    = $bootEventAt
    }
}

Invoke-Section 'power' {
    # Nome do plano via CIM (o texto do powercfg depende do idioma e do codepage do console).
    $plan = Get-CimInstance -Namespace 'root\cimv2\power' -ClassName Win32_PowerPlan | Where-Object { $_.IsActive } | Select-Object -First 1
    $guid = $null
    if ($plan -and $plan.InstanceID -match '\{([0-9a-fA-F-]{36})\}') { $guid = $Matches[1].ToLower() }
    [ordered]@{
        planGuid    = $guid
        planName    = $(if ($plan) { $plan.ElementName } else { $null })
        cpuMinPctAC = Get-PowerSettingAC 'SUB_PROCESSOR' 'PROCTHROTTLEMIN'
        cpuMaxPctAC = Get-PowerSettingAC 'SUB_PROCESSOR' 'PROCTHROTTLEMAX'
        hwSchMode   = Get-RegValue 'HKLM:\SYSTEM\CurrentControlSet\Control\GraphicsDrivers' 'HwSchMode'
        gameMode    = Get-RegValue 'HKCU:\Software\Microsoft\GameBar' 'AutoGameModeEnabled'
        gameDvr     = Get-RegValue 'HKCU:\System\GameConfigStore' 'GameDVR_Enabled'
        # Suspensao seletiva de USB na tomada (identificadores da pagina da Microsoft sobre o Teams Rooms) e o nivel de aceleracao
        # do mouse do usuario (o valor que a funcao SystemParametersInfo guarda; a acao confere o valor vivo pela funcao).
        usbSelectiveSuspendAC = Get-PowerSettingAC '2a737441-1930-4402-8d77-b2bebba308a3' '48e6b7a6-50f5-4782-a5d4-53bb8f07e226'
        mouseAccelerationLevel = Get-RegValue 'HKCU:\Control Panel\Mouse' 'MouseSpeed'
        # Os seis efeitos visuais: a classe System.Windows.Forms.SystemInformation expoe os valores de SystemParametersInfo.
        # O assembly e carregado sem Add-Type (este script e somente leitura).
        # Excecao: a animacao de minimizar e restaurar. SystemInformation.IsMinimizeRestoreAnimationEnabled devolve False com a
        # animacao LIGADA (visto em 2026-11-17 neste Windows 11: SPI_GETANIMATION e o registro diziam 1). Ela e lida do valor que
        # SPI_SETANIMATION guarda no registro do usuario (MinAnimate, texto "0" ou "1"), como a aceleracao do mouse acima; a acao
        # confere o valor vivo pela funcao antes de mudar qualquer coisa.
        effects = $(try {
            [void][System.Reflection.Assembly]::LoadWithPartialName('System.Windows.Forms')
            [ordered]@{
                minimizeRestore = Get-RegValue 'HKCU:\Control Panel\Desktop\WindowMetrics' 'MinAnimate'
                menu            = [bool][System.Windows.Forms.SystemInformation]::IsMenuAnimationEnabled
                tooltip         = [bool][System.Windows.Forms.SystemInformation]::IsToolTipAnimationEnabled
                comboBox        = [bool][System.Windows.Forms.SystemInformation]::IsComboBoxAnimationEnabled
                listBox         = [bool][System.Windows.Forms.SystemInformation]::IsListBoxSmoothScrollingEnabled
                selectionFade   = [bool][System.Windows.Forms.SystemInformation]::IsSelectionFadeEnabled
            }
        } catch { $null })
    }
}

Invoke-Section 'security' {
    $defender = $null
    try {
        $mp = Get-MpComputerStatus -ErrorAction Stop
        $defender = [ordered]@{ antivirusEnabled = $mp.AntivirusEnabled; realtime = $mp.RealTimeProtectionEnabled }
    } catch { }
    $firewall = $null
    try {
        $profiles = @(Get-NetFirewallProfile -ErrorAction Stop)
        $firewall = [ordered]@{ allEnabled = (@($profiles | Where-Object { $_.Enabled -ne $true }).Count -eq 0); profiles = $profiles.Count }
    } catch { }
    $guard = $null
    try {
        $dg = Get-CimInstance -Namespace 'root\Microsoft\Windows\DeviceGuard' -ClassName Win32_DeviceGuard -ErrorAction Stop
        $guard = [ordered]@{ vbsStatus = $dg.VirtualizationBasedSecurityStatus; running = @($dg.SecurityServicesRunning) }
    } catch { }
    $tpm = $null
    try {
        $t = Get-CimInstance -Namespace 'root\cimv2\Security\MicrosoftTpm' -ClassName Win32_Tpm -ErrorAction Stop
        if ($t) { $tpm = [ordered]@{ present = $true; enabled = $t.IsEnabled_InitialValue; specVersion = $t.SpecVersion } }
    } catch { }
    $antivirus = $null
    try {
        $antivirus = @(Get-CimInstance -Namespace 'root/SecurityCenter2' -ClassName AntiVirusProduct -ErrorAction Stop | ForEach-Object { $_.displayName })
    } catch { }
    [ordered]@{
        antivirusProducts = $antivirus
        defender = $defender
        firewall = $firewall
        deviceGuard = $guard
        tpm = $tpm
        uac = Get-RegValue 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' 'EnableLUA'
    }
}

Invoke-Section 'software' {
    # So responde "esta instalado?" para uma lista fixa de pacotes de fabricante; nao devolve a lista de programas.
    $keys = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
    $names = @()
    foreach ($k in $keys) {
        $names += @(Get-ItemProperty -Path $k -ErrorAction SilentlyContinue | ForEach-Object { $_.DisplayName } | Where-Object { $_ })
    }
    [ordered]@{
        amdChipset   = [bool]($names | Where-Object { $_ -match '^AMD (Ryzen )?Chipset (Software|Drivers?)' } | Select-Object -First 1)
        amdAdrenalin = [bool]($names | Where-Object { $_ -match '^AMD Software' } | Select-Object -First 1)
    }
}

# Conta os itens da Lixeira do usuario (todas as unidades) pela pasta especial 10 (ssfBITBUCKET) do Shell.Application. So le:
# nao abre, move nem apaga nada. O tamanho e o que o Windows informa para cada item (pastas podem vir como 0).
function Measure-RecycleBin {
    $r = [ordered]@{ available = $false; items = [long]0; bytes = [long]0 }
    try {
        $shell = New-Object -ComObject Shell.Application
        $bin = $shell.NameSpace(10)
        if ($null -eq $bin) { return $r }
        $r.available = $true
        foreach ($item in $bin.Items()) {
            $r.items++
            try { $r.bytes += [long]$item.Size } catch { }
        }
    } catch { }
    return $r
}

Invoke-Section 'temp' {
    [ordered]@{
        user       = Measure-Folder $env:TEMP
        windows    = Measure-Folder (Join-Path $env:SystemRoot 'Temp')
        recycleBin = Measure-RecycleBin
    }
}

Invoke-Section 'startup' {
    $approved = @{}
    $keys = @(
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run',
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder'
    )
    foreach ($k in $keys) {
        try {
            $props = Get-ItemProperty -Path $k -ErrorAction Stop
            foreach ($p in $props.PSObject.Properties) {
                if ($p.Name -notmatch '^PS' -and $p.Value -is [byte[]] -and $p.Value.Length -gt 0) {
                    # Primeiro byte par (02/06) = habilitado; impar (03/07) = desabilitado pelo usuario.
                    $approved[$p.Name] = (($p.Value[0] -band 1) -eq 0)
                }
            }
        } catch { }
    }
    @(Get-CimInstance Win32_StartupCommand | Select-Object -First 80 | ForEach-Object {
        $exe = Get-ExePath $_.Command
        $publisher = $null
        try { if ($exe -and (Test-Path -LiteralPath $exe -PathType Leaf)) { $publisher = (Get-Item -LiteralPath $exe).VersionInfo.CompanyName } } catch { }
        [ordered]@{
            name      = $_.Name
            exePath   = $exe
            publisher = $publisher
            location  = $_.Location
            enabled   = $(if ($approved.ContainsKey($_.Name)) { [bool]$approved[$_.Name] } else { $true })
        }
    })
}

Invoke-Section 'services' {
    $all = @(Get-CimInstance Win32_Service)
    $auto = @($all | Where-Object { $_.StartMode -eq 'Auto' })
    $third = @($auto | ForEach-Object {
        $exe = Get-ExePath $_.PathName
        if ($exe -and ($exe -notlike "$env:SystemRoot\*")) {
            [ordered]@{ name = $_.Name; displayName = $_.DisplayName; state = $_.State; startMode = $_.StartMode; exePath = $exe }
        }
    } | Select-Object -First 100)
    # Os servicos da LISTA FIXA do Mago (a mesma de shared/managed-services.ts e de action-services.ps1): so tipo de inicio e estado.
    $managedNames = @('DiagTrack', 'Fax', 'XblAuthManager', 'XblGameSave', 'XboxNetApiSvc', 'XboxGipSvc')
    $managed = @($all | Where-Object { $managedNames -contains $_.Name } | ForEach-Object {
        $start = "$($_.StartMode)"
        if ($start -eq 'Auto' -and $_.DelayedAutoStart) { $start = 'AutoDelayed' }
        [ordered]@{ name = $_.Name; startType = $start; state = "$($_.State)" }
    })
    [ordered]@{
        total            = $all.Count
        autoStart        = $auto.Count
        autoStartRunning = @($auto | Where-Object { $_.State -eq 'Running' }).Count
        thirdParty       = $third
        managed          = $managed
    }
}

Invoke-Section 'processes' {
    $procs = @(Get-Process)
    $groups = @($procs | Group-Object ProcessName | ForEach-Object {
        [ordered]@{
            name      = $_.Name
            instances = $_.Count
            memoryMB  = [math]::Round((($_.Group | Measure-Object WorkingSet64 -Sum).Sum) / 1MB, 0)
        }
    } | Sort-Object { $_.memoryMB } -Descending | Select-Object -First 15)
    [ordered]@{ count = $procs.Count; topMemory = $groups }
}

$result | ConvertTo-Json -Depth 8 -Compress
