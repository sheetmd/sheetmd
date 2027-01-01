# SheetMD on Windows: asks a person for a password in a box on the screen, and keeps reading passwords in Windows Credential Manager.
# What it's asked and what it answers go through pipes as JSON, so a password is never on a command line. Zero dependencies.
$ErrorActionPreference = 'Stop'; $utf8 = New-Object Text.UTF8Encoding $false
$in = (New-Object IO.StreamReader([Console]::OpenStandardInput(), $utf8)).ReadToEnd() | ConvertFrom-Json
function Send-Answer($value) { $w = New-Object IO.StreamWriter([Console]::OpenStandardOutput(), $utf8); $w.Write((@{ value = $value } | ConvertTo-Json -Compress)); $w.Flush() }

if ($in.do -in 'read', 'write', 'delete') {
  Add-Type -Namespace SheetMD -Name Cred -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct C { public int Flags; public int Type; public string TargetName; public string Comment; public long LastWritten; public int Size; public IntPtr Blob; public int Persist; public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName; }
[DllImport("advapi32", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CredWriteW(ref C c, int f);
[DllImport("advapi32", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CredReadW(string t, int y, int f, out IntPtr p);
[DllImport("advapi32", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CredDeleteW(string t, int y, int f);
[DllImport("advapi32")] static extern void CredFree(IntPtr p);
public static bool Write(string t, string s, string about) { byte[] b = System.Text.Encoding.UTF8.GetBytes(s); IntPtr m = Marshal.AllocHGlobal(b.Length); Marshal.Copy(b, 0, m, b.Length); C c = new C(); c.Type = 1; c.TargetName = t; c.Comment = about; c.UserName = "SheetMD"; c.Size = b.Length; c.Blob = m; c.Persist = 2; bool ok = CredWriteW(ref c, 0); Marshal.FreeHGlobal(m); return ok; }
public static string Read(string t) { IntPtr p; if (!CredReadW(t, 1, 0, out p)) return null; C c = (C)Marshal.PtrToStructure(p, typeof(C)); byte[] b = new byte[c.Size]; Marshal.Copy(c.Blob, b, 0, c.Size); CredFree(p); return System.Text.Encoding.UTF8.GetString(b); }
public static bool Delete(string t) { return CredDeleteW(t, 1, 0); }
'@
  $t = "SheetMD:$($in.name)"
  switch ($in.do) { 'read' { Send-Answer ([SheetMD.Cred]::Read($t)) } 'write' { Send-Answer ([SheetMD.Cred]::Write($t, $in.password, $in.about)) } 'delete' { Send-Answer ([SheetMD.Cred]::Delete($t)) } }
  exit 0
}

# do: ask (a password, or a new one typed twice), confirm (yes or no) or show (a password to pass on)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace SheetMD -Name Win -MemberDefinition '[DllImport("user32")] public static extern bool SetProcessDPIAware(); [DllImport("user32")] public static extern bool ShowWindow(IntPtr h, int how); [DllImport("user32")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32")] public static extern bool IsWindowVisible(IntPtr h);'; [void][SheetMD.Win]::SetProcessDPIAware()
[Windows.Forms.Application]::EnableVisualStyles()
$f = New-Object Windows.Forms.Form; $f.Text = 'SheetMD'; $f.Font = New-Object Drawing.Font('Segoe UI', 10); $f.AutoScaleMode = 'Dpi'; $f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.MinimizeBox = $false; $f.StartPosition = 'CenterScreen'; $f.TopMost = $true; $f.AutoSize = $true; $f.AutoSizeMode = 'GrowAndShrink'; $scale = $f.CreateGraphics().DpiX / 96; $gap = [int](18 * $scale); $f.Padding = New-Object Windows.Forms.Padding 0, 0, $gap, $gap
$p = New-Object Windows.Forms.FlowLayoutPanel; $p.FlowDirection = 'TopDown'; $p.WrapContents = $false; $p.AutoSize = $true; $p.AutoSizeMode = 'GrowAndShrink'; $p.Location = New-Object Drawing.Point $gap, $gap; $f.Controls.Add($p); $wide = [int](440 * $scale)
function Add-Words($text, $bold, $colour) { if (!$text) { return }; $l = New-Object Windows.Forms.Label; $l.Text = $text; $l.UseMnemonic = $false; $l.AutoSize = $true; $l.MaximumSize = New-Object Drawing.Size $wide, 0; $l.Margin = New-Object Windows.Forms.Padding 0, 0, 0, 10; if ($bold) { $l.Font = New-Object Drawing.Font('Segoe UI Semibold', 12) }; if ($colour) { $l.ForeColor = $colour }; $p.Controls.Add($l) }
function Add-Box($label, $name) { $l = New-Object Windows.Forms.Label; $l.Text = $label; $l.AutoSize = $true; $l.Margin = New-Object Windows.Forms.Padding 0; $p.Controls.Add($l); $b = New-Object Windows.Forms.TextBox; $b.Name = $name; $b.AccessibleName = $label; $b.UseSystemPasswordChar = $true; $b.Width = $wide; $b.Margin = New-Object Windows.Forms.Padding 0, 2, 0, 10; $p.Controls.Add($b); $b }
Add-Words $in.title $true; Add-Words $in.words
if ($in.lines) { $x = New-Object Windows.Forms.TextBox; $x.Multiline = $true; $x.ReadOnly = $true; $x.TabStop = $false; $x.ScrollBars = 'Vertical'; $x.Text = $in.lines -join "`r`n"; $x.Width = $wide; $x.Height = [Math]::Min(9, @($in.lines).Count + 1) * $f.Font.Height + 8; $x.Margin = New-Object Windows.Forms.Padding 0, 0, 0, 12; $p.Controls.Add($x) }
Add-Words $in.note $false ([Drawing.Color]::Firebrick)
$one = $null; $two = $null; $script:answer = $null
if ($in.do -eq 'ask') { $one = Add-Box $in.label 'one'; if ($in.twice) { $two = Add-Box 'Type it again' 'two' } }
if ($in.do -eq 'show') { $one = Add-Box $in.label 'one'; $one.UseSystemPasswordChar = $false; $one.ReadOnly = $true; $one.Font = New-Object Drawing.Font('Consolas', 13); $one.Text = $in.password }
$bad = New-Object Windows.Forms.Label; $bad.AutoSize = $true; $bad.ForeColor = [Drawing.Color]::Firebrick; $bad.MaximumSize = New-Object Drawing.Size $wide, 0; $p.Controls.Add($bad)
$row = New-Object Windows.Forms.FlowLayoutPanel; $row.FlowDirection = 'RightToLeft'; $row.AutoSize = $true; $row.MinimumSize = New-Object Drawing.Size $wide, 0; $p.Controls.Add($row)
function Add-Button($text, $name) { $b = New-Object Windows.Forms.Button; $b.Text = $text; $b.Name = $name; $b.AutoSize = $true; $b.Padding = New-Object Windows.Forms.Padding 8, 2, 8, 2; $row.Controls.Add($b); $b }
$no = Add-Button $(if ($in.do -eq 'show') { 'Close' } else { 'Cancel' }) 'no'; $no.DialogResult = 'Cancel'; $f.CancelButton = $no
$go = Add-Button $in.button 'go'; $f.AcceptButton = $go
$go.Add_Click({
  if ($in.do -eq 'show') { [Windows.Forms.Clipboard]::SetText($in.password); $go.Text = 'Copied'; return }
  if ($in.do -eq 'ask') { if (!$one.Text) { $bad.Text = 'Type the password first.'; return }; if ($in.least -and $one.Text.Length -lt $in.least) { $bad.Text = "Use at least $($in.least) characters."; return }; if ($two -and $one.Text -cne $two.Text) { $bad.Text = 'Those two are different. Type them again.'; return }; $script:answer = $one.Text } else { $script:answer = $true }
  $f.DialogResult = 'OK'
})
# If the program that asked has gone, the box goes too.
$t = New-Object Windows.Forms.Timer; $t.Interval = 1000; $t.Add_Tick({ if (!(Get-Process -Id $in.from -ErrorAction SilentlyContinue)) { $f.Close() } }); $t.Start()
# For a test: open far off the screen, say whether the window could be seen, and close.
if ($in.probe) { $f.StartPosition = 'Manual'; $f.Location = New-Object Drawing.Point -20000, -20000 }
# This program is started hidden so no console flashes up, and Windows then hides its first window too. Without the next line the box waits where nobody can see it.
$f.Add_Shown({
  [void][SheetMD.Win]::ShowWindow($f.Handle, 5); if (![SheetMD.Win]::IsWindowVisible($f.Handle)) { $f.Close(); return }; [void][SheetMD.Win]::SetForegroundWindow($f.Handle)
  if ($in.probe) { $script:answer = 'visible'; $f.Close(); return }
  $f.Activate(); if ($one) { $one.Focus(); if ($in.do -eq 'show') { $one.SelectAll() } } })
[void]$f.ShowDialog(); $t.Stop(); if ($in.do -eq 'show') { $script:answer = $true }; Send-Answer $script:answer
