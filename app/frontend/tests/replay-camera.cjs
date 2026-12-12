// Read-only check with a local match whose opening frame has multiple living players.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function main() {
  const origin = new URL(process.env.REVIEW_TEST_ORIGIN);
  assert.ok(['localhost', '127.0.0.1'].includes(origin.hostname));
  assert.ok(process.env.REVIEW_JOB);
  origin.search = new URLSearchParams({
    job: process.env.REVIEW_JOB, view: 'replay', panel: '3d', camera: 'overview',
  });
  const browser = await chromium.launch({ executablePath: process.env.REVIEW_CHROMIUM });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('cs2.language.v1', 'en');
      localStorage.setItem('demo-lab.appearance.v3', JSON.stringify({ layout: 'modular' }));
    });
    await page.goto(origin.href);
    const canvas = page.locator('.replay3d-canvas');
    const mode = page.locator('.replay3d-modes select');
    const selected = page.locator('.replay3d-tag[aria-pressed=true]');
    const tick = page.locator('.replay-slider');
    const camera = value => page.locator('.replay3d-view[data-camera=' + value + ']').waitFor();
    const positions = async () => page.evaluate(async () => {
      // The labels are projected on the first animation frame after a camera change.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return Array.from(document.querySelectorAll('.replay3d-tag:not([hidden])'),
        tag => [tag.dataset.player, tag.style.left, tag.style.top]).sort();
    });
    await page.locator('.replay3d-tag[data-life=alive]').first().waitFor();
    const start = await tick.inputValue();
    await page.getByRole('button', { name: 'Next living player' }).click();
    const first = await selected.getAttribute('data-player');
    await page.keyboard.press(']');
    assert.notEqual(await selected.getAttribute('data-player'), first);
    await page.keyboard.press('[');
    assert.equal(await selected.getAttribute('data-player'), first);
    await camera('overview');
    const original = await positions();
    await canvas.press('ArrowLeft');
    await canvas.press('+');
    const rotated = await positions();
    assert.notDeepEqual(rotated, original);
    await canvas.hover({ position: { x: 75, y: 85 } });
    await page.mouse.down({ button: 'right' });
    const rect = await canvas.boundingBox();
    await page.mouse.move(rect.x + 100, rect.y + 95, { steps: 3 });
    await page.mouse.up({ button: 'right' });
    const orbit = await positions();
    assert.notDeepEqual(orbit, rotated);
    await mode.selectOption('tactical');
    await camera('tactical');
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    const tactical = await positions();
    assert.notDeepEqual(tactical, orbit);
    await canvas.press('v');
    await camera('pov');
    await canvas.press(']');
    assert.notEqual(await selected.getAttribute('data-player'), first);
    await canvas.press('[');
    assert.equal(await selected.getAttribute('data-player'), first);
    await canvas.press('v');
    await camera('follow');
    await mode.selectOption('overview');
    await camera('overview');
    assert.deepEqual(await positions(), orbit);
    await canvas.press('Home');
    assert.deepEqual(await positions(), original);
    await mode.selectOption('tactical');
    await camera('tactical');
    assert.deepEqual(await positions(), tactical);
    await mode.selectOption('overview');
    await camera('overview');
    assert.deepEqual(await positions(), original);
    assert.equal(await tick.inputValue(), start);
    const death = page.locator('.event-mark.player_death').first();
    if (await death.count()) {
      await death.evaluate(button => button.click());
      const deadPlayer = page.locator('.replay3d-tag[data-life=dead]').first();
      const id = await deadPlayer.getAttribute('data-player');
      const players = page.locator('.bench-toolbar select').filter({ has: page.locator('option[value=""]') });
      await players.selectOption(id);
      await mode.selectOption('pov');
      await camera('overview');
      await page.locator('.replay3d-status').getByText(/Selected player eliminated/).waitFor();
      await canvas.press(']');
      await camera('pov');
      assert.equal(await selected.getAttribute('data-life'), 'alive');
      assert.equal(await mode.inputValue(), 'pov');
    }
    assert.deepEqual(errors, []);
    console.log('Verified spectator controls and independent orbit, tactical and reset framing.');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
