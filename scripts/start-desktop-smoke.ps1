# Runs on a fresh GitHub-hosted Windows VM with no OpenCode user data.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
  throw 'Run this installer smoke test on a GitHub-hosted Windows runner.'
}
$root = Join-Path $env:RUNNER_TEMP 'desktop-smoke'
$artifacts = Join-Path $root 'artifacts'
$null = New-Item -ItemType Directory -Force $artifacts
$installer = Join-Path $root 'install.exe'
$version = '2.6.7'
Write-Host "Downloading Rune $version"
$ProgressPreference = 'SilentlyContinue'
Invoke-WebRequest -UseBasicParsing "https://opencode.ai/files/bin/$version/opencode-desktop-win-x64.exe" -OutFile $installer -TimeoutSec 90
if ((Get-FileHash $installer).Hash -ne 'a1c01f9824289eab1dbf34abcf0baf4c96d2bfcca121eb4f81ae53109b0c120c') {
  throw 'Unexpected Rune installer checksum.'
}
Write-Host 'Running silent installer'
$install = Start-Process $installer -ArgumentList '/S' -PassThru
if (!$install.WaitForExit(90000)) { throw 'Installer did not exit within 90 seconds.' }
if ($install.ExitCode -ne 0) { throw "Installer exited $($install.ExitCode)" }
$exe = Join-Path $env:LOCALAPPDATA 'Programs/ai.opencode.desktop/opencode-desktop.exe'
if (!(Test-Path $exe)) { throw "Rune not installed at $exe" }

$config = Join-Path $HOME '.config/opencode'
$null = New-Item -ItemType Directory -Force $config
$gui = (Resolve-Path ./gui).Path
@{ plugins = @($gui) } | ConvertTo-Json | Set-Content (Join-Path $config 'opencode.json') -Encoding ASCII
Add-Type -AssemblyName UIAutomationClient, System.Windows.Forms, System.Drawing
Add-Type @'
using System.Runtime.InteropServices;
public static class DesktopSmokeInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, System.UIntPtr extra);
  [DllImport("user32.dll")] public static extern System.IntPtr SetThreadDpiAwarenessContext(System.IntPtr context);
}
'@
$null = [DesktopSmokeInput]::SetThreadDpiAwarenessContext([intptr](-4))
Write-Host "Runner session $((Get-Process -Id $PID).SessionId); interactive=$([Environment]::UserInteractive)"
Get-Process opencode-desktop -ErrorAction SilentlyContinue | Stop-Process
$app = Start-Process $exe -PassThru -RedirectStandardOutput (Join-Path $artifacts 'stdout.log') -RedirectStandardError (Join-Path $artifacts 'stderr.log')
try {
  $deadline = [DateTime]::UtcNow.AddSeconds(60)
  do {
    $app.Refresh()
    if ($app.HasExited) { throw "Rune exited $($app.ExitCode) before opening a window." }
    if ($app.MainWindowHandle -ne 0) {
      $window = [System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
      $elements = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
      $controls = @($elements | ForEach-Object { $_.Current | Select-Object Name, BoundingRectangle, IsEnabled, IsOffscreen })
      $controls |
        Format-Table -AutoSize | Out-String -Width 200 | Set-Content (Join-Path $artifacts 'uia.txt')
      $enable = @($controls | Where-Object { $_.Name -eq 'Enable' -and $_.IsEnabled -and !$_.IsOffscreen })
      if (!$clickedEnable -and $enable.Count -eq 1 -and $controls.Name -contains 'Enable plugin "Human Router"?' -and $controls.Name -contains $gui) {
        $r = $enable[0].BoundingRectangle
        $x = [int]($r.Left + $r.Width / 2)
        $y = [int]($r.Top + $r.Height / 2)
        if (![DesktopSmokeInput]::SetCursorPos($x, $y)) { throw 'Cannot move the real desktop pointer.' }
        [DesktopSmokeInput]::mouse_event(2, 0, 0, 0, [uintptr]::Zero)
        [DesktopSmokeInput]::mouse_event(4, 0, 0, 0, [uintptr]::Zero)
        $clickedEnable = $true
        Write-Host 'Clicked Enable for the checked-out Human Router plugin.'
      }
      try {
        & "$PSScriptRoot/check-desktop.ps1"
        $layoutPassed = $true
        break
      } catch { $layoutError = $_ }
    }
    Start-Sleep -Seconds 2
  } while ([DateTime]::UtcNow -lt $deadline)
  if ($app.MainWindowHandle -eq 0) { throw 'Rune never opened a visible window.' }
  if (!$layoutPassed) { throw $layoutError }
} finally {
  $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bitmap = New-Object System.Drawing.Bitmap($screen.Width, $screen.Height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)
    $bitmap.Save((Join-Path $artifacts 'desktop.png'), [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $graphics.Dispose(); $bitmap.Dispose()
    if (!$app.HasExited) { Stop-Process -Id $app.Id }
  }
}
