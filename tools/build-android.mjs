import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { randomBytes, createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const android = path.join(root, 'android');
const javaHome = process.env.QIDU_JAVA_HOME || (existsSync('D:/Android/jdk21/bin/java.exe') ? 'D:/Android/jdk21' : process.env.JAVA_HOME);
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || 'D:/Android/Sdk';
if (!javaHome || !existsSync(path.join(javaHome, 'bin/java.exe')) || !existsSync(path.join(sdk, 'platforms/android-36/android.jar'))) {
  throw new Error('请安装 JDK 21 和 Android 36 SDK，并设置 QIDU_JAVA_HOME / ANDROID_HOME。');
}
const env = { ...process.env, JAVA_HOME: javaHome, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk };
function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, stdio: 'inherit', windowsHide: true, ...options });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`构建步骤失败（退出码 ${code}）。请查看上方信息。`)));
  });
}

await writeFile(path.join(android, 'local.properties'), `sdk.dir=${sdk.replaceAll('\\', '/').replaceAll(':', '\\:')}\n`);
const keyPath = path.join(android, 'keystore/qidu-release.p12');
const propertiesPath = path.join(android, 'signing.properties');
if (existsSync(keyPath) !== existsSync(propertiesPath)) throw new Error('本地签名资料不完整。请恢复原有签名文件，不要重新生成密钥，以免无法覆盖升级。');
if (!existsSync(keyPath)) {
  await mkdir(path.dirname(keyPath), { recursive: true });
  const password = randomBytes(32).toString('base64url');
  console.log('首次构建：创建本地应用签名。请保留 android/keystore 与 android/signing.properties。');
  await run(path.join(javaHome, 'bin/keytool.exe'), [
    '-genkeypair', '-noprompt', '-storetype', 'PKCS12', '-keystore', keyPath,
    '-storepass:env', 'QIDU_LOCAL_SIGN_PASSWORD', '-keypass:env', 'QIDU_LOCAL_SIGN_PASSWORD',
    '-alias', 'qidu-reader', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10950',
    '-dname', 'CN=Qidu Reader, OU=Personal App, O=Qidu, C=CN',
  ], { env: { ...env, QIDU_LOCAL_SIGN_PASSWORD: password } });
  await writeFile(propertiesPath, `storeFile=keystore/qidu-release.p12\nstorePassword=${password}\nkeyAlias=qidu-reader\nkeyPassword=${password}\n`, { mode: 0o600 });
}

await run(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-b']);
await run(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build']);
await run(process.execPath, [path.join(root, 'tools/build-sw.mjs')]);
await run(process.execPath, [path.join(root, 'node_modules/@capacitor/cli/bin/capacitor'), 'sync', 'android']);
const nativeIndexPath = path.join(android, 'app/src/main/assets/public/index.html');
const index = await readFile(nativeIndexPath, 'utf8');
await writeFile(nativeIndexPath, index.replace('viewport-fit=cover', 'viewport-fit=contain'));
let cachedLauncher;
const dists = path.join(process.env.GRADLE_USER_HOME || path.join(homedir(), '.gradle'), 'wrapper/dists');
for (const variant of ['bin', 'all']) {
  const directory = path.join(dists, `gradle-8.14.3-${variant}`);
  if (!existsSync(directory)) continue;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const launcher = path.join(directory, entry.name, 'gradle-8.14.3/lib/gradle-gradle-cli-main-8.14.3.jar');
    if (entry.isDirectory() && existsSync(launcher)) { cachedLauncher = launcher; break; }
  }
  if (cachedLauncher) break;
}
const gradleArguments = cachedLauncher
  ? ['-jar', cachedLauncher]
  : ['-classpath', path.join(android, 'gradle/wrapper/gradle-wrapper.jar'), 'org.gradle.wrapper.GradleWrapperMain'];
await run(path.join(javaHome, 'bin/java.exe'), ['-Dfile.encoding=UTF-8', ...gradleArguments,
  ':app:assembleRelease', ':app:compileReleaseUnitTestJavaWithJavac', ':app:bundleReleaseClassesToRuntimeJar', ':app:lintRelease', '--no-daemon', '--console=plain',
], { cwd: android });
await run(process.execPath, [path.join(root, 'tools/test-native.mjs')]);

const output = path.join(root, 'release');
await mkdir(output, { recursive: true });
const apk = path.join(output, `栖读-${version}-安卓体验版.apk`);
await copyFile(path.join(android, 'app/build/outputs/apk/release/app-release.apk'), apk);
const contents = await readFile(apk);
const sha256 = createHash('sha256').update(contents).digest('hex');
await writeFile(path.join(output, 'SHA256SUMS.txt'), `${sha256}  ${path.basename(apk)}\n`);
await run(process.execPath, [path.join(root, 'tools/verify-apk.mjs'), apk]);
console.log(`\n安卓体验版已生成：${apk}\n大小：${(contents.length / 1024 / 1024).toFixed(2)} MB\nSHA-256：${sha256}`);
