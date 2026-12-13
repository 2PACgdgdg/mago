# Mago - Limpeza de dispositivos (o mesmo que o Device Cleanup faz): lista e remove do Gerenciador de Dispositivos os
# dispositivos que NAO estao conectados ("fantasmas": pen drives, controles, fones e monitores ligados uma vez e nunca mais).
# Se o aparelho for conectado de novo, o Windows o reconhece e instala outra vez.
#
# Modos:
#   check  - SOMENTE LEITURA. Lista os dispositivos nao presentes, menos os do enumerador ROOT (como a configuracao padrao do
#            Device Cleanup): nome, classe, enumerador, ultima vez conectado e uma chave (os 16 primeiros caracteres do SHA-256
#            do id da instancia). Nenhum id vem da linha de comando: a remocao pede CHAVES, e o script as procura de novo.
#   remove - ALTERA o Windows (exige administrador): remove os dispositivos das chaves em -Keys (separadas por "_") ou, com -All,
#            todos os que o check lista. Usa "pnputil /remove-device" (Windows 10 versao 2004, compilacao 19041, ou mais novo).
# -DryRun  - nao remove nada; apenas informa os comandos.
#
# Documentacao oficial:
#   https://learn.microsoft.com/en-us/windows-hardware/drivers/devtest/pnputil-command-syntax
#   https://learn.microsoft.com/en-us/powershell/module/pnpdevice/get-pnpdevice
# Nao acessa a rede, nao grava arquivos e nao usa Invoke-Expression.
#
# Chamado por src/main/tools, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'remove')][string]$Mode,
    [ValidatePattern('^[0-9a-f]{16}(_[0-9a-f]{16}){0,59}$')][string]$Keys = '',
    [switch]$All,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()
$pnputil = Join-Path $env:SystemRoot 'System32\pnputil.exe'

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

function Get-DeviceKey([string]$InstanceId) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($InstanceId.ToUpperInvariant())
    $hash = [System.Security.Cryptography.SHA256]::Create().ComputeHash($bytes)
    return (($hash | Select-Object -First 8 | ForEach-Object { $_.ToString('x2') }) -join '')
}

# Dispositivos nao presentes, menos os do enumerador ROOT.
function Get-Ghosts {
    $out = @()
    foreach ($d in @(Get-PnpDevice -ErrorAction SilentlyContinue)) {
        if ($d.Present) { continue }
        $id = "$($d.InstanceId)"
        if (-not $id -or $id -match '^ROOT\\') { continue }
        $out += $d
    }
    return , $out
}

function Invoke-Main {
    $elevated = Test-Elevated
    $ghosts = Get-Ghosts

    if ($Mode -eq 'check') {
        $last = @{}
        if ($ghosts.Count -gt 0) {
            try {
                foreach ($p in @(Get-PnpDeviceProperty -InstanceId @($ghosts | ForEach-Object { $_.InstanceId }) -KeyName 'DEVPKEY_Device_LastArrivalDate' -ErrorAction SilentlyContinue)) {
                    if ($p.Data -is [datetime]) { $last["$($p.InstanceId)"] = $p.Data.ToUniversalTime().ToString('o') }
                }
            } catch { }
        }
        $items = @()
        foreach ($d in $ghosts) {
            $id = "$($d.InstanceId)"
            $name = "$($d.FriendlyName)"
            if (-not $name) { $name = "$($d.Name)" }
            $items += [ordered]@{
                key        = (Get-DeviceKey $id)
                name       = $name
                class      = "$($d.Class)"
                enumerator = ($id -split '\\')[0]
                instanceId = $id
                lastSeen   = $last[$id]
            }
        }
        $build = [Environment]::OSVersion.Version.Build
        return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ devices = $items; canRemove = ($build -ge 19041); build = $build } }
    }

    if ([Environment]::OSVersion.Version.Build -lt 19041) {
        return [ordered]@{ ok = $false; kind = 'unsupported-windows'; isElevated = $elevated; message = 'Remover dispositivos exige o Windows 10 versao 2004 ou mais novo.' }
    }
    if (-not $All -and -not $Keys) {
        return [ordered]@{ ok = $false; kind = 'missing-keys'; isElevated = $elevated; message = 'Escolha os dispositivos (-Keys) ou todos (-All).' }
    }
    if (-not $DryRun -and -not $elevated) {
        return [ordered]@{ ok = $false; kind = 'needs-admin'; isElevated = $false; message = 'Remover dispositivos exige privilegios de administrador.' }
    }
    $wanted = @($Keys -split '_' | Where-Object { $_ })
    $results = @()
    foreach ($d in $ghosts) {
        $id = "$($d.InstanceId)"
        $key = Get-DeviceKey $id
        if (-not $All -and $wanted -notcontains $key) { continue }
        $script:commands += ('pnputil /remove-device "' + $id + '"')
        if ($DryRun) { $results += [ordered]@{ key = $key; removed = $false; code = 0 }; continue }
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $pnputil
        $psi.Arguments = '/remove-device "' + $id + '"'
        $psi.UseShellExecute = $false
        $psi.CreateNoWindow = $true
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true
        $p = [System.Diagnostics.Process]::Start($psi)
        [void]$p.StandardOutput.ReadToEnd()
        [void]$p.StandardError.ReadToEnd()
        $p.WaitForExit()
        $results += [ordered]@{ key = $key; removed = ($p.ExitCode -eq 0); code = $p.ExitCode }
    }
    $left = @(Get-Ghosts | ForEach-Object { Get-DeviceKey "$($_.InstanceId)" })
    return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ results = $results; remainingKeys = $left } }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
