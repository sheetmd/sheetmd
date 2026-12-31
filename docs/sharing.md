---
title: Share with people who don't have SheetMD
nav: Share files
description: What other people see when you send them a linked workbook, and how anyone can get the text out.
---

Send them `Budget.md.xlsx`. It opens in Excel like any other workbook, and they can edit it as usual. Next time you run `sync`, their changes go into your text file.

> [!WARNING]
> The workbook carries its own history, so anyone you send it to can read past values, even ones you've since deleted. It also has the name of each person who made a change. There's no way to send a clean copy of the workbook yet.

From version 0.5, you can send only the text of one sheet, with a password on it. See [Send the text to someone](passwords.md#send-the-text-to-someone).

The name is the one you give with `--by`, or `--for` when you open a [private link](private-link.md). If you don't give one, it's your name in Git or your login name on the computer, depending on the command. Versions before 0.4 also saved the computer's name, and it stays in history they wrote.

Excel itself also saves your name and the workbook's folder inside the file. To stop that, open **File > Info > Check for Issues > Inspect Document**, then remove the document properties and personal information.

## If they edit the text file

Their change waits. The file has a code worked out from its text, and an edit made in another program doesn't match it. `status` then says **Edited on its own**, and a person decides whether to accept it.

## Get the text out of a workbook

Any of these work, and none of them changes the workbook:

- **In a browser:** drop it into the [file viewer](https://sheetmd.org/view/). It isn't uploaded.
- **With the command line:** `npx sheetmd extract Budget.md.xlsx`
- **With nothing at all:** an Excel file is really a zip, so follow these steps.

1. Make a copy of `Budget.md.xlsx`, and rename the copy to `Budget.zip`.
2. Open it, and go into the folder called `customXml`.
3. Open the files in Notepad until one says `path="markdown/budget.md"`. That's your text.
