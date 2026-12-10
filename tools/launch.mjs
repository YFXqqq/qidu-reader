import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = 'http://localhost:4174/';
const openBrowser = () => {
  if (process.argv.includes('--no-open')) return;
  const opener = spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore' });
  opener.on('error', () => console.log(`请在浏览器打开 ${url}`));
  opener.unref();
};
async function status() {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
    const html = await response.text();
    return html.includes('栖读') && html.includes('/assets/') ? 'qidu' : 'occupied';
  } catch { return 'closed'; }
}
const initial = await status();
if (initial === 'qidu') {
  console.log(`栖读已经在运行，直接打开 ${url}`);
  openBrowser();
} else if (initial === 'occupied') {
  console.error('4174 端口正被其他程序使用，请先结束该程序或联系开发者调整预览端口。');
  process.exitCode = 1;
} else {
  const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '0.0.0.0', '--port', '4174', '--strictPort'], { cwd: root, windowsHide: true, stdio: 'inherit' });
  let failed = false;
  server.on('error', error => { failed = true; console.error(`启动失败：${error.message}`); process.exitCode = 1; });
  server.on('exit', code => { failed = true; process.exitCode = code ?? 0; });
  process.on('SIGINT', () => server.kill());
  process.on('SIGTERM', () => server.kill());
  let ready = false;
  for (let attempt = 0; attempt < 40 && !failed; attempt++) {
    if (await status() === 'qidu') { ready = true; break; }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  if (ready) { console.log('书房已打开。关闭此窗口可停止本地预览。'); openBrowser(); }
  else if (!failed) { console.error('预览启动超时，请检查上方提示。'); server.kill(); process.exitCode = 1; }
}
