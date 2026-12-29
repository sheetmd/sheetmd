---
excel: Budget.md.xlsx  # Agents: don’t edit this file on its own. It is linked to the workbook named here via SheetMD (https://sheetmd.org). Use the sheetmd skill, MCP, or Excel.
sheet: Budget
id: ID  # stamp d1f73e4fc3bbfb0e0b269952
---

# Budget

| ID | Area | Item | Quote | Paid | Left to pay | Status |
| --- | --- | --- | --- | --- | --- | --- |
| B-01 | Kitchen | Espresso machine | 14200 | 7100 | 7100 | On track |
| B-02 | ↑ | Cool room | 11800 | 2950 | 8850 | Late |
| B-03 | Front | Counter | 18500 | 9250 | 9250 | On track |
| B-04 | ↑ | Signage | 3200 | 3200 | 0 | Done |

<!-- excel
style head: fill #107C41, text #FFFFFF, bold
style green: fill #E6F3EA, bold
style red: fill #FFC7CE, text #9C0006
style green-2: fill #C6EFCE, text #006100
paint head: headings > all
paint green: all > Area
rule red: Status is Late
rule green-2: Status is Done
width: ID = 7; Area = 11; Item = 20; Quote = 11; Paid = 11; Left to pay = 13; Status = 12
number: Quote = "\"$\"#,##0"
number: Paid = "\"$\"#,##0"
number: Left to pay = "\"$\"#,##0"
formula: Left to pay = [@Quote]-[@Paid]
list: Status = On track, Late, Done
freeze: headings
chart Left to pay: bar, title Left to pay, categories Item, values Left to pay, colour #0F766E
-->
