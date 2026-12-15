import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';

test('WebGL renders distinct views, reacts to masks and restores a guarded image', async () => {
  const browser = await chromium.launch({
    channel: process.env.LAB_CHANNEL || 'chrome',
    headless: true,
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', async (route) => {
      const name = new URL(route.request().url()).pathname.slice(1);
      if (!['index.html', 'app.js', 'lab.js', 'lab.css', 'scene.js'].includes(name))
        return route.abort();
      const contentType = name.endsWith('js')
        ? 'text/javascript'
        : name.endsWith('css')
          ? 'text/css'
          : 'text/html';
      await route.fulfill({
        body: await readFile(new URL('../docs/' + name, import.meta.url)),
        contentType,
      });
    });
    await page.goto('https://localhost/index.html');
    await page.waitForSelector('#frame:not(:empty)');
    assert.equal(await page.isVisible('#overlay'), false);
    const pixels = () =>
      page.evaluate(() => [...document.querySelectorAll('canvas')].map((c) => c.toDataURL()));
    const [left, right] = await pixels();
    assert.ok(left !== right && left.length > 5000);
    await page.click('#first');
    const [changed, same] = await pixels();
    assert.ok(left !== changed && right === same);
    await page.click('#tracking');
    assert.match(await page.innerText('#overlay'), /null/);
    await page.click('#tracking');
    await page.click('#unsafe');
    assert.ok((await pixels())[0] !== left);
    await page.click('#safe');
    assert.ok((await pixels())[0] === left);
    await page.click('#mono');
    assert.equal(await page.locator('canvas:visible').count(), 1);
    await page.click('#end');
    assert.equal(await page.isDisabled('#next'), true);
    await page.click('#end');
    assert.equal(await page.isDisabled('#next'), false);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
