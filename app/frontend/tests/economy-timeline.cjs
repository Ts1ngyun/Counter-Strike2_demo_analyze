// Requires a real report with a complete five-player equipment snapshot.
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');

async function verify(){
  const origin=process.env.REVIEW_TEST_ORIGIN, job=process.env.REVIEW_JOB;
  assert.ok(job && ['localhost','127.0.0.1'].includes(new URL(origin).hostname));
  const browser=await chromium.launch({executablePath:process.env.REVIEW_CHROMIUM});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.addInitScript(()=>{
      localStorage.setItem('cs2.language.v1','en');
      localStorage.setItem('demo-lab.appearance.v3',JSON.stringify({layout:'modular'}));
    });
    const response=await page.request.get(origin+'/api/jobs/'+job+'/result?compact=true');
    assert.ok(response.ok());const report=await response.json();
    const rounds=report.rounds.filter(r=>r.complete && r.phase==='official');
    const index=rounds.findIndex(r=>Number.isSafeInteger(r.opening_equipment?.tick) &&
      Object.values(r.opening_equipment.teams).some(s=>s.value!=null && s.players.length===5));
    assert.ok(index>=0,'A complete real equipment snapshot is required');
    const round=rounds[index], snap=round.opening_equipment;
    await page.goto(origin+'/?job='+job);
    await page.getByRole('button',{name:'Match report',exact:true}).click();
    const timeline=page.getByRole('region',{name:'Round opening equipment'});
    const row=timeline.getByRole('button').nth(index);
    const format=n=>'$'+new Intl.NumberFormat('en-US').format(n);
    for(const [i,team] of ['2','3'].entries()){
      const side=snap.teams[team];
      if(side.value!=null){
        assert.equal(side.players.length,5);
        assert.ok(side.players.every(p=>Number.isFinite(p.value)));
        assert.equal(side.players.reduce((n,p)=>n+p.value,0),side.value);
        assert.equal(await row.locator('.economy-side').nth(i).innerText(),format(side.value));
      }
    }
    await timeline.scrollIntoViewIfNeeded();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    if(process.env.REVIEW_ARTIFACTS) await page.screenshot({path:path.join(process.env.REVIEW_ARTIFACTS,'economy-390.png')});
    const team=['2','3'].find(k=>snap.teams[k].value!=null);
    const player=snap.teams[team].players[0];
    await timeline.getByLabel('Equipment scope').selectOption(player.player_id);
    assert.equal(await row.locator('.economy-side').nth(team==='2'?0:1).innerText(),format(player.value));
    await row.press('Enter');
    await page.waitForFunction(({tick,rid})=>document.querySelector('.replay-slider:enabled')?.value===String(tick)
      && new URLSearchParams(location.search).get('round')===rid,{tick:snap.tick,rid:round.round_id});
    console.log('Verified real team totals, individual equipment and keyboard seek to freeze end at 390px.');
  }finally{await browser.close();}
}
verify().catch(e=>{console.error(e);process.exitCode=1;});
