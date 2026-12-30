# Working on SheetMD

SheetMD runs on SheetMD. This project's tasks, decisions and known problems are three sheets in [`project/Project.md.xlsx`](project/), and each sheet has a linked text file.

| Read this | For |
| --- | --- |
| [`project/Tasks.sheet.md`](project/Tasks.sheet.md) | What's being done, and what's next |
| [`project/Decisions.sheet.md`](project/Decisions.sheet.md) | What's been settled, and why |
| [`project/Problems.sheet.md`](project/Problems.sheet.md) | What's known to be wrong, and what to do for now |

Read all three before you start. If a request goes against an agreed decision, say so before you build it.

## Update them as you work

Never edit these files directly. Use the command line in this repository, and put your own name on each suggestion:

```bash
node cli/sheetmd.mjs show project/Tasks.sheet.md
node cli/sheetmd.mjs set project/Tasks.sheet.md T-07 Status "Doing" --by "Claude"
node cli/sheetmd.mjs add project/Problems.sheet.md Problem="What went wrong" Area="Engine" Status="Open" --by "Claude"
```

- **Task:** suggest a new status when you start and when you finish. Add a row for work you leave behind.
- **Decision:** when the owner settles something, add it with the reason.
- **Problem:** add anything about SheetMD that breaks or confuses you, even if you got past it. Finding these is why the project uses its own tools.

## A person accepts each change

Your suggestion waits in the text file, and Git stops a commit until it's settled. Show the owner your suggestions in a short list. When they say yes:

```bash
node cli/sheetmd.mjs accept project/Tasks.sheet.md --by "the name they give you"
git add project
```

Only run `accept` or `allow` when they tell you to, and never use `--no-verify`. If they say no, run `restore`. Where a message says `npx sheetmd`, use `node cli/sheetmd.mjs` here.

If the workbook changed on two branches, Git stops the merge. Run `node cli/sheetmd.mjs merge`.

## Everything here is public

Don't put private notes, people's details, file paths from someone's computer or business plans in the registers. Accepting a change also records the computer's name (P-03).

## The code

- `npm test` runs every test. Run `npm run docs` after changing `docs/` or `spec/`.
- `core/`, `cli/` and `mcp/` have no dependencies. Keep it that way.
- Merging to `main` publishes sheetmd.org, so ask the owner first.
