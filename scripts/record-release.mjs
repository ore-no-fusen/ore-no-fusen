import { execFileSync } from 'node:child_process';
import { getWebDeployment } from './sync-release-inventory.mjs';

const version = process.argv[2];
if (version && !/^\d+\.\d+\.\d+\.\d+$/.test(version)) throw new Error('MSIX版が不正です');
const run = (file, args, input) => execFileSync(file, args, { input, encoding: 'utf8', timeout: 150000 }).trim();
if (!process.env.VERCEL_TOKEN) {
  const cli = ['--yes', 'vercel@69.8.0', 'whoami'];
  if (process.platform === 'win32') run('cmd.exe', ['/d', '/c', 'npx.cmd', ...cli]);
  else run('npx', cli);
}
for (let attempt = 0; attempt < 2; attempt++) {
  const web = await getWebDeployment();
  console.log('本番', web.id, web.apiVersion, web.pwaVersion, 'Preview', web.previewDeployment.id);
  const inputs = { verified_web: JSON.stringify(web), store_msix_version: version ?? '' };
  const repo = 'ore-no-fusen/ore-no-fusen';
  const url = run('gh', ['workflow', 'run', 'release-inventory.yml', '-R', repo, '--ref', 'main', '--json'], JSON.stringify(inputs));
  console.log(url);
  const id = url.match(/actions\/runs\/(\d+)/)?.[1];
  if (!id) throw new Error('実行IDを確認できません。GitHub Actionsを確認してください');
  run('gh', ['run', 'watch', id, '-R', repo, '--exit-status', '--interval', '5']);
  const data = JSON.parse(run('gh', ['api', 'repos/' + repo + '/contents/scripts/release-inventory.json?ref=release-inventory', '-H', 'Accept: application/vnd.github.raw+json']));
  const current = data.snapshots[0].components;
  const find = name => current.find(c => c.name === name);
  const matches = (name, deployment) => find(name)?.revision === deployment.sha.slice(0, 8) + ' / ' + deployment.id;
  const live = await getWebDeployment();
  if (live.id !== web.id || live.previewDeployment.id !== web.previewDeployment.id) {
    if (attempt === 0) {
      console.log("配信が切り替わったため再照合します");
      continue;
    }
    throw new Error("配信が再度切り替わりました。安定後に再実行してください");
  }
  if (
      !['Vercel API', '公開Web・Web共有', 'iPhoneビューア・Service Worker'].every(name => matches(name, live)) ||
      !matches('Vercel検証環境', live.previewDeployment) || find('Vercel API').version !== '会員API ' + live.apiVersion ||
      find('iPhoneビューア・Service Worker').version !== live.pwaVersion ||
      (version && !find('Windowsアプリ').version.endsWith('MSIX ' + version))) {
    throw new Error('現在の配信と台帳が一致しません。再実行してください');
  }
  console.log('共有台帳を再照合しました', data.snapshots[0].id);
  break;
}
