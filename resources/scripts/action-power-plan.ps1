# Mago - acao "power.set-balanced-plan": ativa o plano de energia Equilibrado quando o plano ativo e o de
# Economia de energia.
#
# Modos:
#   check  - SOMENTE LEITURA. Informa o plano ativo e os GUIDs dos planos SCHEME_MAX (Economia de energia) e
#            SCHEME_BALANCED (Equilibrado), lidos de "powercfg /aliases".
#   apply  - ALTERA o Windows: powercfg /setactive SCHEME_BALANCED. Exige -ExpectedGuid (o plano que estava ativo na
#            leitura): se o plano ativo mudou desde entao, nada e alterado.
#   revert - ALTERA o Windows: powercfg /setactive <plano anterior>, com -PreviousGuid. O plano precisa ainda existir.
# -DryRun  - nao executa nenhum comando que altere algo; apenas informa o que executaria.
#
# Comandos e aliases: documentacao oficial da Microsoft,
# https://learn.microsoft.com/en-us/windows-hardware/design/device-experiences/powercfg-command-line-options
# (os aliases valem "em qualquer comando"). A descricao dos planos (Equilibrado e o padrao; Economia de energia nao e
# recomendado sem testes) esta em
# https://learn.microsoft.com/en-us/windows-server/administration/performance-tuning/hardware/power/power-performance-tuning
# Nao acessa a rede, nao grava arquivos e nao usa Invoke-Expression.
#
# Chamado por src/main/actions, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'apply', 'revert')][string]$Mode,
    [ValidatePattern('^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$')][string]$ExpectedGuid = '',
    [ValidatePattern('^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$')][string]$PreviousGuid = '',
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()
$powercfg = Join-Path $env:SystemRoot 'System32\powercfg.exe'
$guidPattern = '[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}'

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

# Le o GUID de um alias ("GUID  ALIAS" por linha, sem traducao, em qualquer idioma do Windows).
function Get-AliasGuid([string]$Alias) {
    $r = Invoke-Native $powercfg @('/aliases') $false
    $m = [regex]::Match($r.Out, '(' + $guidPattern + ')\s+' + [regex]::Escape($Alias) + '\b')
    if ($m.Success) { return $m.Groups[1].Value.ToLowerInvariant() }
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
    $state = [ordered]@{
        activeGuid   = $active
        activeName   = (Get-ActiveSchemeName)
        saverGuid    = (Get-AliasGuid 'SCHEME_MAX')
        balancedGuid = (Get-AliasGuid 'SCHEME_BALANCED')
    }

    if ($Mode -eq 'check') {
        return [ordered]@{ ok = $true; isElevated = $elevated; state = $state }
    }

    if (-not $DryRun -and -not $elevated) {
        return [ordered]@{ ok = $false; kind = 'needs-admin'; isElevated = $false; message = 'Esta alteracao exige privilegios de administrador.' }
    }

    if ($Mode -eq 'apply') {
        if (-not $ExpectedGuid) {
            return [ordered]@{ ok = $false; kind = 'missing-scheme'; isElevated = $elevated; message = 'O plano de energia esperado (-ExpectedGuid) e obrigatorio.' }
        }
        if ($ExpectedGuid.ToLowerInvariant() -ne $active) {
            return [ordered]@{ ok = $false; kind = 'scheme-changed'; isElevated = $elevated; message = 'O plano de energia ativo mudou desde a leitura; nada foi alterado.' }
        }
        if (-not $state.balancedGuid) {
            return [ordered]@{ ok = $false; kind = 'no-balanced-plan'; isElevated = $elevated; message = 'O plano Equilibrado (SCHEME_BALANCED) nao foi encontrado neste Windows.' }
        }
        $r = Invoke-Native $powercfg @('/setactive', 'SCHEME_BALANCED') $true
    } else {
        if (-not $PreviousGuid) {
            return [ordered]@{ ok = $false; kind = 'missing-scheme'; isElevated = $elevated; message = 'O plano de energia anterior (-PreviousGuid) e obrigatorio.' }
        }
        $target = $PreviousGuid.ToLowerInvariant()
        # O plano precisa existir (a pessoa pode te-lo apagado depois da otimizacao).
        $exists = Invoke-Native $powercfg @('/query', $target) $false
        if ($exists.ExitCode -ne 0) {
            return [ordered]@{ ok = $false; kind = 'scheme-missing'; isElevated = $elevated; message = 'O plano de energia que estava ativo antes nao existe mais.' }
        }
        $r = Invoke-Native $powercfg @('/setactive', $target) $true
    }

    if ($r.ExitCode -ne 0) {
        return [ordered]@{ ok = $false; kind = 'command-failed'; isElevated = $elevated; message = ('powercfg terminou com o codigo ' + $r.ExitCode + ': ' + (Get-SafeText ($r.Err + ' ' + $r.Out))) }
    }
    $after = $active
    if (-not $DryRun) { $after = Get-ActiveSchemeGuid }
    $state.activeGuid = $after
    if (-not $DryRun) { $state.activeName = (Get-ActiveSchemeName) }
    return [ordered]@{ ok = $true; isElevated = $elevated; state = $state }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
