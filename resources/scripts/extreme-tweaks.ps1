# Mago - Modo Extremo: ajustes de registro do Mago Tweaks ALEM do playbook ReviOS.
# Cada -Tweak mexe num conjunto FIXO de valores de registro (nenhum caminho vem da linha de comando).
#
# Tweaks:
#   gpu-lock-pstate    - DisableDynamicPState = 1 na(s) chave(s) da placa NVIDIA (trava no desempenho maximo).
#   cpu-mitigations-off- FeatureSettingsOverride = 3 e FeatureSettingsOverrideMask = 3 (desliga Spectre/Meltdown).
#   uac-off            - EnableLUA = 0 e ConsentPromptBehaviorAdmin = 0 (desliga o UAC).
#   mpo-off            - OverlayTestMode = 5 na chave do DWM (desliga o Multiplane Overlay).
#   paging-executive-off - DisablePagingExecutive = 1 (drivers e nucleo do Windows ficam sempre na RAM).
#
# Modos:
#   check  - SOMENTE LEITURA. Para cada valor do tweak: se existe, o tipo e o numero atual.
#   apply  - ALTERA o registro: grava os valores do tweak. Exige -Expect (os valores lidos antes, codificados):
#            se algum mudou desde a leitura, NADA e alterado.
#   revert - ALTERA o registro: devolve os valores anteriores (-Restore). "none" = o valor nao existia e e apagado.
# -DryRun  - nao altera nada; apenas informa os comandos que executaria.
#
# Codificacao de -Expect e -Restore: um item por valor do tweak, NA ORDEM FIXA da tabela, separados por "_"
#   (underscore, nao virgula: no caminho elevado a virgula viraria um array do PowerShell).
#   Cada item e "none" (o valor nao existe) ou um inteiro (o numero atual/anterior). Ex.: "0_0" ou "none_3".
#
# Nao acessa a rede, nao grava arquivos fora do registro e nao usa Invoke-Expression.
# Chamado por src/main/extreme, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'apply', 'revert')][string]$Mode,
    [Parameter(Mandatory = $true)][ValidateSet('gpu-lock-pstate', 'cpu-mitigations-off', 'uac-off', 'mpo-off', 'paging-executive-off')][string]$Tweak,
    [ValidatePattern('^(none|[0-9]{1,10})(_(none|[0-9]{1,10}))*$')][string]$Expect = '',
    [ValidatePattern('^(none|[0-9]{1,10})(_(none|[0-9]{1,10}))*$')][string]$Restore = '',
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()
$NV_CLASS = 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}'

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

# Monta a lista FIXA de alvos (chave, nome, valor a aplicar) para o tweak escolhido. Para a GPU, descobre a(s)
# subchave(s) da NVIDIA na hora (o indice 0000/0001 varia por maquina); nenhum caminho vem de fora.
function Get-Targets {
    switch ($Tweak) {
        'cpu-mitigations-off' {
            return @(
                [ordered]@{ key = 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management'; name = 'FeatureSettingsOverride'; apply = 3 },
                [ordered]@{ key = 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management'; name = 'FeatureSettingsOverrideMask'; apply = 3 }
            )
        }
        'uac-off' {
            return @(
                [ordered]@{ key = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'; name = 'EnableLUA'; apply = 0 },
                [ordered]@{ key = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'; name = 'ConsentPromptBehaviorAdmin'; apply = 0 }
            )
        }
        'mpo-off' {
            return @(
                [ordered]@{ key = 'HKLM:\SOFTWARE\Microsoft\Windows\Dwm'; name = 'OverlayTestMode'; apply = 5 }
            )
        }
        'paging-executive-off' {
            return @(
                [ordered]@{ key = 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management'; name = 'DisablePagingExecutive'; apply = 1 }
            )
        }
        'gpu-lock-pstate' {
            $targets = @()
            if (Test-Path -LiteralPath $NV_CLASS) {
                foreach ($sub in (Get-ChildItem -LiteralPath $NV_CLASS -ErrorAction SilentlyContinue)) {
                    if ($sub.PSChildName -notmatch '^\d{4}$') { continue }
                    $desc = $null
                    try { $desc = (Get-ItemProperty -LiteralPath $sub.PSPath -Name 'DriverDesc' -ErrorAction Stop).'DriverDesc' } catch { }
                    if ("$desc" -match 'NVIDIA') {
                        $targets += [ordered]@{ key = ('HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\' + $sub.PSChildName); name = 'DisableDynamicPState'; apply = 1 }
                    }
                }
            }
            return @($targets)
        }
    }
    return @()
}

# Le o numero atual de um valor; devolve $null se a chave ou o valor nao existe.
function Get-RegInt([string]$Key, [string]$Name) {
    try {
        $item = Get-ItemProperty -LiteralPath $Key -Name $Name -ErrorAction Stop
        $v = $item.$Name
        if ($null -eq $v) { return $null }
        return [int]$v
    } catch { return $null }
}

function Read-State([object[]]$Targets) {
    $values = @()
    foreach ($t in $Targets) {
        $cur = Get-RegInt $t.key $t.name
        $values += , ([ordered]@{ key = $t.key; name = $t.name; present = ($null -ne $cur); value = $cur })
    }
    return @($values)
}

# "none_<int>_..." -> vetor de strings; recusa se a contagem nao bate com os alvos.
# O "," antes de $parts e obrigatorio: sem ele o PowerShell "desembrulha" um vetor de UM elemento ao sair da funcao,
# o chamador recebe o texto solto e $exp[0] vira o primeiro CARACTERE ("none" -> "n", "0" -> o caractere '0' = 48).
function Read-Encoded([string]$Text, [int]$Count) {
    $parts = @($Text -split '_')
    if ($parts.Count -ne $Count) { return $null }
    return , $parts
}

function Set-RegInt([string]$Key, [string]$Name, [int]$Value) {
    $script:commands += ("reg: " + $Key + '\' + $Name + ' = ' + $Value)
    if ($DryRun) { return }
    if (-not (Test-Path -LiteralPath $Key)) { New-Item -LiteralPath $Key -Force | Out-Null }
    New-ItemProperty -LiteralPath $Key -Name $Name -PropertyType DWord -Value $Value -Force | Out-Null
}

function Remove-RegValue([string]$Key, [string]$Name) {
    $script:commands += ("reg: remover " + $Key + '\' + $Name)
    if ($DryRun) { return }
    if (Test-Path -LiteralPath $Key) { Remove-ItemProperty -LiteralPath $Key -Name $Name -ErrorAction SilentlyContinue }
}

function Invoke-Main {
    $elevated = Test-Elevated
    $targets = @(Get-Targets)

    if ($Tweak -eq 'gpu-lock-pstate' -and $targets.Count -eq 0) {
        if ($Mode -eq 'check') {
            return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ tweak = $Tweak; values = @(); noNvidia = $true } }
        }
        return [ordered]@{ ok = $false; kind = 'no-nvidia'; isElevated = $elevated; message = 'Nao foi encontrada uma placa NVIDIA no registro; nada foi alterado.' }
    }

    $before = @(Read-State $targets)

    if ($Mode -eq 'check') {
        return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ tweak = $Tweak; values = $before } }
    }

    if (-not $DryRun -and -not $elevated) {
        return [ordered]@{ ok = $false; kind = 'needs-admin'; isElevated = $false; message = 'Esta alteracao exige privilegios de administrador.' }
    }

    if ($Mode -eq 'apply') {
        if (-not $Expect) {
            return [ordered]@{ ok = $false; kind = 'missing-expect'; isElevated = $elevated; message = 'Os valores esperados (-Expect) sao obrigatorios.' }
        }
        $exp = Read-Encoded $Expect $targets.Count
        if ($null -eq $exp) {
            return [ordered]@{ ok = $false; kind = 'expect-mismatch'; isElevated = $elevated; message = 'A lista de valores esperados nao corresponde aos alvos; nada foi alterado.' }
        }
        # Confere TUDO antes de alterar qualquer coisa.
        for ($i = 0; $i -lt $targets.Count; $i++) {
            $want = $exp[$i]
            $cur = $before[$i]
            $curEnc = $(if ($cur.present) { "$($cur.value)" } else { 'none' })
            if ($want -ne $curEnc) {
                return [ordered]@{ ok = $false; kind = 'state-changed'; isElevated = $elevated; message = 'Um valor do registro mudou desde a leitura; nada foi alterado.' }
            }
        }
        foreach ($t in $targets) { Set-RegInt $t.key $t.name $t.apply }
    } else {
        if (-not $Restore) {
            return [ordered]@{ ok = $false; kind = 'missing-restore'; isElevated = $elevated; message = 'Os valores anteriores (-Restore) sao obrigatorios.' }
        }
        $res = Read-Encoded $Restore $targets.Count
        if ($null -eq $res) {
            return [ordered]@{ ok = $false; kind = 'restore-mismatch'; isElevated = $elevated; message = 'A lista de valores anteriores nao corresponde aos alvos; nada foi alterado.' }
        }
        for ($i = 0; $i -lt $targets.Count; $i++) {
            $t = $targets[$i]
            if ($res[$i] -eq 'none') { Remove-RegValue $t.key $t.name }
            else { Set-RegInt $t.key $t.name ([int]$res[$i]) }
        }
    }

    $after = $before
    if (-not $DryRun) { $after = @(Read-State $targets) }
    return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ tweak = $Tweak; values = $after } }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
