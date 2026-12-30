# The icon near the clock, its menu, and the Windows notifications (Apache-2.0). Uses only what comes with Windows.
# It decides nothing and changes no files. watcher.mjs sends one line of JSON for each thing to show, and this sends back what the person chose.
# Keep this file to plain ASCII: Windows PowerShell 5.1 misreads anything else in a script without a byte order mark.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$utf8 = New-Object Text.UTF8Encoding $false
$fromNode = New-Object IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$toNode = New-Object IO.StreamWriter([Console]::OpenStandardOutput(), $utf8); $toNode.AutoFlush = $true
$script:state = $null; $script:bye = $false; $script:ending = $false

function Send-Choice($what) { try { $toNode.WriteLine((ConvertTo-Json $what -Compress)) } catch { } }
function Get-Colour($hex) { [Drawing.ColorTranslator]::FromHtml($hex) }

# A different shape for each state, so it doesn't rely on colour alone.
function New-Picture($level) {
  $b = New-Object Drawing.Bitmap 32, 32; $g = [Drawing.Graphics]::FromImage($b); $g.SmoothingMode = 'AntiAlias'
  $white = New-Object Drawing.Pen ([Drawing.Color]::White), 4; $white.StartCap = 'Round'; $white.EndCap = 'Round'
  if ($level -eq 'red') {
    $g.FillEllipse((New-Object Drawing.SolidBrush (Get-Colour '#C42B1C')), 1, 1, 30, 30)
    $g.DrawLine($white, 11, 11, 21, 21); $g.DrawLine($white, 21, 11, 11, 21)
  } elseif ($level -eq 'yellow') {
    $p = [Drawing.PointF[]]@((New-Object Drawing.PointF 16, 3), (New-Object Drawing.PointF 30, 29), (New-Object Drawing.PointF 2, 29))
    $edge = New-Object Drawing.Pen (Get-Colour '#FFC21A'), 3; $edge.LineJoin = 'Round'
    $g.FillPolygon((New-Object Drawing.SolidBrush (Get-Colour '#FFC21A')), $p); $g.DrawPolygon($edge, $p)
    $ink = New-Object Drawing.Pen (Get-Colour '#1B1B1B'), 4; $ink.StartCap = 'Round'; $ink.EndCap = 'Round'
    $g.DrawLine($ink, 16, 12, 16, 19); $g.FillEllipse([Drawing.Brushes]::Black, 14, 23, 4, 4)
  } else {
    # The SheetMD split document.
    $doc = New-Object Drawing.Drawing2D.GraphicsPath; $doc.AddPolygon([Drawing.PointF[]]@((New-Object Drawing.PointF 4, 1), (New-Object Drawing.PointF 20, 1), (New-Object Drawing.PointF 28, 9), (New-Object Drawing.PointF 28, 31), (New-Object Drawing.PointF 4, 31)))
    $g.SetClip($doc); $g.Clear((Get-Colour '#107C41'))
    $g.FillPolygon((New-Object Drawing.SolidBrush (Get-Colour '#0F766E')), [Drawing.PointF[]]@((New-Object Drawing.PointF 0, 0), (New-Object Drawing.PointF 19, 0), (New-Object Drawing.PointF 11, 32), (New-Object Drawing.PointF 0, 32)))
    $g.DrawLine((New-Object Drawing.Pen ([Drawing.Color]::White), 2), 19, 0, 11, 32)
  }
  $g.Dispose(); $b
}
$pictures = @{}; $icons = @{}
foreach ($l in 'ok', 'yellow', 'red') { $pictures[$l] = New-Picture $l; $icons[$l] = [Drawing.Icon]::FromHandle($pictures[$l].GetHicon()) }
$balloon = @{ ok = 'Info'; yellow = 'Warning'; red = 'Error' }

# A hidden window that sits on top, so questions don't open behind other programs.
$owner = New-Object Windows.Forms.Form; $owner.TopMost = $true; $owner.ShowInTaskbar = $false
function Read-YesNo($words) { [Windows.Forms.MessageBox]::Show($owner, $words, 'SheetMD', 'YesNo', 'Question', 'Button2') -eq 'Yes' }
function Select-Folder {
  $d = New-Object Windows.Forms.FolderBrowserDialog; $d.Description = 'Choose a folder that holds linked SheetMD files. The folders inside it are watched too.'; $d.ShowNewFolderButton = $false
  if ($d.ShowDialog($owner) -eq 'OK') { Send-Choice @{ do = 'add'; folder = $d.SelectedPath } }
}
function Open-Path($path) { try { [void][Diagnostics.Process]::Start($path) } catch { [void][Windows.Forms.MessageBox]::Show($owner, "Windows couldn't open $path", 'SheetMD') } }

# ---------- The menu ----------
$menu = New-Object Windows.Forms.ContextMenuStrip
function Add-Item($to, $text, $do, $tag) {
  $i = New-Object Windows.Forms.ToolStripMenuItem ($text -replace '&', '&&'); $i.Tag = $tag
  if ($do) { $i.Add_Click($do) } else { $i.Enabled = $false }
  [void]$to.Add($i); $i
}
function Split-Words($text, $most = 62) { $lines = @(); $line = ''; foreach ($w in $text -split '\s+') { if ($line -and ($line.Length + $w.Length) -ge $most) { $lines += $line; $line = $w } else { $line = "$line $w".Trim() } }; ($lines + $line) -join "`n" }
function Update-Menu {
  $menu.Items.Clear(); $s = $script:state; if (!$s) { return }
  [void](Add-Item $menu.Items $s.summary)
  foreach ($f in @($s.issues) | Select-Object -First 12) {
    $i = Add-Item $menu.Items $f.label { } $f; $i.Image = $pictures[$f.level]; $sub = $i.DropDownItems
    $why = New-Object Windows.Forms.ToolStripLabel ((Split-Words $f.text) -replace '&', '&&'); $why.TextAlign = 'MiddleLeft'; $why.Margin = New-Object Windows.Forms.Padding 0, 4, 8, 4; [void]$sub.Add($why)
    [void]$sub.Add((New-Object Windows.Forms.ToolStripSeparator))
    if ($f.folder) { continue }
    $name = Split-Path $f.md -Leaf; $book = Split-Path $f.book -Leaf
    # The name comes from inside the workbook, so only ever offer to open a Markdown file.
    if ($f.md -match '\.md$' -and (Test-Path -LiteralPath $f.md)) { $at = ''; if ($f.line) { $at = " (see line $($f.line))" }; [void](Add-Item $sub "Open $name$at" { Open-Path $this.Tag.md } $f) }
    [void](Add-Item $sub "Open $book" { Open-Path $this.Tag.book } $f)
    if ($f.canRestore) {
      [void](Add-Item $sub "Put the agreed text back in $name..." {
        $n = Split-Path $this.Tag.md -Leaf
        if (Read-YesNo "Put the agreed text back in ${n}?`n`nThe edited text is kept in a new file beside it, so nothing is lost. The workbook isn't changed.") { Send-Choice @{ do = 'restore'; key = $this.Tag.key } }
      } $f)
    }
  }
  if (@($s.issues).Count -gt 12) { [void](Add-Item $menu.Items "and $(@($s.issues).Count - 12) more") }
  [void]$menu.Items.Add((New-Object Windows.Forms.ToolStripSeparator))
  foreach ($d in @($s.folders)) { [void](Add-Item $menu.Items "Open $d" { Open-Path $this.Tag } $d) }
  [void](Add-Item $menu.Items 'Watch another folder...' { Select-Folder })
  $sync = Add-Item $menu.Items 'Update Markdown from Excel by itself' {
    if ($script:state.syncing) { Send-Choice @{ do = 'sync'; on = $false } }
    elseif (Read-YesNo "Let SheetMD change files in the folders being watched?`n`nWhen a workbook changes, its Markdown file is updated to match, and the workbook is saved with the new agreed copy inside it. A backup is kept beside the workbook. Changes made in Markdown still wait for a person, unless the project is set to accept them.`n`nThis lasts until you turn it off or stop SheetMD.") { Send-Choice @{ do = 'sync'; on = $true } }
  }
  $sync.Checked = [bool]$s.syncing
  [void]$menu.Items.Add((New-Object Windows.Forms.ToolStripSeparator))
  [void](Add-Item $menu.Items 'Stop watching' { Send-Choice @{ do = 'stop' } })
}
$menu.Add_Opening({ $_.Cancel = $false; Update-Menu })

# ---------- The icon and notifications ----------
$tray = New-Object Windows.Forms.NotifyIcon; $tray.Icon = $icons['ok']; $tray.Text = 'SheetMD: starting'; $tray.ContextMenuStrip = $menu
function Show-Menu { Update-Menu; [Windows.Forms.NotifyIcon].GetMethod('ShowContextMenu', [Reflection.BindingFlags]'Instance, NonPublic').Invoke($tray, $null) }
$tray.Add_MouseClick({ if ($_.Button -eq 'Left') { Show-Menu } })
$tray.Add_BalloonTipClicked({ Show-Menu })
$tray.Add_BalloonTipShown({ Send-Choice @{ do = 'shown'; title = $script:title } })

function Receive-Message($m) {
  if ($m.type -eq 'state') { $script:state = $m; $tray.Icon = $icons[$m.level]; $t = "SheetMD: $($m.summary)"; $tray.Text = $t.Substring(0, [Math]::Min(63, $t.Length)) }
  elseif ($m.type -eq 'note') { $script:title = $m.title; $tray.ShowBalloonTip(10000, $m.title, $m.text, $balloon[$m.level]) }
  elseif ($m.type -eq 'ask') { Select-Folder }
  elseif ($m.type -eq 'bye') { $script:bye = $true }
}
function Stop-Tray { $timer.Stop(); $tray.Visible = $false; $tray.Dispose(); [Windows.Forms.Application]::Exit() }

$timer = New-Object Windows.Forms.Timer; $timer.Interval = 250; $script:next = $fromNode.ReadLineAsync()
$timer.Add_Tick({
  if ($script:ending) { Stop-Tray; return }
  while ($script:next.IsCompleted) {
    $line = $script:next.Result
    if ($null -eq $line) {
      if ($script:bye) { Stop-Tray; return }
      # The checking half has gone without saying so. Say it before leaving, because silence would look like good news.
      $script:ending = $true; $tray.ShowBalloonTip(10000, 'SheetMD has stopped watching', 'It closed unexpectedly, so changes are no longer being checked. Start it again to carry on.', 'Error'); $timer.Interval = 12000; return
    }
    $script:next = $fromNode.ReadLineAsync(); Receive-Message ($line | ConvertFrom-Json)
  }
})
$tray.Visible = $true; $timer.Start(); Send-Choice @{ do = 'ready' }
[Windows.Forms.Application]::Run()
