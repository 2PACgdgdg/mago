# Mago - acao "visual.reduce-effects": desliga ate seis efeitos visuais do Windows, SO para o seu usuario:
#   minimizeRestore (animacao de minimizar e restaurar janelas), menu (animacao dos menus), tooltip (animacao das dicas),
#   comboBox (efeito ao abrir listas suspensas), listBox (rolagem suave das listas) e selectionFade (esmaecimento do item
#   escolhido em um menu).
#
# Modos:
#   check  - SOMENTE LEITURA. Le o estado dos seis efeitos pela funcao SystemParametersInfo (os SPI_GET* de cada um e SPI_GETANIMATION).
#   apply  - ALTERA o Windows: desliga os efeitos listados em -Disable (ids separados por virgula). Cada um precisa estar LIGADO agora;
#            se algum ja mudou, NADA e alterado.
#   revert - ALTERA o Windows: religa os efeitos listados em -Restore.
# -DryRun  - nao chama nenhum SPI_SET*; apenas informa o que chamaria.
#
# Funcoes e valores: documentacao oficial da Microsoft,
# https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-systemparametersinfoa (cada SPI_GET*/SPI_SET*, SPIF_*) e
# https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-animationinfo (ANIMATIONINFO.iMinAnimate).
# Os unicos codigos nativos sao as duas declaracoes fixas abaixo (a assinatura de SystemParametersInfo): o teste estatico do projeto
# so permite Add-Type neste arquivo e no do mouse, e confere que as declaracoes sao exatamente estas. Nao mexe no registro por
# conta propria (quem grava, com SPIF_UPDATEINIFILE, e o proprio Windows), nao acessa a rede, nao grava arquivos e nao usa
# Invoke-Expression.
#
# Chamado por src/main/actions, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'apply', 'revert')][string]$Mode,
    [ValidatePattern('^(minimizeRestore|menu|tooltip|comboBox|listBox|selectionFade)(,(minimizeRestore|menu|tooltip|comboBox|listBox|selectionFade))*$')][string]$Disable = '',
    [ValidatePattern('^(minimizeRestore|menu|tooltip|comboBox|listBox|selectionFade)(,(minimizeRestore|menu|tooltip|comboBox|listBox|selectionFade))*$')][string]$Restore = '',
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()
$SPIF_UPDATEINIFILE_AND_SENDCHANGE = 0x0003

# Os seis efeitos, na ordem fixa: o "get" e o "set" de cada um (ou a estrutura ANIMATIONINFO, para minimizar e restaurar).
$effects = [ordered]@{
    minimizeRestore = @{ anim = $true; get = 0x0048; set = 0x0049; name = 'SPI_SETANIMATION' }
    menu            = @{ anim = $false; get = 0x1002; set = 0x1003; name = 'SPI_SETMENUANIMATION' }
    tooltip         = @{ anim = $false; get = 0x1016; set = 0x1017; name = 'SPI_SETTOOLTIPANIMATION' }
    comboBox        = @{ anim = $false; get = 0x1004; set = 0x1005; name = 'SPI_SETCOMBOBOXANIMATION' }
    listBox         = @{ anim = $false; get = 0x1006; set = 0x1007; name = 'SPI_SETLISTBOXSMOOTHSCROLLING' }
    selectionFade   = @{ anim = $false; get = 0x1014; set = 0x1015; name = 'SPI_SETSELECTIONFADE' }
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

# As chamadas nativas FIXAS: SystemParametersInfo(uint, uint, int[], uint) para ler (e para a estrutura ANIMATIONINFO) e a mesma
# funcao com o valor BOOL passado direto (IntPtr), como a documentacao pede nos SPI_SET* de efeitos. Nada vem da linha de comando.
$signature = @'
[DllImport("user32.dll", SetLastError = true)]
public static extern bool SystemParametersInfo(uint uiAction, uint uiParam, int[] pvParam, uint fWinIni);
[DllImport("user32.dll", EntryPoint = "SystemParametersInfo", SetLastError = true)]
public static extern bool SystemParametersInfoValue(uint uiAction, uint uiParam, IntPtr pvParam, uint fWinIni);
'@

# $true / $false se o efeito esta ligado; $null se o Windows nao respondeu.
function Get-Effect([string]$Id) {
    $e = $effects[$Id]
    if ($e.anim) {
        $v = [int[]]@(8, 0)
        if (-not [MagoNative.MagoEffects]::SystemParametersInfo($e.get, 8, $v, 0)) { return $null }
        return ($v[1] -ne 0)
    }
    $b = New-Object 'int[]' 1
    if (-not [MagoNative.MagoEffects]::SystemParametersInfo($e.get, 0, $b, 0)) { return $null }
    return ($b[0] -ne 0)
}

# Registra a chamada e, em -DryRun, nao a executa.
function Set-Effect([string]$Id, [bool]$On) {
    $e = $effects[$Id]
    $word = $(if ($On) { 'TRUE' } else { 'FALSE' })
    if ($e.anim) {
        $script:commands += ('SystemParametersInfo(' + $e.name + ', 8, { 8, ' + $(if ($On) { '1' } else { '0' }) + ' }, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)')
    } else {
        $script:commands += ('SystemParametersInfo(' + $e.name + ', 0, ' + $word + ', SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)')
    }
    if ($DryRun) { return $true }
    if ($e.anim) {
        $v = [int[]]@(8, [int]$On)
        return [MagoNative.MagoEffects]::SystemParametersInfo($e.set, 8, $v, $SPIF_UPDATEINIFILE_AND_SENDCHANGE)
    }
    return [MagoNative.MagoEffects]::SystemParametersInfoValue($e.set, 0, [IntPtr][int]$On, $SPIF_UPDATEINIFILE_AND_SENDCHANGE)
}

function Get-State {
    $list = @()
    foreach ($id in $effects.Keys) { $list += , ([ordered]@{ id = $id; enabled = (Get-Effect $id) }) }
    return [ordered]@{ effects = $list }
}

# Sem "exit": quando este arquivo roda como bloco de script, "exit" encerraria o processo antes de o resultado ser gravado.
function Invoke-Main {
    try {
        Add-Type -MemberDefinition $signature -Name 'MagoEffects' -Namespace 'MagoNative' -ErrorAction Stop
    } catch {
        return [ordered]@{ ok = $false; kind = 'native-unavailable'; message = 'Nao foi possivel preparar a chamada ao Windows (SystemParametersInfo).' }
    }
    $before = Get-State

    if ($Mode -eq 'check') {
        return [ordered]@{ ok = $true; state = $before }
    }

    $list = $(if ($Mode -eq 'apply') { $Disable } else { $Restore })
    if (-not $list) {
        return [ordered]@{ ok = $false; kind = 'missing-list'; message = 'A lista de efeitos (-Disable ou -Restore) e obrigatoria.' }
    }
    $ids = @($list -split ',')
    if ((@($ids | Select-Object -Unique)).Count -ne $ids.Count) {
        return [ordered]@{ ok = $false; kind = 'missing-list'; message = 'A lista de efeitos tem um efeito repetido; nada foi alterado.' }
    }

    if ($Mode -eq 'apply') {
        # Tudo e conferido ANTES de qualquer alteracao: se algum efeito ja nao esta ligado, nada e alterado.
        foreach ($id in $ids) {
            $now = ($before.effects | Where-Object { $_.id -eq $id } | Select-Object -First 1).enabled
            if ($now -ne $true) {
                return [ordered]@{ ok = $false; kind = 'state-changed'; message = 'O estado de um dos efeitos mudou desde a leitura; nada foi alterado.' }
            }
        }
    }
    foreach ($id in $ids) {
        $done = Set-Effect $id ($Mode -eq 'revert')
        if (-not $done) {
            return [ordered]@{ ok = $false; kind = 'command-failed'; message = 'O Windows recusou a alteracao de um dos efeitos visuais.' }
        }
    }
    $after = $before
    if (-not $DryRun) { $after = Get-State }
    return [ordered]@{ ok = $true; state = $after }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
