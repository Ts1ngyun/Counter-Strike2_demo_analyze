// Run against an isolated local instance with an analysed demo and replay samples.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

async function verify() {
  const origin = process.env.REVIEW_TEST_ORIGIN;
  assert.ok(origin && ['localhost', '127.0.0.1'].includes(new URL(origin).hostname));
  const browser = await chromium.launch({executablePath: process.env.REVIEW_CHROMIUM});
  try {
    const page = await browser.newPage({viewport: {width: 1366, height: 768}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('cs2.language.v1', 'en'));
    await page.goto(origin);
    await page.getByRole('button', {name: 'Review ↗'}).first().click();
    await page.locator('tbody tr button').first().click();
    await page.locator('.ops-player details').first().waitFor();
    await page.getByRole('combobox', {name: 'Round', exact: true}).selectOption({index: 1});
    await Promise.all([
      page.waitForResponse(r => r.url().includes('round-stats') && r.url().includes('side=CT') && r.ok()),
      page.getByRole('combobox', {name: 'Side', exact: true}).selectOption('CT'),
    ]);
    await page.getByRole('button', {name: 'Open replay'}).click();
    await page.locator('.ops-radar i').first().waitFor();
    await page.locator('.ops-evidence>button:enabled').first().click();
    await page.locator('.ops-radar i').first().waitFor();
    await page.getByRole('link', {name: 'Heatmaps, experimental 3D and bookmarks'}).click();
    await page.locator('.replay-tabs button').last().click();
    await page.locator('.replay-coordinate-preview').waitFor();
    await page.locator('.desk-tools-brand').click();
    await page.getByRole('combobox', {name: 'Theme'}).selectOption('sand');
    await page.setViewportSize({width: 390, height: 844});
    await page.reload();
    await page.getByRole('heading', {name: 'Demo library'}).waitFor();
    assert.equal(await page.locator('.ops').getAttribute('data-palette'), 'sand');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
