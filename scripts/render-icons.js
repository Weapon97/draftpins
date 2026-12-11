import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const source = await readFile(new URL('../docs/draftpins-icon.svg', import.meta.url), 'utf-8');
const output = new URL('../extension/icons/', import.meta.url);
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: 'chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 128, height: 128 } });
  await page.setContent(`<!doctype html><style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${source}`);
  for (const size of [16, 24, 32, 48, 128]) {
    await page.setViewportSize({ width: size, height: size });
    const path = fileURLToPath(new URL(`draftpins-${size}.png`, output));
    await page.screenshot({ path, omitBackground: true });
  }
} finally {
  await browser.close();
}
