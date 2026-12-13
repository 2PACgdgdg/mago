# Mago - acao "input.disable-usb-selective-suspend": desliga a "suspensao seletiva de USB", na tomada (CA), do plano de
# energia ATIVO. So o valor da tomada muda; o da bateria (CC) nao e tocado.
#
# Modos:
#   check  - SOMENTE LEITURA. Informa o plano ativo e o valor atual (CA) da suspensao seletiva de USB (1 = ativada, 0 = desativada).
#   apply  - ALTERA o Windows, no plano -SchemeGuid (que precisa ser o plano ativo):
#              powercfg /setacvalueindex <plano> 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0
#              powercfg /setactive <plano>
#   revert - ALTERA o Windows: devolve o valor anterior (-PreviousValue, 0 ou 1) ao plano -SchemeGuid.
#            So reativa o plano se ele ainda for o ativo: nunca troca de plano sozinho.
# -DryRun  - nao executa nenhum comando que altere algo; apenas informa o que executaria.
#
# O comando e os dois identificadores sao os que a Microsoft publica em
# https://learn.microsoft.com/en-us/troubleshoot/microsoftteams/teams-rooms-and-devices/usb-selective-suspend-status-unhealthy
# (pagina sobre o Teams Rooms) e a sintaxe do powercfg vem de
# https://learn.microsoft.com/en-us/windows-hardware/design/device-experiences/powercfg-command-line-options
# Nao acessa a rede, nao grava arquivos e nao usa Invoke-Expression.
#
# Chamado por src/main/actions, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'apply', 'revert')][string]$Mode,
    [ValidatePattern('^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$')][string]$SchemeGuid = '',
    [ValidateRange(0, 1)][int]$PreviousValue = 1,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()
$powercfg = Join-Path $env:SystemRoot 'System32\powercfg.exe'
$guidPattern = '[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}'
$usbSubgroup = '2a737441-1930-4402-8d77-b2bebba308a3'
$usbSetting = '48e6b7a6-50f5-4782-a5d4-53bb8f07e226'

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

# $Mutating = true: registra o comando e, em -DryRun, nao o executa. Leituras sempre executam.
function Invoke-Native([string]$Exe, [string[]]$Arguments, [bool]$Mutating) {
    if ($Mutating) {
        $script:commands += ((Split-Path $Exe -Leaf) + ' ' + ($Arguments -join ' '))
        if ($DryRun) { return [pscustomobject]@{ ExitCode = 0; Out = ''; Err = '' } }
    }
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

function Get-ActiveSchemeGuid {
    $r = Invoke-Native $powercfg @('/getactivescheme') $false
    $m = [regex]::Match($r.Out, $guidPattern)
    if ($m.Success) { return $m.Value.ToLowerInvariant() }
    return $null
}

# O valor "atual" (CA) e o penultimo dos dois numeros hexadecimais no fim da saida do /query;
# o ultimo e o da bateria. Independe do idioma do Windows.
function Get-UsbSuspendAC([string]$Guid) {
    $r = Invoke-Native $powercfg @('/query', $Guid, $usbSubgroup, $usbSetting) $false
    if ($r.ExitCode -ne 0) { return $null }
    $hex = @([regex]::Matches($r.Out, '0x[0-9a-fA-F]{8}') | ForEach-Object { $_.Value })
    if ($hex.Count -ge 2) { return [Convert]::ToInt32($hex[$hex.Count - 2], 16) }
    return $null
}

function Get-ActiveSchemeName {
    try {
        $plan = Get-CimInstance -Namespace 'root\cimv2\power' -ClassName Win32_PowerPlan | Where-Object { $_.IsActive } | Select-Object -First 1
        if ($plan) { return "$($plan.ElementName)" }
    } catch { }
    return $null
}

# Sem "exit": quando este arquivo roda como bloco de script no processo elevado, "exit" encerraria o processo
# antes de o resultado ser gravado.
function Invoke-Main {
    $elevated = Test-Elevated
    $active = Get-ActiveSchemeGuid
    if (-not $active) {
        return [ordered]@{ ok = $false; kind = 'no-active-scheme'; isElevated = $elevated; message = 'Nao foi possivel identificar o plano de energia ativo.' }
    }
    $state = [ordered]@{ schemeGuid = $active; schemeName = (Get-ActiveSchemeName); usbSelectiveSuspendAC = (Get-UsbSuspendAC $active) }

    if ($Mode -eq 'check') {
        return [ordered]@{ ok = $true; isElevated = $elevated; state = $state }
    }

    if (-not $SchemeGuid) {
        return [ordered]@{ ok = $false; kind = 'missing-scheme'; isElevated = $elevated; message = 'O plano de energia (-SchemeGuid) e obrigatorio.' }
    }
    $target = $SchemeGuid.ToLowerInvariant()

    if (-not $DryRun -and -not $elevated) {
        return [ordered]@{ ok = $false; kind = 'needs-admin'; isElevated = $false; message = 'Esta alteracao exige privilegios de administrador.' }
    }

    if ($Mode -eq 'apply' -and $target -ne $active) {
        return [ordered]@{ ok = $false; kind = 'scheme-changed'; isElevated = $elevated; message = 'O plano de energia ativo mudou desde a leitura; nada foi alterado.' }
    }
    if ($Mode -eq 'revert') {
        # O plano precisa existir (o usuario pode ter apagado o plano depois da otimizacao).
        $exists = Invoke-Native $powercfg @('/query', $target) $false
        if ($exists.ExitCode -ne 0) {
            return [ordered]@{ ok = $false; kind = 'scheme-missing'; isElevated = $elevated; message = 'O plano de energia que foi alterado nao existe mais.' }
        }
    }

    $value = 0
    if ($Mode -eq 'revert') { $value = $PreviousValue }

    $set = Invoke-Native $powercfg @('/setacvalueindex', $target, $usbSubgroup, $usbSetting, "$value") $true
    if ($set.ExitCode -ne 0) {
        return [ordered]@{ ok = $false; kind = 'command-failed'; isElevated = $elevated; message = ('powercfg terminou com o codigo ' + $set.ExitCode + ': ' + (Get-SafeText ($set.Err + ' ' + $set.Out))) }
    }
    # Reaplicar o plano ativo faz o Windows passar a usar o novo valor. Nunca ativa um plano que nao estava ativo.
    if ($target -eq $active) {
        $act = Invoke-Native $powercfg @('/setactive', $target) $true
        if ($act.ExitCode -ne 0) {
            return [ordered]@{ ok = $false; kind = 'command-failed'; isElevated = $elevated; message = ('powercfg /setactive terminou com o codigo ' + $act.ExitCode + ': ' + (Get-SafeText ($act.Err + ' ' + $act.Out))) }
        }
    }
    $after = $state.usbSelectiveSuspendAC
    if (-not $DryRun) { $after = Get-UsbSuspendAC $target }
    return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ schemeGuid = $active; schemeName = $state.schemeName; usbSelectiveSuspendAC = $after } }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
