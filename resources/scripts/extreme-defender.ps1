# Mago - Modo Extremo: leitura (SOMENTE LEITURA) das quatro chaves da Seguranca do Windows que o motor AME
# exige desligadas antes de aplicar o playbook. Usa a MESMA logica do AME (GetDefenderToggles), para o que o
# Mago mostra na tela bater com o que o AME vai conferir. "on" = a chave ainda esta LIGADA (precisa desligar).
#
# As quatro chaves (ordem da tela):
#   realtime - Protecao em tempo real  (DisableRealtimeMonitoring != 1)
#   cloud    - Protecao via nuvem       (SpyNetReporting != 0)
#   samples  - Envio de amostras        (SubmitSamplesConsent fora de {0,2,4})
#   tamper   - Protecao contra adulteracao (TamperProtection fora de {0,4}; so a PESSOA desliga)
#
# Modo: check (unico). Nao altera nada, nao acessa a rede, nao usa Invoke-Expression.
# Chamado por src/main/extreme, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check')][string]$Mode,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$script:commands = @()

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

# Le um inteiro de registro; $null se ausente/ilegivel.
function Get-RegInt([string]$Key, [string]$Name) {
    try {
        $item = Get-ItemProperty -LiteralPath $Key -Name $Name -ErrorAction Stop
        $v = $item.$Name
        if ($null -eq $v) { return $null }
        return [int]$v
    } catch { return $null }
}

# Preferir a chave de politica; senao a do Defender.
function Get-PreferredInt([string]$PolicyKey, [string]$DefenderKey, [string]$Name) {
    $v = Get-RegInt $PolicyKey $Name
    if ($null -ne $v) { return $v }
    return Get-RegInt $DefenderKey $Name
}

function Invoke-Main {
    $elevated = Test-Elevated
    $defPol = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows Defender'
    $defSw = 'HKLM:\SOFTWARE\Microsoft\Windows Defender'

    # realtime: ligada a menos que DisableRealtimeMonitoring == 1 (mesma regra do AME).
    $rt = Get-PreferredInt ($defPol + '\Real-Time Protection') ($defSw + '\Real-Time Protection') 'DisableRealtimeMonitoring'
    $realtime = ($rt -ne 1)

    # cloud: SpyNetReporting != 0 (ausente -> 0 -> desligada).
    $reporting = Get-PreferredInt ($defPol + '\SpyNet') ($defSw + '\SpyNet') 'SpyNetReporting'
    if ($null -eq $reporting) { $reporting = 0 }
    $cloud = ($reporting -ne 0)

    # samples: SubmitSamplesConsent fora de {0,2,4}.
    $consent = Get-PreferredInt ($defPol + '\SpyNet') ($defSw + '\SpyNet') 'SubmitSamplesConsent'
    if ($null -eq $consent) { $consent = 0 }
    $samples = ($consent -ne 0 -and $consent -ne 2 -and $consent -ne 4)

    # tamper: TamperProtection fora de {0,4}.
    $tamperVal = Get-RegInt ($defSw + '\Features') 'TamperProtection'
    if ($null -eq $tamperVal) { $tamperVal = 0 }
    $tamper = ($tamperVal -ne 4 -and $tamperVal -ne 0)

    $defenderPresent = $false
    try { if (Get-Process -Name 'MsMpEng' -ErrorAction SilentlyContinue) { $defenderPresent = $true } } catch { }
    if (-not $defenderPresent) { try { if (Get-Service -Name 'WinDefend' -ErrorAction SilentlyContinue) { $defenderPresent = $true } } catch { } }

    $toggles = @(
        [ordered]@{ id = 'realtime'; on = [bool]$realtime },
        [ordered]@{ id = 'cloud'; on = [bool]$cloud },
        [ordered]@{ id = 'samples'; on = [bool]$samples },
        [ordered]@{ id = 'tamper'; on = [bool]$tamper }
    )

    # Playbooks que o AME ja aplicou neste PC (somente leitura): nome, versao e opcoes marcadas.
    $playbooks = @()
    $ameKey = 'HKLM:\SOFTWARE\AME\Playbooks\Applied'
    if (Test-Path -LiteralPath $ameKey) {
        foreach ($k in @(Get-ChildItem -LiteralPath $ameKey -ErrorAction SilentlyContinue)) {
            try {
                $p = Get-ItemProperty -LiteralPath $k.PSPath -ErrorAction Stop
                $opts = @()
                foreach ($o in @($p.SelectedOptions)) { if ($o) { $opts += "$o" } }
                $playbooks += [ordered]@{ name = "$($p.Name)"; version = "$($p.Version)"; options = $opts }
            } catch { }
        }
    }
    return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ defenderPresent = [bool]$defenderPresent; toggles = $toggles; playbooks = $playbooks } }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
