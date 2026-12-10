import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFile, readFile, unlink, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const apk = path.resolve(process.argv[2] || path.join(root, `release/栖读-${version}-安卓体验版.apk`));
const javaHome = process.env.QIDU_JAVA_HOME || process.env.JAVA_HOME || 'D:/Android/jdk21';
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || 'D:/Android/Sdk';
const buildTools = path.join(sdk, 'build-tools/36.0.0');
function capture(command, args, cwd = root) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, windowsHide: true });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk.toString('utf8'); });
    child.stderr.on('data', chunk => { output += chunk.toString('utf8'); });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve(output) : reject(new Error(output || `验证失败：${code}`)));
  });
}
async function inspectAPK(args) {
  // Windows aapt expects UTF-8 arguments but receives the legacy code page for Chinese paths.
  const name = `qidu-check-${randomBytes(6).toString('hex')}.apk`;
  const temporary = path.join(path.dirname(apk), name);
  await copyFile(apk, temporary);
  try { return await capture(path.join(buildTools, 'aapt.exe'), [...args, name], path.dirname(apk)); }
  finally { await unlink(temporary); }
}
const signature = await capture(path.join(javaHome, 'bin/java.exe'), ['-jar', path.join(buildTools, 'lib/apksigner.jar'), 'verify', '--verbose', '--print-certs', apk]);
assert.match(signature, /Verifies/);
assert.match(signature, /Verified using v2 scheme.*true/);
const badging = await inspectAPK(['dump', 'badging']);
assert.match(badging, /package: name='com\.qidu\.reader'/);
assert.equal(badging.match(/versionName='([^']+)'/)?.[1], version);
assert.match(badging, /sdkVersion:'26'/);
assert.match(badging, /targetSdkVersion:'36'/);
assert.doesNotMatch(badging, /application-debuggable/);
assert.match(badging, /launchable-activity: name='com\.qidu\.reader\.MainActivity'/);
const permissions = await inspectAPK(['dump', 'permissions']);
assert.match(permissions, /android\.permission\.FOREGROUND_SERVICE_MEDIA_PLAYBACK/);
assert.match(permissions, /android\.permission\.WAKE_LOCK/);
assert.doesNotMatch(permissions, /android\.permission\.(?:READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|MANAGE_EXTERNAL_STORAGE|READ_MEDIA_IMAGES|READ_MEDIA_VIDEO|READ_MEDIA_AUDIO|CAMERA|RECORD_AUDIO|ACCESS_FINE_LOCATION|READ_CONTACTS)/);

const zip = await JSZip.loadAsync(await readFile(apk));
const config = JSON.parse(await zip.file('assets/capacitor.config.json').async('string'));
assert.equal(config.appId, 'com.qidu.reader');
assert.equal(config.appName, '栖读');
assert.equal(config.server?.url, undefined, 'App must load bundled resources, not a development server.');
assert.equal(config.android.minWebViewVersion, 108);
const html = await zip.file('assets/public/index.html').async('string');
const latestHTML = await readFile(path.join(root, 'dist/index.html'), 'utf8');
assert.match(html, /viewport-fit=contain/);
const assets = [...latestHTML.matchAll(/(?:src|href)="(\/assets\/[^\"]+)"/g)].map(match => match[1]);
assert(assets.length >= 2);
for (const asset of assets) {
  assert(html.includes(asset), 'APK contains an outdated frontend build.');
  const embedded = await zip.file(`assets/public${asset}`).async('nodebuffer');
  assert.deepEqual(embedded, await readFile(path.join(root, 'dist', asset.slice(1))));
}
const dexFiles = Object.values(zip.files).filter(file => /^classes\d*\.dex$/.test(file.name));
const requiredClasses = ['ReaderScreenPlugin', 'ReadAloudPlugin', 'ReadAloudService', 'SpeechSettings'];
const embeddedClasses = new Set();
for (const dex of dexFiles) {
  const buffer = await dex.async('nodebuffer');
  for (const name of requiredClasses) if (buffer.includes(Buffer.from(`com/qidu/reader/${name}`))) embeddedClasses.add(name);
}
for (const name of requiredClasses) assert(embeddedClasses.has(name), `Native class is missing: ${name}`);

const report = `栖读 ${version} 安卓体验版 · 安装包检查\n\n通过：APK v2 签名验证\n通过：应用包名 com.qidu.reader，版本 ${version}\n通过：最低 Android API 26，目标 API 36\n通过：发布构建，不可调试\n通过：未声明全盘文件读取、相机、麦克风、定位或通讯录权限\n通过：内置最新网页资源，不依赖电脑或开发服务器\n通过：阅读屏幕插件、听书服务与加密语音设置已编入安装包\n通过：后台媒体播放和保持播放所需权限已声明\n\n${signature}\n${permissions}\n尚未连接安卓设备，未执行真机安装与运行测试。在线朗读未配置服务账号，未执行真实合成测试。\n`;
await writeFile(path.join(path.dirname(apk), '安装包检查.txt'), report);
console.log('安装包检查通过：签名、版本、权限、内置资源与本地阅读插件。');
