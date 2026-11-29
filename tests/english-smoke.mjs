import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import vm from 'node:vm';
import { chromium } from 'playwright';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const classicScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  .filter(([, attrs]) => !/\btype\s*=\s*["']module["']/i.test(attrs))
  .map(([, , body]) => body);
assert.ok(classicScripts.length >= 1, 'main application script must exist');
classicScripts.forEach((source, index) => new vm.Script(source, { filename: `inline-${index + 1}.js` }));

for (const marker of [
  "new WebSocket('ws://127.0.0.1:17321')",
  'payload.queue=queue',
  'companionPublish();',
  'function companionConnect()',
]) assert.ok(html.includes(marker), `desktop floating companion integration missing: ${marker}`);

const server = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', error => pageErrors.push(error.message));
await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => route.abort());

try {
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('#app').waitFor();
  await page.locator('[data-view="learn"]').click();
  await page.locator('.minimal-word-card').waitFor();
  await page.locator('[data-action="reveal"]').click();
  await page.locator('.rating-grid').waitFor();
  assert.equal(await page.locator('.rating-grid [data-rating]').count(), 4);
  await page.locator('[data-action="open-add-word"]').click();
  await page.locator('#wordAddBackdrop').waitFor();
  await page.locator('[data-add-mode="scripture"]').click();
  await page.locator('#scriptureText').fill('测试经文：起初神创造天地。');
  await page.locator('#scriptureReference').fill('创世记1:1');
  await page.locator('#scriptureSave').click();
  await page.locator('[data-close-add-word]').click();
  await page.locator('#wordAddBackdrop').waitFor({state:'detached'});
  await page.locator('.scripture-static').waitFor();
  await page.locator('[data-action="reveal"]').click();
  await page.locator('.rating-grid').waitFor();
  assert.ok(parseFloat(await page.locator('.scripture-static').evaluate(e=>getComputedStyle(e).fontSize))<=23);
  await page.locator('[data-action="go-review"]').click();
  await page.getByRole('heading',{name:'复习中心'}).waitFor();
  await page.locator('[data-view="reader"]').click();
  await page.locator('.reader-article').waitFor();
  assert.equal(await page.locator('[data-view="reader"]').evaluate(e=>e.classList.contains('active')),true);
  const coverage=await page.evaluate(()=>{const words=new Set(BUILTIN_REVELATION_WEB.flatMap(v=>v.en.toLowerCase().match(/[a-z]+(?:['’][a-z]+)?/g)||[]));return [...words].filter(w=>readerOfflineMeaning(w)==='本地词库暂未收录')});
  assert.deepEqual(coverage,[]);
  const word=page.locator('.reader-word[data-word="Revelation"]').first();
  await word.hover();
  await page.locator('.reader-vocab-tip').waitFor();
  assert.match(await page.locator('.reader-vocab-tip').innerText(),/启示/);
  await page.locator('#readerChapter').selectOption('22');
  await page.locator('.reader-article').waitFor();
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('[data-view="learn"]').click();
  await page.locator('.minimal-word-card').waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'mobile page must not overflow horizontally');
  await page.locator('[data-action="open-add-word"]').click();
  await page.locator('#wordAddBackdrop').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#wordAddBackdrop').waitFor({state:'detached'});

  assert.deepEqual(pageErrors, [], `browser runtime errors: ${pageErrors.join('; ')}`);
  console.log('English smoke tests passed: syntax, study cards, scripture, review hub, offline reading, mobile navigation, and dialog motion.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
