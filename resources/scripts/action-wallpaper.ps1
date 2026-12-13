# Mago - acao "personalize.mago-wallpaper": aplica o papel de parede do Mago (preenchendo a tela) em todos os monitores
# do usuario atual e sabe devolver o papel de parede anterior de cada monitor.
#
# Modos:
#   check  - SOMENTE LEITURA. Informa o papel de parede de cada monitor ativo, a posicao (preencher, ajustar...) e se ja e o
#            do Mago.
#   apply  - ALTERA o papel de parede do usuario atual: IDesktopWallpaper.SetPosition(DWPOS_FILL) e SetWallpaper em todos os
#            monitores, com a imagem do Mago. A imagem e a copia que o app guarda na pasta de dados dele (variavel de
#            ambiente MAGO_WALLPAPER, conferida aqui: caminho absoluto, arquivo "mago-wallpaper.jpg" e conteudo JPEG).
#   revert - ALTERA: devolve a posicao e o papel de parede anterior de cada monitor (-RestoreHex: JSON em hexadecimal UTF-8,
#            gerado pelo proprio Mago na leitura de antes). Quando TODOS os monitores tinham o mesmo arquivo (e ele ainda existe),
#            chama tambem SystemParametersInfo(SPI_SETDESKWALLPAPER, 0, <arquivo>, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE): o
#            Windows grava o caminho no perfil do usuario (HKCU\Control Panel\Desktop, valor WallPaper), como o app Configuracoes
#            faz. So o IDesktopWallpaper deixaria ali a copia Themes\TranscodedWallpaper, e o desfazer nao seria exato.
# -DryRun  - nao altera nada; apenas informa as chamadas que faria.
#
# Interfaces documentadas pela Microsoft:
# https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nn-shobjidl_core-idesktopwallpaper
# https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-systemparametersinfoa (SPI_SETDESKWALLPAPER)
# Nao acessa a rede, nao grava arquivos nem chaves do registro por conta propria (quem grava o perfil e o proprio Windows, nas
# duas chamadas acima) e nao usa Invoke-Expression.
#
# Chamado por src/main/actions, que confere o hash SHA-256 deste arquivo antes de executa-lo.
# Mantenha este arquivo somente em ASCII.
param(
    [Parameter(Mandatory = $true)][ValidateSet('check', 'apply', 'revert')][string]$Mode,
    [ValidatePattern('^([0-9a-f]{2}){2,8000}$')][string]$RestoreHex = '',
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$script:commands = @()

# Chamadas fixas a IDesktopWallpaper (so os metodos ate GetPosition, na ordem da interface documentada) e a SystemParametersInfo
# (so SPI_SETDESKWALLPAPER, usado no revert).
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
namespace MagoWallpaper {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [ComImport, Guid("B92B56A9-8B55-4E14-9A89-0199BBB6F93B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IDesktopWallpaper {
    void SetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string monitorID, [MarshalAs(UnmanagedType.LPWStr)] string wallpaper);
    [PreserveSig] int GetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string monitorID, out IntPtr wallpaper);
    [PreserveSig] int GetMonitorDevicePathAt(uint monitorIndex, out IntPtr monitorID);
    uint GetMonitorDevicePathCount();
    Rect GetMonitorRECT([MarshalAs(UnmanagedType.LPWStr)] string monitorID);
    void SetBackgroundColor(uint color);
    uint GetBackgroundColor();
    void SetPosition(int position);
    int GetPosition();
  }
  [ComImport, Guid("C2CF3110-460E-4fc1-B9D0-8A1C0C9CC4BD")] public class DesktopWallpaperClass { }
  // Uma unica chamada nativa, com a acao e as opcoes fixas: SPI_SETDESKWALLPAPER com SPIF_UPDATEINIFILE | SPIF_SENDCHANGE.
  public static class Profile {
    const uint SPI_SETDESKWALLPAPER = 0x14;
    const uint SPIF_UPDATEINIFILE = 0x01;
    const uint SPIF_SENDCHANGE = 0x02;
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool SystemParametersInfo(uint uiAction, uint uiParam, string pvParam, uint fWinIni);
    // 0 quando deu certo; senao, o codigo de erro do Windows.
    public static int SetDeskWallpaper(string path) {
      return SystemParametersInfo(SPI_SETDESKWALLPAPER, 0, path, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE) ? 0 : Marshal.GetLastWin32Error();
    }
  }
  public static class Wall {
    static IDesktopWallpaper W() { return (IDesktopWallpaper)new DesktopWallpaperClass(); }
    static string Take(IntPtr p) { if (p == IntPtr.Zero) return ""; string s = Marshal.PtrToStringUni(p); Marshal.FreeCoTaskMem(p); return s ?? ""; }
    // Ids dos monitores ativos. Em alguns Windows o id vem vazio: quem chama trata isso usando o papel de parede comum.
    public static string[] Monitors() {
      var w = W(); var list = new List<string>();
      uint n = w.GetMonitorDevicePathCount();
      for (uint i = 0; i < n; i++) {
        IntPtr p; if (w.GetMonitorDevicePathAt(i, out p) != 0) continue;
        string id = Take(p);
        if (id.Length == 0) { list.Add(""); continue; }
        try { w.GetMonitorRECT(id); list.Add(id); } catch { }
      }
      return list.ToArray();
    }
    // Papel de parede de um monitor; com id vazio (null), o comum a todos ("" se eles forem diferentes).
    public static string Get(string monitor) { IntPtr p; int hr = W().GetWallpaper(string.IsNullOrEmpty(monitor) ? null : monitor, out p); string s = Take(p); return hr == 0 ? s : ""; }
    public static void Set(string monitor, string path) { W().SetWallpaper(string.IsNullOrEmpty(monitor) ? null : monitor, path); }
    public static int Position() { return W().GetPosition(); }
    public static void SetPos(int p) { W().SetPosition(p); }
  }
}
'@

$DWPOS_FILL = 4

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

# A imagem do Mago: so vale um caminho absoluto, com esse nome de arquivo, que exista e seja um JPEG.
function Get-MagoImage {
    $p = "$env:MAGO_WALLPAPER"
    if (-not $p) { return $null }
    try { if (-not [System.IO.Path]::IsPathRooted($p)) { return $null } } catch { return $null }
    if ((Split-Path $p -Leaf) -ne 'mago-wallpaper.jpg') { return $null }
    if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { return $null }
    try {
        $fs = [System.IO.File]::OpenRead($p)
        $head = New-Object byte[] 3
        [void]$fs.Read($head, 0, 3)
        $fs.Close()
        if ($head[0] -ne 0xFF -or $head[1] -ne 0xD8 -or $head[2] -ne 0xFF) { return $null }
    } catch { return $null }
    return $p
}

function Get-State {
    $image = Get-MagoImage
    $ids = @([MagoWallpaper.Wall]::Monitors())
    # Por monitor so quando o Windows informa ids distintos e preenchidos; senao, um unico "todos os monitores" (id vazio).
    $distinct = @($ids | Where-Object { $_ } | Select-Object -Unique)
    $mons = @()
    if ($distinct.Count -gt 0 -and $distinct.Count -eq $ids.Count) {
        foreach ($m in $distinct) { $mons += [ordered]@{ monitor = $m; wallpaper = [MagoWallpaper.Wall]::Get($m) } }
    } else {
        $mons += [ordered]@{ monitor = ''; wallpaper = [MagoWallpaper.Wall]::Get('') }
    }
    $isMago = $false
    if ($image -and $mons.Count -gt 0) {
        $isMago = $true
        foreach ($m in $mons) { if ($m.wallpaper -ne $image) { $isMago = $false } }
    }
    $pos = $null
    try { $pos = [MagoWallpaper.Wall]::Position() } catch { }
    return [ordered]@{ monitors = $mons; monitorCount = $ids.Count; position = $pos; imageReady = ($null -ne $image); isMago = $isMago }
}

function ConvertFrom-Hex([string]$Hex) {
    $bytes = New-Object byte[] ($Hex.Length / 2)
    for ($i = 0; $i -lt $bytes.Length; $i++) { $bytes[$i] = [Convert]::ToByte($Hex.Substring($i * 2, 2), 16) }
    return [System.Text.Encoding]::UTF8.GetString($bytes)
}

# O papel de parede que TODOS os monitores do estado anterior tinham, se for um arquivo que ainda existe; senao, $null
# (cor solida, um papel de parede por monitor, arquivo apagado ou a copia que o proprio Windows faz).
function Get-CommonWallpaper($Monitors) {
    $paths = @($Monitors | ForEach-Object { "$($_.wallpaper)" })
    if ($paths.Count -eq 0) { return $null }
    $first = $paths[0]
    if (-not $first) { return $null }
    foreach ($p in $paths) { if ($p -ne $first) { return $null } }
    try {
        if (-not [System.IO.Path]::IsPathRooted($first)) { return $null }
        if (-not (Test-Path -LiteralPath $first -PathType Leaf)) { return $null }
        # Se o perfil ja apontava para a copia do Windows (Themes\TranscodedWallpaper), ela nao serve de origem para ela mesma.
        if ([System.IO.Path]::GetFileName($first) -eq 'TranscodedWallpaper') { return $null }
    } catch { return $null }
    return $first
}

# Sem "exit": o resultado precisa ser gravado no fim.
function Invoke-Main {
    if ($Mode -eq 'check') {
        return [ordered]@{ ok = $true; isElevated = $false; state = (Get-State) }
    }

    if ($Mode -eq 'apply') {
        $image = Get-MagoImage
        if (-not $image) { return [ordered]@{ ok = $false; kind = 'missing-image'; message = 'A imagem do Mago nao foi encontrada.' } }
        $script:commands += 'IDesktopWallpaper.SetPosition(DWPOS_FILL)'
        $script:commands += 'IDesktopWallpaper.SetWallpaper(todos os monitores, mago-wallpaper.jpg)'
        if (-not $DryRun) {
            [MagoWallpaper.Wall]::SetPos($DWPOS_FILL)
            [MagoWallpaper.Wall]::Set($null, $image)
        }
    } else {
        if (-not $RestoreHex) { return [ordered]@{ ok = $false; kind = 'missing-restore'; message = 'O estado anterior (-RestoreHex) e obrigatorio.' } }
        $prev = ConvertFrom-Hex $RestoreHex | ConvertFrom-Json
        $current = @([MagoWallpaper.Wall]::Monitors())
        foreach ($m in @($prev.monitors)) {
            $id = "$($m.monitor)"
            if ($id -and $current -notcontains $id) { continue } # monitor desconectado: nada a fazer nele
            $target = $(if ($id) { 'monitor' } else { 'todos os monitores' })
            $script:commands += ('IDesktopWallpaper.SetWallpaper(' + $target + ', papel de parede anterior)')
            if (-not $DryRun) { [MagoWallpaper.Wall]::Set($id, "$($m.wallpaper)") }
        }
        if ($null -ne $prev.position) {
            $script:commands += ('IDesktopWallpaper.SetPosition(' + [int]$prev.position + ')')
            if (-not $DryRun) { [MagoWallpaper.Wall]::SetPos([int]$prev.position) }
        }
        # O IDesktopWallpaper devolve a imagem, mas deixa o valor WallPaper do perfil apontando para Themes\TranscodedWallpaper. Com o
        # mesmo arquivo em todos os monitores, SystemParametersInfo grava o caminho original no perfil, como o app Configuracoes faz.
        # Com um papel de parede por monitor, fica so o IDesktopWallpaper (essa chamada poria a mesma imagem em todos).
        $common = Get-CommonWallpaper @($prev.monitors)
        if ($common) {
            $script:commands += 'SystemParametersInfo(SPI_SETDESKWALLPAPER, 0, papel de parede anterior, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)'
            if (-not $DryRun) {
                $err = [MagoWallpaper.Profile]::SetDeskWallpaper($common)
                if ($err -ne 0) { throw ('SystemParametersInfo(SPI_SETDESKWALLPAPER) falhou (erro ' + $err + ').') }
            }
        }
    }
    return [ordered]@{ ok = $true; isElevated = $false; state = (Get-State) }
}

try {
    Write-Result (Invoke-Main)
} catch {
    Write-Result ([ordered]@{ ok = $false; kind = 'error'; message = (Get-SafeText $_.Exception.Message) })
}
