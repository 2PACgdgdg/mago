# Mago - acao "gaming.enable-game-mode": liga o Modo de Jogo do Windows (valor AutoGameModeEnabled = 1) quando ele
# esta desligado (valor 0) para o usuario atual.
#
# Modos:
#   check  - SOMENTE LEITURA. Informa se o valor existe e qual e (0 ou 1).
#   apply  - ALTERA o registro do USUARIO ATUAL (HKCU, sem administrador): grava AutoGameModeEnabled = 1 (REG_DWORD).
#            Exige -ExpectedValue (o valor lido antes): se ele mudou desde entao, nada e alterado.
#   revert - ALTERA o registro do USUARIO ATUAL: grava de volta o valor anterior (-PreviousValue, 0 ou 1).
# -DryRun  - nao grava nada; apenas informa o que gravaria.
#
# Fonte oficial do valor: a Microsoft documenta HKCU\Software\Microsoft\GameBar\AutoGameModeEnabled (REG_DWORD, 0 ou 1) como
# a chave da opcao Jogos > Modo de Jogo, em
# https://learn.microsoft.com/en-us/windows/apps/develop/settings/settings-windows-11
# Este script mexe SOMENTE nessa chave e nesse nome de valor, nunca em HKLM, e nunca cria outras chaves ou valores.
# Nao acessa a rede, nao grava arquivos e nao usa Invoke-Expression.
#
# Chamado por src/main/actions, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'apply', 'revert')][string]$Mode,
    [ValidateRange(0, 1)][int]$ExpectedValue = -1,
    [ValidateRange(0, 1)][int]$PreviousValue = -1,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()
$keyPath = 'HKCU:\Software\Microsoft\GameBar'
$valueName = 'AutoGameModeEnabled'
# Gancho SO para os testes automatizados: uma chave descartavel, sempre dentro de HKCU:\Software\MagoTest\. Fora dos testes a variavel
# nao existe; mesmo que alguem a defina, qualquer valor fora desse padrao e ignorado e nada fora de MagoTest e tocado.
if ($env:MAGO_TEST_GAMEBAR_KEY -match '^HKCU:\\Software\\MagoTest\\[A-Za-z0-9_-]{1,64}$') { $keyPath = $env:MAGO_TEST_GAMEBAR_KEY }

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

# Le o valor sem criar nada. $null quando a chave ou o valor nao existem.
function Get-GameModeValue {
    if (-not (Test-Path -LiteralPath $keyPath)) { return $null }
    $item = Get-ItemProperty -LiteralPath $keyPath -Name $valueName -ErrorAction SilentlyContinue
    if ($null -eq $item) { return $null }
    $raw = $item.$valueName
    if ($raw -is [int] -or $raw -is [long] -or $raw -is [uint32]) { return [int]$raw }
    return $null
}

function Set-GameModeValue([int]$Value) {
    $script:commands += ('Set-ItemProperty -LiteralPath ' + $keyPath + ' -Name ' + $valueName + ' -Value ' + $Value + ' -Type DWord')
    if ($DryRun) { return }
    Set-ItemProperty -LiteralPath $keyPath -Name $valueName -Value $Value -Type DWord
}

# Sem "exit": quando este arquivo roda como bloco de script, "exit" encerraria o processo antes de o resultado ser gravado.
function Invoke-Main {
    $current = Get-GameModeValue
    $state = [ordered]@{ exists = ($null -ne $current); autoGameModeEnabled = $current }

    if ($Mode -eq 'check') {
        return [ordered]@{ ok = $true; isElevated = $false; state = $state }
    }

    if ($Mode -eq 'apply') {
        if ($ExpectedValue -lt 0) {
            return [ordered]@{ ok = $false; kind = 'missing-value'; message = 'O valor esperado (-ExpectedValue) e obrigatorio.' }
        }
        if ($null -eq $current -or $current -ne $ExpectedValue) {
            return [ordered]@{ ok = $false; kind = 'value-changed'; message = 'O valor do Modo de Jogo mudou desde a leitura; nada foi alterado.' }
        }
        Set-GameModeValue 1
    } else {
        if ($PreviousValue -lt 0) {
            return [ordered]@{ ok = $false; kind = 'missing-value'; message = 'O valor anterior (-PreviousValue) e obrigatorio.' }
        }
        Set-GameModeValue $PreviousValue
    }

    $after = $current
    if (-not $DryRun) { $after = Get-GameModeValue }
    $state = [ordered]@{ exists = ($null -ne $after); autoGameModeEnabled = $after }
    return [ordered]@{ ok = $true; isElevated = $false; state = $state }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
