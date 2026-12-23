// Run on an isolated local data directory with a completed real match.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

async function main() {
  const origin = process.env.REVIEW_TEST_ORIGIN, job = process.env.REVIEW_JOB;
  assert.ok(job && ['localhost','127.0.0.1'].includes(new URL(origin).hostname));
  const browser = await chromium.launch({executablePath:process.env.REVIEW_CHROMIUM});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:900}});
    page.setDefaultTimeout(8000);
    const errors=[], roundRequests=[];
    page.on('pageerror',e => errors.push(e.message));
    page.on('request',r => {if(r.url().includes('/replay/frames?') && !r.url().includes('states_only')) roundRequests.push(r.url());});
    await page.addInitScript(()=>{
      localStorage.setItem('cs2.language.v1','en');
      localStorage.setItem('demo-lab.appearance.v3',JSON.stringify({layout:'modular'}));
    });
    await page.goto(origin+'/?view=replay&job='+job);
    const slider=page.locator('.replay-slider');
    await page.waitForFunction(()=>document.querySelector('.replay-slider:enabled') && document.querySelector('.replay-map g[role="button"]'));
    await page.getByLabel('Layer preset',{exact:true}).selectOption('tactics');
    await page.getByRole('button',{name:'Next key event',exact:true}).click();
    const at=Number(await slider.inputValue());
    const notebook=page.locator('.replay-notebook');
    await notebook.locator(':scope > summary').click();
    await page.getByRole('button',{name:'Mark in',exact:true}).click();
    await page.locator('.replay-transport').getByRole('spinbutton').fill(String(at+20));
    await page.getByRole('button',{name:'Mark out',exact:true}).click();
    const title='range-'+Date.now();
    await page.getByLabel('Clip title',{exact:true}).fill(title);
    await page.getByRole('button',{name:'Save clip',exact:true}).click();
    const saved=page.locator('.replay-bookmarks button').filter({hasText:title});
    assert.ok((await saved.innerText()).includes(at+'–'+(at+20)));
    await saved.click();
    await page.locator('.replay-tabs [data-panel="3d"]').click();
    await page.locator('.replay3d-canvas').waitFor();
    await page.locator('.replay3d-modes select').selectOption('tactical');
    await page.getByLabel('Quality',{exact:true}).selectOption('low');
    await page.locator('.replay-transport select').selectOption('2');
    await page.locator('.moment-loop input').check();
    await page.getByRole('button',{name:'Play',exact:true}).click();
    await page.waitForFunction(({start,end})=>{
      const tick=Number(document.querySelector('.replay-slider').value),previous=window.__previousRangeTick;
      window.__previousRangeTick=tick;
      return tick>=start && tick<=end && previous!==undefined && tick<previous;
    },{start:at,end:at+20});
    await page.getByRole('button',{name:'Pause',exact:true}).click();
    assert.equal(roundRequests.length,1,'A 2D/3D switch should reuse the loaded round');
    const paused=await slider.inputValue();
    await page.reload();
    await page.waitForFunction(value=>document.querySelector('.replay-slider:enabled')?.value===value,paused);
    assert.equal(await page.locator('.replay3d-modes select').inputValue(),'tactical');
    assert.equal(await page.locator('.replay-transport select').inputValue(),'2');
    assert.equal(await page.getByLabel('Quality',{exact:true}).inputValue(),'low');
    await page.locator('.replay-tabs [data-panel="2d"]').click();
    await page.getByRole('button',{name:'Next round',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.replay-slider:enabled'));
    await notebook.locator(':scope > summary').click();
    await saved.click();
    await page.waitForFunction(t=>document.querySelector('.replay-slider:enabled')?.value===String(t),at);
    assert.ok((await page.locator('.clip-range').innerText()).includes(String(at+20)));
    assert.deepEqual(errors,[]);
    console.log('Verified clip endpoints, loop, cross-round bookmark, camera, quality, speed and shared frame transport.');
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
