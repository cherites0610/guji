# 安裝打包好的程式，確認能開啟、只開一個視窗，移除後保留資料
$ErrorActionPreference = 'Stop'

function Assert($condition, $message) {
  if (-not $condition) { throw "失敗：$message" }
  "通過：$message"
}

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace Win -Name Api -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, int[] rect);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(
  IntPtr window, uint message, IntPtr wParam, string lParam, uint flags, uint timeout, out IntPtr result);
'@

# 與使用者在 Windows 設定切換「應用程式模式」相同
function Set-AppTheme($light) {
  $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
  Set-ItemProperty $key AppsUseLightTheme $light -Type DWord
  $result = [IntPtr]::Zero
  [Win.Api]::SendMessageTimeout([IntPtr]0xffff, 0x1a, [IntPtr]::Zero, 'ImmersiveColorSet', 2, 5000, [ref]$result) | Out-Null
  Start-Sleep 3
}

function Save-Screen($name) {
  $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $image = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
  [System.Drawing.Graphics]::FromImage($image).CopyFromScreen(0, 0, 0, 0, $image.Size)
  $image.Save((Join-Path $PWD "smoke-test-$name.png"))
  $image
}

# 視窗左側留白的顏色，也就是視窗底色
function Get-Background($window, $name) {
  $rect = [int[]]::new(4)
  [Win.Api]::GetWindowRect($window, $rect) | Out-Null
  (Save-Screen $name).GetPixel($rect[0] + 14, $rect[1] + 300).Name
}

$setup = Get-Item src-tauri/target/release/bundle/nsis/*.exe
Start-Process $setup.FullName -ArgumentList '/S' -Wait
$folder = Join-Path $env:LOCALAPPDATA '股記'
$exe = Join-Path $folder 'guji.exe'
Assert (Test-Path $exe) '安裝完成'

$first = Start-Process $exe -PassThru
Start-Sleep 15
$first.Refresh()
Assert (-not $first.HasExited) '程式執行中'
Assert ($first.MainWindowTitle -eq '股記') '視窗標題為正式版'

$window = $first.MainWindowHandle
[Win.Api]::ShowWindow($window, 6) | Out-Null
Start-Sleep 1
$second = Start-Process $exe -PassThru
Start-Sleep 5
Assert ($second.HasExited -and -not $first.HasExited) '再次開啟不會啟動第二個'
Assert (-not [Win.Api]::IsIconic($window)) '切換回已開啟的視窗'

Assert ((Get-Background $window 'light') -eq 'fff0f0ee') '淺色模式'
Set-AppTheme 0
Assert ((Get-Background $window 'dark') -eq 'ff131312') '切換為深色模式'
Set-AppTheme 1
Assert ((Get-Background $window 'light-again') -eq 'fff0f0ee') '切換回淺色模式'

Stop-Process $first
$first.WaitForExit()
Set-AppTheme 0
$first = Start-Process $exe -PassThru
Start-Sleep 10
$first.Refresh()
$window = $first.MainWindowHandle
Assert ((Get-Background $window 'start-dark') -eq 'ff131312') '以深色模式開啟'
Set-AppTheme 1
Assert ((Get-Background $window 'start-dark-then-light') -eq 'fff0f0ee') '開啟後切換為淺色模式'

Stop-Process $first
$first.WaitForExit()
$data = Join-Path $env:APPDATA 'io.github.cherites0610.guji'
New-Item $data -ItemType Directory -Force | Out-Null
Set-Content (Join-Path $data 'keep.txt') '假資料'

# 移除程式會把自己複製到暫存資料夾再執行，因此等檔案消失，不是等程式結束
Start-Process (Join-Path $folder 'uninstall.exe') -ArgumentList '/S' -Wait
for ($i = 0; (Test-Path $exe) -and $i -lt 30; $i++) { Start-Sleep 1 }
Assert (-not (Test-Path $exe)) '移除完成'
Assert (Test-Path (Join-Path $data 'keep.txt')) '移除後保留資料'
