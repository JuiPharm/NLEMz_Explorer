const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const url='http://127.0.0.1:8765/';
const rows=JSON.parse(fs.readFileSync('data/nlem.json','utf8'));
const meta=JSON.parse(fs.readFileSync('data/meta.json','utf8'));
const has=v=>!['','-','–','—'].includes(String(v??'').trim());
async function ready(){
 for(let i=0;i<40;i++){try{if((await fetch(url)).ok)return;}catch{} await new Promise(r=>setTimeout(r,250));}
 throw Error('Local test site not available');
}
async function main(){
 await ready();
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const count=async n=>page.waitForFunction(n=>Number(document.querySelector('#statShown').textContent.replace(/,/g,''))===n,n);
  const clear=async()=>{await page.locator('#clearBtn').click();await count(rows.length)};
  await page.goto(url);
  await count(rows.length);
  assert.match(await page.title(),/V2/);
  await page.locator('#hasCondition').check();await count(rows.filter(r=>has(r['เงื่อนไข'])).length);
  await clear();
  await page.locator('#hasWarning').check();await count(rows.filter(r=>has(r['คำเตือน/ข้อควรระวัง'])).length);
  await clear();
  await page.locator('[data-view="old"]').click();await count(rows.filter(r=>has(r['บัญชีย่อยเดิม'])&&r['บัญชีย่อยเดิม']!=='เพิ่ม').length);
  await clear();
  await page.locator('#changeFilter').selectOption(['C1','C4']);
  await count(rows.filter(r=>r.change_code.split(',').some(c=>['C1','C4'].includes(c.trim()))).length);
  await clear();
  await page.locator('#newAccountFilter').selectOption('b');await count(rows.filter(r=>r['บัญชีย่อยใหม่']==='b').length);
  await clear();
  await page.locator('#searchInput').fill('metforin');
  await page.waitForFunction(()=>/metformin/i.test(document.querySelector('.card-title')?.textContent||''));
  const first=page.locator('.card').first();
  await first.locator('[data-action="detail"]').click();
  assert.equal(await page.locator('#detailDialog').evaluate(d=>d.open),true);
  assert.match(await page.locator('#detailTitle').textContent(),/metformin/i);
  await page.locator('#closeDetail').click();
  const id=await first.locator('[data-action="fav"]').getAttribute('data-id');
  await first.locator('[data-action="fav"]').click();
  await page.reload();await count(rows.length);
  await page.locator('#favOnly').check();await count(1);
  assert.equal(await page.locator('.card [data-action="fav"]').getAttribute('data-id'),id);
  const downloadPromise=page.waitForEvent('download');await page.locator('#exportBtn').click();
  const download=await downloadPromise;
  const csv=fs.readFileSync(await download.path(),'utf8');
  assert.match(csv,/dataset_version/);assert.ok(csv.includes(id));assert.ok(csv.includes(meta.dataset_version));
  await clear();await page.locator('#searchInput').fill('พารา');
  await page.waitForFunction(()=>/paracetamol/i.test(document.querySelector('.card-title')?.textContent||''));
  assert.deepEqual(errors,[]);
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await mobile.goto(url);
  await mobile.waitForFunction(()=>Number(document.querySelector('#statShown').textContent.replace(/,/g,''))>0);
  assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow');
  await mobile.locator('#searchInput').fill('paracetamol');
  await mobile.waitForFunction(()=>/paracetamol/i.test(document.querySelector('.card-title')?.textContent||''));
  await mobile.locator('.card [data-action="detail"]').first().click();
  assert.equal(await mobile.locator('#detailDialog').evaluate(d=>d.open),true);
  console.log('PASS: desktop and mobile; filters, search, detail, favorites persistence, CSV and viewport.');
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
