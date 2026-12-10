import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

async function files(dir) {
  const items = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(items.map(item => item.isDirectory() ? files(path.join(dir, item.name)) : [path.join(dir, item.name)]));
  return nested.flat();
}
const all = (await files('dist')).filter(file => !file.endsWith('sw.js'));
const hash = createHash('sha256');
for (const file of all) hash.update(await readFile(file));
const version = `qidu-${hash.digest('hex').slice(0, 12)}`;
const urls = all.map(file => '/' + path.relative('dist', file).replaceAll('\\', '/'));
await writeFile('dist/sw.js', `const CACHE=${JSON.stringify(version)};
const ASSETS=${JSON.stringify(urls)};
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('qidu-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
  event.respondWith(caches.open(CACHE).then(async cache=>{
    const saved=await cache.match(event.request,{ignoreSearch:true,ignoreVary:true});
    if(saved)return saved;
    try{return await fetch(event.request);}catch(error){if(event.request.mode==='navigate')return (await cache.match('/index.html'))||Response.error();return Response.error();}
  }));
});
`);
console.log(`Offline shell ready: ${urls.length} files (${version}).`);
