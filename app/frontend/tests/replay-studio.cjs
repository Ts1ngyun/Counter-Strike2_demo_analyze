// Requires a local test server with one analysed match. No writes to the match library.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function main() {
  const origin = new URL(process.env.REVIEW_TEST_ORIGIN);
  assert.ok(['localhost', '127.0.0.1'].includes(origin.hostname));
  assert.ok(process.env.REVIEW_JOB);
  const browser = await chromium.launch({ executablePath: process.env.REVIEW_CHROMIUM });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('cs2.language.v1', 'en');
      localStorage.setItem('demo-lab.appearance.v3', JSON.stringify({ layout: 'modular' }));
    });
    origin.search = new URLSearchParams({
      job: process.env.REVIEW_JOB,
      view: 'replay',
      panel: '3d',
    }).toString();
    await page.goto(origin.href);
    await page.locator('.replay3d-canvas').waitFor();
    await page.locator('.studio-switch').click();
    await page.locator('.studio-tabs').getByRole('button', { name: 'Preview' }).click();
    await page.getByLabel('Sky backdrop').selectOption('dusk');
    await page.getByLabel('Aspect ratio').selectOption('portrait');
    await page.reload();
    await page.locator('.studio-switch').click();
    await page.locator('.studio-tabs').getByRole('button', { name: 'Preview' }).click();
    assert.equal(await page.getByLabel('Sky backdrop').inputValue(), 'dusk');
    assert.equal(await page.getByLabel('Aspect ratio').inputValue(), 'portrait');

    const time = page.locator('.replay-transport input');
    const first = Number(await time.getAttribute('min'));
    const end = Math.min(first + 128, Number(await time.getAttribute('max')));
    assert.ok(end > first, 'Selected round must contain multiple ticks');
    await page.locator('.studio-tabs').getByRole('button', { name: 'Edit' }).click();
    await time.fill(String(first));
    await page.getByRole('button', { name: 'Set in', exact: true }).click();
    await time.fill(String(end));
    await page.getByRole('button', { name: 'Set out', exact: true }).click();
    await page.getByLabel('Capture resolution').selectOption('720');
    await page.getByRole('button', { name: 'Record and play' }).click();
    const link = page.getByRole('link', { name: 'Download take' });
    await link.waitFor({ timeout: 20000 });
    assert.equal(await time.inputValue(), String(end));
    const media = await page.evaluate(
      async (url) => {
        const video = document.createElement('video');
        video.muted = true;
        video.src = url;
        await video.play();
        await new Promise((resolve, reject) => {
          video.onended = resolve;
          video.onerror = reject;
        });
        return [video.videoWidth, video.videoHeight, video.currentTime];
      },
      await link.getAttribute('href'),
    );
    assert.deepEqual(media.slice(0, 2), [720, 1280]);
    assert.ok(media[2] > 0);
    assert.deepEqual(errors, []);
    console.log('Verified stored studio settings, marked endpoints and a decodable 720 × 1280 take.');
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
