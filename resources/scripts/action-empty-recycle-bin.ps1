# Mago - acao "storage.empty-recycle-bin": esvazia a Lixeira do usuario atual (como "Esvaziar Lixeira" do Windows).
#
# Modos:
#   check  - SOMENTE LEITURA. Informa quantos itens ha na Lixeira do usuario e o tamanho que o Windows informa para eles.
#   apply  - ALTERA o Windows (APAGA DEFINITIVAMENTE o conteudo da Lixeira): Clear-RecycleBin -Force
#            Exige -ExpectedItems (a quantidade lida antes): se ela mudou, nada e apagado.
# -DryRun  - nao apaga nada; apenas informa o comando que executaria.
# Nao ha modo "revert": o que sai da Lixeira nao volta.
#
# Documentacao oficial: o cmdlet Clear-RecycleBin "deletes the content of the current user's recycle bin" e "is like using
# Windows Empty Recycle Bin", em
# https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/clear-recyclebin
# A Lixeira e lida pela pasta especial 10 (ssfBITBUCKET) do Shell.Application, documentada em
# https://learn.microsoft.com/en-us/windows/win32/api/shldisp/ne-shldisp-shellspecialfolderconstants
# Nao acessa a rede, nao grava arquivos e nao usa Invoke-Expression.
#
# Chamado por src/main/actions, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'apply')][string]$Mode,
    [ValidateRange(0, 100000000)][long]$ExpectedItems = -1,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()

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

# Conta os itens da Lixeira do usuario (todas as unidades) e soma o tamanho que o Windows informa para cada um.
# O Windows pode informar 0 para pastas: por isso o tamanho e uma estimativa, e a contagem e o que vale.
function Get-RecycleBinState {
    $state = [ordered]@{ available = $false; items = [long]0; bytes = [long]0 }
    $shell = New-Object -ComObject Shell.Application
    $bin = $shell.NameSpace(10)
    if ($null -eq $bin) { return $state }
    $state.available = $true
    foreach ($item in $bin.Items()) {
        $state.items++
        try { $state.bytes += [long]$item.Size } catch { }
    }
    return $state
}

# Sem "exit": quando este arquivo roda como bloco de script, "exit" encerraria o processo antes de o resultado ser gravado.
function Invoke-Main {
    $before = Get-RecycleBinState
    if ($Mode -eq 'check') {
        return [ordered]@{ ok = $true; isElevated = $false; state = $before }
    }

    if (-not $before.available) {
        return [ordered]@{ ok = $false; kind = 'no-recycle-bin'; message = 'O Windows nao informou a Lixeira deste usuario.' }
    }
    if ($ExpectedItems -lt 0) {
        return [ordered]@{ ok = $false; kind = 'missing-items'; message = 'A quantidade esperada de itens (-ExpectedItems) e obrigatoria.' }
    }
    if ($before.items -ne $ExpectedItems) {
        return [ordered]@{ ok = $false; kind = 'content-changed'; message = 'O conteudo da Lixeira mudou desde a leitura; nada foi apagado.' }
    }

    $script:commands += 'Clear-RecycleBin -Force'
    if (-not $DryRun) {
        Clear-RecycleBin -Force -ErrorAction Stop
    }

    $after = $before
    if (-not $DryRun) { $after = Get-RecycleBinState }
    return [ordered]@{ ok = $true; isElevated = $false; state = $after }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
