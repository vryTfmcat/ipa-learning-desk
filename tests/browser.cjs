const { chromium } = require('C:/Users/86137/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {spawn} = require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'), tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ipa-prototype-test-'));
const port=18788, base='http://127.0.0.1:'+port;
const server=spawn('C:/Users/86137/miniforge3/python.exe',['server.py','--port',String(port),'--store',tmp],{cwd:root,env:{...process.env,PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1'},windowsHide:true});
let browser;const errors=[],checks=[];
const check=(label)=>{checks.push(label);console.log('PASS '+label);};
async function post(route, body, token, raw=false){return fetch(base+route,{method:'POST',headers:{'X-IPA-Token':token,...(raw?{}:{'Content-Type':'application/json'})},body:raw?body:JSON.stringify(body)});}
(async()=>{
  for(let i=0;i<60;i++){try{if((await fetch(base+'/api/health')).ok)break;}catch{} await new Promise(r=>setTimeout(r,150));}
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required']});
  const context=await browser.newContext({viewport:{width:1440,height:1100},acceptDownloads:true,permissions:['microphone']});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&/Content Security Policy|connect-src/.test(m.text()))errors.push(m.text());});
  async function assertWave(){
    await page.waitForFunction(()=>{const cv=document.querySelector('#record-wave');if(!(Number(cv.dataset.duration)>0))return false;const p=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;for(let i=0;i<p.length;i+=4)if(p[i]===130&&p[i+1]===157&&p[i+2]===134&&p[i+3]>0)return true;return false;},{},{timeout:4000});
  }
  await page.goto(base);await page.locator('#phone-name').filter({hasText:'高前不圆唇元音'}).waitFor();
  const catalog=await (await fetch(base+'/api/catalog')).json();assert.equal(await page.locator('.phone-tile').count(),catalog.phones.filter(p=>p.common!==false).length);check('common inventory and initial metadata');
  assert.ok(catalog.samples.length>=2);const token=catalog.token;
  const decoded=await page.evaluate(async(samples)=>{const c=new AudioContext();const result=[];try{for(const s of samples){const b=await c.decodeAudioData(await(await fetch('/'+s.file)).arrayBuffer());result.push({id:s.id,duration:b.duration,channels:b.numberOfChannels});}}finally{await c.close();}return result;},catalog.samples);
  assert.ok(decoded.every(s=>s.duration>0&&s.channels>=1));check('all collected references decode with positive duration');
  await page.click('[data-filter="全部"]');assert.equal(await page.locator('.phone-tile').count(),catalog.phones.length);
  await page.fill('#phone-search','t͡ɕ');assert.ok(await page.locator('.phone-tile').count()>=1);
  await page.fill('#phone-search','');await page.selectOption('#phone-kind-filter','附加符');assert.equal(await page.locator('.phone-tile').count(),31);
  await page.getByRole('button',{name:/◌̃/}).click();assert.match(await page.locator('#tip').textContent(),/鼻腔/);assert.equal(await page.locator('#play-synth').isDisabled(),true);
  await page.selectOption('#phone-kind-filter','全部分类');await page.click('[data-filter="常用"]');await page.click('[data-phone="i"]');check('full inventory, search, category, and non-independent diacritic handling');
  const audio=await fetch(base+'/media/commons-i-01.ogg');assert.equal(Buffer.from(await audio.arrayBuffer()).subarray(0,4).toString(),'OggS');
  await page.click('#play-reference');await page.waitForFunction(()=>document.querySelector('#playing').textContent.includes('播放结束'));check('real reference decoding and playback ended');
  await page.click('[data-phone="y"]');await page.locator('#phone-name').filter({hasText:'高前圆唇元音'}).waitFor();
  await page.click('#record');await page.waitForFunction(()=>document.querySelector('#record').textContent.includes('停止录音'));await page.click('#play-reference');await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('请先停止录音'));assert.equal(await page.locator('#record-status').textContent(),'正在录音 · 最长 60 秒');await page.waitForTimeout(1400);await page.click('#record');await page.locator('#unsaved').waitFor({state:'visible'});
  await assertWave();assert.match(await page.locator('#record-wave-info').textContent(),/秒 · 峰值 .*dBFS/);
  fs.mkdirSync(path.join(root,'test-results'),{recursive:true});await page.locator('.recording-card').screenshot({path:path.join(root,'test-results','recording-wave.png')});check('unsaved microphone recording has visible decoded waveform and signal metadata');
  await page.click('#save-recording');await page.waitForFunction(()=>document.querySelector('#record-status').textContent.includes('已保存'));await assertWave();check('microphone recording and explicit durable save (synthetic test mic)');
  await page.fill('#note','自动验收录音，不是用户声音');await page.click('#save-note');await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('备注已保存'));
  await page.reload();await page.locator('#phone-name').waitFor();await page.click('[data-phone="y"]');await page.waitForFunction(()=>document.querySelector('#note').value==='自动验收录音，不是用户声音');
  await assertWave();await page.click('#play-ab');await page.waitForFunction(()=>document.querySelector('#playing').textContent==='播放结束 · 我的录音');check('record metadata, visible waveform restored and A/B playback completed');
  const saved=await(await fetch(base+'/api/state')).json();assert.equal(saved.recordings.length,1);assert.equal(saved.recordings[0].sample,'commons-y-01');
  await page.click('[data-zone="listen"]');await page.click('[data-view="compare"]');await page.click('#compare-ab');await page.waitForFunction(()=>document.querySelector('#playing').textContent==='播放结束 · [y]');check('reference comparison sequence');
  await page.click('[data-view="practice"]');await page.click('#quiz-play');await page.locator('[data-answer]:enabled').first().waitFor();await page.locator('[data-answer]:enabled').first().click();await page.waitForFunction(()=>document.querySelector('#stats-number').textContent.startsWith('1'));check('listen-before-answer quiz persisted');
  const q=await(await fetch(base+'/api/question')).json();const answered=await post('/api/answer',{id:q.id,choice:'y'},token);assert.equal(answered.status,200);assert.equal((await post('/api/answer',{id:q.id,choice:'y'},token)).status,400);check('duplicate answer rejected');
  await page.click('[data-zone="studio"]');await page.click('[data-view="compose"]');await page.locator('#legacy-grid button').first().click();await page.click('#compose-play');await page.waitForFunction(()=>document.querySelector('#playing').textContent==='播放结束 · 英语机械合成',{timeout:20000});check('existing phoneme machine real synthesis');
  const backup=Buffer.from(await(await fetch(base+'/api/export')).arrayBuffer());assert.equal(backup.subarray(0,2).toString(),'PK');assert.equal((await post('/api/import',backup,token,true)).status,200);assert.equal((await(await fetch(base+'/api/state')).json()).recordings.length,1);check('backup ZIP and duplicate-free merge');
  assert.equal((await post('/api/note',{id:saved.recordings[0].id,note:'bad'},'wrong')).status,403);
  assert.equal((await fetch(base+'/server.py')).status,404);check('write token and source-file boundaries');
  await page.click('[data-zone="learn"]');await page.click('[data-view="learn"]');await page.click('[data-phone="i"]');await page.waitForTimeout(250);fs.mkdirSync(path.join(root,'test-results'),{recursive:true});await page.screenshot({path:path.join(root,'test-results','desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:path.join(root,'test-results','mobile.png'),fullPage:true});check('mobile no horizontal overflow');
  assert.deepEqual(errors,[]);check('zero page JS errors');
  fs.writeFileSync(path.join(root,'test-results','browser.json'),JSON.stringify({checks,errors,recording:'isolated fake microphone; no user-data writes'},null,2));
})().catch(e=>{console.error(e);console.error(errors);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();server.kill();const resolved=path.resolve(tmp);if(path.dirname(resolved)!==path.resolve(os.tmpdir())||!path.basename(resolved).startsWith('ipa-prototype-test-'))throw new Error('Unexpected temporary store path');fs.rmSync(resolved,{recursive:true,force:true});});
