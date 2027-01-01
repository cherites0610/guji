# 安裝打包好的程式，確認能開啟、只開一個視窗，移除後保留資料
$ErrorActionPreference = 'Stop'

function Assert($condition, $message) {
  if (-not $condition) { throw "失敗：$message" }
  "通過：$message"
}

Add-Type -Namespace Win -Name Api -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
'@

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

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$image = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
[System.Drawing.Graphics]::FromImage($image).CopyFromScreen(0, 0, 0, 0, $image.Size)
$image.Save((Join-Path $PWD 'smoke-test.png'))

$window = $first.MainWindowHandle
[Win.Api]::ShowWindow($window, 6) | Out-Null
Start-Sleep 1
$second = Start-Process $exe -PassThru
Start-Sleep 5
Assert ($second.HasExited -and -not $first.HasExited) '再次開啟不會啟動第二個'
Assert (-not [Win.Api]::IsIconic($window)) '切換回已開啟的視窗'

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
