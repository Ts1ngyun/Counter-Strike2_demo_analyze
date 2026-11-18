// Run against an isolated local instance containing at least one analysed match.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

async function verify() {
  const origin = process.env.REVIEW_TEST_ORIGIN;
  assert.ok(origin && ['localhost','127.0.0.1'].includes(new URL(origin).hostname), 'Set REVIEW_TEST_ORIGIN to the local test server');
  const browser = await chromium.launch({executablePath:process.env.REVIEW_CHROMIUM});
  try {
    const page = await browser.newPage({viewport:{width:1366,height:768}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('cs2.language.v1','en');
      localStorage.setItem('demo-lab.appearance.v3',JSON.stringify({layout:'modular'}));
    });
    await page.goto(origin + '/?intro=on');
    await page.locator('.home-match').first().waitFor();
    await page.locator('.home-actions button').last().click();
    const favorite = page.locator('.save-match').first();
    await favorite.click();
    await page.getByRole('button',{name:'Saved only'}).click();
    await page.reload();
    await page.locator('.library-match').first().waitFor();
    assert.equal(await favorite.getAttribute('aria-pressed'),'true');
    assert.equal(await page.getByRole('button',{name:'Saved only'}).getAttribute('aria-pressed'),'true');
    await page.getByRole('button',{name:'Reset filters'}).click();

    await page.locator('.review-shortcuts button').first().click();
    const search = page.getByRole('searchbox',{name:'Find section'});
    await search.fill('aim');
    assert.equal(await page.locator('.section-rail button').count(),1);
    await search.press('Enter');
    await search.press('Escape');
    assert.ok(await page.locator('.section-rail button').count()>1);

    await page.locator('.station-bar nav button').nth(3).click();
    await page.locator('.replay-tabs button').last().click();
    await page.locator('.replay-coordinate-preview').waitFor();
    await page.waitForFunction(()=>new URLSearchParams(location.search).get('panel')==='3d');
    const tick = new URL(page.url()).searchParams.get('tick');
    await page.locator('.station-brand').click();
    await page.getByRole('button',{name:'Resume review'}).click();
    await page.locator('.replay-coordinate-preview').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('tick'),tick);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
