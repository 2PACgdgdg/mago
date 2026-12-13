# Mago - acao "input.disable-mouse-acceleration": desliga a aceleracao do ponteiro do mouse do SEU usuario
# (nivel de aceleracao 0), sem tocar nos dois limiares nem na velocidade do ponteiro.
#
# Modos:
#   check  - SOMENTE LEITURA. Le os tres valores do mouse pela funcao SystemParametersInfo (SPI_GETMOUSE): limiar 1, limiar 2
#            e nivel de aceleracao (0 = sem aceleracao, 1 ou 2 = com aceleracao).
#   apply  - ALTERA o Windows: SPI_SETMOUSE com os mesmos limiares e nivel de aceleracao 0. So vale se o nivel lido agora
#            ainda e o esperado (-ExpectedLevel); senao nada e alterado.
#   revert - ALTERA o Windows: SPI_SETMOUSE com os tres valores anteriores (-PreviousThreshold1, -PreviousThreshold2, -PreviousLevel).
# -DryRun  - nao chama SPI_SETMOUSE; apenas informa o que chamaria.
#
# Funcoes e valores: documentacao oficial da Microsoft,
# https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-systemparametersinfoa (SPI_GETMOUSE, SPI_SETMOUSE, SPIF_*) e
# https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-mouse_event (limiares e nivel de aceleracao).
# O unico codigo nativo e a chamada fixa abaixo (a assinatura de SystemParametersInfo): o teste estatico do projeto so permite
# Add-Type neste arquivo e confere que a assinatura e exatamente esta. Nao mexe no registro por conta propria (quem grava o
# valor, com SPIF_UPDATEINIFILE, e o proprio Windows), nao acessa a rede, nao grava arquivos e nao usa Invoke-Expression.
#
# Chamado por src/main/actions, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'apply', 'revert')][string]$Mode,
    [ValidateRange(-1, 2)][int]$ExpectedLevel = -1,
    [ValidateRange(-1, 1000)][int]$PreviousThreshold1 = -1,
    [ValidateRange(-1, 1000)][int]$PreviousThreshold2 = -1,
    [ValidateRange(-1, 2)][int]$PreviousLevel = -1,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()
$SPI_GETMOUSE = 0x0003
$SPI_SETMOUSE = 0x0004
$SPIF_UPDATEINIFILE_AND_SENDCHANGE = 0x0003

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

# A chamada nativa FIXA: SystemParametersInfo(uint, uint, int[], uint). Nada vem da linha de comando.
$signature = @'
[DllImport("user32.dll", SetLastError = true)]
public static extern bool SystemParametersInfo(uint uiAction, uint uiParam, int[] pvParam, uint fWinIni);
'@

function Get-MouseValues {
    $v = New-Object 'int[]' 3
    $ok = [MagoNative.MagoMouse]::SystemParametersInfo($SPI_GETMOUSE, 0, $v, 0)
    if (-not $ok) { return $null }
    return [ordered]@{ threshold1 = $v[0]; threshold2 = $v[1]; accelerationLevel = $v[2] }
}

# Registra a chamada e, em -DryRun, nao a executa.
function Set-MouseValues([int]$T1, [int]$T2, [int]$Level) {
    $script:commands += 'SystemParametersInfo(SPI_SETMOUSE, 0, { limiar 1, limiar 2, nivel de aceleracao }, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)'
    if ($DryRun) { return $true }
    $v = [int[]]@($T1, $T2, $Level)
    return [MagoNative.MagoMouse]::SystemParametersInfo($SPI_SETMOUSE, 0, $v, $SPIF_UPDATEINIFILE_AND_SENDCHANGE)
}

# Sem "exit": quando este arquivo roda como bloco de script, "exit" encerraria o processo antes de o resultado ser gravado.
function Invoke-Main {
    try {
        Add-Type -MemberDefinition $signature -Name 'MagoMouse' -Namespace 'MagoNative' -ErrorAction Stop
    } catch {
        return [ordered]@{ ok = $false; kind = 'native-unavailable'; message = 'Nao foi possivel preparar a chamada ao Windows (SystemParametersInfo).' }
    }
    $now = Get-MouseValues
    if ($null -eq $now) {
        return [ordered]@{ ok = $false; kind = 'read-failed'; message = 'O Windows nao informou os valores do mouse.' }
    }

    if ($Mode -eq 'check') {
        return [ordered]@{ ok = $true; state = $now }
    }

    if ($Mode -eq 'apply') {
        if ($ExpectedLevel -lt 0) {
            return [ordered]@{ ok = $false; kind = 'missing-expect'; message = 'O nivel de aceleracao esperado (-ExpectedLevel) e obrigatorio.' }
        }
        if ($now.accelerationLevel -ne $ExpectedLevel) {
            return [ordered]@{ ok = $false; kind = 'state-changed'; message = 'O nivel de aceleracao do mouse mudou desde a leitura; nada foi alterado.' }
        }
        $done = Set-MouseValues $now.threshold1 $now.threshold2 0
    } else {
        if ($PreviousThreshold1 -lt 0 -or $PreviousThreshold2 -lt 0 -or $PreviousLevel -lt 0) {
            return [ordered]@{ ok = $false; kind = 'missing-previous'; message = 'Os valores anteriores do mouse sao obrigatorios para desfazer.' }
        }
        $done = Set-MouseValues $PreviousThreshold1 $PreviousThreshold2 $PreviousLevel
    }
    if (-not $done) {
        return [ordered]@{ ok = $false; kind = 'command-failed'; message = 'O Windows recusou a alteracao dos valores do mouse.' }
    }
    $after = $now
    if (-not $DryRun) { $after = Get-MouseValues }
    return [ordered]@{ ok = $true; state = $after }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
