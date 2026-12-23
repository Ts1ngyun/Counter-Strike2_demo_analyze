// Run with a real job history (two analyses of the same verified demo).
const assert = require('node:assert/strict');
const {chromium}=require('playwright');
const path=require('node:path');

async function verify(){
  const origin=process.env.REVIEW_TEST_ORIGIN;
  assert.ok(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
  const browser=await chromium.launch({executablePath:process.env.REVIEW_CHROMIUM});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.addInitScript(()=>{
      localStorage.setItem('cs2.language.v1','en');
      localStorage.setItem('demo-lab.appearance.v3',JSON.stringify({layout:'modular'}));
    });
    const jobs=await (await page.request.get(origin+'/api/jobs')).json();
    const matches=await (await page.request.get(origin+'/api/matches')).json();
    const match=matches.find(m=>m.identity_status==='sha256' && m.analysis_count>1);
    assert.ok(match,'Two real analyses of a verified demo are required');
    const history=jobs.filter(j=>j.demo_hash===match.demo_hash && ['succeeded','partial'].includes(j.status));
    const old=history.find(j=>j.id!==match.id);
    assert.ok(old);
    await page.goto(origin+'/?view=overview');
    const search=page.getByRole('searchbox',{name:'Search matches'});
    await search.fill(old.id);
    const rows=page.locator('.match-list-row');
    await page.waitForFunction(()=>document.querySelectorAll('.match-list-row').length===1);
    assert.ok((await rows.innerText()).includes(old.filename));
    await search.press('Escape');
    assert.equal(await search.inputValue(),'');
    await search.fill(old.id);
    await search.press('Enter');
    await page.locator('.match-report').waitFor();
    const picker=page.getByLabel('Analysis version',{exact:true});
    assert.equal(await picker.inputValue(),old.id);
    await picker.focus();
    await picker.selectOption(history[0].id);
    await page.waitForFunction(id=>new URLSearchParams(location.search).get('job')===id,history[0].id);
    await page.locator('.match-report').waitFor();
    assert.equal(await picker.inputValue(),history[0].id);
    const rect=await picker.boundingBox();
    assert.ok(rect.x>=0 && rect.x+rect.width<=391);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    if(process.env.REVIEW_ARTIFACTS) {
      await picker.scrollIntoViewIfNeeded();
      await page.screenshot({path:path.join(process.env.REVIEW_ARTIFACTS,'library-versions-390.png')});
    }
    const cancelled = jobs.find(j=>j.status==='cancelled' && matches.some(m=>m.demo_hash===j.demo_hash && m.id!==j.id));
    if (cancelled) {
      await page.getByRole('button',{name:'Library',exact:true}).click();
      await search.fill(cancelled.id);
      await page.getByLabel('Filter match status',{exact:true}).selectOption('cancelled');
      await search.press('Enter');
      const selected = page.locator('.library-selection');
      await selected.getByRole('button',{name:'Retry',exact:true}).waitFor();
      assert.ok((await selected.innerText()).includes(cancelled.filename));
      assert.equal(new URL(page.url()).searchParams.get('job'),cancelled.id);
    }
    console.log('Passed 390px keyboard search, historical report and version switching');
  }finally{await browser.close();}
}
verify().catch(e=>{console.error(e);process.exitCode=1;});
