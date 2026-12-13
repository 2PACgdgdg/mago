# Mago - acao "storage.clean-user-temp": apaga da pasta temporaria do USUARIO (%TEMP%) os arquivos
# que nao foram modificados ha mais de 7 dias. IRREVERSIVEL: arquivos apagados nao voltam.
#
# Modos:
#   check - SOMENTE LEITURA. Conta quantos arquivos e bytes seriam apagados e o espaco livre do volume.
#   apply - ALTERA o Windows: apaga esses arquivos. Com -DryRun apenas conta, sem apagar nada.
#
# Garantias (conferidas pelos testes do projeto):
#   - o mesmo criterio da analise: arquivo com LastWriteTime anterior a 7 dias; a idade e conferida
#     de novo na hora de apagar, entao um arquivo modificado nesse intervalo e preservado;
#   - so mexe em %TEMP% se ele estiver DENTRO da pasta do usuario (%USERPROFILE%), tiver ao menos
#     3 niveis abaixo dela e o nome da pasta contiver "temp" ou "tmp"; senao recusa e nao apaga nada;
#   - nunca segue atalhos/junctions (itens com atributo ReparsePoint sao ignorados, inclusive arquivos);
#   - arquivos em uso ou protegidos sao ignorados (contados em "skipped"), sem alterar atributos;
#   - nao apaga pastas, nao toca na pasta Temp do Windows e nao devolve nomes de arquivos, so contagens.
# Nao acessa a rede e nao usa Invoke-Expression.
#
# Contexto oficial (a remocao de arquivos temporarios e uma das funcoes do Sensor de Armazenamento):
# https://support.microsoft.com/en-us/windows/experience/storage-filemanagement/manage-drive-space-with-storage-sense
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
$maxFiles = 250000
$maxSeconds = 150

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

# Devolve a pasta temporaria do usuario ou o motivo de recusar.
function Get-TempRoot {
    if ([string]::IsNullOrWhiteSpace($env:TEMP) -or [string]::IsNullOrWhiteSpace($env:USERPROFILE)) {
        return [ordered]@{ ok = $false; message = 'As variaveis TEMP e USERPROFILE nao estao definidas.' }
    }
    try {
        $full = [System.IO.Path]::GetFullPath($env:TEMP).TrimEnd('\')
        $profileDir = [System.IO.Path]::GetFullPath($env:USERPROFILE).TrimEnd('\')
    } catch {
        return [ordered]@{ ok = $false; message = 'Nao foi possivel interpretar o caminho da pasta temporaria.' }
    }
    if (-not (Test-Path -LiteralPath $full -PathType Container)) {
        return [ordered]@{ ok = $false; message = 'A pasta temporaria do usuario nao existe.' }
    }
    if (-not $full.StartsWith($profileDir + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
        return [ordered]@{ ok = $false; message = 'A pasta temporaria esta fora da pasta do usuario; por seguranca nada foi apagado.' }
    }
    $relative = $full.Substring($profileDir.Length + 1)
    if (($relative -split '\\').Count -lt 3) {
        return [ordered]@{ ok = $false; message = 'A pasta temporaria esta rasa demais dentro da pasta do usuario; por seguranca nada foi apagado.' }
    }
    if ((Split-Path $full -Leaf) -notmatch '(?i)te?mp') {
        return [ordered]@{ ok = $false; message = 'O nome da pasta nao parece o de uma pasta temporaria; por seguranca nada foi apagado.' }
    }
    $info = New-Object System.IO.DirectoryInfo($full)
    if (($info.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        return [ordered]@{ ok = $false; message = 'A pasta temporaria e um atalho (junction); por seguranca nada foi apagado.' }
    }
    return [ordered]@{ ok = $true; path = $full }
}

function Get-FreeBytes([string]$Path) {
    try {
        if ($Path -match '^[A-Za-z]:') { return [long](New-Object System.IO.DriveInfo($Path.Substring(0, 1))).AvailableFreeSpace }
    } catch { }
    return $null
}

# Percorre a pasta (sem seguir atalhos). Com $Delete = true, apaga os arquivos antigos.
function Invoke-TempPass([string]$Root, [bool]$Delete) {
    $r = [ordered]@{ totalFiles = 0; totalBytes = [long]0; eligibleFiles = 0; eligibleBytes = [long]0; deletedFiles = 0; deletedBytes = [long]0; skipped = 0; truncated = $false }
    $limit = (Get-Date).AddDays(-7)
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $pending = New-Object System.Collections.Generic.Stack[string]
    $pending.Push($Root)
    while ($pending.Count -gt 0) {
        if ($r.totalFiles -ge $maxFiles -or $clock.Elapsed.TotalSeconds -ge $maxSeconds) { $r.truncated = $true; break }
        $current = $pending.Pop()
        try {
            $dir = New-Object System.IO.DirectoryInfo($current)
            foreach ($entry in $dir.EnumerateFileSystemInfos()) {
                if (($entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { continue }
                if (($entry.Attributes -band [System.IO.FileAttributes]::Directory) -ne 0) {
                    $pending.Push($entry.FullName)
                    continue
                }
                $r.totalFiles++
                $r.totalBytes += $entry.Length
                if ($entry.LastWriteTime -ge $limit) { continue }
                $r.eligibleFiles++
                $r.eligibleBytes += $entry.Length
                if (-not $Delete) { continue }
                try {
                    # Confere a idade de novo: se algo gravou no arquivo desde a listagem, ele e preservado.
                    $entry.Refresh()
                    if ($entry.LastWriteTime -ge $limit) { $r.skipped++; continue }
                    $size = $entry.Length
                    [System.IO.File]::Delete($entry.FullName)
                    $r.deletedFiles++
                    $r.deletedBytes += $size
                } catch {
                    $r.skipped++
                }
            }
        } catch { }
    }
    return $r
}

# Sem "exit": quando este arquivo roda como bloco de script no processo elevado, "exit" encerraria o processo
# antes de o resultado ser gravado.
function Invoke-Main {
    $elevated = Test-Elevated
    $root = Get-TempRoot
    if (-not $root.ok) {
        return [ordered]@{ ok = $false; kind = 'unsafe-root'; isElevated = $elevated; message = $root.message }
    }

    if ($Mode -eq 'check') {
        $pass = Invoke-TempPass $root.path $false
        return [ordered]@{
            ok = $true; isElevated = $elevated
            state = [ordered]@{ totalFiles = $pass.totalFiles; totalBytes = $pass.totalBytes; eligibleFiles = $pass.eligibleFiles; eligibleBytes = $pass.eligibleBytes; truncated = $pass.truncated; freeBytes = (Get-FreeBytes $root.path) }
        }
    }

    $script:commands += 'Apagar da pasta temporaria do usuario (%TEMP%) os arquivos modificados ha mais de 7 dias (sem seguir atalhos)'
    $pass = Invoke-TempPass $root.path (-not $DryRun)
    return [ordered]@{
        ok = $true; isElevated = $elevated
        state = [ordered]@{ eligibleFiles = $pass.eligibleFiles; eligibleBytes = $pass.eligibleBytes; deletedFiles = $pass.deletedFiles; deletedBytes = $pass.deletedBytes; skipped = $pass.skipped; truncated = $pass.truncated; freeBytes = (Get-FreeBytes $root.path) }
    }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
