/* A comment from the private link, put on the pull request for the branch the workbook is on.
   It goes through GitHub's own "gh" program, signed in as the person, and only when they press Post. */
import { spawn } from 'node:child_process';

export const gh = (dir, args, input = '') => new Promise((ok, no) => {
  const p = spawn('gh', args, { cwd: dir, windowsHide: true, timeout: 20000 }); let out = '', err = '';
  p.stdout.on('data', x => out += x); p.stderr.on('data', x => err += x); p.on('error', no); p.on('close', code => code ? no(Error(err.trim() || `gh stopped with ${code}.`)) : ok(out)); p.stdin.on('error', () => {}); p.stdin.end(input);
});
/* null where there's no gh, no repository or no open pull request. */
export async function findPr(dir, run = gh) {
  try {
    const pr = JSON.parse(await run(dir, ['pr', 'view', '--json', 'number,url,state'])); if (pr.state !== 'OPEN') return null;
    const repo = JSON.parse(await run(dir, ['repo', 'view', '--json', 'nameWithOwner,visibility']));
    return { number: pr.number, url: pr.url, repo: repo.nameWithOwner, visibility: String(repo.visibility).toLowerCase() };
  } catch { return null; }
}
export async function postPr(dir, body, run = gh) {
  const pr = await findPr(dir, run); if (!pr) throw Error('There’s no open pull request for this branch.');
  const out = await run(dir, ['pr', 'comment', String(pr.number), '--body-file', '-'], body);
  return { url: /https:\/\/\S+/.exec(out)?.[0] || pr.url };
}
