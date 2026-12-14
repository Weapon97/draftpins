import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';

test('新标签页无需额外授权即可截图，浏览过页面仍可导入备份', { timeout: 15000 }, async t => {
  const server = createServer((_, res) => res.end('<h1>Orders</h1>'));
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/orders';
  const dir = await mkdtemp(join(tmpdir(), 'draftpins-photo-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp(new URL('../extension/', import.meta.url), dir, { recursive: true });
  // Never connect the disposable profile to a real DraftPins process.
  const linkPath = join(dir, 'agent-link.js');
  const linkSource = await readFile(linkPath, 'utf8');
  await writeFile(linkPath, linkSource.replace('[39127, 39128]', JSON.stringify([server.address().port])));
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium', args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir]
  });
  t.after(() => browser.close());
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  const settings = browser.pages()[0];
  await settings.goto('chrome-extension://' + id + '/popup.html');
  await settings.waitForFunction(() => !document.querySelector('#status').textContent.includes('正在读取'));
  const page = await browser.newPage();
  await page.goto(url);
  const capture = () => settings.evaluate(async url => {
    const tab = (await chrome.tabs.query({ active: true })).find(tab => tab.url === url);
    const { captureRegion } = await import('./capture.js');
    return captureRegion(tab, { x: 0, y: 0, width: 140, height: 40, viewportWidth: 1280,
      viewportHeight: 720, targetX: 8, targetY: 12, targetWidth: 80, targetHeight: 20 });
  }, url);
  const { data, bounds } = await capture();
  assert.match(data, /^data:image\/webp;base64,/);
  assert.deepEqual(bounds, { left: 7 / 140, top: 11 / 40, right: 89 / 140, bottom: 33 / 40 });
  // Browsing a page must not make the profile ineligible for backup import.
  await settings.bringToFront();
  const chooser = settings.waitForEvent('filechooser');
  await settings.locator('#import').click();
  await chooser;
  await settings.evaluate(({ url, data }) => {
    const at = new Date().toISOString();
    const backup = { format: 'prototype-notes', schemaVersion: 1, projects: [{ id: 'personal', name: '我的页面' }],
      pages: [{ id: 'orders', url, title: 'Orders', projectId: 'personal',
        versions: [{ number: 1, digest: 'original', html: '<h1>Orders</h1>', firstSeenAt: at }],
        visits: [{ at, to: 1, kind: 'new' }], threads: [{ id: 'thread', number: 1, records: [
          { kind: 'create', body: '', imageIds: ['photo'], version: 1, at,
            anchor: { kind: 'element', tag: 'h1', text: 'Orders', description: 'Orders', type: null, role: null } }
        ] }] }], attachments: { photo: data } };
    const transfer = new DataTransfer();
    transfer.items.add(new File([JSON.stringify(backup)], 'draftpins.json', { type: 'application/json' }));
    const input = document.querySelector('#backup-file');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));
  }, { url, data });
  await settings.waitForFunction(() => !document.querySelector('#import').disabled);
  assert.match(await settings.locator('#status').innerText(), /已导入 1 个页面/);
  const archive = await settings.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'export' })).data);
  assert.equal(archive.attachments[archive.pages[0].threads[0].records[0].imageIds[0]], data);
});
