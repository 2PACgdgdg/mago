# Mago - Modo Jogo: fecha navegadores (com todos os processos secundarios) e apps que pesam em segundo plano.
# Apps de conversa (Discord, TeamSpeak e afins) NUNCA estao na tabela, entao nunca sao fechados.
#
# Modos:
#   check - SOMENTE LEITURA. Lista quais apps da tabela estao abertos NA SESSAO de quem usa o PC: quantidade de processos,
#           memoria em uso, janelas visiveis e o caminho do programa (usado so para o botao "Reabrir").
#   close - FECHA os apps pedidos em -Apps (ids da tabela, separados por "_"): primeiro pede para fechar cada janela, como um
#           clique no X (o app pode perguntar se quer salvar), espera ate 5 s e, so nos apps marcados como "forca", encerra o
#           que sobrou (Stop-Process). Office nunca e encerrado a forca.
# -DryRun  - nao fecha nada; apenas informa o que faria.
#
# A TABELA abaixo e a mesma de src/shared/game-boost.ts (um teste confere). Nenhum nome de processo vem da linha de comando:
# -Apps so aceita ids da tabela. So processos da sessao atual sao tocados (nunca de outro usuario nem do sistema).
# Referencia do comportamento usado: Process.CloseMainWindow e Stop-Process, documentados em
# https://learn.microsoft.com/en-us/dotnet/api/system.diagnostics.process.closemainwindow
# https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/stop-process
# Nao acessa a rede, nao grava arquivos, nao mexe no registro e nao usa Invoke-Expression.
#
# Chamado por src/main/tools, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'close')][string]$Mode,
    [ValidatePattern('^[a-z0-9-]{1,30}(_[a-z0-9-]{1,30}){0,60}$')][string]$Apps = '',
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()

# id = @(forca, nomes de processo...). forca = 1: encerra o que sobrar; 0: so o fechamento educado.
$table = [ordered]@{
    'chrome'       = @(1, 'chrome')
    'edge'         = @(1, 'msedge')
    'firefox'      = @(1, 'firefox')
    'brave'        = @(1, 'brave', 'BraveCrashHandler', 'BraveCrashHandler64')
    'opera'        = @(1, 'opera', 'opera_crashreporter', 'opera_autoupdate')
    'vivaldi'      = @(1, 'vivaldi')
    'arc'          = @(1, 'Arc')
    'chromium'     = @(1, 'chromium')
    'thorium'      = @(1, 'thorium')
    'waterfox'     = @(1, 'waterfox')
    'librewolf'    = @(1, 'librewolf')
    'floorp'       = @(1, 'floorp')
    'zen'          = @(1, 'zen')
    'iexplore'     = @(1, 'iexplore')
    'onedrive'     = @(1, 'OneDrive', 'FileCoAuth')
    'google-drive' = @(1, 'GoogleDriveFS')
    'dropbox'      = @(1, 'Dropbox')
    'icloud'       = @(1, 'iCloudDrive', 'iCloudServices')
    'mega'         = @(1, 'MEGAsync')
    'qbittorrent'  = @(1, 'qbittorrent')
    'utorrent'     = @(1, 'uTorrent', 'utweb')
    'bittorrent'   = @(1, 'BitTorrent')
    'idm'          = @(1, 'IDMan')
    'fdm'          = @(1, 'fdm')
    'spotify'      = @(1, 'Spotify')
    'vlc'          = @(1, 'vlc')
    'itunes'       = @(1, 'iTunes', 'AppleMusic')
    'adobe-cc'     = @(1, 'Creative Cloud', 'CCXProcess', 'CCLibrary', 'Adobe Desktop Service', 'AdobeIPCBroker', 'CoreSync')
    'widgets'      = @(1, 'Widgets', 'WidgetService')
    'phone-link'   = @(1, 'PhoneExperienceHost')
    'copilot'      = @(1, 'Copilot')
    'ms-store'     = @(1, 'WinStore.App')
    'word'         = @(0, 'WINWORD')
    'excel'        = @(0, 'EXCEL')
    'powerpoint'   = @(0, 'POWERPNT')
    'onenote'      = @(0, 'ONENOTE')
    'libreoffice'  = @(0, 'soffice', 'soffice.bin')
}

# Apps protegidos (nunca fechados): so para dizer na tela que continuam abertos.
$protected = [ordered]@{
    'Discord'         = @('Discord', 'DiscordPTB', 'DiscordCanary')
    'TeamSpeak'       = @('ts3client_win64', 'ts3client_win32', 'TeamSpeak')
    'Mumble'          = @('mumble')
    'Microsoft Teams' = @('ms-teams', 'Teams')
    'Slack'           = @('slack')
    'Zoom'            = @('Zoom')
    'Skype'           = @('Skype')
    'WhatsApp'        = @('WhatsApp')
    'Telegram'        = @('Telegram')
    'Signal'          = @('Signal')
    'Guilded'         = @('Guilded')
    'Element'         = @('Element')
    'Outlook'         = @('OUTLOOK', 'olk')
    'TeamViewer'      = @('TeamViewer')
    'AnyDesk'         = @('AnyDesk')
}

$session = (Get-Process -Id $PID).SessionId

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

# Processos com esses nomes, so desta sessao. Nunca devolve $null (sempre uma lista).
function Get-SessionProcesses([string[]]$Names) {
    $out = @()
    foreach ($n in $Names) {
        foreach ($p in @(Get-Process -Name $n -ErrorAction SilentlyContinue)) {
            if ($p.SessionId -eq $session) { $out += $p }
        }
    }
    return , $out
}

function Get-Names([string]$Id) { return @($table[$Id] | Select-Object -Skip 1) }

function Describe-App([string]$Id) {
    $names = Get-Names $Id
    $main = $names[0]
    $procs = Get-SessionProcesses $names
    $mem = [long]0
    $wins = 0
    $path = $null
    foreach ($p in $procs) {
        try { $mem += [long]$p.WorkingSet64 } catch { }
        try { if ($p.MainWindowHandle -ne [IntPtr]::Zero) { $wins++ } } catch { }
        # o caminho do programa PRINCIPAL (nunca de um auxiliar), para o botao "Reabrir"
        if (-not $path -and $p.ProcessName -ieq $main) { try { $path = $p.Path } catch { } }
    }
    return [ordered]@{ id = $Id; processCount = $procs.Count; memoryBytes = $mem; windows = $wins; path = $path }
}

# Sem "exit": o resultado precisa ser gravado no fim.
function Invoke-Main {
    if ($Mode -eq 'check') {
        $running = @()
        foreach ($id in $table.Keys) {
            $d = Describe-App $id
            if ($d.processCount -gt 0) { $running += $d }
        }
        $prot = @()
        foreach ($label in $protected.Keys) {
            if ((Get-SessionProcesses $protected[$label]).Count -gt 0) { $prot += $label }
        }
        return [ordered]@{ ok = $true; state = [ordered]@{ running = $running; protectedRunning = $prot } }
    }

    if (-not $Apps) {
        return [ordered]@{ ok = $false; kind = 'missing-apps'; message = 'A lista de apps (-Apps) e obrigatoria.' }
    }
    $ids = @($Apps -split '_')
    foreach ($id in $ids) {
        if (-not $table.Contains($id)) {
            return [ordered]@{ ok = $false; kind = 'app-not-allowed'; message = 'O pedido cita um app fora da lista do Mago; nada foi fechado.' }
        }
    }

    $before = [ordered]@{}
    foreach ($id in $ids) { $before[$id] = Describe-App $id }

    # 1. fechamento educado (como clicar no X) de todas as janelas
    foreach ($id in $ids) {
        foreach ($p in (Get-SessionProcesses (Get-Names $id))) {
            $hasWindow = $false
            try { $hasWindow = ($p.MainWindowHandle -ne [IntPtr]::Zero) } catch { }
            if ($hasWindow) {
                $script:commands += ('CloseMainWindow ' + $p.ProcessName + ' (' + $p.Id + ')')
                if (-not $DryRun) { try { [void]$p.CloseMainWindow() } catch { } }
            }
        }
    }
    # 2. espera ate 5 s
    if (-not $DryRun) {
        for ($i = 0; $i -lt 20; $i++) {
            $left = 0
            foreach ($id in $ids) { $left += (Get-SessionProcesses (Get-Names $id)).Count }
            if ($left -eq 0) { break }
            Start-Sleep -Milliseconds 250
        }
    }
    # 3. encerra o que sobrou, so nos apps "forca" (todos os processos com esses nomes: inclui os secundarios)
    foreach ($id in $ids) {
        if ([int]$table[$id][0] -ne 1) { continue }
        foreach ($p in (Get-SessionProcesses (Get-Names $id))) {
            $script:commands += ('Stop-Process -Id ' + $p.Id + ' -Force (' + $p.ProcessName + ')')
            if (-not $DryRun) { try { Stop-Process -Id $p.Id -Force -ErrorAction Stop } catch { } }
        }
    }
    if (-not $DryRun) { Start-Sleep -Milliseconds 600 }

    $items = @()
    foreach ($id in $ids) {
        $b = $before[$id]
        $remaining = $b.processCount
        if (-not $DryRun) { $remaining = (Get-SessionProcesses (Get-Names $id)).Count }
        $items += [ordered]@{ id = $id; before = $b.processCount; remaining = $remaining; memoryBytes = $b.memoryBytes; path = $b.path; force = ([int]$table[$id][0] -eq 1) }
    }
    return [ordered]@{ ok = $true; state = [ordered]@{ items = $items } }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
