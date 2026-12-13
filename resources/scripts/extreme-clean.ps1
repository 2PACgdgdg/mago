# Mago - Modo Extremo: limpeza do Mago Tweaks. Apaga o mesmo que o arquivo "Limpar Arquivos Temporarios.bat"
# do Mago Tweaks: Prefetch, cache de shaders da NVIDIA (DXCache e GLCache), temporarios e a Lixeira.
# IRREVERSIVEL: nada volta. NAO da FPS (apagar o cache de shaders faz os primeiros minutos de jogo engasgarem).
#
# Modos:
#   check - SOMENTE LEITURA. Para cada alvo: quantos arquivos e bytes existem hoje.
#   apply - ALTERA o Windows: apaga o conteudo dos alvos (arquivos em uso sao pulados) e esvazia a Lixeira.
#           Com -DryRun apenas lista os alvos, sem apagar nada.
# -Targets - quais alvos (ids da lista fixa, separados por "_"). Vazio = todos (o Modo Extremo). So "temp-win" e
#            "prefetch" exigem administrador; os outros sao do proprio usuario.
#
# Alvos FIXOS (nenhum caminho vem da linha de comando), cada um validado para ficar DENTRO do seu root
# esperado (%TEMP%, %WINDIR%, %APPDATA%, %LOCALAPPDATA%). Nunca segue atalhos/junctions. Nunca apaga a
# propria pasta raiz: so o conteudo. Nao acessa a rede e nao usa Invoke-Expression.
#
# Chamado por src/main/extreme, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'apply')][string]$Mode,
    [ValidatePattern('^(temp-user|temp-win|prefetch|recent|nv-dxcache|nv-glcache|recycle-bin)(_(temp-user|temp-win|prefetch|recent|nv-dxcache|nv-glcache|recycle-bin)){0,6}$')][string]$Targets = '',
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()
$maxFilesPerTarget = 200000
$maxSeconds = 180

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

# Alvos: cada um = pasta resolvida de uma variavel de ambiente + o root dentro do qual ela PRECISA estar.
# Se a pasta nao existir, estiver fora do root ou for um atalho, o alvo e pulado (status na saida).
function Get-Targets {
    return @(
        [ordered]@{ id = 'temp-user';  label = 'Temporarios do usuario';   path = $env:TEMP;                                           root = $env:USERPROFILE },
        [ordered]@{ id = 'temp-win';   label = 'Temporarios do Windows';   path = (Join-Path $env:SystemRoot 'Temp');                  root = $env:SystemRoot },
        [ordered]@{ id = 'prefetch';   label = 'Prefetch';                 path = (Join-Path $env:SystemRoot 'Prefetch');              root = $env:SystemRoot },
        [ordered]@{ id = 'recent';     label = 'Arquivos recentes';        path = (Join-Path $env:APPDATA 'Microsoft\Windows\Recent'); root = $env:APPDATA },
        [ordered]@{ id = 'nv-dxcache'; label = 'Cache de shaders DXCache'; path = (Join-Path $env:LOCALAPPDATA 'NVIDIA\DXCache');      root = $env:LOCALAPPDATA },
        [ordered]@{ id = 'nv-glcache'; label = 'Cache de shaders GLCache'; path = (Join-Path $env:LOCALAPPDATA 'NVIDIA\GLCache');      root = $env:LOCALAPPDATA }
    )
}

# Valida um alvo. Devolve { ok, reason } ou { ok=true, full }.
function Resolve-Target([object]$Target) {
    if ([string]::IsNullOrWhiteSpace($Target.path) -or [string]::IsNullOrWhiteSpace($Target.root)) { return [ordered]@{ ok = $false; reason = 'variavel de ambiente ausente' } }
    try {
        $full = [System.IO.Path]::GetFullPath($Target.path).TrimEnd('\')
        $root = [System.IO.Path]::GetFullPath($Target.root).TrimEnd('\')
    } catch { return [ordered]@{ ok = $false; reason = 'caminho invalido' } }
    if (-not (Test-Path -LiteralPath $full -PathType Container)) { return [ordered]@{ ok = $false; reason = 'nao existe' } }
    if (-not $full.StartsWith($root + '\', [System.StringComparison]::OrdinalIgnoreCase)) { return [ordered]@{ ok = $false; reason = 'fora do local esperado' } }
    $info = New-Object System.IO.DirectoryInfo($full)
    if (($info.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { return [ordered]@{ ok = $false; reason = 'e um atalho (junction)' } }
    return [ordered]@{ ok = $true; full = $full }
}

# Percorre o conteudo de uma pasta (sem seguir atalhos). Com $Delete, apaga arquivos; depois remove subpastas vazias.
function Invoke-CleanPass([string]$Root, [bool]$Delete) {
    $r = [ordered]@{ files = 0; bytes = [long]0; deletedFiles = 0; deletedBytes = [long]0; skipped = 0; truncated = $false }
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $dirs = New-Object System.Collections.Generic.Stack[string]
    $seen = New-Object System.Collections.Generic.List[string]
    $dirs.Push($Root)
    while ($dirs.Count -gt 0) {
        if ($r.files -ge $maxFilesPerTarget -or $clock.Elapsed.TotalSeconds -ge $maxSeconds) { $r.truncated = $true; break }
        $current = $dirs.Pop()
        try {
            $dir = New-Object System.IO.DirectoryInfo($current)
            foreach ($entry in $dir.EnumerateFileSystemInfos()) {
                if (($entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { continue }
                if (($entry.Attributes -band [System.IO.FileAttributes]::Directory) -ne 0) {
                    $dirs.Push($entry.FullName)
                    if ($current -ne $Root) { $seen.Add($current) }
                    continue
                }
                $r.files++
                $r.bytes += $entry.Length
                if (-not $Delete) { continue }
                try {
                    $size = $entry.Length
                    [System.IO.File]::Delete($entry.FullName)
                    $r.deletedFiles++
                    $r.deletedBytes += $size
                } catch { $r.skipped++ }
            }
            if ($current -ne $Root) { $seen.Add($current) }
        } catch { }
    }
    # Remove as subpastas (as mais fundas primeiro); nunca o Root.
    if ($Delete) {
        foreach ($d in ($seen | Sort-Object -Property Length -Descending -Unique)) {
            try { if ($d -ne $Root) { [System.IO.Directory]::Delete($d, $true) } } catch { }
        }
    }
    return $r
}

function Invoke-Main {
    $elevated = Test-Elevated
    $all = @('temp-user', 'temp-win', 'prefetch', 'recent', 'nv-dxcache', 'nv-glcache', 'recycle-bin')
    $want = $all
    if ($Targets) { $want = @($Targets -split '_') }
    $needsAdmin = ($want -contains 'temp-win') -or ($want -contains 'prefetch')
    if ($Mode -ne 'check' -and -not $DryRun -and $needsAdmin -and -not $elevated) {
        return [ordered]@{ ok = $false; kind = 'needs-admin'; isElevated = $false; message = 'Esta limpeza exige privilegios de administrador.' }
    }

    $results = @()
    foreach ($target in (Get-Targets)) {
        if ($Mode -ne 'check' -and $want -notcontains $target.id) { continue }
        $resolved = Resolve-Target $target
        if (-not $resolved.ok) {
            $results += , ([ordered]@{ id = $target.id; label = $target.label; status = 'pulado'; reason = $resolved.reason; files = 0; bytes = [long]0; deletedFiles = 0 })
            continue
        }
        if ($Mode -eq 'check') {
            $pass = Invoke-CleanPass $resolved.full $false
            $results += , ([ordered]@{ id = $target.id; label = $target.label; status = 'ok'; files = $pass.files; bytes = $pass.bytes; truncated = $pass.truncated })
        } else {
            $script:commands += ('Apagar o conteudo de: ' + $resolved.full)
            $pass = Invoke-CleanPass $resolved.full (-not $DryRun)
            $results += , ([ordered]@{ id = $target.id; label = $target.label; status = 'ok'; files = $pass.files; bytes = $pass.bytes; deletedFiles = $pass.deletedFiles; deletedBytes = $pass.deletedBytes; skipped = $pass.skipped; truncated = $pass.truncated })
        }
    }

    # Lixeira (todas as unidades).
    $recycle = [ordered]@{ id = 'recycle-bin'; label = 'Lixeira'; status = 'ok' }
    if ($Mode -eq 'check') {
        try {
            $shell = New-Object -ComObject Shell.Application
            $bin = $shell.Namespace(10)
            $recycle['files'] = [int]$bin.Items().Count
            $bytes = [long]0
            foreach ($it in $bin.Items()) { try { $bytes += [long]$it.Size } catch { } }
            $recycle['bytes'] = $bytes
        } catch { $recycle['files'] = $null; $recycle['bytes'] = $null }
    }
    if ($Mode -eq 'apply' -and $want -notcontains 'recycle-bin') {
        return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ targets = $results } }
    }
    if ($Mode -eq 'apply') {
        $script:commands += 'Esvaziar a Lixeira (Clear-RecycleBin -Force)'
        if (-not $DryRun) {
            try { Clear-RecycleBin -Force -ErrorAction Stop; $recycle['emptied'] = $true }
            catch { $recycle['emptied'] = $false; $recycle['note'] = (Get-SafeText $_.Exception.Message) }
        }
    }
    $results += , $recycle

    return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ targets = $results } }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
