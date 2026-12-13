; Personalizacoes do instalador. O electron-builder inclui este arquivo sozinho (nsis.include padrao: build/installer.nsh).
;
; Constatado no teste real de 2026-10-12: o instalador padrao guarda uma copia de si mesmo (98 MB) em
; %LOCALAPPDATA%\mago-updater\installer.exe para uso do "electron-updater". O Mago NAO tem atualizador (publish: null), entao
; essa copia so ocupa disco, e o desinstalador padrao nao a remove. Aqui ela e apagada ao instalar (a macro customInstall roda
; DEPOIS da copia) e a pasta inteira e removida ao desinstalar. Os dados do usuario (%APPDATA%\Mago) NAO sao tocados.

!macro customInstall
  ; o Electron usa sempre a pasta do usuario atual, mesmo numa instalacao "para todos"
  ${if} $installMode == "all"
    SetShellVarContext current
  ${endif}
  Delete "$LOCALAPPDATA\mago-updater\installer.exe"
  RMDir "$LOCALAPPDATA\mago-updater"
  ${if} $installMode == "all"
    SetShellVarContext all
  ${endif}
!macroend

!macro customUnInstall
  ${if} $installMode == "all"
    SetShellVarContext current
  ${endif}
  RMDir /r "$LOCALAPPDATA\mago-updater"
  ${if} $installMode == "all"
    SetShellVarContext all
  ${endif}
!macroend
