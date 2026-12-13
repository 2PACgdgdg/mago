# Mago - Desinstalar programas (o mesmo que o Geek Uninstaller faz): lista os programas instalados, chama o desinstalador
# OFICIAL de cada um e, depois, procura e remove as sobras (pastas e chaves de registro com o nome exato do programa).
#
# Modos:
#   check     - SOMENTE LEITURA. Lista os programas (registro "Uninstall" da maquina e do usuario, e os apps da Microsoft Store
#               que podem ser removidos), cada um com uma chave (16 primeiros caracteres do SHA-256 da origem).
#   uninstall - Abre o desinstalador oficial do programa da chave -Key (o Windows pede administrador se ele precisar). Apps da
#               Store sao removidos com Remove-AppxPackage (so deste usuario).
#   status    - SOMENTE LEITURA. O programa da chave -Key ainda esta instalado?
#   leftovers - SOMENTE LEITURA. Procura sobras do programa (nome em -NameHex, editora em -PublisherHex, pasta em -LocationHex;
#               os tres em hexadecimal UTF-8, para nenhum texto livre ir para a linha de comando) e, com -Key, inclui a propria
#               entrada da lista se ela ainda existe (programa "quebrado"). Cada sobra ganha uma chave.
#   clean     - ALTERA o Windows: remove as sobras das chaves em -Keys. Pastas vao para a LIXEIRA (podem ser recuperadas);
#               chaves de registro sao exportadas antes para %LOCALAPPDATA%\Mago\backups (reg export) e so entao apagadas.
#               Pastas acima de 4 GB nunca sao removidas (a Lixeira nao as guardaria).
# -DryRun     - nao altera nada; apenas informa o que faria.
#
# Regras das sobras: so pastas e chaves com o NOME EXATO do programa (ou Editora\Nome), dentro de pastas conhecidas
# (Arquivos de Programas, ProgramData, AppData, Menu Iniciar, SOFTWARE), nunca nomes genericos (Microsoft, Windows, Google...),
# nunca uma pasta que contenha a instalacao de OUTRO programa, nunca atalhos/junctions.
# Documentacao oficial: chaves Uninstall https://learn.microsoft.com/en-us/windows/win32/msi/uninstall-registry-key
#   msiexec https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/msiexec
#   Remove-AppxPackage https://learn.microsoft.com/en-us/powershell/module/appx/remove-appxpackage
# Nao acessa a rede e nao usa Invoke-Expression.
#
# Chamado por src/main/tools, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'uninstall', 'status', 'leftovers', 'clean')][string]$Mode,
    [ValidatePattern('^[0-9a-f]{16}$')][string]$Key = '',
    [ValidatePattern('^([0-9a-f]{2}){1,240}$')][string]$NameHex = '',
    [ValidatePattern('^([0-9a-f]{2}){1,240}$')][string]$PublisherHex = '',
    [ValidatePattern('^([0-9a-f]{2}){1,300}$')][string]$LocationHex = '',
    [ValidatePattern('^[0-9a-f]{16}(_[0-9a-f]{16}){0,39}$')][string]$Keys = '',
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()
$maxLeftoverBytes = [long]4GB
$uninstallRoots = @(
    @{ path = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'; scope = 'machine' },
    @{ path = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'; scope = 'machine' },
    @{ path = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'; scope = 'user' }
)
# Nomes que nunca viram "sobra", mesmo que um programa se chame assim.
$generic = @('microsoft', 'windows', 'windows nt', 'common files', 'classes', 'policies', 'clients', 'intel', 'amd', 'nvidia',
    'nvidia corporation', 'google', 'mozilla', 'adobe', 'apple', 'packages', 'programs', 'temp', 'microsoft corporation', 'valve',
    'steam', 'epic games', 'windowsapps', 'internet explorer', 'windows defender', 'windows kits', 'dotnet', 'reference assemblies',
    'microsoft.net', 'system', 'drivers', 'users', 'public', 'default', 'appdata', 'local', 'roaming', 'locallow', 'program files',
    'program files (x86)', 'programdata', 'start menu', 'startup', 'wow6432node', 'software', 'mago')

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

function Get-ShortHash([string]$Text) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text.ToUpperInvariant())
    $hash = [System.Security.Cryptography.SHA256]::Create().ComputeHash($bytes)
    return (($hash | Select-Object -First 8 | ForEach-Object { $_.ToString('x2') }) -join '')
}

function ConvertFrom-Hex([string]$Hex) {
    if (-not $Hex) { return '' }
    $bytes = New-Object byte[] ($Hex.Length / 2)
    for ($i = 0; $i -lt $bytes.Length; $i++) { $bytes[$i] = [Convert]::ToByte($Hex.Substring($i * 2, 2), 16) }
    return [System.Text.Encoding]::UTF8.GetString($bytes).Trim()
}

function Get-Value($Item, [string]$Name) {
    $v = $Item.GetValue($Name, $null)
    if ($null -eq $v) { return $null }
    return "$v"
}

# "C:\x\un.exe" /S  ->  @('C:\x\un.exe', '/S'); C:\x y\un.exe /S -> idem; RunDll32 a,b -> @('rundll32...', 'a,b')
function Split-Command([string]$Cmd) {
    $c = "$Cmd".Trim()
    if (-not $c) { return @('', '') }
    if ($c.StartsWith('"')) {
        $end = $c.IndexOf('"', 1)
        if ($end -gt 1) { return @($c.Substring(1, $end - 1), $c.Substring($end + 1).Trim()) }
    }
    $m = [regex]::Match($c, '^(.+?\.exe)(\s+.*)?$', 'IgnoreCase')
    if ($m.Success) { return @($m.Groups[1].Value.Trim(), $m.Groups[2].Value.Trim()) }
    $sp = $c.IndexOf(' ')
    if ($sp -gt 0) { return @($c.Substring(0, $sp), $c.Substring($sp + 1).Trim()) }
    return @($c, '')
}

function Resolve-Exe([string]$Exe) {
    if (-not $Exe) { return $null }
    try { if ([System.IO.Path]::IsPathRooted($Exe) -and (Test-Path -LiteralPath $Exe -PathType Leaf)) { return $Exe } } catch { }
    $cmd = Get-Command $Exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) { return $cmd.Source }
    return $null
}

function Get-MsiGuid($Item, [string]$Uninstall) {
    $m = [regex]::Match("$Uninstall", '\{[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\}')
    if ($m.Success -and "$Uninstall" -match '(?i)msiexec') { return $m.Value }
    if ((Get-Value $Item 'WindowsInstaller') -eq '1' -and $Item.PSChildName -match '^\{[0-9A-Fa-f-]{36}\}$') { return $Item.PSChildName }
    return $null
}

# Programas do registro "Uninstall". Cada um: chave, dados e a origem (para achar de novo).
function Get-Win32Programs {
    $out = @()
    foreach ($root in $uninstallRoots) {
        if (-not (Test-Path -LiteralPath $root.path)) { continue }
        foreach ($item in @(Get-ChildItem -LiteralPath $root.path -ErrorAction SilentlyContinue)) {
            $name = Get-Value $item 'DisplayName'
            if (-not $name) { continue }
            if ((Get-Value $item 'SystemComponent') -eq '1') { continue }
            if (Get-Value $item 'ParentKeyName') { continue }
            if ((Get-Value $item 'ReleaseType') -match '(?i)update|hotfix') { continue }
            $uninstall = Get-Value $item 'UninstallString'
            $guid = Get-MsiGuid $item $uninstall
            $exe = $null
            if (-not $guid) { $exe = Resolve-Exe ((Split-Command $uninstall)[0]) }
            $size = Get-Value $item 'EstimatedSize'
            $date = Get-Value $item 'InstallDate'
            $origin = $root.path + '\' + $item.PSChildName
            $out += [ordered]@{
                key       = (Get-ShortHash $origin)
                kind      = $(if ($guid) { 'msi' } else { 'exe' })
                name      = $name
                publisher = (Get-Value $item 'Publisher')
                version   = (Get-Value $item 'DisplayVersion')
                installed = $(if ($date -match '^\d{8}$') { $date.Substring(0, 4) + '-' + $date.Substring(4, 2) + '-' + $date.Substring(6, 2) } else { $null })
                sizeKB    = $(if ($size -match '^\d+$') { [long]$size } else { $null })
                location  = (Get-Value $item 'InstallLocation')
                scope     = $root.scope
                broken    = (-not $guid -and -not $exe)
                origin    = $origin
                guid      = $guid
                exe       = $exe
                args      = $(if ($guid) { '' } else { (Split-Command $uninstall)[1] })
            }
        }
    }
    return , $out
}

function Get-StorePrograms {
    $out = @()
    $names = @{}
    try { foreach ($a in @(Get-StartApps -ErrorAction Stop)) { $pfn = ("$($a.AppID)" -split '!')[0]; if ($pfn -and -not $names.ContainsKey($pfn)) { $names[$pfn] = "$($a.Name)" } } } catch { }
    foreach ($p in @(Get-AppxPackage -PackageTypeFilter Main -ErrorAction SilentlyContinue)) {
        if ($p.IsFramework -or $p.NonRemovable -or "$($p.SignatureKind)" -eq 'System') { continue }
        $name = $names["$($p.PackageFamilyName)"]
        if (-not $name) { continue } # sem atalho no menu Iniciar: componente, nao um app que a pessoa reconhece
        $origin = 'appx:' + $p.PackageFullName
        $out += [ordered]@{
            key = (Get-ShortHash $origin); kind = 'store'; name = $name; publisher = $null; version = "$($p.Version)"; installed = $null
            sizeKB = $null; location = $null; scope = 'user'; broken = $false; origin = $origin; package = "$($p.PackageFullName)"
        }
    }
    return , $out
}

function Find-Program([string]$K) {
    foreach ($p in (Get-Win32Programs)) { if ($p.key -eq $K) { return $p } }
    foreach ($p in (Get-StorePrograms)) { if ($p.key -eq $K) { return $p } }
    return $null
}

# Pasta-raiz conhecida onde uma sobra pode estar. Nunca a raiz em si.
function Get-KnownRoots {
    $r = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:ProgramData, $env:APPDATA, $env:LOCALAPPDATA,
        (Join-Path $env:USERPROFILE 'AppData\LocalLow'),
        (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'),
        (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'))
    return @($r | Where-Object { $_ } | ForEach-Object { [System.IO.Path]::GetFullPath($_).TrimEnd('\') } | Select-Object -Unique)
}

function Get-FolderBytes([string]$Path) {
    $total = [long]0
    $n = 0
    try {
        foreach ($f in [System.IO.Directory]::EnumerateFiles($Path, '*', [System.IO.SearchOption]::AllDirectories)) {
            try { $total += (New-Object System.IO.FileInfo($f)).Length } catch { }
            $n++
            if ($total -gt $maxLeftoverBytes -or $n -gt 300000) { return $total }
        }
    } catch { }
    return $total
}

function Get-Leftovers([string]$Name, [string]$Publisher, [string]$Location, [string]$EntryKey) {
    $items = @()
    $base = $Name -replace '\s*\((x64|x86|64-bit|32-bit|[^)]*)\)\s*$', ''
    $base = $base -replace '\s+v?\d+(\.\d+)+.*$', ''
    $names = @($Name, $base) | Where-Object { $_ -and $_.Length -ge 3 -and $generic -notcontains $_.ToLowerInvariant() -and $_ -notmatch '[\\/:*?"<>|]' } | Select-Object -Unique
    $pub = $Publisher
    if ($pub -and ($pub.Length -lt 3 -or $pub -match '[\\/:*?"<>|]')) { $pub = $null }

    $roots = Get-KnownRoots
    # pastas de instalacao de OUTROS programas: uma sobra nunca pode conter nenhuma delas
    $others = @()
    foreach ($p in (Get-Win32Programs)) {
        if ($EntryKey -and $p.key -eq $EntryKey) { continue }
        if ($p.location) { try { $others += [System.IO.Path]::GetFullPath($p.location).TrimEnd('\') } catch { } }
    }

    $paths = @()
    foreach ($root in $roots) {
        foreach ($n in $names) {
            $paths += (Join-Path $root $n)
            if ($pub -and $generic -notcontains $pub.ToLowerInvariant()) { $paths += (Join-Path (Join-Path $root $pub) $n) }
        }
    }
    if ($Location) { $paths += $Location }

    foreach ($candidate in ($paths | Select-Object -Unique)) {
        try { $full = [System.IO.Path]::GetFullPath($candidate).TrimEnd('\') } catch { continue }
        if (-not (Test-Path -LiteralPath $full -PathType Container)) { continue }
        $root = $roots | Where-Object { $full.StartsWith($_ + '\', [System.StringComparison]::OrdinalIgnoreCase) } | Select-Object -First 1
        if (-not $root) { continue }
        $leaf = Split-Path $full -Leaf
        if ($generic -contains $leaf.ToLowerInvariant()) { continue }
        $info = New-Object System.IO.DirectoryInfo($full)
        if (($info.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { continue }
        $hasOther = $false
        foreach ($o in $others) { if ($o -ieq $full -or $o.StartsWith($full + '\', [System.StringComparison]::OrdinalIgnoreCase)) { $hasOther = $true; break } }
        if ($hasOther) { continue }
        $bytes = Get-FolderBytes $full
        $items += [ordered]@{ key = (Get-ShortHash ('dir:' + $full)); kind = 'folder'; path = $full; bytes = $bytes; tooBig = ($bytes -gt $maxLeftoverBytes); machine = (-not $full.StartsWith($env:USERPROFILE + '\', [System.StringComparison]::OrdinalIgnoreCase)) }
    }

    $regs = @()
    foreach ($n in $names) {
        $regs += "HKCU:\Software\$n"
        $regs += "HKLM:\SOFTWARE\$n"
        $regs += "HKLM:\SOFTWARE\WOW6432Node\$n"
        if ($pub -and $generic -notcontains $pub.ToLowerInvariant()) {
            $regs += "HKCU:\Software\$pub\$n"
            $regs += "HKLM:\SOFTWARE\$pub\$n"
            $regs += "HKLM:\SOFTWARE\WOW6432Node\$pub\$n"
        }
    }
    foreach ($r in ($regs | Select-Object -Unique)) {
        if (Test-Path -LiteralPath $r) { $items += [ordered]@{ key = (Get-ShortHash ('reg:' + $r)); kind = 'registry'; path = $r; bytes = $null; tooBig = $false; machine = $r.StartsWith('HKLM:') } }
    }

    if ($EntryKey) {
        foreach ($p in (Get-Win32Programs)) {
            if ($p.key -eq $EntryKey) { $items += [ordered]@{ key = (Get-ShortHash ('entry:' + $p.origin)); kind = 'entry'; path = $p.origin; bytes = $null; tooBig = $false; machine = $p.origin.StartsWith('HKLM:') } }
        }
    }
    return , $items
}

function Backup-Key([string]$PsPath) {
    $dir = Join-Path $env:LOCALAPPDATA 'Mago\backups\registro'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $regPath = $PsPath -replace '^HKLM:', 'HKEY_LOCAL_MACHINE' -replace '^HKCU:', 'HKEY_CURRENT_USER'
    $file = Join-Path $dir ((Get-Date).ToString('yyyyMMdd-HHmmss') + '-' + (Get-ShortHash $PsPath) + '.reg')
    $reg = Join-Path $env:SystemRoot 'System32\reg.exe'
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $reg
    $psi.Arguments = 'export "' + $regPath + '" "' + $file + '" /y'
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $p = [System.Diagnostics.Process]::Start($psi)
    $p.WaitForExit()
    if ($p.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $file)) { throw 'backup do registro falhou' }
    return $file
}

function Invoke-Main {
    $elevated = Test-Elevated
    switch ($Mode) {
        'check' {
            $list = @()
            foreach ($p in (Get-Win32Programs)) { $list += [ordered]@{ key = $p.key; kind = $p.kind; name = $p.name; publisher = $p.publisher; version = $p.version; installed = $p.installed; sizeKB = $p.sizeKB; location = $p.location; scope = $p.scope; broken = $p.broken } }
            foreach ($p in (Get-StorePrograms)) { $list += [ordered]@{ key = $p.key; kind = $p.kind; name = $p.name; publisher = $p.publisher; version = $p.version; installed = $p.installed; sizeKB = $p.sizeKB; location = $p.location; scope = $p.scope; broken = $p.broken } }
            return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ programs = $list } }
        }
        'status' {
            if (-not $Key) { return [ordered]@{ ok = $false; kind = 'missing-key'; message = 'A chave do programa (-Key) e obrigatoria.' } }
            return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ installed = ($null -ne (Find-Program $Key)) } }
        }
        'uninstall' {
            if (-not $Key) { return [ordered]@{ ok = $false; kind = 'missing-key'; message = 'A chave do programa (-Key) e obrigatoria.' } }
            $p = Find-Program $Key
            if (-not $p) { return [ordered]@{ ok = $false; kind = 'not-found'; message = 'O programa nao esta mais instalado.' } }
            if ($p.kind -eq 'store') {
                $script:commands += ('Remove-AppxPackage -Package ' + $p.package)
                if (-not $DryRun) { Remove-AppxPackage -Package $p.package -ErrorAction Stop }
                return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ launched = $false; removed = (-not $DryRun) } }
            }
            if ($p.broken) { return [ordered]@{ ok = $false; kind = 'broken'; message = 'O desinstalador deste programa nao existe mais. Use "Forcar remocao" para limpar a entrada e as sobras.' } }
            if ($p.kind -eq 'msi') {
                $file = Join-Path $env:SystemRoot 'System32\msiexec.exe'
                $argText = '/x ' + $p.guid
            } else {
                $file = $p.exe
                $argText = $p.args
            }
            $script:commands += ($file + ' ' + $argText).Trim()
            if ($DryRun) { return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ launched = $false; removed = $false } } }
            try {
                if ($argText) { $proc = Start-Process -FilePath $file -ArgumentList $argText -PassThru -ErrorAction Stop }
                else { $proc = Start-Process -FilePath $file -PassThru -ErrorAction Stop }
            } catch {
                $msg = Get-SafeText $_.Exception.Message
                if ($msg -match '(?i)cancel') { return [ordered]@{ ok = $false; kind = 'declined'; message = 'Voce recusou a permissao do desinstalador.' } }
                return [ordered]@{ ok = $false; kind = 'launch-failed'; message = $msg }
            }
            return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ launched = $true; removed = $false; pid = $proc.Id } }
        }
        'leftovers' {
            $name = ConvertFrom-Hex $NameHex
            if (-not $name) { return [ordered]@{ ok = $false; kind = 'missing-name'; message = 'O nome do programa (-NameHex) e obrigatorio.' } }
            $items = Get-Leftovers $name (ConvertFrom-Hex $PublisherHex) (ConvertFrom-Hex $LocationHex) $Key
            return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ leftovers = $items } }
        }
        'clean' {
            $name = ConvertFrom-Hex $NameHex
            if (-not $name -or -not $Keys) { return [ordered]@{ ok = $false; kind = 'missing-keys'; message = 'O nome (-NameHex) e as sobras (-Keys) sao obrigatorios.' } }
            $wanted = @($Keys -split '_')
            $items = Get-Leftovers $name (ConvertFrom-Hex $PublisherHex) (ConvertFrom-Hex $LocationHex) $Key
            $chosen = @($items | Where-Object { $wanted -contains $_.key })
            if (-not $DryRun -and -not $elevated -and @($chosen | Where-Object { $_.machine }).Count -gt 0) {
                return [ordered]@{ ok = $false; kind = 'needs-admin'; isElevated = $false; message = 'Algumas sobras sao da maquina e exigem administrador.' }
            }
            if ($chosen.Count -gt 0 -and -not $DryRun) { Add-Type -AssemblyName Microsoft.VisualBasic }
            $results = @()
            foreach ($it in $chosen) {
                if ($it.tooBig) { $results += [ordered]@{ key = $it.key; removed = $false; note = 'grande demais para a Lixeira' }; continue }
                try {
                    if ($it.kind -eq 'folder') {
                        $script:commands += ('Mandar para a Lixeira: ' + $it.path)
                        if (-not $DryRun) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($it.path, [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs, [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin) }
                    } else {
                        $script:commands += ('Exportar e apagar a chave: ' + $it.path)
                        if (-not $DryRun) { [void](Backup-Key $it.path); Remove-Item -LiteralPath $it.path -Recurse -Force -ErrorAction Stop }
                    }
                    $results += [ordered]@{ key = $it.key; removed = (-not $DryRun); note = '' }
                } catch { $results += [ordered]@{ key = $it.key; removed = $false; note = (Get-SafeText $_.Exception.Message) } }
            }
            return [ordered]@{ ok = $true; isElevated = $elevated; state = [ordered]@{ results = $results } }
        }
    }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
