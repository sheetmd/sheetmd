# SheetMD watcher (prototype, Windows 11)

A small background program. It watches folders you choose and tells you when a Markdown file and its Excel workbook are out of step, disagree, or hold an edit that breaks a rule.

It only reports. It doesn't change your files unless you ask it to.

## An example

Sam and Priya share a folder with `Plan.md.xlsx` and its linked file, `Risks.md`. Both have the watcher running.

1. **Sam edits `Risks.md` and types "Finished" as a status.** The sheet only allows On track, Late or Done. About two seconds after Sam saves, both of them are told that "Finished" isn't allowed and hasn't gone into the workbook. Sam can fix the word, or use the icon's menu to put the agreed text back.
2. **Sam types "Done" instead.** That's allowed, but the edit was made to the Markdown on its own, so they're told the change hasn't gone into the workbook. Someone still has to hand it in or accept it.
3. **Priya changes the workbook in Excel and saves.** They're told `Risks.md` is now out of date, so nobody keeps working from the old copy.
4. **Both change the same status to different things.** They're told what each side says, and that neither has been used. A person has to choose.

The watcher only tells people who are running it on their own computer. Someone who opens the shared folder without it sees nothing.

## Start it

You need [Node.js](https://nodejs.org) 20 or newer, which SheetMD already uses. There is nothing else to install.

From the SheetMD folder, run this with your own folder's path:

```powershell
node watcher/watcher.mjs "C:\My project"
```

Or double-click `start.cmd` in this folder and choose a folder. You can also drop a folder onto `start.cmd`.

A SheetMD icon appears near the clock. **Windows 11 usually hides new icons behind the ^ arrow**, so look there first. Drag it out next to the clock to keep it in view.

To watch another folder as well, use the icon's menu or run the command again with that folder.

## Stop it

Right-click the icon and choose **Stop watching**. If you can't find the icon, run:

```powershell
node watcher/watcher.mjs --stop
```

It doesn't start with Windows, and it doesn't remember your folders. After a restart, start it again.

## What you'll see

| Icon | Meaning | Example |
| --- | --- | --- |
| Green document | Everything matches | |
| Yellow triangle | Files are out of step | Risks.md: Plan.md.xlsx has changed, so this file is out of date. |
| Red circle | An edit was held back, both sides changed the same thing, or a file is missing | Risks.md: "Finished" isn't allowed in "Status". It hasn't gone into the workbook. |

You get one notification when a file first needs a look, and another only if the reason changes. When it's fixed, the icon goes back to green without a notification.

Click the icon for the list of files. Each one shows the reason and lets you open the file or its workbook.

## When it changes files

Only in these two cases, and only after you say yes:

- **Put the agreed text back.** Offered when a Markdown file was edited on its own or an edit was held back. The edited text is kept in a new file beside it, and the workbook isn't touched.
- **Update Markdown from Excel by itself.** Off by default. Turn it on in the menu, or start with `--sync`. It runs the same sync as the command line, which also saves the workbook, because the agreed copy is kept inside it, and leaves a backup and a history file beside it. It waits while the workbook is open in Excel. It turns off again when you stop the watcher.

If both sides changed the same thing, it won't choose for you.

## What it can't do

- **It can't stop a save.** It notices about two seconds afterwards. A bad edit is still in the Markdown file, but it hasn't gone into the workbook. Blocking a save needs a [file system filter driver](https://learn.microsoft.com/en-us/windows-hardware/drivers/ifs/about-file-system-filter-drivers), which runs inside the core of Windows. That is far too much for this job.
- **It doesn't check rules on edits made in Excel.** SheetMD's rules are applied to the Markdown side. A value that breaks a rule in the workbook is reported only as "has changed", and syncing copies it across.
- **It doesn't notice a workbook that was moved, renamed or deleted.** It finds linked files by reading the workbooks.
- **You may miss a notification.** Windows can hold them back when Do not disturb is on. The icon still changes.
- **Some changes take up to five minutes.** Windows can miss changes on network drives, so it also looks at everything every five minutes.
- **It looks six folders deep**, and skips `Backups`, `node_modules`, `.git` and `.claude`. Choose project folders, not a whole drive.
- **It reads files to check them.** In OneDrive, that may download files that were only online.
- **It won't run where PowerShell scripts are blocked** by a workplace policy.

## How it's built

Node does the checking with SheetMD's own engine. The Windows PowerShell that comes with Windows 11 draws the icon, menu and notifications.

| Way of building it | Extra things needed | Result |
| --- | --- | --- |
| **Node and Windows PowerShell** | None | Chosen |
| Node with a tray package, such as `systray2` | An 11 MB package that includes a ready-made program, last updated in 2022, plus its own two packages | SheetMD has no dependencies, and this would add several |
| A .NET program | The .NET SDK to build it, or a compiled program to hand out. It would still need Node for the engine | Tidier, but more to maintain and trust |

The cost is memory: about 175 MB in total when measured with two small folders. It uses almost no processor time while waiting.

Because PowerShell draws them, Windows may label the notifications "Windows PowerShell". They have no buttons, so clicking one opens the menu. Microsoft's newer notifications need [a Start menu shortcut to be installed](https://learn.microsoft.com/en-us/windows/win32/shell/enable-desktop-toast-with-appusermodelid) first, and this prototype installs nothing.

| File | What it does |
| --- | --- |
| `watcher.mjs` | Starts, stops and passes messages |
| `look.mjs` | Checks the files and writes the reasons |
| `tray.ps1` | Draws the icon, menu and notifications |
| `check.mjs` | Tests it on temporary copies of `examples/project` |

To run the test, which takes about ten seconds and shows a few notifications:

```powershell
node watcher/check.mjs
```

## Would marks on File Explorer icons be worth adding?

**Not now.** Windows has two ways to do it, and neither suits a small open source tool. Checked against Microsoft's pages in December 2026.

**Icon overlays**, the small badges on a file's icon:

- They have to be [a compiled DLL that File Explorer loads](https://learn.microsoft.com/en-us/windows/win32/shell/how-to-implement-icon-overlay-handlers) and that is [registered in Windows](https://learn.microsoft.com/en-us/windows/win32/shell/handlers). That means an installer, and a fault could affect File Explorer itself.
- [There are 15 places for the whole computer](https://learn.microsoft.com/en-AU/troubleshoot/windows/win32/icon-overlay-handlers-windows-shell). Windows keeps 4 and OneDrive takes 5, which leaves 6 for everything else. If they're full, the mark never shows.
- The same page says they aren't used at all in folders synced by OneDrive and similar services, where many people keep workbooks. It also tells developers not to rely on them alone. That page was written for Windows 10 and earlier, and doesn't mention Windows 11.

**Cloud files state icons**, the Status column that OneDrive uses:

- Microsoft says these [replace the older overlays](https://learn.microsoft.com/en-us/windows/win32/cfapi/build-a-cloud-file-sync-engine).
- They belong to a system for cloud storage providers. The program registers a folder as its own storage, and it gets an entry in File Explorer's side panel. SheetMD would have to pose as a cloud service, and it isn't one.

A mark that sometimes doesn't show is worse than none, because no mark looks like "all good". The icon near the clock doesn't have that problem. It would be worth another look if SheetMD ever has a signed Windows installer for some other reason.
