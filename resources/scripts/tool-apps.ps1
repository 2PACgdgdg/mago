# Mago - Apps do Windows (Etapa 4): lista, remove e reinstala apps que vem com o Windows, SO na conta atual.
#
# Modos:
#   check   - SOMENTE LEITURA. Lista os pacotes principais desta conta que podem sair (nem framework, nem do sistema, nem
#             marcados como nao removiveis): nome, nome completo, familia e pasta. O Mago filtra pela lista fixa dele.
#   remove  - ALTERA: Remove-AppxPackage de cada pacote pedido em -Apps (nomes exatos, separados por "_"), so desta conta
#             (sem -AllUsers e sem desprovisionar: o pacote continua no Windows para as outras contas e para reinstalar).
#   restore - ALTERA: registra de novo cada pacote de -RestoreHex (JSON em hexadecimal UTF-8 com o nome completo e a pasta,
#             lidos ANTES de remover) com Add-AppxPackage -Register, se a pasta ainda estiver em WindowsApps.
# -DryRun  - nao altera nada; apenas informa os comandos que executaria.
#
# Referencias:
#   Remove-AppxPackage https://learn.microsoft.com/en-us/powershell/module/appx/remove-appxpackage
#   Add-AppxPackage    https://learn.microsoft.com/en-us/powershell/module/appx/add-appxpackage
# Nao acessa a rede, nao mexe no registro e nao usa Invoke-Expression.
# Chamado por src/main/tools, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'remove', 'restore')][string]$Mode,
    [ValidatePattern('^[A-Za-z0-9.]{3,80}(_[A-Za-z0-9.]{3,80}){0,60}$')][string]$Apps = '',
    [ValidatePattern('^([0-9a-f]{2}){2,20000}$')][string]$RestoreHex = '',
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

# Pacotes principais desta conta que podem sair.
function Get-Removable {
    $out = @()
    foreach ($p in @(Get-AppxPackage -PackageTypeFilter Main -ErrorAction SilentlyContinue)) {
        if ($p.IsFramework -or $p.NonRemovable -or "$($p.SignatureKind)" -eq 'System') { continue }
        $out += [ordered]@{ name = "$($p.Name)"; fullName = "$($p.PackageFullName)"; family = "$($p.PackageFamilyName)"; location = "$($p.InstallLocation)" }
    }
    return , $out
}

function Invoke-Main {
    $elevated = Test-Elevated
    if ($Mode -eq 'check') {
        # atribuir antes: @(Get-Removable) embrulharia a lista numa lista de um item
        $list = Get-Removable
        return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ packages = $list } }
    }

    if ($Mode -eq 'remove') {
        if (-not $Apps) { return [ordered]@{ ok = $false; kind = 'missing-apps'; isElevated = $elevated; message = 'Nenhum app foi escolhido.' } }
        $want = @($Apps -split '_')
        $removed = @()
        $failed = @()
        foreach ($p in (Get-Removable)) {
            if ($want -notcontains $p.name) { continue }
            $script:commands += ('Remove-AppxPackage -Package ' + $p.fullName)
            if ($DryRun) { $removed += $p; continue }
            try {
                Remove-AppxPackage -Package $p.fullName -ErrorAction Stop
                $removed += $p
            } catch {
                $failed += [ordered]@{ name = $p.name; message = (Get-SafeText $_.Exception.Message) }
            }
        }
        return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ removed = @($removed); failed = @($failed) } }
    }

    # restore
    if (-not $RestoreHex) { return [ordered]@{ ok = $false; kind = 'missing-restore'; isElevated = $elevated; message = 'Nada para reinstalar.' } }
    $bytes = for ($i = 0; $i -lt $RestoreHex.Length; $i += 2) { [Convert]::ToByte($RestoreHex.Substring($i, 2), 16) }
    # sem @(): no PowerShell 5.1 o ConvertFrom-Json entrega a lista inteira como UM objeto, e @() a embrulharia de novo
    $items = [System.Text.Encoding]::UTF8.GetString([byte[]]@($bytes)) | ConvertFrom-Json
    $root = [System.IO.Path]::GetFullPath((Join-Path $env:ProgramFiles 'WindowsApps')).TrimEnd('\') + '\'
    $restored = @()
    $failed = @()
    foreach ($it in $items) {
        $full = "$($it.fullName)"
        $loc = "$($it.location)"
        if ($full -notmatch '^[A-Za-z0-9._-]{3,200}$' -or -not $loc -or $loc.Contains('..')) {
            $failed += [ordered]@{ name = $full; message = 'invalid' }
            continue
        }
        $locFull = [System.IO.Path]::GetFullPath($loc).TrimEnd('\') + '\'
        $manifest = Join-Path $locFull 'AppxManifest.xml'
        if (-not $locFull.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $manifest)) {
            $failed += [ordered]@{ name = $full; message = 'not-staged' }
            continue
        }
        $script:commands += ('Add-AppxPackage -Register "' + $manifest + '" -DisableDevelopmentMode')
        if ($DryRun) { $restored += $full; continue }
        try {
            Add-AppxPackage -Register $manifest -DisableDevelopmentMode -ErrorAction Stop
            $restored += $full
        } catch {
            $failed += [ordered]@{ name = $full; message = (Get-SafeText $_.Exception.Message) }
        }
    }
    return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ restored = @($restored); failed = @($failed) } }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
