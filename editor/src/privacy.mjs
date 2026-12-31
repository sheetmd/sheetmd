/* What happens to a person's files, said plainly: a line at the top that opens into a short list, and a checklist
   before the first file goes in. The words are true of this build. If the page's rules change, change them too. */
import { h, icon, dialog } from './ui.mjs';

const out = (href, words) => h('a', { href, target: '_blank', rel: 'noopener' }, words, h('span', { class: 'ext', 'aria-hidden': 'true' }, ' ↗'));
const HOW = 'https://sheetmd.org/docs/private-link/', CODE = 'https://github.com/sheetmd/sheetmd/tree/main/editor';
/* Raise this when the checklist says something new, and everyone is asked once more. */
const ASKED = 1;

const WEB = {
  line: 'Your files stay in this browser. SheetMD never receives, stores or shares them.',
  facts: () => [
    ['A copy stays in this browser', 'Until you delete it here. Anyone who uses the same browser profile can open it.'],
    ['The page comes from our website', ['It’s sent again on each visit, so you’re trusting that sheetmd.org hasn’t been changed or hacked. ', out(CODE, 'The code is public'), '.']],
    ['Our web host sees the visit', 'Cloudflare sees that somebody opened this page, as with any website. It never sees your files.'],
    ['Other tools may see this page', 'Some browser extensions and AI tools can read whatever is open. What an AI reads goes to the company that runs it.'],
    ['Is it confidential?', ['Open the workbook from your own computer instead, with no website involved. ', out(HOW, 'How to do that')]]
  ]
};
const HERE = {
  line: 'In their own folder on this computer. No website is involved.',
  facts: () => [
    ['Save changes the real files', 'The workbook and its text are saved together, or not at all. An earlier copy of the workbook is kept beside it.'],
    ['The link only works here', 'It opens on this computer and reaches this workbook and its text files, nothing else in the folder. It closes 10 minutes after you shut the page.'],
    ['Your name is recorded', 'The workbook’s history keeps your name and this computer’s name with each change. Anyone you send the workbook to can see them.'],
    ['Your AI tool is separate', 'Whatever it reads from the workbook goes to the company that runs it.']
  ]
};

export function privacy({ files, el, button }) {
  const T = WEB; let open = false;
  const draw = () => {
    const shown = open || !files.get('hid:note'); el.hidden = !shown; button.setAttribute('aria-expanded', String(shown && open)); if (!shown) return el.replaceChildren();
    const more = h('button', { type: 'button', class: 'lk', 'aria-expanded': String(open), 'aria-controls': 'noteMore', onclick: () => { open = !open; draw(); el.querySelector('.lk')?.focus(); } }, open ? 'Show less' : 'What to know');
    el.replaceChildren(h('div', { class: 'n1' }, icon('lock', 14), h('p', {}, T.line, open ? null : h('span', { 'aria-hidden': 'true' }, '*')), more, h('button', { type: 'button', class: 'ib', title: 'Hide', 'aria-label': 'Hide this message', onclick: () => { open = false; files.set('hid:note', 1); draw(); button.focus(); } }, icon('x', 13))),
      open ? h('dl', { id: 'noteMore' }, T.facts().map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b)))) : '');
  };
  button.addEventListener('click', () => { open = !open; draw(); }); draw(); return { draw };
}

/* Opened from this computer there's no message on the page. It's in the settings. */
export const whereFiles = () => dialog({ title: 'Where your files are', buttons: [{ label: 'Close', main: true }], onopen: d => d.classList.add('facts'), body: () => [h('p', {}, HERE.line), h('dl', {}, HERE.facts().map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b))))] });

/* Asked once, before somebody's own files go in. Every box has to be ticked. Resolves true when it's fine to carry on. */
let asking = null;
export function agree(files) {
  if (files.local || files.get('agreed') >= ASKED) return Promise.resolve(true); if (asking) return asking; let go; const box = [], ready = () => { go.disabled = !box.every(b => b.checked); };
  const tick = (b, small) => { const i = h('input', { type: 'checkbox', onchange: ready }); box.push(i); return h('label', { class: 'chk' }, i, h('span', {}, h('b', {}, b), h('small', {}, small))); };
  return asking = dialog({ title: 'Before you use your own files', buttons: [{ label: 'Cancel' }, { label: 'Continue', main: true, run: () => box.every(b => b.checked) }], onopen: d => { go = d.querySelector('footer .main'); d.classList.add('ticks'); ready(); box[0].focus(); }, body: () => [h('p', {}, 'Tick each one to show you’ve read it. You’ll only be asked once.'),
    tick('My files stay in this browser', 'SheetMD never receives them.'),
    tick('Other people could open them here', 'Anyone who uses this browser profile can, until I delete them.'),
    tick('I’m working on copies', 'I’ll download them to keep my changes. Clearing browsing data deletes them.'),
    tick('This page comes from a website', 'Its owner could change it, and some browser extensions and AI tools can read what’s on it.'),
    h('p', { class: 'hint' }, 'Confidential file? ', out(HOW, 'Open it from your own computer instead'))] }).then(ok => { asking = null; if (ok) files.set('agreed', ASKED); return !!ok; });
}
