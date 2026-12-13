# Mago - cria um ponto de restauracao do Windows ANTES de alterar configuracoes.
#
# Modos:
#   check - SOMENTE LEITURA. Informa se este processo e administrador e qual e o ponto de restauracao
#           mais recente (so numero de sequencia, descricao e data), quando o Windows permite listar.
#   apply - ALTERA o Windows: Checkpoint-Computer -Description "Mago - antes de otimizar" -RestorePointType MODIFY_SETTINGS
# -DryRun - nao cria nada; apenas informa o comando que executaria.
#
# Documentacao oficial: https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/checkpoint-computer
# O Windows cria no maximo um ponto por dia (a documentacao diz que, antes de 24 horas, o comando gera um erro),
# e so em edicoes para consumidor (Windows 10/11). Por isso o resultado NAO e deduzido do texto do aviso, que
# muda com o idioma: compara-se o numero de sequencia do ponto mais recente antes e depois.
# Nao acessa a rede, nao grava arquivos e nao usa Invoke-Expression.
#
# Chamado por src/main/actions, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'apply')][string]$Mode,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()
$description = 'Mago - antes de otimizar'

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

# Ponto mais recente: $null se nao houver nenhum; 'unreadable' se o Windows nao deixou listar.
function Get-LatestRestorePoint {
    try {
        $all = @(Get-ComputerRestorePoint -ErrorAction Stop)
    } catch {
        return 'unreadable'
    }
    if ($all.Count -eq 0) { return $null }
    $last = $all | Sort-Object { [int]$_.SequenceNumber } -Descending | Select-Object -First 1
    $created = $null
    try { $created = [System.Management.ManagementDateTimeConverter]::ToDateTime($last.CreationTime).ToUniversalTime().ToString('o') } catch { }
    return [ordered]@{ sequence = [int]$last.SequenceNumber; description = (Get-SafeText "$($last.Description)"); createdAt = $created }
}

# Sem "exit": quando este arquivo roda como bloco de script no processo elevado, "exit" encerraria o processo
# antes de o resultado ser gravado.
function Invoke-Main {
    $elevated = Test-Elevated
    $isClient = $true
    try { $isClient = ((Get-CimInstance Win32_OperatingSystem).ProductType -eq 1) } catch { }
    $latest = Get-LatestRestorePoint
    $latestState = $null
    if ($latest -is [string]) { $latestState = $latest } elseif ($latest) { $latestState = 'known' } else { $latestState = 'none' }
    $state = [ordered]@{ isClientOs = $isClient; latestPointState = $latestState; latestPoint = $(if ($latest -is [System.Collections.IDictionary]) { $latest } else { $null }) }

    if ($Mode -eq 'check') {
        return [ordered]@{ ok = $true; isElevated = $elevated; state = $state }
    }

    if (-not $isClient) {
        return [ordered]@{ ok = $false; kind = 'unsupported-os'; isElevated = $elevated; message = 'Pontos de restauracao so existem em edicoes de cliente do Windows (10 e 11).' }
    }
    if (-not $DryRun -and -not $elevated) {
        return [ordered]@{ ok = $false; kind = 'needs-admin'; isElevated = $false; message = 'Criar um ponto de restauracao exige privilegios de administrador.' }
    }

    $script:commands += ('Checkpoint-Computer -Description "' + $description + '" -RestorePointType MODIFY_SETTINGS')
    if ($DryRun) {
        return [ordered]@{ ok = $true; isElevated = $elevated; created = $false; state = $state }
    }

    $warning = $null
    $errorText = $null
    try {
        Checkpoint-Computer -Description $description -RestorePointType MODIFY_SETTINGS -WarningVariable warning -WarningAction SilentlyContinue -ErrorAction Stop
    } catch {
        $errorText = Get-SafeText $_.Exception.Message
    }

    $after = Get-LatestRestorePoint
    $created = $false
    if ($after -is [System.Collections.IDictionary]) {
        $beforeSeq = -1
        if ($latest -is [System.Collections.IDictionary]) { $beforeSeq = $latest.sequence }
        $created = ($after.sequence -gt $beforeSeq)
    }
    $detail = $errorText
    if (-not $detail -and $warning) { $detail = Get-SafeText ("$($warning[0])") }
    return [ordered]@{
        ok = $true; isElevated = $elevated; created = $created; detail = $detail
        state = [ordered]@{ isClientOs = $isClient; latestPointState = $(if ($after -is [string]) { $after } elseif ($after) { 'known' } else { 'none' }); latestPoint = $(if ($after -is [System.Collections.IDictionary]) { $after } else { $null }) }
    }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
