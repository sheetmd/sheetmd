# SheetMD Agent Guard (Windows PowerShell, zero dependencies).
# Catches lone edits made directly to a linked Markdown file without SheetMD CLI, MCP, or Excel.
#   guard.ps1                      Claude Code PreToolUse / PostToolUse hook (exits 2 to block or warn)
#   guard.ps1 -Check [-Folder X]   Lists linked files edited on their own (exits 1 if any, for Git/CI)
param([switch]$Check, [string]$Folder = '.')
$ErrorActionPreference = 'Stop'
$utf8 = New-Object Text.UTF8Encoding $false
$skip = '[\\/](node_modules|\.git|\.claude|Backups)([\\/]|$)'

function Read-Text($path) { $f = New-Object IO.FileStream($path, 'Open', 'Read', 'ReadWrite, Delete'); try { $r = New-Object IO.StreamReader($f, $utf8); ($r.ReadToEnd() -replace "\r\n?", "`n").TrimStart([char]0xFEFF) } finally { $f.Dispose() } }
function Get-Top($text) { $m = [regex]::Match($text, '\A---\n[\s\S]*?\n---(?=\n|\z)'); if ($m.Success -and $m.Value -cmatch '(?m)^excel:' -and $m.Value -cmatch '(?m)^sheet:') { $m.Value } else { '' } }
function Get-Stamp($text) {
  $top = Get-Top $text; if (!$top) { return 'none' }
  $m = [regex]::Match($top, '(?m)^id:.*?[ \t]+# stamp ([0-9a-f]+)(?: by [^\n]*)?[ \t]*$'); if (!$m.Success) { return 'none' }
  $bare = [regex]::Replace($top, '(?m)^((?:excel|id):.*?)[ \t]+# (?:Agents: |stamp )[^\n]*$', '$1') + $text.Substring($top.Length)
  $h = [Security.Cryptography.SHA256]::Create(); $sum = -join ($h.ComputeHash($utf8.GetBytes($bare))[0..11] | ForEach-Object { $_.ToString('x2') })
  if ($sum -ceq $m.Groups[1].Value) { 'good' } else { 'edited' }
}
function Get-Book($text) { $m = [regex]::Match((Get-Top $text), '(?m)^excel:[ \t]*"?([^"\n#]+)'); if ($m.Success) { $m.Groups[1].Value.Trim() } else { 'its workbook' } }
function Find-Edited($root, [switch]$Recent) {
  Get-ChildItem -LiteralPath $root -Filter *.md -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch $skip -and $_.Length -lt 20MB -and (!$Recent -or $_.LastWriteTime -gt (Get-Date).AddMinutes(-10)) } | ForEach-Object {
    try { $t = Read-Text $_.FullName; if ((Get-Stamp $t) -eq 'edited') { [pscustomobject]@{ Name = $_.Name; Path = $_.FullName; Book = (Get-Book $t) } } } catch { } }
}
function Stop-Agent($words) { $e = New-Object IO.StreamWriter([Console]::OpenStandardError(), $utf8); $e.WriteLine($words); $e.Flush(); exit 2 }

if ($Check) { $bad = @(Find-Edited (Resolve-Path -LiteralPath $Folder).Path); foreach ($b in $bad) { "$($b.Path) was edited on its own. $($b.Book) hasn't changed." }; if ($bad.Count) { exit 1 }; exit 0 }

try {
  $in = (New-Object IO.StreamReader([Console]::OpenStandardInput(), $utf8)).ReadToEnd() | ConvertFrom-Json; $file = [string]$in.tool_input.file_path; $how = 'npx sheetmd'
  if ($in.hook_event_name -eq 'PreToolUse') {
    if ($file -notmatch '\.md$') { exit 0 }; if (![IO.Path]::IsPathRooted($file)) { $file = Join-Path $in.cwd $file }; if (![IO.File]::Exists($file)) { exit 0 }; $t = Read-Text $file; if (!(Get-Top $t)) { exit 0 }
    Stop-Agent "Blocked by SheetMD: $(Split-Path $file -Leaf) is linked to $(Get-Book $t) and cannot be edited directly. Use the sheetmd MCP or CLI, e.g.: $how set `"$file`" <ID> <column> <value> --by `"agent`". Start with: $how show `"$file`""
  }
  if ($in.hook_event_name -eq 'PostToolUse') {
    $root = $env:CLAUDE_PROJECT_DIR; if (!$root) { $root = $in.cwd }; $bad = @(Find-Edited $root -Recent); if (!$bad.Count) { exit 0 }
    $names = ($bad | ForEach-Object { "$($_.Path) (linked to $($_.Book))" }) -join ', '
    Stop-Agent "SheetMD stamp broken: $names. The workbook has not changed. Hand the edit in with: $how submit <file> --by <your-name>, or restore with: $how restore <file>."
  }
} catch { }
exit 0
