import {SegmentDesk} from './segments.js';
const $ = (q) => document.querySelector(q);
const $$ = (q) => [...document.querySelectorAll(q)];
let catalog, state, phones, legacy = [], selected = 'i', token, currentSample;
let recorder = null, stream = null, pending = null, selectedRecording = null, recordingTarget = null;
let context, playing = null, generation = 0, quiz = null, quizHeard = false, buffer = [];
let pendingURL = null, toastTimer, recordingTimer, desk, micOpening = false;
let mandarin, learningMode='ipa', lessonId='zh-i', ipaSelected='i';
const lesson=()=>learningMode==='mandarin'?mandarin.lessons.find(l=>l.id===lessonId):null;

function toast(text, error = false) {
  $('#toast').textContent = text; $('#toast').className = error ? 'error' : ''; $('#toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').hidden = true, 5500);
}
async function request(path, body, raw = false) {
  const options = body === undefined ? {} : {method:'POST', headers:{'X-IPA-Token': token, ...(raw ? {} : {'Content-Type':'application/json'})}, body: raw ? body : JSON.stringify(body)};
  const response = await fetch(path, options);
  if (!response.ok) { let message = `请求失败 ${response.status}`; try {message = (await response.json()).error || message;} catch {} throw new Error(message); }
  return response;
}
const json = async (path, body) => (await request(path, body)).json();
function stop() {
  desk?.stop();
  generation++;
  if (playing) { playing.pause(); playing.currentTime = 0; playing = null; }
  $('#playing').textContent = '播放已停止';
}
async function play(url, label, loop = false, sequence = null) {
  if(micOpening||recorder?.state==='recording') throw new Error('请先停止录音，再播放示范或回听');
  desk?.stop();
  const ticket = sequence ?? ++generation;
  if (playing) { playing.pause(); playing.currentTime = 0; }
  const audio = new Audio(url); audio.loop = loop; playing = audio;
  $('#playing').textContent = '正在播放 · ' + label;
  return new Promise((resolve, reject) => {
    const finish = () => { if(playing === audio) { playing = null; $('#playing').textContent = '播放结束 · ' + label; } resolve(); };
    audio.onended = finish; audio.onpause = () => { if (!audio.ended) resolve(); };
    audio.onerror = () => reject(new Error('音频无法播放，请检查文件或浏览器格式支持'));
    if (ticket !== generation) return resolve();
    audio.play().catch(reject);
  });
}
async function sequence(items) {
  stop(); const ticket = generation;
  for (const item of items) { if (ticket !== generation) break; await play(item.url, item.label, false, ticket); }
}
function audioContext() { context ??= new AudioContext(); return context; }
function wave(source, canvas, guard = null) {
  const kind=canvas.id==='record-wave'?'recording':'reference';
  const id=kind==='reference'?currentSample?.id:(pending?'pending':selectedRecording?.id);
  return desk.load(kind,source,id??null,guard);
}
function sampleFor(id) { return catalog.samples.find(x=>x.phone===id); }
function view(name) {
  stop();
  if(micOpening||recorder?.state==='recording'){toast('请先停止当前录音');return;}
  $$('.view').forEach(x=>x.hidden = x.id !== 'view-'+name);
  $$('nav button').forEach(x=>x.classList.toggle('active',x.dataset.view === name));
  const labels = {learn:['从一个声音开始','看音标，听示范，录下自己的发音。'],compare:['听见细微的差别','从一组对比，理解一个发音特征。'],practice:['把声音认出来','先听，再选择，最后揭晓。'],compose:['自己的音素机','选择音素，试听一段声音组合。']};
  $('#page-title').textContent=labels[name][0]; $('#page-subtitle').textContent=labels[name][1];
  if(name==='learn') renderPhone(); if(name==='practice' && !quiz) newQuestion().catch(error);
}
function error(e) { toast(e.message || String(e), true); }
function renderTiles(filter=$('.segmented .selected')?.dataset.filter||'常用') {
  const root=$('#phone-grid'); root.replaceChildren();
  const category=$('#phone-kind-filter').value, query=$('#phone-search').value.trim().normalize('NFD').toLocaleLowerCase();
  const visible=catalog.phones.filter(p=>(filter==='全部'||p.common!==false)&&(category==='全部分类'||p.kind===category)&&(!query||[p.ipa,p.name,p.kind,...p.features,p.example||''].join(' ').normalize('NFD').toLocaleLowerCase().includes(query)));
  $('#inventory-count').textContent=`${visible.length} / ${catalog.phones.length}`;
  for(const p of visible) {
    const b=document.createElement('button'); b.className='phone-tile'+(p.id===selected?' active':''); b.dataset.phone=p.id;
    const sym=document.createElement('span');sym.className='ipa';sym.textContent=p.ipa;
    const info=document.createElement('small');info.textContent=sampleFor(p.id)?'真人参考':p.legacy?'可合成':['附加符','超音段','声调'].includes(p.kind)?'转写标记':'待补音频';b.append(sym,info);
    if(sampleFor(p.id)){const dot=document.createElement('span');dot.className='audio-dot';b.append(dot);}
    b.onclick=()=>selectPhone(p.id); root.append(b);
  }
  if(!visible.length){const empty=document.createElement('p');empty.className='empty-inventory';empty.textContent='未找到匹配项。可切换“完整目录”，或清空搜索和分类。';root.append(empty);}
}
function selectPhone(id) {
  if(micOpening||recorder?.state==='recording') {toast('请先停止当前录音');return;}
  if(pending && !confirm('当前录音尚未保存。切换音标会丢弃这次未保存录音，是否继续？')) return;
  stop(); clearPending(); selected=id; selectedRecording=null;
  $$('.phone-tile').forEach(b=>b.classList.toggle('active',b.dataset.phone===selected));renderPhone();
}
function renderPhone() {
  const p=phones.get(selected);currentSample=lesson()?.reference===false?null:sampleFor(selected);
  $('#big-ipa').textContent=p.ipa;$('#phone-name').textContent=p.name;$('#phone-kind').textContent=p.kind;
  $('#tip').textContent=lesson()?lesson().tip:p.tip;$('#features').replaceChildren(...p.features.map(f=>{const s=document.createElement('span');s.textContent=f;return s;}));
  $('#codepoints').textContent=[...(p.raw||p.ipa)].map(c=>'U+'+c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0')).join(' · ');
  const toneLesson=lesson()?.group==='声调';$('.phone-detail').classList.toggle('tone-detail',toneLesson);
  if(toneLesson){
    $('#big-ipa').textContent=lesson().ipa;$('#phone-name').textContent=`${lesson().text} ${lesson().pinyin} · 单字调型`;$('#phone-kind').textContent='声调';
    $('#features').replaceChildren(...['单字调','调型示意','相对音高'].map(f=>Object.assign(document.createElement('span'),{textContent:f})));
    $('#codepoints').textContent='调型是学习示意；具体实现随语境变化。';
  }
  $('#sample-badge').textContent=currentSample?'真人 · 来源页标注':'素材待补';
  $('#sample-description').textContent=currentSample?`${currentSample.transcription} · ${currentSample.author} · 原始录音`:(p.kind==='附加符'||p.kind==='超音段'||p.kind==='声调')?'这是转写标记，不是独立的音。按说明中的组合或示例练习。':'此条目暂缺本地真人参考。可查看说明、录音或使用已支持的英语映射合成。';
  $('#play-reference').disabled=!currentSample;$('#loop-reference').disabled=!currentSample;
  $('#play-synth').hidden=learningMode==='mandarin';$('#play-synth').disabled=learningMode==='mandarin'||!p.legacy||!legacy.length;
  const detail=$('#source-detail'); detail.replaceChildren();
  if(currentSample) {
    const s=currentSample;const text=document.createElement('p');text.textContent=`作者：${s.author}。目标/内容：${s.transcription}。${s.description||''} ${s.review}。${s.changes}。取得日期：${s.retrieved}。`;
    const source=document.createElement('a');source.href=s.source;source.target='_blank';source.rel='noreferrer';source.textContent='原文件说明 ↗';
    const license=document.createElement('a');license.href=s.license_url;license.target='_blank';license.rel='noreferrer';license.textContent=s.license+' ↗';
    const hash=document.createElement('small');hash.textContent='SHA-256 '+s.sha256; detail.append(text,source,license,document.createElement('br'),hash);
  } else detail.textContent=p.legacy_note||'暂未收录本地示范；可查官方音标表和发音动作来源。转写标记应放入组合或语境中学习。';
  if(lesson()){
    $('#sample-badge').textContent=currentSample?'通用 IPA 真人参考':'普通话真人待补';
    $('#sample-description').textContent=currentSample?`${currentSample.transcription} · ${currentSample.author} · 这是通用 IPA 素材，不是“${lesson().text}”的普通话录音。`:'本课暂无已授权的普通话真人参考；可听上方本机合成、录音并单独选段循环。';
    if(!currentSample)detail.textContent='本课未收录普通话真人录音。上方合成例字由本机 Windows 中文音色生成，不能替代真人审音。';
  }
  renderRecordings();
}
function renderRecordings() {
  const list=state.recordings.filter(r=>r.phone===selected&&(lesson()?r.lesson===lessonId:!r.lesson)).slice().reverse();const select=$('#record-select');select.replaceChildren();
  if(!list.length){const o=new Option('还没有保存的录音','');select.add(o);selectedRecording=null;}
  else {
    for(const r of list)select.add(new Option(`${new Date(r.created).toLocaleString('zh-CN')} · ${r.note||'未写备注'}`,r.id));
    selectedRecording=list.find(r=>r.id===selectedRecording?.id)||list[0];select.value=selectedRecording.id;
  }
  $('#note').value=selectedRecording?.note||'';$('#save-note').disabled=!selectedRecording;
  $('#mandarin-note').disabled=!selectedRecording||!!pending;
  $('#record-status').textContent=pending?'新录音未保存':selectedRecording?'已保存 '+list.length+' 次':'等待录音';
  $('#play-recording').disabled=!pending&&!selectedRecording;
  $('#play-ab').disabled=(!pending&&!selectedRecording)||!currentSample;
  desk.restore(pending?'pending':selectedRecording?.id||(lesson()?'lesson:'+lessonId:'phone:'+selected),pending?.segments||selectedRecording?.segments);
  const target=selected, rid=selectedRecording?.id, draft=pending;
  wave(currentSample?'/'+currentSample.file:null,$('#reference-wave'),()=>selected===target).catch(error);
  wave(pending?pending.blob:recordURL(),$('#record-wave'),()=>selected===target&&pending===draft&&selectedRecording?.id===rid).catch(error);
  $('#save-segments').disabled=!pending&&!selectedRecording;
  renderStats();
}
function recordURL() { return pendingURL || (selectedRecording?'/recordings/'+selectedRecording.file:null); }
function clearPending() { if(pendingURL)URL.revokeObjectURL(pendingURL);pendingURL=null;pending=null;$('#unsaved').hidden=true; }
async function toggleRecord() {
  if(recorder?.state==='recording') {recorder.stop();return;}
  if(pending && !confirm('上一段录音尚未保存，重新录音会丢弃它，是否继续？'))return;
  stop();clearPending();
  desk.restore('pending',{...desk.snapshot(null),recording:null});desk.load('recording',null,null);
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('此浏览器无法使用麦克风，请从本机 localhost 地址打开');
  micOpening=true;
  try {stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});}
  catch(e) {throw new Error(e.name==='NotAllowedError'?'麦克风权限未开启。请在地址栏允许麦克风后重试。':e.name==='NotFoundError'?'未找到可用麦克风。连接麦克风后重试。':'无法打开麦克风：'+e.message);}finally{micOpening=false;}
  const mime=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(x=>MediaRecorder.isTypeSupported(x));
  if(!mime){stream.getTracks().forEach(t=>t.stop());throw new Error('浏览器没有支持的录音格式');}
  recordingTarget={phone:selected,sample:currentSample?.id??null,...(lesson()?{lesson:lessonId}:{})};const chunks=[];
  try {recorder=new MediaRecorder(stream,{mimeType:mime});}catch(e){stream.getTracks().forEach(t=>t.stop());throw e;}
  recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  recorder.onerror=e=>{error(e.error||new Error('录音失败'));recorder.stop();};
  recorder.onstop=()=>{
    clearTimeout(recordingTimer);stream.getTracks().forEach(t=>t.stop());
    const blob=new Blob(chunks,{type:recorder.mimeType});
    $('#record').textContent='● 开始录音';$('#record').classList.remove('is-recording');
    if(blob.size<32){toast('没有取得有效音频，请重试',true);return;}
    pending={blob,...recordingTarget};pendingURL=URL.createObjectURL(blob);$('#unsaved').hidden=false;
    renderRecordings();toast('录音已停止。回听后点击“保存这次录音”。');
  };
  recorder.start();$('#record').textContent='■ 停止录音';$('#record').classList.add('is-recording');$('#record-status').textContent='正在录音 · 最长 60 秒';
  $('#record-wave-info').textContent='正在录音，停止后生成整段波形。';
  recordingTimer=setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},60000);
}
async function saveRecording() {
  if(!pending)return;
  const snapshot=pending;const button=$('#save-recording');button.disabled=true;
  try {
    const bytes=new Uint8Array(await snapshot.blob.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
    const item=await json('/api/recordings',{phone:snapshot.phone,sample:snapshot.sample,mime:snapshot.blob.type,audio:btoa(binary),...(snapshot.lesson?{lesson:snapshot.lesson}:{}),segments:desk.snapshot('pending')});
    state.recordings.push(item);selectedRecording=item;clearPending();renderRecordings();desk.savedNow(item.segments);toast('已保存到本机。重新打开后仍可回听。');
  }finally{button.disabled=false;}
}
async function synth(ids) {
  if(micOpening||recorder?.state==='recording')throw new Error('请先停止录音再试听合成音');
  stop(); const ticket=generation;
  $('#playing').textContent='正在生成机械合成音…';
  const blob=await (await request('/api/speech',{ids})).blob();if(ticket!==generation)return;
  const url=URL.createObjectURL(blob);try{await play(url,'英语机械合成',false,ticket);}finally{URL.revokeObjectURL(url);}
}
function renderCompare() {
  $('#compare-grid').replaceChildren(...['i','y'].map(id=>{
    const p=phones.get(id),s=sampleFor(id);const card=document.createElement('article');card.className='card compare-phone';
    const symbol=document.createElement('div');symbol.className='big-ipa';symbol.textContent=id;
    const name=document.createElement('h2');name.textContent=p.name;
    const info=document.createElement('p');info.textContent=id==='i'?'相同的舌位，双唇不收圆。':'保持前、高的舌位，双唇收圆。';
    const b=document.createElement('button');b.textContent='▶ 听 ['+id+']';b.disabled=!s;b.onclick=()=>play('/'+s.file,'真人参考 ['+id+']').catch(error);
    card.append(symbol,name,info,b);return card;
  }));
}
async function newQuestion(){stop();quiz=await json('/api/question');quizHeard=false;$('#quiz-result').textContent='';$('.quiz-orb').textContent='?';$$('[data-answer]').forEach(b=>b.disabled=true);$('#quiz-play').disabled=false;}
async function answer(choice){
  if(!quiz||!quizHeard)return;$$('[data-answer]').forEach(b=>b.disabled=true);
  const result=await json('/api/answer',{id:quiz.id,choice});state.attempts.push(result);quiz=null;
  const p=catalog.samples.find(s=>s.id===result.sample);$('.quiz-orb').textContent=p.phone;
  $('#quiz-result').textContent=(result.correct?'辨认正确。':'本题听到的是 ['+p.phone+']。')+' 来源：'+p.author+' · '+p.transcription;
  $('#quiz-play').disabled=true;renderStats();
}
function renderStats(){
  const a=state.attempts,n=a.length,correct=a.filter(x=>x.correct).length;
  $('#stats-number').replaceChildren(document.createTextNode(String(n)),Object.assign(document.createElement('span'),{textContent:'次作答'}));
  $('#stats-detail').textContent=n?`辨认正确 ${correct} 次 · 待复习 ${n-correct} 次`:'从两段参考音开始，记录会保存在本机。';
  $('#attempt-list').replaceChildren(...a.slice(-5).reverse().map(x=>{const d=document.createElement('div');d.className='attempt';d.textContent=`${x.correct?'✓':'↻'} 选择 [${x.choice}] · ${new Date(x.created).toLocaleString('zh-CN')}`;return d;}));
}
function renderBuffer(){ $('#buffer').textContent=buffer.length?buffer.map(id=>legacy.find(p=>p.id===id).ipa).join(' '):'选择下方音素';$('#compose-play').disabled=!buffer.length; }
function renderLegacy(){
  $('#legacy-grid').replaceChildren(...legacy.map(p=>{const b=document.createElement('button');b.textContent=p.ipa;const s=document.createElement('small');s.textContent=p.example;b.append(s);b.onclick=()=>{if(buffer.length>=30)return toast('最多 30 个音素');buffer.push(p.id);renderBuffer();};return b;}));
  $('#engine-status').textContent=legacy.length?'已连接本机音素机源码；首次播放时检查 eSpeak 引擎。':'音素机源码未连接，其他学习功能仍可使用。';renderBuffer();
}
function saveModePreference(){try{localStorage.setItem('ipa-learning-mode',JSON.stringify({mode:learningMode,lesson:lessonId}));}catch{}}
function canChangeMode(){
  stop();
  if(micOpening||recorder?.state==='recording'){toast('请先停止当前录音');return false;}
  if(pending){toast('请先保存新录音，再切换模式或普通话课程');return false;}
  if(desk.dirty&&!confirm('当前选段设置尚未保存。切换会丢弃这些范围，是否继续？'))return false;
  return true;
}
function setLearningMode(next){
  if(!canChangeMode())return;
  if(next==='mandarin'&&learningMode!=='mandarin')ipaSelected=selected;
  learningMode=next;selected=lesson()?.phone||ipaSelected;selectedRecording=null;
  saveModePreference();renderMode();renderTiles();view('learn');
}
function selectLesson(id){
  if(!canChangeMode())return;
  lessonId=id;selected=lesson().phone;selectedRecording=null;saveModePreference();renderMode();renderPhone();
}
function renderMode(){
  const zh=learningMode==='mandarin';$('#ipa-inventory').hidden=zh;$('#mandarin-mode').hidden=!zh;
  for(const [id,active] of [['mode-ipa',!zh],['mode-mandarin',zh]]){$('#'+id).classList.toggle('active',active);$('#'+id).setAttribute('aria-pressed',String(active));}
  if(!zh)return;
  const l=lesson();$('#mandarin-title').textContent=`${l.text} · ${l.pinyin}`;$('#mandarin-group-label').textContent=l.group;
  $('#mandarin-target').textContent=`${l.group==='声调'?'音节调型':'目标部分'} [${l.ipa}]`;
  $('#mandarin-tip').textContent=l.tip;$('#mandarin-checks').replaceChildren(...l.checks.map(x=>Object.assign(document.createElement('li'),{textContent:x})));
  $('#mandarin-contrast').textContent=l.contrast+' '+l.scope;
  $('#mandarin-sources').replaceChildren(...mandarin.sources.map(x=>{const a=document.createElement('a');a.textContent=x.title+' ↗';a.href=x.url;a.target='_blank';a.rel='noreferrer';return a;}));
  const q=$('#mandarin-search').value.trim().normalize('NFD').toLowerCase(),group=$('#mandarin-group').value;
  const rows=mandarin.lessons.filter(x=>(group==='全部课程'||x.group===group)&&(!q||[x.text,x.pinyin,x.ipa,x.search,x.tip].join(' ').normalize('NFD').toLowerCase().includes(q)));
  $('#mandarin-grid').replaceChildren(...rows.map(x=>{const b=document.createElement('button');b.dataset.lesson=x.id;b.className='mandarin-tile'+(x.id===lessonId?' active':'');const word=document.createElement('strong');word.textContent=x.text;const py=document.createElement('span');py.textContent=x.pinyin;const ipa=document.createElement('small');ipa.textContent='['+x.ipa+']';b.append(word,py,ipa);b.onclick=()=>selectLesson(x.id);return b;}));
  if(!rows.length)$('#mandarin-grid').textContent='未找到课程，请清空搜索或切换分类。';
}
async function speakMandarin(){
  if(micOpening||recorder?.state==='recording')throw new Error('请先停止录音再听合成例字');
  stop();const ticket=generation,l=lesson();$('#playing').textContent='正在生成普通话合成例字…';
  const blob=await(await request('/api/mandarin-speech',{lesson:l.id})).blob();if(ticket!==generation)return;
  const url=URL.createObjectURL(blob);try{await play(url,`普通话本机合成 · ${l.text} ${l.pinyin}`,false,ticket);}finally{URL.revokeObjectURL(url);}
}
function bind(){
  $('#mode-ipa').onclick=()=>setLearningMode('ipa');$('#mode-mandarin').onclick=()=>setLearningMode('mandarin');
  $('#mandarin-search').oninput=renderMode;$('#mandarin-group').onchange=renderMode;
  $('#mandarin-speak').onclick=()=>speakMandarin().catch(error);
  $('#mandarin-note').onclick=()=>{const l=lesson();$('#note').value=[$('#note').value,`普通话：${l.text} ${l.pinyin} [${l.ipa}]`,...l.checks.map(x=>'待确认：'+x)].filter(Boolean).join('\n').slice(0,2000);toast('已加入备注草稿，请点“保存备注”');};
  $$('nav button').forEach(b=>b.onclick=()=>view(b.dataset.view));
  $('#phone-search').oninput=()=>renderTiles();$('#phone-kind-filter').onchange=()=>renderTiles();
  $('#copy-phone').onclick=async()=>{try{const p=phones.get(selected),text=lesson()?.ipa||p.raw||p.ipa;await navigator.clipboard.writeText(text);toast('已复制 '+text);}catch(e){error(e);}};
  $$('.segmented button').forEach(b=>b.onclick=()=>{$$('.segmented button').forEach(x=>x.classList.toggle('selected',x===b));renderTiles(b.dataset.filter);});
  $('#play-reference').onclick=()=>play('/'+currentSample.file,'真人参考 ['+selected+']',$('#loop-reference').getAttribute('aria-pressed')==='true').catch(error);
  $('#loop-reference').onclick=()=>{const b=$('#loop-reference'),value=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',String(value));b.textContent=value?'↻ 循环开启':'↻ 循环';if(playing)playing.loop=value;};
  $('#play-synth').onclick=()=>synth([phones.get(selected).legacy]).catch(error);
  $('#record').onclick=async()=>{const b=$('#record');b.disabled=true;try{await toggleRecord();}catch(e){error(e);}finally{b.disabled=false;}};$('#save-recording').onclick=()=>saveRecording().catch(error);
  $('#play-recording').onclick=()=>play(recordURL(),'我的录音').catch(error);
  $('#play-ab').onclick=()=>sequence([{url:'/'+currentSample.file,label:'真人示范'},{url:recordURL(),label:'我的录音'}]).catch(error);
  $('#record-select').onchange=()=>{if(micOpening||recorder?.state==='recording'||pending){toast('请先停止并保存新录音再切换历史录音');$('#record-select').value=selectedRecording?.id||'';return;}stop();selectedRecording=state.recordings.find(r=>r.id===$('#record-select').value);renderRecordings();};
  $('#save-note').onclick=async()=>{try{await json('/api/note',{id:selectedRecording.id,note:$('#note').value});selectedRecording.note=$('#note').value;renderRecordings();toast('备注已保存');}catch(e){error(e);}};
  $('#stop-all').onclick=stop;
  $('#save-segments').onclick=async()=>{
    try{
      if(pending){toast('请点击“保存这次录音”，同时保存音频与选段');return;}
      if(!selectedRecording)return;
      const item=selectedRecording,segments=desk.snapshot(item.id);
      await json('/api/segments',{id:item.id,segments});item.segments=segments;
      if(selectedRecording===item&&!pending)desk.savedNow(segments);
      toast('选段设置已保存，原音频未修改');
    }catch(e){error(e);}
  };
  const pair=ids=>sequence(ids.map(id=>({url:'/'+sampleFor(id).file,label:'真人参考 ['+id+']'})));
  $('#compare-ab').onclick=()=>pair(['i','y']).catch(error);$('#compare-ba').onclick=()=>pair(['y','i']).catch(error);
  $('#go-record').onclick=()=>view('learn');
  $('#quiz-play').onclick=async()=>{try{if(!quiz)await newQuestion();await play(quiz.audio,'听辨题目');quizHeard=true;$$('[data-answer]').forEach(b=>b.disabled=false);}catch(e){error(e);}};
  $('#quiz-next').onclick=()=>newQuestion().catch(error);$$('[data-answer]').forEach(b=>b.onclick=()=>answer(b.dataset.answer).catch(error));
  $('#compose-play').onclick=()=>synth(buffer.slice()).catch(error);$('#compose-back').onclick=()=>{buffer.pop();renderBuffer();};$('#compose-clear').onclick=()=>{buffer=[];renderBuffer();};
  $('#compose-copy').onclick=async()=>{try{await navigator.clipboard.writeText(buffer.map(id=>legacy.find(p=>p.id===id).ipa).join(''));toast('IPA 已复制，可粘贴到个人声音工具');}catch(e){error(e);}};
  $('#export').onclick=()=>{if(pending)toast('未保存的新录音不在导出包中');const a=document.createElement('a');a.href='/api/export';a.download='ipa-study-backup.zip';a.click();};
  $('#import').onclick=()=>$('#import-file').click();$('#import-file').onchange=async()=>{const f=$('#import-file').files[0];if(!f)return;try{if(f.size>24*1024*1024)throw new Error('恢复包上限 24 MiB');const result=await(await request('/api/import',f,true)).json();state=await json('/api/state');renderRecordings();toast('已合并恢复，新增 '+result.added+' 条录音');}catch(e){error(e);}finally{$('#import-file').value='';}};
  window.addEventListener('pagehide',()=>{stop();if(recorder?.state==='recording')recorder.stop();stream?.getTracks().forEach(t=>t.stop());});
  window.addEventListener('beforeunload',e=>{stop();if(pending||desk.dirty||micOpening||recorder?.state==='recording'){e.preventDefault();e.returnValue='';}});
}
async function init(){
  [catalog,mandarin]=await Promise.all([json('/api/catalog'),json('/mandarin.json')]);token=catalog.token;phones=new Map(catalog.phones.map(p=>[p.id,p]));
  $('#inventory-summary').textContent=`${catalog.phones.length} 个条目 · ${catalog.samples.length} 段真人参考 · 录音保存在本机`;
  [state,legacy]=await Promise.all([json('/api/state'),json('/api/phonemes')]);
  desk=new SegmentDesk({context:audioContext,interrupt:stop,canPlay:()=>{if(micOpening||recorder?.state==='recording')throw new Error('请先停止录音，再播放选段');},notify:toast,changed:()=>{},read:async url=>(await request(url)).arrayBuffer()});
  try{const pref=JSON.parse(localStorage.getItem('ipa-learning-mode'));if(pref?.mode==='mandarin'){learningMode='mandarin';if(mandarin.lessons.some(x=>x.id===pref.lesson))lessonId=pref.lesson;selected=lesson().phone;}}catch{}
  bind();renderMode();renderTiles();renderPhone();renderCompare();renderLegacy();
  const hash=location.hash.slice(1);if(['compare','practice','compose'].includes(hash))view(hash);
  if(hash==='mandarin')setLearningMode('mandarin');
}
init().catch(error);
