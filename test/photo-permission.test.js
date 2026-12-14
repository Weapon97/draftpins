import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';

test('已授权时新标签页可附图，关闭开关后撤回截图权限', { timeout: 15000 }, async t => {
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
  const path = join(dir, 'manifest.json');
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  // Seed a previously accepted host grant in a disposable Chromium profile.
  // On reload it is optional again, so the real switch can revoke it.
  await writeFile(path, JSON.stringify({ ...manifest, host_permissions: ['<all_urls>', 'http://127.0.0.1/*'] }));
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium', args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir]
  });
  t.after(() => browser.close());
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  const settings = browser.pages()[0];
  await settings.goto('chrome://extensions');
  await writeFile(path, JSON.stringify({ ...manifest, host_permissions: ['http://127.0.0.1/*'] }));
  const reload = browser.waitForEvent('serviceworker');
  await settings.evaluate(async id => {
    await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
    await chrome.developerPrivate.reload(id, { failQuietly: true });
  }, id);
  await reload;
  await settings.goto('chrome-extension://' + id + '/popup.html');
  const toggle = settings.getByRole('switch', { name: '以后自动附图' });
  await settings.waitForFunction(() => !document.querySelector('#auto-photo').disabled);
  assert.ok(await toggle.isChecked());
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
  // Import an archive into the disposable profile before revoking the existing host permission.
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
  await settings.bringToFront();
  await toggle.click();
  await settings.waitForFunction(() => !document.querySelector('#auto-photo').disabled);
  assert.equal(await toggle.isChecked(), false);
  assert.equal(await settings.evaluate(() => chrome.permissions.contains({ origins: ['<all_urls>'] })), false);
  if (!await settings.evaluate(() => chrome.permissions.contains({ origins: ['http://127.0.0.1/*'] }))) {
    assert.ok(await settings.getByRole('button', { name: '仅允许已启用的网站' }).isVisible());
  }
});
