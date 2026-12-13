# Mago - estado local do Windows Update (SOMENTE LEITURA, sem rede)
#
# Finalidade: ler, so neste computador, a versao do Windows, as ultimas atualizacoes instaladas, o estado dos servicos do
# Windows Update e as politicas documentadas pela Microsoft que mudam o comportamento dele (ex.: "Do not include drivers with
# Windows Updates"). Serve para a tela explicar POR QUE o Windows Update se comporta como se comporta neste PC.
# O que NAO faz: nao altera nada, nao inicia nem para servicos (so consulta o estado), nao procura atualizacoes, nao acessa a rede,
# nao grava arquivos. O endereco de um servidor de atualizacoes da organizacao (WSUS), se houver, NAO e lido: so se existe.
#
# Chamado por src/main/updates/service.ts, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$result = [ordered]@{ errors = @() }

function Read-RegValue([string]$Path, [string]$Name) {
    try {
        if (-not (Test-Path -LiteralPath $Path)) { return $null }
        $item = Get-ItemProperty -LiteralPath $Path -Name $Name -ErrorAction Stop
        return $item.$Name
    } catch { return $null }
}

# Versao do Windows (registro do proprio Windows)
try {
    $cv = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
    $result.displayVersion = [string](Read-RegValue $cv 'DisplayVersion')
    $result.build = [string](Read-RegValue $cv 'CurrentBuild')
    $ubr = Read-RegValue $cv 'UBR'
    if ($null -ne $ubr) { $result.ubr = [int]$ubr } else { $result.ubr = $null }
} catch { $result.errors += [ordered]@{ section = 'windows'; message = $_.Exception.Message } }

# Ultimas atualizacoes instaladas que o Windows registra (Win32_QuickFixEngineering)
try {
    $fixes = @()
    foreach ($f in @(Get-CimInstance Win32_QuickFixEngineering)) {
        $when = $null
        try { if ($null -ne $f.InstalledOn) { $when = ([datetime]$f.InstalledOn).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') } } catch { }
        $fixes += [ordered]@{ hotfixId = [string]$f.HotFixID; installedOn = $when; description = [string]$f.Description }
    }
    $sorted = @($fixes | Sort-Object { if ($_.installedOn) { $_.installedOn } else { '' } } -Descending | Select-Object -First 10)
    $result.installedUpdates = $sorted
} catch { $result.errors += [ordered]@{ section = 'installed'; message = $_.Exception.Message }; $result.installedUpdates = @() }

# Estado dos servicos (so consulta; NAO inicia nem para nada)
try {
    $services = @()
    foreach ($name in 'wuauserv', 'UsoSvc', 'BITS') {
        $svc = Get-Service -Name $name -ErrorAction SilentlyContinue
        if ($null -ne $svc) { $services += [ordered]@{ name = $name; status = [string]$svc.Status; startType = [string]$svc.StartType } }
    }
    $result.services = $services
} catch { $result.errors += [ordered]@{ section = 'services'; message = $_.Exception.Message }; $result.services = @() }

# Politicas documentadas (Microsoft Learn: "Manage additional Windows Update settings")
$wuPolicy = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate'
$auPolicy = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU'
function To-IntOrNull($v) { if ($null -eq $v) { return $null } else { return [int]$v } }
$result.policies = [ordered]@{
    excludeDrivers = To-IntOrNull (Read-RegValue $wuPolicy 'ExcludeWUDriversInQualityUpdate')
    noAutoUpdate = To-IntOrNull (Read-RegValue $auPolicy 'NoAutoUpdate')
    auOptions = To-IntOrNull (Read-RegValue $auPolicy 'AUOptions')
    useWuServer = To-IntOrNull (Read-RegValue $auPolicy 'UseWUServer')
    wsusConfigured = ($null -ne (Read-RegValue $wuPolicy 'WUServer'))
}

$result | ConvertTo-Json -Depth 6 -Compress
