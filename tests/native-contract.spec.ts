import { showReaderMenu } from './reader-helpers';
import { test, expect } from '@playwright/test';

// Simulate Capacitor's documented native bridge contract. This is not a device test.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const target = window as any;
    const listeners: Record<string, (data: any) => void> = {};
    const read = (key: string) => JSON.parse(localStorage.getItem(key) || '{}');
    const write = (key: string, value: any) => localStorage.setItem(key, JSON.stringify(value));
    target.androidBridge = {};
    target.__nativeCalls = [];
    target.__emitNative = (event: string, data: any) => listeners[event]?.(data);
    target.Capacitor = {
      Plugins: {},
      PluginHeaders: [
        { name: 'App', methods: [{ name: 'addListener', rtype: 'callback' }, ...['getState', 'minimizeApp', 'removeListener'].map(name => ({ name, rtype: 'promise' }))] },
        { name: 'Preferences', methods: ['get', 'set'].map(name => ({ name, rtype: 'promise' })) },
        { name: 'Filesystem', methods: ['mkdir', 'writeFile', 'rename', 'readdir', 'readFile', 'deleteFile'].map(name => ({ name, rtype: 'promise' })) },
        { name: 'SystemBars', methods: [{ name: 'setStyle', rtype: 'promise' }] },
        { name: 'ReaderScreen', methods: ['setReading', 'setBackground'].map(name => ({ name, rtype: 'promise' })) },
        { name: 'ReadAloud', methods: [{ name: 'addListener', rtype: 'callback' }, ...['getState', 'getConfig', 'saveConfig', 'getVoices', 'openVoiceSettings', 'command', 'removeListener'].map(name => ({ name, rtype: 'promise' }))] },
      ],
      nativeCallback: (_plugin: string, _method: string, args: any, callback: any) => { listeners[args.eventName] = callback; return `listener-${args.eventName}`; },
      nativePromise: async (plugin: string, method: string, args: any) => {
        target.__nativeCalls.push({ plugin, method, args });
        if (plugin === 'ReadAloud') {
          const settings = { provider: 'local', region: 'eastasia', voice: 'zh-CN-XiaoxiaoNeural', localVoice: '', rate: 1, keySet: false, ...read('__speech_config') };
          const state = { status: 'idle', bookId: '', seconds: 0, chapter: 0, offset: 0, text: '', sleepMinutes: 0, ...read('__speech_state') };
          if (method === 'getState') return state;
          if (method === 'getConfig') return settings;
          if (method === 'getVoices') return { voices: [{ id: 'zh-local-test', name: '本地中文音色' }] };
          if (method === 'saveConfig') {
            const updated = { ...settings, ...args, keySet: args.clearKey ? false : !!args.apiKey || settings.keySet };
            delete updated.apiKey; delete updated.clearKey;
            write('__speech_config', updated); return updated;
          }
          if (method === 'command') {
            if (args.action === 'start') {
              const book = JSON.parse(read('__native_files')[`qidu/books/${args.bookId}.json`]);
              Object.assign(state, { bookId: book.id, title: book.title, chapter: args.chapter, offset: args.offset, chapterTitle: book.chapters[args.chapter].title, text: '窗边有一把旧藤椅，椅背被许多个午后磨得光亮。', status: 'playing', provider: settings.provider });
            }
            if (args.action === 'pause') state.status = 'paused';
            if (args.action === 'resume') state.status = 'playing';
            if (args.action === 'stop') state.status = 'idle';
            if (args.action === 'sleep') state.sleepMinutes = args.minutes;
            if (args.action === 'next') { state.chapter++; state.chapterTitle = '下一章'; }
            if (args.action === 'previous') state.chapter = Math.max(0, state.chapter - 1);
            write('__speech_state', state); listeners.speechState?.(state); return {};
          }
          return {};
        }
        if (plugin === 'App') {
          if (method === 'getState') return { isActive: true };
          if (method === 'minimizeApp') target.__minimized = true;
          return {};
        }
        if (plugin === 'Preferences') {
          const preferences = read('__native_prefs');
          if (method === 'get') return { value: preferences[args.key] ?? null };
          if (method === 'set') { preferences[args.key] = args.value; write('__native_prefs', preferences); return {}; }
        }
        if (plugin === 'Filesystem') {
          if (args.directory !== 'DATA' && args.toDirectory !== 'DATA') throw new Error('Books must stay in app-private storage');
          const files = read('__native_files');
          if (method === 'mkdir') {
            if (localStorage.getItem('__native_directory')) throw { code: 'OS-PLUG-FILE-0010' };
            localStorage.setItem('__native_directory', 'created'); return {};
          }
          if (method === 'writeFile') {
            if (target.__failNativeSave) throw { code: 'OS-PLUG-FILE-0013', message: 'No space left on device' };
            files[args.path] = args.data; write('__native_files', files); return {};
          }
          if (method === 'rename') { if (!(args.from in files)) throw new Error('Missing temporary import'); files[args.to] = files[args.from]; delete files[args.from]; write('__native_files', files); return {}; }
          if (method === 'readdir') return { files: Object.keys(files).filter(key => key.startsWith(args.path + '/')).map(key => ({ name: key.split('/').at(-1), type: 'file' })) };
          if (method === 'readFile') { if (!(args.path in files)) throw { code: 'OS-PLUG-FILE-0008' }; return { data: files[args.path] }; }
          if (method === 'deleteFile') { delete files[args.path]; write('__native_files', files); return {}; }
        }
        return {};
      },
    };
  });
  await page.goto('/');
  await expect(page.locator('.book-card')).toHaveCount(5);
  await expect(page.locator('html')).toHaveAttribute('data-platform', 'android');
});

test('安卓存储走应用文件与 Preferences，重启不依赖网页数据库', async ({ page }) => {
  await expect(page.getByText('书籍与记录仅保存在此设备的栖读应用内')).toBeVisible();
  await page.getByRole('button', { name: '导入书籍', exact: true }).click();
  await expect(page.getByLabel('选择书籍文件')).toHaveAttribute('accept', '*/*');
  await page.getByLabel('选择书籍文件').setInputFiles({ name: '手机里的故事.txt', mimeType: 'text/plain', buffer: Buffer.from('第一章 手机书房\n这是保存在应用文件空间里的书籍。\n第二章 远方\n故事还在继续。') });
  await page.getByRole('button', { name: /去书架看看/ }).click();
  await expect(page.locator('.book-card')).toHaveCount(6);
  await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('__native_files')!)).length)).toBe(6);
  await expect.poll(() => page.evaluate(() => !!JSON.parse(localStorage.getItem('__native_prefs') || '{}')['qidu-state-v1'])).toBe(true);
  await page.evaluate(() => localStorage.removeItem('qidu-state-v1'));
  await page.reload();
  await expect(page.locator('.book-card')).toHaveCount(6);
  await page.getByRole('button', { name: '阅读《手机里的故事》' }).click();
  await expect(page.locator('.reader-chapter[data-current=true] p')).toHaveText('这是保存在应用文件空间里的书籍。');
  expect(await page.evaluate(async () => (await indexedDB.databases()).some(db => db.name === 'qidu-local-library'))).toBe(false);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
});

test('安卓生命周期暂停恢复、返回键先关弹窗、阅读亮屏与夜读系统栏', async ({ page }) => {
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await expect(page.locator('.reader-shell')).toHaveClass(/controls-hidden/);
  await page.evaluate(() => (window as any).__emitNative('backButton', {}));
  await expect(page.locator('.reader-shell')).toHaveClass(/controls-visible/);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('qidu-state-v1')!).records['sample-0'].seconds)).toBeGreaterThan(1);
  await expect.poll(() => page.evaluate(() => (window as any).__nativeCalls.some((call: any) => call.plugin === 'ReaderScreen' && call.method === 'setReading' && call.args.enabled))).toBe(true);
  await showReaderMenu(page);
  await page.getByLabel('阅读设置').click();
  await page.getByLabel('夜读背景').click();
  await expect.poll(() => page.evaluate(() => (window as any).__nativeCalls.some((call: any) => call.plugin === 'SystemBars' && call.args.style === 'DARK'))).toBe(true);
  await expect.poll(() => page.evaluate(() => (window as any).__nativeCalls.some((call: any) => call.plugin === 'ReaderScreen' && call.args.color === '#252823'))).toBe(true);
  await page.evaluate(() => (window as any).__emitNative('backButton', {}));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.reader-shell')).toBeVisible();
  await page.evaluate(() => (window as any).__emitNative('appStateChange', { isActive: false }));
  const seconds = await page.evaluate(() => JSON.parse(localStorage.getItem('qidu-state-v1')!).records['sample-0'].seconds);
  await page.waitForTimeout(1400);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('qidu-state-v1')!).records['sample-0'].seconds)).toBe(seconds);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
    (window as any).__emitNative('appStateChange', { isActive: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('qidu-state-v1')!).records['sample-0'].seconds)).toBeGreaterThan(seconds + 0.5);
  await page.evaluate(() => (window as any).__emitNative('backButton', {}));
  await expect(page.locator('.book-card')).toHaveCount(5);
  await expect.poll(() => page.evaluate(() => (window as any).__nativeCalls.filter((call: any) => call.plugin === 'ReaderScreen' && call.method === 'setReading').at(-1).args.enabled)).toBe(false);
  await page.evaluate(() => (window as any).__emitNative('backButton', {}));
  await expect.poll(() => page.evaluate(() => (window as any).__minimized)).toBe(true);
});

test('安卓保存失败与损坏文件有提示，不会清空或重置书房', async ({ page }) => {
  await page.evaluate(() => { (window as any).__failNativeSave = true; });
  await page.getByRole('button', { name: '导入书籍', exact: true }).click();
  await page.getByLabel('选择书籍文件').setInputFiles({ name: '空间不足.txt', mimeType: 'text/plain', buffer: Buffer.from('这是无法保存的书籍。') });
  await expect(page.getByText('书籍未能保存到手机，请检查可用空间后重试。')).toBeVisible();
  await showReaderMenu(page);
  await page.getByRole('button', { name: '返回书架', exact: true }).click();
  await expect(page.locator('.book-card')).toHaveCount(5);
  await page.evaluate(() => {
    const files = JSON.parse(localStorage.getItem('__native_files')!);
    files['qidu/books/sample-0.json'] = 'broken json';
    localStorage.setItem('__native_files', JSON.stringify(files));
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: '书房暂时没有打开' })).toBeVisible();
  await expect(page.getByText(/为保护已有数据，书房不会自动重置/)).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('__native_files')!)['qidu/books/sample-0.json'])).toBe('broken json');
});

test('安卓听书从当前文字开始，后台不发暂停指令，书架可控制播放', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await page.locator('.reader-chapter[data-current=true]').evaluate(element => {
    const viewport = document.querySelector('.reader-viewport')!;
    viewport.scrollTop = element.getBoundingClientRect().top - viewport.getBoundingClientRect().top + element.clientHeight * 0.35 - 30;
  });
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('qidu-state-v1')!).records['sample-0'].anchor)).toBeGreaterThan(0.3);
  await showReaderMenu(page);
  await page.getByRole('button', { name: '听书', exact: true }).click();
  await expect(page.getByRole('button', { name: /系统离线朗读/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '从当前页开始听', exact: true }).click();
  await expect(page.getByRole('button', { name: '暂停朗读' })).toBeVisible();
  const start = await page.evaluate(() => (window as any).__nativeCalls.find((call: any) => call.plugin === 'ReadAloud' && call.method === 'command' && call.args.action === 'start').args);
  expect(start.bookId).toBe('sample-0'); expect(start.offset).toBeGreaterThan(100);
  await page.getByLabel('听书定时关闭').selectOption('15');
  await expect(page.getByLabel('听书定时关闭')).toHaveValue('15');
  await page.getByLabel('关闭弹窗').click();
  await page.evaluate(() => (window as any).__emitNative('appStateChange', { isActive: false }));
  expect(await page.evaluate(() => (window as any).__nativeCalls.some((call: any) => call.plugin === 'ReadAloud' && call.method === 'command' && call.args.action === 'pause'))).toBe(false);
  await page.evaluate(() => (window as any).__emitNative('appStateChange', { isActive: true }));
  await showReaderMenu(page);
  await page.getByRole('button', { name: '返回书架', exact: true }).click();
  await expect(page.getByLabel('听书播放器')).toContainText('山海之间');
  await page.getByLabel('暂停听书', { exact: true }).click();
  await expect(page.getByLabel('继续听书', { exact: true })).toBeVisible();
  await page.getByLabel('继续听书', { exact: true }).click();
  await expect(page.getByLabel('暂停听书', { exact: true })).toBeVisible();
  await page.getByLabel('停止听书', { exact: true }).click();
  await expect(page.getByLabel('听书播放器')).toHaveCount(0);
});

test('在线音色未配置不会开始朗读，设置保存后密钥不回显', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await showReaderMenu(page);
  await page.getByRole('button', { name: '听书', exact: true }).click();
  await page.getByRole('button', { name: /在线自然音色/ }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: '从当前页开始听', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('请先填写在线服务访问密钥');
  expect(await page.evaluate(() => (window as any).__nativeCalls.some((call: any) => call.plugin === 'ReadAloud' && call.method === 'command'))).toBe(false);
  await page.getByLabel('语音服务访问密钥').fill('fake-test-key-not-a-real-secret');
  await page.getByLabel('在线音色').selectOption('zh-CN-YunxiNeural');
  await page.getByLabel('朗读速度').fill('1.25');
  await page.getByRole('button', { name: '保存声音设置' }).click();
  await expect(page.getByText('声音与语速已保存。')).toBeVisible();
  await expect(page.getByLabel('语音服务访问密钥')).toHaveValue('');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('__speech_config')!))).toMatchObject({ provider: 'azure', voice: 'zh-CN-YunxiNeural', rate: 1.25, keySet: true });
  await page.getByRole('button', { name: '从当前页开始听', exact: true }).click();
  await expect(page.getByRole('button', { name: '暂停朗读' })).toBeVisible();
  await page.screenshot({ path: 'qa/07-narration-mobile.png', fullPage: true });
  await page.getByRole('button', { name: '移除在线密钥' }).click();
  await expect(page.getByRole('button', { name: /系统离线朗读/ })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('__speech_config')!))).toMatchObject({ provider: 'local', keySet: false });
});

test('听书返回原文定位不重建正文，暂停与章节控制走原生服务', async ({ page }) => {
  await page.getByRole('button', { name: '阅读《山海之间》' }).click();
  await showReaderMenu(page);
  await page.getByRole('button', { name: '听书', exact: true }).click();
  await page.getByRole('button', { name: '从当前页开始听', exact: true }).click();
  await page.getByRole('button', { name: '暂停朗读' }).click();
  await expect(page.getByRole('button', { name: '继续上次听书' })).toBeVisible();
  await page.getByRole('button', { name: '继续上次听书' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '下一章', exact: true }).click();
  await expect(page.locator('.narration-heading strong')).toHaveText('下一章');
  await page.getByRole('dialog').getByRole('button', { name: '上一章', exact: true }).click();
  await page.getByRole('button', { name: '定位这段文字' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('窗边有一把旧藤椅，椅背被许多个午后磨得光亮。');
  await expect(page.locator('.reader-shell')).toHaveClass(/controls-hidden/);
});
