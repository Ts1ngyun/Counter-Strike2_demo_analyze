// Run against an isolated server and a completed real job with Lab scores.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');

async function main() {
  const origin = process.env.REVIEW_TEST_ORIGIN;
  const job = process.env.REVIEW_JOB;
  assert.ok(job && ['localhost','127.0.0.1'].includes(new URL(origin).hostname));
  const out = process.env.REVIEW_ARTIFACTS;
  if (out) await fs.mkdir(out,{recursive:true});
  const browser = await chromium.launch({executablePath:process.env.REVIEW_CHROMIUM});
  try {
    const context = await browser.newContext({viewport:{width:1280,height:720},
      ...(out && {recordVideo:{dir:out,size:{width:1280,height:720}}})});
    await context.addInitScript(()=>{
      localStorage.setItem('cs2.language.v1','en');
      localStorage.setItem('demo-lab.appearance.v3',JSON.stringify({layout:'modular'}));
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    const response = await context.request.get(origin+'/api/jobs/'+job+'/result');
    assert.ok(response.ok());
    const report = await response.json();
    const metrics = report.modules.basic_stats.metrics;
    const known = metrics.find(m=>m.metric_id==='lab_rating_3_raw' && !m.scope.team && Number.isFinite(m.value));
    assert.ok(known,'This check needs a match with complete inputs');
    await page.goto(origin+'/?view=analysis&section=rating&job='+job+'&player='+known.scope.player_id);
    const lab = page.locator('.rating-lab');
    await lab.waitFor();
    const estimate = metrics.find(m=>m.metric_id==='rating_3_estimate' && !m.scope.team && m.scope.player_id===known.scope.player_id);
    if (estimate) {
      assert.equal(await lab.locator('.lab-score strong').innerText(),estimate.value.toFixed(2));
      assert.equal(await lab.locator('.estimate-breakdown tbody tr').count(),6);
      for (const [width,height] of [[1440,900],[390,844]]) {
        await page.setViewportSize({width,height});
        await lab.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        assert.ok(await lab.evaluate(el=>el.scrollWidth <= el.clientWidth+1),'Estimate overflows at '+width);
        if (out) await page.screenshot({path:path.join(out,'estimate-'+width+'.png')});
      }
      await lab.getByRole('button',{name:'CT side',exact:true}).click();
      const ct = metrics.find(m=>m.metric_id==='rating_3_estimate' && m.scope.team===3 && m.scope.player_id===known.scope.player_id);
      assert.equal(await lab.locator('.lab-score select').inputValue(),'estimate');
      assert.equal(await lab.locator('.lab-score strong').innerText(),ct?.value?.toFixed(2) ?? '—');
      await lab.getByRole('button',{name:'Both sides',exact:true}).click();
      await lab.locator('.lab-score select').selectOption('lab');
    }
    assert.equal(await lab.locator('.lab-score strong').innerText(),known.value.toFixed(2));
    await lab.locator('.lab-score select').selectOption('legacy');
    assert.ok((await lab.locator('.lab-formula').innerText()).includes('KAST'));
    await lab.locator('.lab-score select').selectOption('lab');
    for (const [width,height] of [[1920,1080],[2560,1440],[3440,1440],[1280,720],[760,800],[390,844]]) {
      await page.setViewportSize({width,height});
      await lab.evaluate(el=>el.scrollIntoView({block:'start'}));
      await page.waitForTimeout(120);
      const rect = await lab.boundingBox();
      assert.ok(rect.x >= 0 && rect.x+rect.width<=width+1,'Rating Lab overflows at '+width);
      assert.ok(await lab.evaluate(el=>el.scrollWidth <= el.clientWidth+1),'Rating controls overflow at '+width);
      if (out) await page.screenshot({path:path.join(out,'rating-'+width+'.png')});
    }
    await page.setViewportSize({width:1280,height:720});
    await lab.getByRole('button',{name:'CT side',exact:true}).click();
    const sideScore = metrics.find(m=>m.metric_id==='lab_rating_3_raw' && m.scope.team===3 && m.scope.player_id===known.scope.player_id);
    assert.equal(await lab.locator('.lab-score strong').innerText(),sideScore?.value?.toFixed(2) ?? '—');
    await lab.getByRole('button',{name:'Both sides',exact:true}).click();
    await lab.getByText('Pre-plant Swing events and replay').click();
    const event = lab.locator('.lab-events > button').first();
    const at = (await event.innerText()).match(/tick (\d+)/)[1];
    await event.click();
    const slider = page.locator('.replay-slider');
    await slider.waitFor();
    await page.waitForFunction(t=>document.querySelector('.replay-slider')?.value===t,at);
    await page.locator('.replay-moments input[type=checkbox]').check();
    await page.getByRole('button',{name:'Watch 3s lead-in'}).click();
    await page.locator('.replay-transport select').selectOption('4');
    // A new event clip must wrap from its end back to its lead-in.
    await page.waitForFunction(() => {
      const n=Number(document.querySelector('.replay-slider').value);
      const wrapped=window.__lastClipTick !== undefined && n < window.__lastClipTick;
      window.__lastClipTick=n;
      return wrapped;
    },null,{timeout:8000});
    await page.getByRole('button',{name:'Pause',exact:true}).click();
    const paused = await slider.inputValue();
    await page.locator('.replay-tabs [data-panel="3d"]').click();
    await page.locator('.replay3d-view canvas').waitFor();
    await page.waitForFunction(()=>!document.querySelector('.replay-slider').disabled);
    assert.equal(await slider.inputValue(),paused);
    if(out) await page.screenshot({path:path.join(out,'replay-3d.png')});
    assert.deepEqual(errors,[]);
    await context.close();
    if(out) await page.video().saveAs(path.join(out,'rating-replay.webm'));
    console.log('Verified six viewports, model switching, CT scope, Swing seek and 2D/3D tick continuity.');
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
