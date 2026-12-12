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
      const url = new URL(origin);
      if (process.env.REVIEW_JOB) url.searchParams.set('job', process.env.REVIEW_JOB);
      await page.goto(url.href);
      await page.locator('#story-base h1').waitFor();
      await page.locator('#story-atlas option').first().waitFor({state:'attached'});
      if (process.env.REVIEW_JOB) {
        const next = page.getByRole('button', {name:'Next demo',exact:true});
        const prev = page.getByRole('button', {name:'Previous demo',exact:true});
        const open = page.getByRole('button', {name:'Open 3D theater',exact:true});
        await open.waitFor();
        const selected = await page.locator('.desk-picker b').innerText();
        await next.click();
        await page.waitForFunction(s=>document.querySelector('.desk-picker b')?.innerText !== s,selected);
        await prev.click();
        await page.waitForFunction(s=>document.querySelector('.desk-picker b')?.innerText === s,selected);
        await open.waitFor();
        assert.equal(await page.getByLabel('History metric').locator('option[value="rating3"]').count(),1);
      }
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
