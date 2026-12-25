# Read-only smoke check against a running English or Chinese Rune window.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
$desktop = @(Get-Process opencode-desktop | Where-Object { $_.MainWindowHandle -ne 0 })
if ($desktop.Count -ne 1) { throw 'Expected one visible OpenCode Desktop window.' }
$root = [System.Windows.Automation.AutomationElement]::FromHandle($desktop[0].MainWindowHandle)
$elements = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
$visible = @($elements | Where-Object { !$_.Current.IsOffscreen -and $_.Current.BoundingRectangle.Width -gt 0 } | ForEach-Object { $_.Current })
$left = @($visible | Where-Object { $_.Name -in 'Send with second model','Stop second model','用备用模型发送','停止备用模型回复' })
if ($left.Count -ne 1) { throw 'Open a single composer with Human Router enabled.' }
$a = $left[0].BoundingRectangle
$right = @($visible | Where-Object { $_.Name -in 'Stop','Send','停止','发送' -and [Math]::Abs($_.BoundingRectangle.Top - $a.Top) -le 2 -and $_.BoundingRectangle.Left -gt $a.Left })
if ($right.Count -ne 1) { throw 'Native Send/Stop missing or misaligned.' }
$b = $right[0].BoundingRectangle
$gap = $b.Left - $a.Right
if ([Math]::Abs($b.Width - $a.Width) -gt 2 -or [Math]::Abs($b.Height - $a.Height) -gt 2 -or [Math]::Abs($gap - 8 * $a.Width / 28) -gt 2) {
  throw "Unexpected layout: secondary=$a native=$b gap=$gap"
}
if ($left[0].Name -in 'Stop second model','停止备用模型回复') {
  $cover = @($visible | Where-Object { $_.Name -in 'Primary model unavailable while the second model is running','备用模型运行中，主模型发送已禁用' })
  if ($cover.Count -ne 1 -or !$cover[0].BoundingRectangle.Contains($b)) { throw 'Primary overlay does not cover native Send.' }
} elseif ($right[0].Name -in 'Stop','停止' -and $left[0].IsEnabled) { throw 'Secondary Send enabled during a primary turn.' }
Write-Output "Desktop layout OK: $($left[0].Name) $a | $($right[0].Name) $b | gap=$gap"
