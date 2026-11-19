// Use the same REVIEW_TEST_ORIGIN / REVIEW_CHROMIUM as review-workspace.cjs.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

async function check() {
  const origin = process.env.REVIEW_TEST_ORIGIN;
  assert.ok(origin && ['localhost','127.0.0.1'].includes(new URL(origin).hostname));
  const browser = await chromium.launch({executablePath: process.env.REVIEW_CHROMIUM});
  try {
    for (const width of [1440,390]) {
      const page = await browser.newPage({viewport:{width,height:850}, locale:'en', reducedMotion:'reduce'});
      await page.addInitScript(()=>localStorage.setItem('cs2.language.v1','en'));
      await page.goto(origin);
      await page.locator('#story-base h1').waitFor();
      await page.locator('#story-atlas option').first().waitFor({state:'attached'});
      const chapters = await page.locator('[id^=story-]').evaluateAll(nodes=>nodes.map(el=>el.id));
      const seen = new Set();
      await page.mouse.move(width-15,740);
      for (let i=0; i<360 && !seen.has('story-end'); i++) {
        const visible=await page.locator('[id^=story-]').evaluateAll(nodes=>nodes
          .filter(el=>el.getBoundingClientRect().top<innerHeight && el.getBoundingClientRect().bottom>50)
          .map(el=>el.id));
        visible.forEach(id=>seen.add(id));
        if (!seen.has('story-end')) { await page.mouse.wheel(0,540); await page.waitForTimeout(85); }
      }
      assert.deepEqual([...seen].sort(),chapters.sort());
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      await page.locator('.survey-settings').click();
      await page.getByRole('button',{name:'Modules · tabs'}).click();
      await page.keyboard.press('Escape');
      await page.reload();
      await page.locator(width<=720 ? '.station-bar select.compact-navigation' : '.station-bar nav').waitFor();
      assert.equal(await page.locator('#story-base').count(),0);
      await page.locator('.station-settings').click();
      await page.getByRole('button',{name:'Single page · scroll'}).click();
      await page.keyboard.press('Escape');
      await page.reload();
      await page.locator('#story-base').waitFor();
      await page.close();
    }
  } finally { await browser.close(); }
}
check().catch(error=>{console.error(error);process.exitCode=1;});
