; Nerdvark Hub: clean in-place updates for the electron-builder NSIS installer.
;
; electron-builder already uninstalls the old version and installs the new one
; in the same folder. But the old version can still be running in the tray, and
; its bundled node.exe and cloudflared.exe children keep files locked. Then the
; old uninstaller cannot remove the old files and the update is left
; half-replaced (old files stay behind and the new ones may not be written).
;
; These hooks stop every Nerdvark Hub process under $INSTDIR first. They ask
; 0.1.2 and newer to quit cleanly with --quit-existing and wait for it, then
; force-stop what is left. Older versions (0.1.0, 0.1.1) cannot quit on request,
; so they are force-stopped straight away. Only then does electron-builder
; remove the old files and extract the new version.
;
; %APPDATA%\Nerdvark Hub (settings, encrypted tokens, database, backups, logs)
; is never touched here: deleteAppDataOnUninstall is false in electron-builder.yml.

!include LogicLib.nsh

Var /GLOBAL NvStopFailed

; The include runs before electron-builder defines ${APP_EXECUTABLE_FILENAME}.
!define NV_APP_EXE_FILENAME "Nerdvark Hub.exe"

; Writes the PowerShell helper that finds and stops the app processes.
; The helper lives in $PLUGINSDIR, which NSIS deletes when setup exits.
!macro nvWriteStopScript
  FileOpen $0 "$PLUGINSDIR\nv-stop-app.ps1" w
  FileWrite $0 "param([Parameter(Mandatory=$$true)][string]$$InstallDir)$\r$\n"
  FileWrite $0 "$$ErrorActionPreference = 'SilentlyContinue'$\r$\n"
  FileWrite $0 "$$dir = $$InstallDir.TrimEnd('\')$\r$\n"
  FileWrite $0 "function Get-NvProcess {$\r$\n"
  FileWrite $0 "  Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.ExecutablePath -and ($$_.ExecutablePath.StartsWith($$dir + '\', [System.StringComparison]::OrdinalIgnoreCase)) }$\r$\n"
  FileWrite $0 "}$\r$\n"
  FileWrite $0 "$$running = @(Get-NvProcess)$\r$\n"
  FileWrite $0 "if ($$running.Count -eq 0) {$\r$\n"
  FileWrite $0 "  Write-Host 'Nerdvark Hub is not running. Nothing to stop.'$\r$\n"
  FileWrite $0 "  exit 0$\r$\n"
  FileWrite $0 "}$\r$\n"
  FileWrite $0 "Write-Host ('Stopping Nerdvark Hub (' + $$running.Count + ' process(es))...')$\r$\n"
  FileWrite $0 "$$exe = Join-Path $$dir 'Nerdvark Hub.exe'$\r$\n"
  FileWrite $0 "$$askToQuit = $$false$\r$\n"
  FileWrite $0 "if (Test-Path -LiteralPath $$exe) {$\r$\n"
  FileWrite $0 "  try {$\r$\n"
  FileWrite $0 "    $$installedVersion = [version]((Get-Item -LiteralPath $$exe).VersionInfo.FileVersion)$\r$\n"
  FileWrite $0 "    if ($$installedVersion -ge [version]'0.1.2') { $$askToQuit = $$true }$\r$\n"
  FileWrite $0 "  } catch {$\r$\n"
  FileWrite $0 "    $$askToQuit = $$true$\r$\n"
  FileWrite $0 "  }$\r$\n"
  FileWrite $0 "}$\r$\n"
  FileWrite $0 "if ($$askToQuit) {$\r$\n"
  FileWrite $0 "  Write-Host 'Asking Nerdvark Hub to quit...'$\r$\n"
  FileWrite $0 "  Start-Process -FilePath $$exe -ArgumentList '--quit-existing' -ErrorAction SilentlyContinue$\r$\n"
  FileWrite $0 "  $$deadline = (Get-Date).AddSeconds(8)$\r$\n"
  FileWrite $0 "  while ((Get-Date) -lt $$deadline) {$\r$\n"
  FileWrite $0 "    Start-Sleep -Milliseconds 300$\r$\n"
  FileWrite $0 "    if (@(Get-NvProcess).Count -eq 0) {$\r$\n"
  FileWrite $0 "      Write-Host 'Nerdvark Hub closed cleanly.'$\r$\n"
  FileWrite $0 "      exit 0$\r$\n"
  FileWrite $0 "    }$\r$\n"
  FileWrite $0 "  }$\r$\n"
  FileWrite $0 "}$\r$\n"
  FileWrite $0 "Write-Host 'Force-stopping Nerdvark Hub...'$\r$\n"
  FileWrite $0 "foreach ($$p in @(Get-NvProcess | Where-Object { $$_.Name -ieq 'Nerdvark Hub.exe' })) {$\r$\n"
  FileWrite $0 "  Stop-Process -Id $$p.ProcessId -Force -ErrorAction SilentlyContinue$\r$\n"
  FileWrite $0 "}$\r$\n"
  FileWrite $0 "Start-Sleep -Milliseconds 300$\r$\n"
  FileWrite $0 "foreach ($$p in @(Get-NvProcess)) {$\r$\n"
  FileWrite $0 "  Stop-Process -Id $$p.ProcessId -Force -ErrorAction SilentlyContinue$\r$\n"
  FileWrite $0 "}$\r$\n"
  FileWrite $0 "$$deadline = (Get-Date).AddSeconds(8)$\r$\n"
  FileWrite $0 "while ((Get-Date) -lt $$deadline) {$\r$\n"
  FileWrite $0 "  if (@(Get-NvProcess).Count -eq 0) {$\r$\n"
  FileWrite $0 "    Write-Host 'Nerdvark Hub stopped.'$\r$\n"
  FileWrite $0 "    exit 0$\r$\n"
  FileWrite $0 "  }$\r$\n"
  FileWrite $0 "  Start-Sleep -Milliseconds 250$\r$\n"
  FileWrite $0 "}$\r$\n"
  FileWrite $0 "$$left = @(Get-NvProcess | ForEach-Object { $$_.Name }) -join ', '$\r$\n"
  FileWrite $0 "Write-Host ('Could not stop: ' + $$left)$\r$\n"
  FileWrite $0 "exit 1$\r$\n"
  FileClose $0
!macroend

!macro nvStopBody
  Push $0
  Push $R0
  StrCpy $NvStopFailed "0"
  ${IfNot} ${FileExists} "$INSTDIR\${NV_APP_EXE_FILENAME}"
    Goto nv_stop_done
  ${EndIf}
  InitPluginsDir
  !insertmacro nvWriteStopScript
  StrCpy $0 "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe"
  ${If} ${FileExists} "$0"
    DetailPrint "Stopping a running ${PRODUCT_NAME} before the files are replaced..."
    nsExec::ExecToLog '"$0" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\nv-stop-app.ps1" -InstallDir "$INSTDIR"'
    Pop $R0
    ${If} $R0 != "0"
      DetailPrint "Could not stop every ${PRODUCT_NAME} process (exit code $R0)."
      StrCpy $NvStopFailed "1"
    ${EndIf}
  ${Else}
    ; Fallback for a Windows install without Windows PowerShell: stop the app tree only.
    DetailPrint "Windows PowerShell was not found. Closing ${PRODUCT_NAME} with taskkill..."
    nsExec::ExecToLog 'taskkill /F /T /IM "${NV_APP_EXE_FILENAME}"'
    Pop $R0
  ${EndIf}
  nv_stop_done:
  Pop $R0
  Pop $0
!macroend

!ifdef BUILD_UNINSTALLER
Function un.nvStopRunningApp
  !insertmacro nvStopBody
FunctionEnd
!else
Function nvStopRunningApp
  !insertmacro nvStopBody
FunctionEnd
!endif

!macro nvStopAppOrAbort
  !ifdef BUILD_UNINSTALLER
    Call un.nvStopRunningApp
  !else
    Call nvStopRunningApp
  !endif
  ${If} $NvStopFailed == "1"
    MessageBox MB_OK|MB_ICONSTOP "${PRODUCT_NAME} is still running and could not be stopped. Click Quit in the ${PRODUCT_NAME} tray menu, then run this setup again." /SD IDOK
    Abort
  ${EndIf}
!macroend

; Installer .onInit: stop the old app before the welcome page and before the old
; uninstaller runs.
!macro customInit
  !insertmacro nvStopAppOrAbort
!macroend

; Uninstaller .onInit: stop the app before it asks anything or removes files.
!macro customUnInit
  !insertmacro nvStopAppOrAbort
!macroend

; Right before the old version is uninstalled (installer) or the files are
; removed (uninstaller), make sure nothing from $INSTDIR is still running.
!macro customCheckAppRunning
  !insertmacro nvStopAppOrAbort
!macroend
