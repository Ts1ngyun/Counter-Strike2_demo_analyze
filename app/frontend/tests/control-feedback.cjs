// Run like review-workspace.cjs against a local preview with an analysed match.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

async function verify() {
  const origin = process.env.REVIEW_TEST_ORIGIN;
  assert.ok(origin && ['127.0.0.1','localhost'].includes(new URL(origin).hostname));
  const browser = await chromium.launch({executablePath: process.env.REVIEW_CHROMIUM});
  const errors = [];
  try {
    for (const layout of ['modular','continuous']) {
      for (const theme of ['signal','midnight']) {
        const page = await browser.newPage({viewport:{width:1280,height:820}});
        page.on('pageerror', error => errors.push(error.message));
        await page.addInitScript(({layout,theme}) => {
          localStorage.setItem('cs2.language.v1','en');
          if (!localStorage.getItem('demo-lab.appearance.v3')) localStorage.setItem('demo-lab.appearance.v3',JSON.stringify({layout,themeStyle:theme}));
        }, {layout,theme});
        await page.goto(origin);
        const nav = layout === 'continuous' ? '.survey-rail nav' : '.station-bar nav';
        const settings = layout === 'continuous' ? '.survey-settings' : '.station-settings';
        const buttons = page.locator(nav + ' button');
        await page.waitForFunction(() => new URLSearchParams(location.search).get('job'));
        const job = new URL(page.url()).searchParams.get('job');
        for (const [index,section] of ['overview','analysis','profiles','replay','jobs'].entries()) {
          await buttons.nth(layout === 'modular' ? index : [4,7,10,8,11][index]).click();
          const chapter = page.locator('#story-' + section);
          await chapter.locator('button:visible').first().waitFor();
          assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
          if (section === 'replay') {
            const track = page.locator('.replay-slider:enabled');
            await track.waitFor();
            await track.scrollIntoViewIfNeeded();
            const before = await track.inputValue();
            const box = await track.boundingBox();
            const y = box.y + box.height / 2;
            const x = box.x + box.width * .68;
            await page.mouse.move(x,y);
            const hint = page.locator('.timeline-preview span');
            const tick = Number((await hint.innerText()).match(/Tick (\d+)/)[1]);
            assert.equal(await track.inputValue(), before);
            await page.mouse.click(x,y);
            assert.equal(Number(await track.inputValue()),tick);
            await page.mouse.move(x, y - 42);
            assert.equal(await hint.count(), 0);
            await track.press('ArrowRight');
            assert.equal(Number(await track.inputValue()),tick+1);
            await page.mouse.move(x,y);
            await page.mouse.down();
            await page.mouse.move(x - 50,y,{steps:4});
            const dragged = Number((await hint.innerText()).match(/Tick (\d+)/)[1]);
            await page.mouse.up();
            assert.equal(Number(await track.inputValue()),dragged);
          }
          if (section === 'jobs') {
            await page.getByRole('button',{name:'Select usable results'}).click();
            assert.ok(await page.locator('.queue-select input:checked').count() > 0);
            assert.equal(await page.locator('.queue-batch-bar button').isEnabled(),true);
            await page.getByRole('button',{name:'Clear visible selection'}).click();
          }
        }
        // Sweep the navigation, then check the first button has returned to rest.
        await page.mouse.move(1,1);
        const first = buttons.first();
        const shadow = () => first.evaluate(el => getComputedStyle(el).boxShadow);
        await page.waitForTimeout(200);
        const prior = await shadow();
        await first.hover();
        await page.waitForTimeout(180);
        assert.notEqual(await shadow(), prior);
        for (let i=1;i<5;i++) await buttons.nth(i).hover();
        await page.waitForTimeout(180);
        assert.equal(await shadow(),prior);
        await page.locator(settings).click();
        const otherTheme = theme === 'signal' ? 'midnight' : 'signal';
        const card = page.locator('.theme-' + otherTheme);
        const [point] = await Promise.all([
          card.evaluate(el => new Promise(resolve => el.addEventListener('click', e =>
            resolve([e.clientX,e.clientY]), {once:true}))),
          card.click({position:{x:9,y:10}}),
        ]);
        await page.waitForFunction(id => document.documentElement.dataset.theme === id, otherTheme);
        const reveal = await page.evaluate(() => document.documentElement.style.getPropertyValue('--reveal-origin'));
        if (reveal) assert.deepEqual(reveal.split(' ').map(parseFloat),point);
        await page.waitForTimeout(450);
        await page.locator('.theme-'+theme).press('Enter');
        await page.waitForFunction(id => document.documentElement.dataset.theme === id, theme);
        await page.waitForTimeout(450);
        const next = layout === 'modular' ? 'Single page · scroll' : 'Modules · tabs';
        await page.getByRole('button',{name:next}).click();
        await page.keyboard.press('Escape');
        await page.reload();
        await page.locator(layout === 'modular' ? '.survey-rail' : '.station-bar').waitFor();
        assert.equal(new URL(page.url()).searchParams.get('job'),job);
        await page.close();
      }
    }

    const mobile = await browser.newPage({viewport:{width:390,height:820},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
    mobile.on('pageerror',error => errors.push(error.message));
    await mobile.goto(origin);
    await mobile.locator('.survey-settings').tap();
    await mobile.locator('.theme-midnight').tap();
    assert.equal(await mobile.locator('html').getAttribute('data-motion'),'reduce');
    assert.equal(await mobile.locator('html').getAttribute('data-theme'),'midnight');
    assert.equal(await mobile.evaluate(()=>document.documentElement.style.getPropertyValue('--reveal-origin')),'');
    await mobile.locator('.settings-layout-choice button').last().tap();
    await mobile.locator('.modal-foot .primary').tap();
    await mobile.locator('.station-bar').waitFor();
    await mobile.locator('.match-list .save-match').first().tap();
    assert.equal(await mobile.locator('.match-list .save-match').first().getAttribute('aria-pressed'),'true');
    await mobile.emulateMedia({reducedMotion:'no-preference'});
    await mobile.locator('.station-settings').tap();
    await mobile.locator('.settings-tabs button').nth(2).tap();
    await mobile.locator('.settings-inline .segmented').first().locator('button').last().tap();
    assert.equal(await mobile.locator('html').getAttribute('data-motion'),'reduce');
    await mobile.keyboard.press('Escape');
    await mobile.locator('.station-brand').focus();
    await mobile.keyboard.press('Tab');
    const compactNav = mobile.locator('.station-bar select.compact-navigation');
    assert.ok(await compactNav.evaluate(el=>el.matches(':focus-visible')));
    await compactNav.press('ArrowDown');
    await mobile.locator('#story-analysis .compact-section-nav select').waitFor();
    assert.equal(await mobile.locator('#story-analysis .section-rail').isVisible(),false);
    assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth),390);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
}
verify().catch(error=>{console.error(error);process.exitCode=1;});
