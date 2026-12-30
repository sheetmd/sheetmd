/* The spreadsheet half of the editor. It wraps Univer (Apache-2.0, https://univer.ai) and gives the rest of the app a small set of calls.
   Built into its own file, because it's large and rarely changes. */
import { createUniver, LocaleType, mergeLocales } from '@univerjs/presets';
import { UniverSheetsCorePreset } from '@univerjs/preset-sheets-core';
import en from '@univerjs/preset-sheets-core/locales/en-US';
import '@univerjs/preset-sheets-core/lib/index.css';
import { UniverSheetsDataValidationPreset } from '@univerjs/preset-sheets-data-validation';
import { DataValidatorRegistryService } from '@univerjs/data-validation';
import dv from '@univerjs/preset-sheets-data-validation/locales/en-US';
import '@univerjs/preset-sheets-data-validation/lib/index.css';
import { UniverSheetsConditionalFormattingPreset } from '@univerjs/preset-sheets-conditional-formatting';
import cf from '@univerjs/preset-sheets-conditional-formatting/locales/en-US';
import '@univerjs/preset-sheets-conditional-formatting/lib/index.css';
import { SheetInterceptorService, INTERCEPTOR_POINT, AFTER_CELL_EDIT } from '@univerjs/sheets';
import { greenTheme } from '@univerjs/themes';
import { shift, isoDate } from './shift.mjs';

/* Things Univer can do that an .xlsx saved here couldn't hold yet. They're switched off, so nothing looks saved when it isn't. */
const OFF = ['add-range-protection', 'add-range-protection-from-context-menu', 'add-range-protection-from-sheet-bar', 'add-range-protection-from-toolbar', 'add-worksheet-protection', 'change-sheet-protection-from-sheet-bar', 'delete-range-protection', 'delete-range-protection-from-context-menu', 'delete-worksheet-protection', 'delete-worksheet-protection-from-sheet-bar', 'set-protection', 'set-range-protection-from-context-menu', 'set-worksheet-protection', 'set-worksheet-permission-points', 'view-sheet-permission-from-context-menu', 'view-sheet-permission-from-sheet-bar', 'copy-sheet', 'delete-range-move-left', 'delete-range-move-left-confirm', 'delete-range-move-up', 'delete-range-move-up-confirm', 'insert-range-move-down', 'insert-range-move-down-confirm', 'insert-range-move-right', 'insert-range-move-right-confirm', 'move-cols', 'move-rows', 'insert-defined-name', 'set-defined-name', 'remove-defined-name', 'add-average-conditional-rule', 'add-color-scale-conditional-rule', 'add-conditional-rule', 'add-data-bar-conditional-rule', 'add-duplicate-values-conditional-rule', 'add-icon-set-conditional-rule', 'add-number-conditional-rule', 'add-rank-conditional-rule', 'add-text-conditional-rule', 'add-time-period-conditional-rule', 'add-uniqueValues-conditional-rule', 'clear-range-conditional-rule', 'clear-worksheet-conditional-rule', 'delete-conditional-rule', 'move-conditional-rule', 'set-conditional-rule', 'set-gridlines-color', 'set-overline', 'set-shrink-to-fit', 'set-tab-color', 'set-worksheet-hidden', 'set-worksheet-show', 'set-worksheet-range-theme-style', 'register-worksheet-range-theme-style', 'remove-worksheet-range-theme-style', 'unregister-worksheet-range-theme-style', 'split-text-to-columns', 'reorder-range', 'toggle-cell-checkbox'].map(x => `sheet.command.${x}`);
const HIDE = [...OFF, 'sheet.contextMenu.permission', 'sheet.menu.conditional-formatting', 'sheet.menu.quick-dropdown', 'sheet.menu.quick-date', 'sheet.menu.cell-insert', 'sheet.menu.delete', 'sheet.operation.open.conditional.formatting.panel', 'data-validation.command.insert-quick-rule', 'sheet.command.set-text-rotation', 'sheet.menu.set-text-rotation', 'sheet.command.move-range-confirm', 'ui.operation.open-watermark-panel', 'sheet.menu.sheets-sort', 'sheet.menu.set-range-theme-style', 'sheet.command.set-range-theme-style', 'univer.command.undo', 'univer.command.redo'];
/* Plainer words for the panel where people set what a cell can hold. */
const RULE_WORDS = { 'sheets-data-validation-ui': { title: 'What cells can hold', operators: { legal: 'Any' }, panel: { title: 'What cells can hold', addTitle: 'What these cells can hold', removeAll: 'Remove all', add: 'Add a rule', range: 'Cells', type: 'They can hold', options: 'If something else is typed', operator: 'Limit', formulaPlaceholder: 'A value or a formula', valuePlaceholder: 'A value', showWarning: 'Allow it, with a warning', rejectInput: 'Don’t allow it', messageInfo: 'Message', showInfo: 'Show a message', rangeError: 'Choose some cells', allowBlank: 'They can be blank' }, list: { title: 'Dropdown', options: 'Choices', customOptions: 'Typed here', refOptions: 'From cells' } },
  'sheets-data-validation': { ruleName: { legal: 'Any {0}' }, date: { ruleName: { legal: 'Any date' }, errorMsg: { legal: 'Enter a date' } }, custom: { title: 'Whatever a formula allows' }, list: { name: 'One of a list', error: 'Choose one from the list' }, decimal: { title: 'Number' }, whole: { title: 'Whole number' } } };
const over = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === 'object' ? over(a[k] || {}, v) : v; return o; };
const QUIET = new Set(['sheet.mutation.data-validation-formula-mark-dirty', 'sheet.mutation.conditional-formatting-formula-mark-dirty', 'sheet.mutation.set-worksheet-row-auto-height', 'sheet.mutation.mark-dirty-filter-change', 'sheet.mutation.empty', 'sheet.mutation.set-worksheet-row-is-auto-height']);

export function start(container, { dark = false, onChange, onSelect, onRefuse, allow = () => null, onSheet, onScroll, onStep = () => false }) {
  const { univer, univerAPI: api } = createUniver({
    locale: LocaleType.EN_US, locales: { [LocaleType.EN_US]: over(mergeLocales(en, dv, cf), RULE_WORDS) }, theme: greenTheme, darkMode: dark,
    presets: [UniverSheetsCorePreset({ container, header: true, toolbar: true, ribbonType: 'simple', formulaBar: true, footer: { sheetBar: true, statisticBar: true, menus: false, zoomSlider: true }, menu: Object.fromEntries(HIDE.map(id => [id, { hidden: true }])), sheets: { disableForceStringAlert: true, disableForceStringMark: true }, formula: { initialFormulaComputing: 1 } }), UniverSheetsDataValidationPreset({ showEditOnDropdown: false, showSearchOnDropdown: false }), UniverSheetsConditionalFormattingPreset()]
  });
  let wb = null, moves = {}, ruled = {}, touched = new Set(), quiet = 0, looks = [], marks = new Map(), glow = null, hooked = false;
  /* Tick boxes and pick-several lists only exist in this grid. An Excel file can't hold them, so they aren't offered. Dropdowns come first. */
  const onlyExcelRules = () => { const reg = univer.__getInjector().get(DataValidatorRegistryService), l = reg.getValidatorsByScope('sheet') || []; for (const id of ['checkbox', 'listMultiple', 'any']) { const i = l.findIndex(v => v.id === id); if (i >= 0) l.splice(i, 1); } const list = reg.getValidatorItem('list'); if (list) { list.order = 1; list.optionsInput = undefined; } };
  const idOf = name => wb?.getSheets().find(s => s.getSheetName() === name)?.getSheetId(), sheet = name => wb?.getSheets().find(s => s.getSheetName() === name), inside = (name, r, c) => { const s = sheet(name); return s && r >= 0 && c >= 0 && r < s.getMaxRows() && c < s.getMaxColumns() ? s : null; };

  /* Univer only watches the merged cells of the first workbook it opens, and of the sheet in front. Saying which sheet is in front again makes it watch this one, so merged cells grow when a row goes in the middle. */
  const follow = name => { const s = sheet(name); if (s) hush(() => api.syncExecuteCommand('sheet.operation.set-worksheet-active', { unitId: wb.getId(), subUnitId: s.getSheetId() })); };
  let into = false; const inFront = (name, fn) => { const was = active(); if (name !== was) follow(name); try { return fn(); } finally { if (name !== was) follow(was); } };

  api.addEvent(api.Event.BeforeCommandExecute, e => {
    if (!wb || quiet) return; if (OFF.includes(e.id)) { e.cancel = true; return; }
    /* With SheetMD on, undo covers both files, so it isn't left to the grid. */
    if (/^univer\.command\.(undo|redo)$/.test(e.id) && !wb.isCellEditing() && onStep(e.id.endsWith('undo') ? -1 : 1)) { e.cancel = true; return; }
    /* A new rule starts as a dropdown, as that's what most people are after. */
    if (e.id === 'sheet.command.addDataValidation' && e.params?.rule?.type === 'decimal' && e.params.rule.formula1 === '100') Object.assign(e.params.rule, { type: 'list', operator: undefined, formula1: 'Option 1,Option 2', showDropDown: true, renderMode: 0, showErrorMessage: true, errorStyle: 1 });
    if (!/^sheets?\.command\./.test(e.id)) return; const s = wb.getActiveSheet(), r = e.params?.range || (Array.isArray(e.params?.ranges) && e.params.ranges[0]) || s?.getActiveRange()?.getRange(), why = allow(e.id.replace(/^sheets?\.command\./, ''), { sheet: s?.getSheetName(), sheetId: e.params?.subUnitId || e.params?.sheetId || s?.getSheetId(), range: r, params: e.params, name: id => wb.getSheets().find(x => x.getSheetId() === id)?.getSheetName() }); if (why) { e.cancel = true; onRefuse?.(why); }
  });
  api.addEvent(api.Event.CommandExecuted, e => {
    if (!wb) return; const p = e.params || {}, id = p.subUnitId;
    if (e.id === 'sheet.operation.set-selections') { const c = where(); if (c) onSelect?.(c); return; }
    if (/^sheet\.operation\.(set-scroll|set-zoom-ratio)$/.test(e.id)) { onScroll?.(); return; } if (e.id === 'sheet.operation.set-worksheet-active') { onSheet?.(active()); return; }
    /* Rules for what a cell can hold. Ones that only moved with their rows aren't changes. */
    if (/^data-validation\.mutation\./.test(e.id)) { if (quiet || p.source === 'patched' || p.unitId !== wb.getId()) return; for (const u of [p.ruleId, p.rule].flat().filter(Boolean)) (ruled[id] ||= new Set()).add(u.uid || u); touched.add(id); onChange?.('edit'); return; }
    if (!/^sheet\.mutation\./.test(e.id) || QUIET.has(e.id) || p.unitId && p.unitId !== wb.getId()) return;
    const g = p.range, add = (axis, kind, at, n) => { const m = { axis, kind, at, n, ...(into && kind === 'insert' ? { into } : {}) }; (moves[id] ||= []).push(m); looks = looks.map(t => t.id === id ? { ...t, g: m.into && m.at === t.g.c ? { ...t.g, c2: t.g.c2 + n } : shift(t.g, [m]) } : t).filter(t => t.g); };
    if (e.id === 'sheet.mutation.insert-row') add('r', 'insert', g.startRow, g.endRow - g.startRow + 1); else if (e.id === 'sheet.mutation.remove-rows') add('r', 'remove', g.startRow, g.endRow - g.startRow + 1); else if (e.id === 'sheet.mutation.insert-col') add('c', 'insert', g.startColumn, g.endColumn - g.startColumn + 1); else if (e.id === 'sheet.mutation.remove-col') add('c', 'remove', g.startColumn, g.endColumn - g.startColumn + 1);
    if (id) touched.add(id); if (e.options?.applyFormulaCalculationResult && !loaded) return; if (!quiet) onChange?.(e.options?.applyFormulaCalculationResult || e.options?.fromFormula ? 'sums' : 'edit');
  });
  let loaded = false;

  /* Colours from an Excel table's style go under the cell's own. Marks for waiting edits go on top. Neither is saved into the cells. */
  function hook() {
    if (hooked) return; hooked = true; onlyExcelRules();
    /* Univer reads every date the American way round. A date typed here is read the way this person writes them. */
    univer.__getInjector().get(SheetInterceptorService).writeCellInterceptor.intercept(AFTER_CELL_EDIT, { id: 'sheetmd-dates', priority: 1000, handler: (cell, at, next) => { const s = cell?.p?.body?.dataStream?.replace(/\r\n$/, '') ?? cell?.v, iso = typeof s === 'string' && isoDate(s); return next(iso ? { ...cell, v: iso, t: undefined, p: null } : cell); } });
    univer.__getInjector().get(SheetInterceptorService).intercept(INTERCEPTOR_POINT.CELL_CONTENT, { id: 'sheetmd', priority: 90, handler: (cell, pos, next) => {
      const { row: r, col: c, subUnitId: id } = pos; let out = cell;
      for (const t of looks) if (t.id === id && r >= t.g.r && r <= t.g.r2 && c >= t.g.c && c <= t.g.c2 && t.look) { const k = t.look, head = t.heads && r === t.g.r, odd = (r - t.g.r - 1) % 2 === 0, bg = head ? k.head.bg : t.bands && odd ? k.band : k.plain, line = head ? k.head.line : k.line, cl = head ? k.head.cl : k.text; out = { ...out, themeStyle: { ...(bg ? { bg: { rgb: bg } } : {}), ...(cl ? { cl: { rgb: cl } } : {}), ...(head ? { bl: 1 } : {}), ...(line ? { bd: { b: { s: 1, cl: { rgb: line } } } } : {}) } }; break; }
      const m = marks.get(`${id}/${r}/${c}`); if (m) out = { ...out, markers: { tr: { color: m, size: 9 } }, interceptorStyle: { ...out?.interceptorStyle, bg: { rgb: tintOf(m, api._sheetmdDark) } } }; return next(out);
    } });
  }
  const where = () => { const s = wb?.getActiveSheet(), r = s?.getActiveRange()?.getRange(); return r ? { sheet: s.getSheetName(), r: r.startRow, c: r.startColumn, r2: r.endRow, c2: r.endColumn } : null; }, active = () => wb?.getActiveSheet()?.getSheetName();
  const hush = fn => { quiet++; try { return fn(); } finally { quiet--; } }, redraw = () => { try { wb?.getActiveSheet()?.refreshCanvas(); } catch { /* not drawn yet */ } };
  api._sheetmdDark = dark;

  return {
    api, univer,
    load(snapshot, tables = [], open) {
      loaded = false; glow?.dispose?.(); glow = null; hush(() => { if (wb) api.disposeUnit(wb.getId()); }); moves = {}; ruled = {}; touched = new Set(); looks = tables; marks = new Map();
      hush(() => { wb = api.createWorkbook({ ...snapshot, id: `wb${Date.now().toString(36)}` }); }); hook(); if (open && open !== active()) { const s = sheet(open); if (s) hush(() => wb.setActiveSheet(s)); } follow(active()); setTimeout(() => { loaded = true; redraw(); }, 60);
    },
    close() { hush(() => { if (wb) api.disposeUnit(wb.getId()); }); wb = null; },
    get open() { return !!wb; }, get tableList() { return looks; }, get moves() { return moves; }, get ruled() { return ruled; }, get touched() { return touched; }, active, where, sheets: () => wb?.getSheets().map(s => s.getSheetName()) || [],
    snapshot: () => wb.save(), tables(t) { looks = t; redraw(); },
    show(name) { const s = sheet(name); if (s && name !== active()) wb.setActiveSheet(s); },
    cell: (name, r, c) => inside(name, r, c)?.getRange(r, c).getCellData() || null, style: (name, r, c) => inside(name, r, c)?.getRange(r, c).getCellStyleData() || null, editing: () => !!wb?.isCellEditing(),
    /* cells: [{ r, c, cell }], with Univer's cell format. Kept in the undo list, so Ctrl+Z takes it back. */
    put(name, cells) { const s = sheet(name), far = Math.max(-1, ...cells.map(x => x.r)); quiet++; try { if (far >= s.getMaxRows()) s.setRowCount(far + 20); for (const { r, c, cell } of cells) s.getRange(r, c).setValue(cell); } finally { quiet--; } if (cells.length) touched.add(s.getSheetId()); },
    async insertRow(name, after) { const s = sheet(name); quiet++; try { if (after + 1 >= s.getMaxRows()) s.setRowCount(after + 20); inFront(name, () => s.insertRowsAfter(after, 1)); } finally { quiet--; } },
    /* The new column joins the table that starts there. Without this it would sit just outside it. */
    async insertCol(name, at) { const s = sheet(name); quiet++; into = true; try { inFront(name, () => s.insertColumnsBefore(at, 1)); } finally { quiet--; into = false; } },
    idOf, async deleteRow(name, r) { const s = sheet(name); quiet++; try { inFront(name, () => s.deleteRows(r, 1)); } finally { quiet--; } },
    undo: () => api.undo(), redo: () => api.redo(), quietly: hush,
    lists(name, from, to) { const s = sheet(name); if (!s) return; hush(() => { for (const rule of s.getDataValidations()) { const rs = rule.getRanges(); let hit = false; const next = rs.map(x => { const g = x.getRange(); if (g.endRow !== from) return x; hit = true; return s.getRange(g.startRow, g.startColumn, to - g.startRow + 1, g.endColumn - g.startColumn + 1); }); if (hit) rule.setRanges(next); }
      for (const rule of s.getConditionalFormattingRules?.() || []) if (rule.ranges.some(g => g.endRow === from)) s.setConditionalFormattingRule(rule.cfId, { ...rule, ranges: rule.ranges.map(g => g.endRow === from ? { ...g, endRow: to } : g) }); }); },
    select(name, r, c, reveal = true) { const s = sheet(name); if (!s) return; hush(() => { if (name !== active()) wb.setActiveSheet(s); s.getRange(r, c).activate(); }); if (reveal) { const v = s.getVisibleRange(); if (v && (r < v.startRow || r >= v.endRow || c < v.startColumn || c >= v.endColumn)) s.scrollToCell(Math.max(0, r - 3), Math.max(0, c - 2)); } },
    /* Marks cells that have an edit waiting. list: [{ sheet, r, c, colour }] */
    mark(list) { marks = new Map(list.map(m => [`${idOf(m.sheet)}/${m.r}/${m.c}`, m.colour])); redraw(); },
    /* Where a cell is in the window, or null if it's scrolled out of view. Univer gives positions as if nothing were scrolled or zoomed. */
    rect(name, r, c) {
      if (name !== active()) return null; try { const s = sheet(name), box = (a, b) => s.getRange(a, b).getCellRect(), q = box(r, c), z = s.getZoom() || 1, st = s.getScrollState(), f = s.getFreeze(), R = Math.max(0, f.ySplit || 0), C = Math.max(0, f.xSplit || 0), y = r < R ? 0 : box(R + st.sheetViewStartRow, 0).top + st.offsetY - box(R, 0).top, x = c < C ? 0 : box(0, C + st.sheetViewStartColumn).left + st.offsetX - box(0, C).left;
        const k = [...container.querySelectorAll('canvas')].map(e => e.getBoundingClientRect()).sort((a, b) => b.width * b.height - a.width * a.height)[0], left = k.left + (q.left - x) * z, top = k.top + (q.top - y) * z, right = left + q.width * z, bottom = top + q.height * z; return top < k.top + (r < R ? 0 : box(R, 0).top * z) - 4 || left < k.left - 4 || top > k.bottom - 10 || left > k.right - 10 ? null : { left, top, right, bottom, width: right - left, height: bottom - top }; } catch { return null; }
    },
    dark(on) { api._sheetmdDark = on; api.toggleDarkMode(on); redraw(); }, redraw, focus() { container.querySelector?.('canvas')?.focus(); }
  };
}
const tintOf = (hex, dark) => { const n = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), k = dark ? .72 : .84, to = 255; return '#' + n.map(v => Math.round(v + (to - v) * k).toString(16).padStart(2, '0')).join(''); };
