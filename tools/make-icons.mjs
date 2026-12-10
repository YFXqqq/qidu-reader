import { chromium } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const svg = await readFile('public/icon.svg', 'utf8');
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
const targets = [192, 512].map(size => ({ size, paths: [`public/icon-${size}.png`] }));
if (existsSync('android/app/src/main/res/mipmap-mdpi')) {
  for (const [density, size] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
    targets.push({ size, paths: [`android/app/src/main/res/mipmap-${density}/ic_launcher.png`, `android/app/src/main/res/mipmap-${density}/ic_launcher_round.png`] });
  }
}
for (const { size, paths } of targets) {
  const data = await page.evaluate(async ({ svg, size }) => {
    const image = new Image();
    image.src = `data:image/svg+xml;base64,${btoa(svg)}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    canvas.getContext('2d').drawImage(image, 0, 0, size, size);
    return canvas.toDataURL('image/png').split(',')[1];
  }, { svg, size });
  for (const target of paths) await writeFile(target, Buffer.from(data, 'base64'));
}
await browser.close();
console.log('App icons created.');
