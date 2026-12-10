// Direct JVM arguments preserve Chinese paths on Windows; Gradle's worker argument
// files otherwise use an incompatible encoding on this workstation.
import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const javaHome = process.env.QIDU_JAVA_HOME || process.env.JAVA_HOME || 'D:/Android/jdk21';
const cache = path.join(process.env.GRADLE_USER_HOME || path.join(homedir(), '.gradle'), 'caches/modules-2/files-2.1');
async function jar(directory, name) {
  const location = path.join(cache, directory);
  for (const item of await readdir(location, { withFileTypes: true })) {
    if (!item.isDirectory()) continue;
    if ((await readdir(path.join(location, item.name))).includes(name)) return path.join(location, item.name, name);
  }
  throw new Error(`缺少本地测试依赖：${name}`);
}
const classpath = [
  path.join(root, 'android/app/build/intermediates/javac/releaseUnitTest/compileReleaseUnitTestJavaWithJavac/classes'),
  path.join(root, 'android/app/build/intermediates/runtime_app_classes_jar/release/bundleReleaseClassesToRuntimeJar/classes.jar'),
  await jar('junit/junit/4.13.2', 'junit-4.13.2.jar'),
  await jar('org.hamcrest/hamcrest-core/1.3', 'hamcrest-core-1.3.jar'),
].join(path.delimiter);
await new Promise((resolve, reject) => {
  const child = spawn(path.join(javaHome, 'bin/java.exe'), ['-Dfile.encoding=UTF-8', '-cp', classpath, 'org.junit.runner.JUnitCore', 'com.qidu.reader.SpeechTextTest'], { windowsHide: true, stdio: 'inherit' });
  child.on('error', reject);
  child.on('exit', code => code === 0 ? resolve() : reject(new Error(`安卓朗读单元测试失败：${code}`)));
});
