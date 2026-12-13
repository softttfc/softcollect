; electron-builder 自定义 NSIS include
; 关闭 9000 警告:用户要求安装包文件名为 setup.exe,
; NSIS 默认认为该文件名会触发 Windows 兼容性 shim 而把 warning 升级为 error。
!pragma warning disable 9000

; 安装器品牌信息（显示在安装向导每页底部）
BrandingText "本应用由无敌章鱼哥开发 ｜ 更多HiFi资源，加入Q群1023637098获取"

; 自定义弹窗 hook 后 electron-builder 不再自动注入进程信息模块，需自行引入
!include "getProcessInfo.nsh"
Var pid

; 欢迎页追加开发者信息（电子安装向导首页正文）
!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "欢迎使用 安妮播放器融合版 安装向导"
  !define MUI_WELCOMEPAGE_TEXT "本应用由无敌章鱼哥开发。$\r$\n$\r$\n更多HiFi资源，加入Q群 1023637098 获取。$\r$\n$\r$\n安装向导将引导你完成 安妮播放器融合版 的安装。$\r$\n$\r$\n点击「下一步」继续。"
  !insertmacro MUI_PAGE_WELCOME
!macroend

; 只处理当前安装目录内的进程，避免误关其他目录的同名程序。
; 除主程序与音频引擎外，SMTC 宿主、wrapper-lite/qemu 虚拟音频等伴生进程也必须退出，
; 否则旧版卸载器重命名文件时会因占用失败（Failed to uninstall old application files: 2）。
!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  ; IsPowerShellAvailable: 0 = 可用（走本项目的精细关闭逻辑），1 = 不可用（回退 electron-builder 默认逻辑）
  ${if} $IsPowerShellAvailable == 0
    !insertmacro _CHECK_APP_RUNNING
  ${else}
    System::Call 'Kernel32::SetEnvironmentVariable(t "ANNIE_SETUP_INSTALL_DIR", t "$INSTDIR")'

      nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -Command "$$root = [IO.Path]::GetFullPath($$env:ANNIE_SETUP_INSTALL_DIR).TrimEnd('\') + '\'; $$self = (Get-CimInstance Win32_Process -Filter "ProcessId=$$PID").ParentProcessId; $$apps = @(Get-CimInstance Win32_Process | Where-Object { $$_.ExecutablePath -and $$_.ProcessId -ne $$PID -and $$_.ProcessId -ne $$self -and $$_.ExecutablePath.StartsWith($$root, [StringComparison]::OrdinalIgnoreCase) }); if ($$apps.Count -eq 0) { exit 0 } else { exit 1 }"`
      Pop $R0
      ${if} $R0 == 0
        Goto annie_apps_closed
      ${endIf}

      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "检测到安妮播放器仍在运行。$\r$\n$\r$\n点击「确定」将关闭安妮播放器及其后台组件（音频引擎、SMTC、虚拟音频等），并继续安装。$\r$\n点击「取消」退出安装。" /SD IDOK IDOK annie_close_apps
      Quit

    annie_close_apps:
      DetailPrint "正在关闭安妮播放器及相关组件…"
      nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -Command "$$root = [IO.Path]::GetFullPath($$env:ANNIE_SETUP_INSTALL_DIR).TrimEnd('\') + '\'; $$self = (Get-CimInstance Win32_Process -Filter "ProcessId=$$PID").ParentProcessId; $$all = @(Get-CimInstance Win32_Process | Where-Object { $$_.ExecutablePath -and $$_.ProcessId -ne $$PID -and $$_.ProcessId -ne $$self -and $$_.ExecutablePath.StartsWith($$root, [StringComparison]::OrdinalIgnoreCase) }); foreach ($$app in $$all) { if ($$app.Name -ieq 'AnniePlayerSVLX.exe') { $$process = Get-Process -Id $$app.ProcessId -ErrorAction SilentlyContinue; if ($$process) { [void]$$process.CloseMainWindow() } } }; Start-Sleep -Milliseconds 1500; $$rest = @(Get-CimInstance Win32_Process | Where-Object { $$_.ExecutablePath -and $$_.ProcessId -ne $$PID -and $$_.ProcessId -ne $$self -and $$_.ExecutablePath.StartsWith($$root, [StringComparison]::OrdinalIgnoreCase) }); foreach ($$app in $$rest) { Stop-Process -Id $$app.ProcessId -Force -ErrorAction SilentlyContinue }"`
      StrCpy $R1 0

    annie_wait_closed:
      Sleep 500
      nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -Command "$$root = [IO.Path]::GetFullPath($$env:ANNIE_SETUP_INSTALL_DIR).TrimEnd('\') + '\'; $$self = (Get-CimInstance Win32_Process -Filter "ProcessId=$$PID").ParentProcessId; $$apps = @(Get-CimInstance Win32_Process | Where-Object { $$_.ExecutablePath -and $$_.ProcessId -ne $$PID -and $$_.ProcessId -ne $$self -and $$_.ExecutablePath.StartsWith($$root, [StringComparison]::OrdinalIgnoreCase) }); if ($$apps.Count -eq 0) { exit 0 } else { exit 1 }"`
      Pop $R0
      ${if} $R0 == 0
        Goto annie_apps_closed
      ${endIf}
      IntOp $R1 $R1 + 1
      ${if} $R1 < 10
        Goto annie_wait_closed
      ${endIf}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "安妮播放器仍未完全关闭。$\r$\n点击「重试」再次关闭并继续安装，或点击「取消」退出安装。" /SD IDCANCEL IDRETRY annie_close_apps
      Quit

    annie_apps_closed:
      ; 留出句柄释放时间，避免旧卸载器紧接着重命名文件时仍被占用
      Sleep 1200
      System::Call 'Kernel32::SetEnvironmentVariable(t "ANNIE_SETUP_INSTALL_DIR", t "")'
  ${endIf}
!macroend
