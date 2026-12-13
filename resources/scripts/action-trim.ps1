# Mago - acao "storage.enable-trim": ativa o TRIM (notificacao de exclusao) dos volumes NTFS.
#
# Modos:
#   check  - SOMENTE LEITURA. Informa o valor atual de DisableDeleteNotify (NTFS).
#   apply  - ALTERA o Windows: fsutil behavior set DisableDeleteNotify 0
#   revert - ALTERA o Windows: devolve o valor anterior (-PreviousValue 0 ou 1)
# -DryRun  - nao executa nenhum comando que altere algo; apenas informa o que executaria.
#
# Comando e comportamento (o ajuste nao exige reinicio): documentacao oficial da Microsoft,
# https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/fsutil-behavior
# Nao acessa a rede, nao grava arquivos e nao usa Invoke-Expression.
#
# Chamado por src/main/actions, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'apply', 'revert')][string]$Mode,
    [ValidateSet(0, 1)][int]$PreviousValue = 1,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()
$fsutil = Join-Path $env:SystemRoot 'System32\fsutil.exe'

function Test-Elevated {
    $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Primeira linha da mensagem, so com ASCII, para nunca devolver texto com acentos quebrados.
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

# Executa um programa com argumentos fixos (constantes ou inteiros validados) e devolve codigo e saida.
function Invoke-Native([string]$Exe, [string[]]$Arguments) {
    $script:commands += ((Split-Path $Exe -Leaf) + ' ' + ($Arguments -join ' '))
    if ($DryRun) { return [pscustomobject]@{ ExitCode = 0; Out = ''; Err = '' } }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $Exe
    $psi.Arguments = ($Arguments -join ' ')
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $p = [System.Diagnostics.Process]::Start($psi)
    $out = $p.StandardOutput.ReadToEnd()
    $err = $p.StandardError.ReadToEnd()
    $p.WaitForExit()
    return [pscustomobject]@{ ExitCode = $p.ExitCode; Out = $out; Err = $err }
}

# Le so o numero da linha "NTFS DisableDeleteNotify = <n>" (a frase em volta muda com o idioma do Windows).
function Get-NtfsDisableDeleteNotify {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $fsutil
    $psi.Arguments = 'behavior query DisableDeleteNotify'
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $p = [System.Diagnostics.Process]::Start($psi)
    $out = $p.StandardOutput.ReadToEnd()
    [void]$p.StandardError.ReadToEnd()
    $p.WaitForExit()
    $m = [regex]::Match($out, 'NTFS\s+DisableDeleteNotify\s*=\s*(\d)')
    if ($m.Success) { return [int]$m.Groups[1].Value }
    return $null
}

# Sem "exit": quando este arquivo roda como bloco de script no processo elevado, "exit" encerraria o processo
# antes de o resultado ser gravado.
function Invoke-Main {
    $elevated = Test-Elevated
    $current = Get-NtfsDisableDeleteNotify

    if ($Mode -eq 'check') {
        return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ ntfsDisableDeleteNotify = $current } }
    }

    if (-not $DryRun -and -not $elevated) {
        return [ordered]@{ ok = $false; kind = 'needs-admin'; isElevated = $false; message = 'Esta alteracao exige privilegios de administrador.' }
    }

    $target = 0
    if ($Mode -eq 'revert') { $target = $PreviousValue }

    $r = Invoke-Native $fsutil @('behavior', 'set', 'DisableDeleteNotify', "$target")
    if ($r.ExitCode -ne 0) {
        return [ordered]@{ ok = $false; kind = 'command-failed'; isElevated = $elevated; message = ('fsutil terminou com o codigo ' + $r.ExitCode + ': ' + (Get-SafeText ($r.Err + ' ' + $r.Out))) }
    }
    $after = $current
    if (-not $DryRun) { $after = Get-NtfsDisableDeleteNotify }
    return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ ntfsDisableDeleteNotify = $after } }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
