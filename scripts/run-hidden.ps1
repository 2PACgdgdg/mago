param([string]$Command, [string]$Log)
# Roda um comando numa area de trabalho do Windows separada e invisivel (nao cobre a tela de quem usa o PC nem rouba o foco).
# Uso (na pasta do projeto): powershell -File scripts\run-hidden.ps1 -Command "node scripts\e2e.mjs C:\saida" -Log C:\saida.log
# Serve para os testes de ponta a ponta (npm run e2e, e2e:packaged), que abrem janelas do Electron sempre no topo.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class HiddenDesk2 {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct STARTUPINFO {
    public int cb; public IntPtr lpReserved; public IntPtr lpDesktop; public IntPtr lpTitle;
    public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
    public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
  }
  [StructLayout(LayoutKind.Sequential)]
  struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
  [DllImport("user32.dll", EntryPoint = "CreateDesktopW", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr CreateDesktop(string name, IntPtr dev, IntPtr mode, int flags, uint access, IntPtr sa);
  [DllImport("user32.dll", SetLastError = true)] static extern bool CloseDesktop(IntPtr h);
  [DllImport("kernel32.dll", EntryPoint = "CreateProcessW", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CreateProcess(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  public static string Run(string app, string cmdLine, string cwd) {
    string name = "MagoTestes" + Guid.NewGuid().ToString("N").Substring(0, 8);
    IntPtr desk = CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
    if (desk == IntPtr.Zero) return "CreateDesktop falhou: " + Marshal.GetLastWin32Error();
    IntPtr deskName = Marshal.StringToHGlobalUni("WinSta0\\" + name);
    try {
      STARTUPINFO si = new STARTUPINFO();
      si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
      si.lpDesktop = deskName;
      PROCESS_INFORMATION pi;
      if (!CreateProcess(app, new StringBuilder(cmdLine, 32768), IntPtr.Zero, IntPtr.Zero, false, 0x08000000, IntPtr.Zero, cwd, ref si, out pi))
        return "CreateProcess falhou: " + Marshal.GetLastWin32Error();
      WaitForSingleObject(pi.hProcess, 0xFFFFFFFF);
      uint code;
      GetExitCodeProcess(pi.hProcess, out code);
      CloseHandle(pi.hThread);
      CloseHandle(pi.hProcess);
      return "saida: " + code;
    } finally {
      Marshal.FreeHGlobal(deskName);
      CloseDesktop(desk);
    }
  }
}
'@
$cwd = Split-Path -Parent $PSScriptRoot
[HiddenDesk2]::Run($env:ComSpec, "`"$env:ComSpec`" /c $Command > `"$Log`" 2>&1", $cwd)
