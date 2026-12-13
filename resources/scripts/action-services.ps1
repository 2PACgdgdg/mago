# Mago - acoes "services.disable-telemetry", "services.disable-fax" e "services.disable-xbox": desativam servicos do Windows
# de uma LISTA FIXA (tres grupos) e sabem desfazer.
#
# Modos:
#   check  - SOMENTE LEITURA. Informa, para cada servico do grupo, se existe, o tipo de inicio e o estado.
#   apply  - ALTERA o Windows: Set-Service -StartupType Disabled e, se o servico estiver rodando, Stop-Service. Exige -Expect
#            (o tipo de inicio lido antes, "Nome:Tipo_Nome:Tipo"): se algum mudou desde a leitura, NADA e alterado.
#   revert - ALTERA o Windows: devolve o tipo de inicio anterior (-Restore, "Nome:Tipo:Rodava_...") e, se o servico rodava,
#            inicia de novo (Start-Service).
# Separador dos itens: "_" (o padrao) ou "," (registros antigos). A virgula NAO serve na linha de comando elevada, onde o
# PowerShell a leria como uma lista; por isso o Mago passou a enviar "_".
# -DryRun  - nao altera nada; apenas informa os comandos que executaria.
#
# Grupos (lista fixa; nenhum outro nome e aceito, e SysMain e Remote Registry NAO estao nela de proposito):
#   telemetry = DiagTrack | fax = Fax | xbox = XblAuthManager, XblGameSave, XboxNetApiSvc, XboxGipSvc
# So servicos com inicio Automatico ou Manual sao desativados (e restaurados). Automatico com atraso, Boot e System ficam como estao,
# porque o Windows PowerShell 5.1 nao restaura o atraso com Set-Service.
#
# Documentacao oficial:
#   Guia de servicos (DiagTrack e Fax "OK to disable"; os quatro servicos do Xbox "Should be disabled" para sistemas empresariais):
#   https://learn.microsoft.com/en-us/windows/iot/iot-enterprise/optimize/services
#   Set-Service, Stop-Service e Start-Service:
#   https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/set-service
# Nao acessa a rede, nao grava arquivos, nao mexe no registro e nao usa Invoke-Expression.
#
# Chamado por src/main/actions, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'apply', 'revert')][string]$Mode,
    [Parameter(Mandatory = $true)][ValidateSet('telemetry', 'fax', 'xbox')][string]$Group,
    [ValidatePattern('^[A-Za-z]{1,30}:(Auto|Manual|Disabled)([,_][A-Za-z]{1,30}:(Auto|Manual|Disabled))*$')][string]$Expect = '',
    [ValidatePattern('^[A-Za-z]{1,30}:(Auto|Manual):[01]([,_][A-Za-z]{1,30}:(Auto|Manual):[01])*$')][string]$Restore = '',
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()
$groups = @{
    telemetry = @('DiagTrack')
    fax       = @('Fax')
    xbox      = @('XblAuthManager', 'XblGameSave', 'XboxNetApiSvc', 'XboxGipSvc')
}
$names = @($groups[$Group])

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

# Le um servico da lista fixa (o nome so vem de $names, nunca da linha de comando).
function Get-ServiceState([string]$Name) {
    $s = Get-CimInstance -ClassName Win32_Service -Filter ("Name='" + $Name + "'") -ErrorAction SilentlyContinue
    if (-not $s) { return [ordered]@{ name = $Name; exists = $false; startType = $null; status = $null } }
    $start = "$($s.StartMode)"
    if ($start -eq 'Auto' -and $s.DelayedAutoStart) { $start = 'AutoDelayed' }
    return [ordered]@{ name = $Name; exists = $true; startType = $start; status = "$($s.State)" }
}

# "Nome:Tipo[:Rodava]_..." (ou com virgulas) -> { ok, pairs }; recusa nomes fora do grupo. O resultado fica numa propriedade
# porque o PowerShell "desembrulha" um vetor de um so elemento quando ele sai direto de uma funcao.
function Read-Pairs([string]$Text) {
    $out = @()
    foreach ($item in ($Text -split '[,_]')) {
        $f = @($item -split ':')
        if ($names -notcontains $f[0]) { return [pscustomobject]@{ ok = $false; pairs = @() } }
        $out += , $f
    }
    return [pscustomobject]@{ ok = $true; pairs = $out }
}

function Get-AllStates {
    return @($names | ForEach-Object { Get-ServiceState $_ })
}

# Registra o comando e, em -DryRun, nao o executa.
function Invoke-Change([string]$Text, [scriptblock]$Action) {
    $script:commands += $Text
    if (-not $DryRun) { & $Action }
}

# Sem "exit": quando este arquivo roda como bloco de script no processo elevado, "exit" encerraria o processo
# antes de o resultado ser gravado.
function Invoke-Main {
    $elevated = Test-Elevated
    $before = @(Get-AllStates)
    $state = [ordered]@{ group = $Group; services = $before }

    if ($Mode -eq 'check') {
        return [ordered]@{ ok = $true; isElevated = $elevated; state = $state }
    }

    if (-not $DryRun -and -not $elevated) {
        return [ordered]@{ ok = $false; kind = 'needs-admin'; isElevated = $false; message = 'Esta alteracao exige privilegios de administrador.' }
    }

    if ($Mode -eq 'apply') {
        if (-not $Expect) {
            return [ordered]@{ ok = $false; kind = 'missing-expect'; isElevated = $elevated; message = 'O tipo de inicio esperado (-Expect) e obrigatorio.' }
        }
        $read = Read-Pairs $Expect
        $pairs = @($read.pairs)
        if (-not $read.ok) {
            return [ordered]@{ ok = $false; kind = 'service-not-allowed'; isElevated = $elevated; message = 'O pedido cita um servico fora da lista do Mago; nada foi alterado.' }
        }
        # Tudo e conferido ANTES de qualquer alteracao: se algum servico mudou desde a leitura, nada e alterado.
        foreach ($p in $pairs) {
            $cur = $before | Where-Object { $_.name -eq $p[0] } | Select-Object -First 1
            if (-not $cur.exists) {
                return [ordered]@{ ok = $false; kind = 'service-missing'; isElevated = $elevated; message = 'Um dos servicos nao existe neste Windows; nada foi alterado.' }
            }
            if ($cur.startType -ne $p[1]) {
                return [ordered]@{ ok = $false; kind = 'state-changed'; isElevated = $elevated; message = 'O tipo de inicio de um servico mudou desde a leitura; nada foi alterado.' }
            }
            if ($p[1] -ne 'Auto' -and $p[1] -ne 'Manual') {
                return [ordered]@{ ok = $false; kind = 'not-eligible'; isElevated = $elevated; message = 'So servicos com inicio Automatico ou Manual sao desativados; nada foi alterado.' }
            }
        }
        foreach ($p in $pairs) {
            $n = $p[0]
            $cur = $before | Where-Object { $_.name -eq $n } | Select-Object -First 1
            Invoke-Change ("Set-Service -Name $n -StartupType Disabled") { Set-Service -Name $n -StartupType Disabled -ErrorAction Stop }
            if ($cur.status -eq 'Running') {
                # parar e melhor esforco: o tipo de inicio ja esta Desativado, entao o servico nao volta no proximo inicio
                Invoke-Change ("Stop-Service -Name $n -Force") { try { Stop-Service -Name $n -Force -ErrorAction Stop } catch { } }
            }
        }
    } else {
        if (-not $Restore) {
            return [ordered]@{ ok = $false; kind = 'missing-restore'; isElevated = $elevated; message = 'O tipo de inicio anterior (-Restore) e obrigatorio.' }
        }
        $read = Read-Pairs $Restore
        $pairs = @($read.pairs)
        if (-not $read.ok) {
            return [ordered]@{ ok = $false; kind = 'service-not-allowed'; isElevated = $elevated; message = 'O pedido cita um servico fora da lista do Mago; nada foi alterado.' }
        }
        foreach ($p in $pairs) {
            $cur = $before | Where-Object { $_.name -eq $p[0] } | Select-Object -First 1
            if (-not $cur.exists) {
                return [ordered]@{ ok = $false; kind = 'service-missing'; isElevated = $elevated; message = 'Um dos servicos nao existe mais neste Windows; nada foi alterado.' }
            }
        }
        foreach ($p in $pairs) {
            $n = $p[0]
            $type = $(if ($p[1] -eq 'Auto') { 'Automatic' } else { 'Manual' })
            Invoke-Change ("Set-Service -Name $n -StartupType $type") { Set-Service -Name $n -StartupType $type -ErrorAction Stop }
            if ($p[2] -eq '1') {
                Invoke-Change ("Start-Service -Name $n") { try { Start-Service -Name $n -ErrorAction Stop } catch { } }
            }
        }
    }

    $after = $before
    if (-not $DryRun) { $after = @(Get-AllStates) }
    return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ group = $Group; services = $after } }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
