// Playback-only selections. AudioBuffers and original files are never rewritten.
export class SegmentDesk {
  constructor({context, interrupt, canPlay, notify, changed, read}) {
    Object.assign(this,{context,interrupt,canPlay,notify,changed,read});
    this.tracks = {}; this.session = null; this.dirty = false; this.practiceKey = null;
    for(const [kind,id,label] of [['reference','reference-wave','示范'],['recording','record-wave','本人']]) {
      const canvas=document.getElementById(id);
      const box=document.createElement('div');box.className='segment-tools';
      box.innerHTML=`<div class="segment-inputs"><label>起点（秒）<input id="${kind}-start" type="number" min="0" step="0.001" inputmode="decimal" aria-label="${label}选段起点"></label><label>终点（秒）<input id="${kind}-end" type="number" min="0" step="0.001" inputmode="decimal" aria-label="${label}选段终点"></label><button id="${kind}-apply">应用时间</button></div><p id="${kind}-range" class="range-label" role="status">未选段 · 拖动波形，或输入起止秒数（至少 0.020 秒）</p><div class="controls"><button id="${kind}-segment-play">▶ 播放选段</button><button id="${kind}-segment-loop">↻ 循环选段</button><button id="${kind}-segment-pause">暂停 / 继续</button><button id="${kind}-segment-clear">清除选段</button></div>`;
      canvas.after(box);canvas.setAttribute('aria-describedby',`${kind}-range`);
      this.tracks[kind]={kind,label,canvas,box,buffer:null,id:null,range:null,ticket:0,error:null};
      const click=(suffix,fn)=>document.getElementById(`${kind}-${suffix}`).onclick=()=>{try{fn();}catch(e){notify(e.message,true);}};
      // Zero is a valid start. Empty fields must not become an accidental zero.
      this.el(kind,'apply').onclick=()=>{try{const a=this.el(kind,'start'),b=this.el(kind,'end');this.setRange(kind,a.value===''?NaN:Number(a.value),b.value===''?NaN:Number(b.value));}catch(e){notify(e.message,true);}};
      click('segment-play',()=>this.start([kind],false));click('segment-loop',()=>this.start([kind],true));
      click('segment-pause',()=>this.pause());click('segment-clear',()=>this.clear(kind));
      this.bindPointer(kind);
    }
    const panel=document.createElement('article');panel.className='card segment-comparison';
    panel.innerHTML='<h2>选段对照</h2><p class="muted">上下共用秒刻度，从各自 0 秒开始；短音频右侧留空。不会自动对齐、拉伸或变速。波形不表示发音正确程度。</p><label class="gap-label">每段后的循环间隔（秒）<input id="segment-gap" type="number" min="0" max="10" step="0.1" value="0.3"></label><div class="controls"><button id="segments-ab" class="primary">▶ 示范选段 → 本人选段</button><button id="segments-ab-loop">↻ 交替循环</button><button id="segments-pause">暂停 / 继续</button><button id="segments-stop">停止</button><button id="save-segments">保存选段设置</button></div><p id="segment-status" role="status" class="muted">分别选好两段后交替回听；只有本人录音时也可单独循环。</p><p id="segment-save-status" role="status" class="muted"></p>';
    document.querySelector('.listening-stack').append(panel);
    document.getElementById('segments-ab').onclick=()=>this.start(['reference','recording'],false);
    document.getElementById('segments-ab-loop').onclick=()=>this.start(['reference','recording'],true);
    document.getElementById('segments-pause').onclick=()=>this.pause();
    document.getElementById('segments-stop').onclick=()=>interrupt();
    document.getElementById('segment-gap').onchange=()=>{this.stop();try{this.gap();this.markDirty();}catch(e){notify(e.message,true);}};
    this.observer=new ResizeObserver(()=>this.drawAll());
    for(const t of Object.values(this.tracks))this.observer.observe(t.canvas);
    this.drawAll();
  }
  el(kind,suffix){return document.getElementById(`${kind}-${suffix}`);}
  status(text){document.getElementById('segment-status').textContent=text;}
  gap(){const el=document.getElementById('segment-gap'),v=el.value===''?NaN:Number(el.value);if(!Number.isFinite(v)||v<0||v>10)throw new Error('循环间隔应在 0—10 秒之间');return v;}
  markDirty(){this.dirty=true;document.getElementById('segment-save-status').textContent='选段设置尚未保存';this.changed?.();}
  restore(key,value){
    if(this.practiceKey===key)return;
    this.stop();this.practiceKey=key;this.saved=value||null;this.dirty=false;
    document.getElementById('segment-gap').value=value?.interval??0.3;
    for(const t of Object.values(this.tracks)){t.range=null;this.applySaved(t);this.sync(t);}
    document.getElementById('segment-save-status').textContent=value?'已恢复选段设置':'旧练习或新录音：尚无选段设置';
  }
  applySaved(t){
    const r=this.saved?.[t.kind];
    if(t.buffer&&r&&r.audio_id===t.id){
      if(this.valid(t,r.start,r.end))t.range={start:r.start,end:r.end};
      else {t.range=null;this.notify(`${t.label}已存范围超出当前音频或太短，请重新选段`,true);}
    }
  }
  async load(kind,source,id,guard){
    const t=this.tracks[kind];
    if(t.id===id && t.source===source && (t.buffer||t.loading))return;
    this.stop();const ticket=++t.ticket;t.id=id;t.source=source;t.buffer=null;t.range=null;t.error=null;t.loading=!!source;
    this.sync(t);this.drawAll();
    if(kind==='recording')document.getElementById('record-wave-info').textContent=source?'正在解码录音波形…':'停止录音后显示整段波形。';
    if(!source)return;
    try{
      const raw=source instanceof Blob?await source.arrayBuffer():await this.read(source);
      const decoded=await this.context().decodeAudioData(raw);
      if(t.ticket!==ticket || (guard&&!guard()))return;
      t.buffer=decoded;t.loading=false;
      t.channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));
      let peak=0;for(const ch of t.channels)for(const x of ch)peak=Math.max(peak,Math.abs(x));
      t.gain=kind==='recording'&&peak>0?Math.min(8,1/peak):1;
      if(kind==='recording')document.getElementById('record-wave-info').textContent=`${decoded.duration.toFixed(2)} 秒 · 峰值 ${peak>0?(20*Math.log10(peak)).toFixed(1):'−∞'} dBFS · 波形显示放大 ${t.gain.toFixed(1)} 倍（不改变声音）${peak<0.001?' · 信号很弱，请回听并检查麦克风输入':''}`;
      this.applySaved(t);this.sync(t);this.drawAll();
    }catch(e){
      if(t.ticket!==ticket || (guard&&!guard()))return;
      t.loading=false;t.error=`${t.label}音频解码失败：${e.message||'浏览器不支持此格式'}。可保存原录音，换兼容浏览器或重新录制。`;
      if(kind==='recording')document.getElementById('record-wave-info').textContent=t.error;
      this.sync(t);this.drawAll();this.notify(t.error,true);
    }
  }
  valid(t,a,b){return !!t.buffer&&Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&b<=t.buffer.duration+1e-8&&b-a>=0.02-1e-8;}
  setRange(kind,a,b){
    const t=this.tracks[kind];this.stop();
    if(!this.valid(t,a,b))throw new Error(t.error||`请输入有效范围：0 ≤ 起点 < 终点 ≤ ${t.buffer?.duration.toFixed(3)??'音频时长'} 秒，选段至少 0.020 秒。`);
    t.range={start:a,end:b};this.sync(t);this.drawAll();this.markDirty();
  }
  clear(kind){this.stop();const t=this.tracks[kind];t.range=null;this.sync(t);this.drawAll();this.markDirty();}
  sync(t){
    const {kind,range,buffer,error,loading}=t;
    for(const edge of ['start','end']){const el=this.el(kind,edge);el.value=range?range[edge].toFixed(3):'';el.max=buffer?.duration??0;el.disabled=!buffer;}
    this.el(kind,'range').textContent=error||(loading?'正在解码…':!buffer?'没有可解码音频':range?`${range.start.toFixed(3)} → ${range.end.toFixed(3)} 秒 · 选段 ${(range.end-range.start).toFixed(3)} 秒`:'未选段 · 拖动波形，或输入起止秒数（至少 0.020 秒）');
    for(const suffix of ['apply','segment-clear'])this.el(kind,suffix).disabled=!buffer;
    for(const suffix of ['segment-play','segment-loop'])this.el(kind,suffix).disabled=!range||!buffer;
    const ready=Object.values(this.tracks).every(x=>x.buffer&&x.range);
    for(const id of ['segments-ab','segments-ab-loop']){const el=document.getElementById(id);if(el)el.disabled=!ready;}
  }
  extent(){return Math.max(1,...Object.values(this.tracks).map(t=>t.buffer?.duration||0));}
  drawAll(){for(const t of Object.values(this.tracks))this.draw(t);}
  draw(t){
    const cv=t.canvas,w=cv.clientWidth||300,h=112,dpr=devicePixelRatio||1;
    cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);const c=cv.getContext('2d');c.scale(dpr,dpr);
    const left=14,width=w-28,extent=this.extent(),mid=43,amp=32;const x=s=>left+s/extent*width;
    const step=extent<=2?0.25:extent<=5?0.5:extent<=10?1:extent<=30?5:10;
    c.font='10px "Segoe UI",sans-serif';c.fillStyle='#65746b';
    for(let s=0;s<=extent+1e-8;s+=step){const px=x(s);c.strokeStyle='#e4e9df';c.beginPath();c.moveTo(px,8);c.lineTo(px,85);c.stroke();c.fillText(`${s.toFixed(step<1?2:0)}s`,Math.max(0,Math.min(w-32,px-8)),105);}
    cv.dataset.extent=String(extent);cv.dataset.duration=String(t.buffer?.duration||0);
    if(!t.buffer)return;
    const duration=t.buffer.duration;c.strokeStyle='#c7d3c5';c.beginPath();c.moveTo(left,mid);c.lineTo(x(duration),mid);c.stroke();
    const key=`${w}:${extent}`;
    if(t.envelopeKey!==key||t.envelopeBuffer!==t.buffer){
      t.envelope=[];
      for(let px=left;px<x(duration);px+=2){
        const a=Math.floor((px-left)/width*extent*t.buffer.sampleRate),b=Math.min(t.buffer.length,Math.max(a+1,Math.ceil((px-left+2)/width*extent*t.buffer.sampleRate)));
        let lo=0,hi=0;for(const ch of t.channels)for(let i=a;i<b;i++){lo=Math.min(lo,ch[i]);hi=Math.max(hi,ch[i]);}
        t.envelope.push([px,lo,hi]);
      }
      t.envelopeKey=key;t.envelopeBuffer=t.buffer;
    }
    c.strokeStyle='#829d86';c.lineWidth=1.5;
    for(const [px,lo,hi] of t.envelope){c.beginPath();c.moveTo(px,mid-hi*t.gain*amp);c.lineTo(px,mid-lo*t.gain*amp+0.5);c.stroke();}
    if(t.range){
      const a=x(t.range.start),b=x(t.range.end);c.fillStyle='#44665b22';c.fillRect(a,6,b-a,77);
      for(const px of [a,b]){c.fillStyle='#44665b';c.fillRect(px-1,5,2,80);c.fillRect(px-5,30,10,26);c.fillStyle='#fff';c.fillRect(px-1,36,2,14);}
    }
    const s=this.session;
    if(s&&s.items[s.index]===t.kind&&s.stage==='audio'){
      const at=s.offset+(s.paused?0:this.context().currentTime-s.started);const px=x(Math.min(t.range.end,at));c.strokeStyle='#ac5948';c.beginPath();c.moveTo(px,4);c.lineTo(px,87);c.stroke();
    }
  }
  bindPointer(kind){
    const t=this.tracks[kind],cv=t.canvas;let drag=null;
    const time=e=>{const r=cv.getBoundingClientRect();return Math.max(0,Math.min(t.buffer.duration,(e.clientX-r.left-14)/(r.width-28)*this.extent()));};
    cv.onpointerdown=e=>{
      if(!t.buffer||e.button!==0)return;e.preventDefault();this.stop();cv.setPointerCapture(e.pointerId);
      const at=time(e),r=cv.getBoundingClientRect(),slop=16/(r.width-28)*this.extent();
      let edge=null;if(t.range){const a=Math.abs(at-t.range.start),b=Math.abs(at-t.range.end);if(Math.min(a,b)<slop)edge=a<=b?'start':'end';}
      drag={id:e.pointerId,anchor:at,edge,old:t.range?{...t.range}:null};if(!edge)t.range={start:at,end:at};this.drawAll();
    };
    cv.onpointermove=e=>{
      if(!drag||drag.id!==e.pointerId)return;const at=time(e);
      if(drag.edge){t.range={...t.range,[drag.edge]:at};if(t.range.start>t.range.end){const a=t.range.start;t.range.start=t.range.end;t.range.end=a;drag.edge=drag.edge==='start'?'end':'start';}}
      else t.range={start:Math.min(drag.anchor,at),end:Math.max(drag.anchor,at)};
      this.sync(t);this.drawAll();
    };
    cv.onpointerup=e=>{
      if(!drag||drag.id!==e.pointerId)return;const prior=drag.old;drag=null;if(cv.hasPointerCapture(e.pointerId))cv.releasePointerCapture(e.pointerId);
      if(!this.valid(t,t.range.start,t.range.end)){t.range=prior;this.notify('选段至少 0.020 秒；原选段已保留。',true);}else this.markDirty();
      this.sync(t);this.drawAll();
    };
    cv.onpointercancel=()=>{if(drag){t.range=drag.old;drag=null;this.sync(t);this.drawAll();}};
  }
  snapshot(recordingId){
    const out={interval:this.gap(),reference:null,recording:null};
    for(const t of Object.values(this.tracks))if(t.range)out[t.kind]={audio_id:t.kind==='recording'?recordingId:t.id,...t.range};
    return out;
  }
  savedNow(value){this.saved=value;this.dirty=false;document.getElementById('segment-save-status').textContent='选段设置已保存';}
  start(items,loop){
    try{
      this.canPlay();const gap=this.gap();
      for(const k of items){const t=this.tracks[k];if(!t.buffer||!t.range||!this.valid(t,t.range.start,t.range.end))throw new Error(t.error||`请先为${t.label}选择至少 0.020 秒的有效范围`);}
      this.interrupt();const s={items,index:0,offset:this.tracks[items[0]].range.start,loop,gap,paused:false,stage:'audio'};
      this.session=s;this.context().resume().then(()=>{if(this.session===s)this.run(s);}).catch(e=>{if(this.session===s){this.stop();this.notify('音频播放失败：'+e.message,true);}});
    }catch(e){this.notify(e.message,true);}
  }
  run(s){
    if(this.session!==s||s.paused)return;
    const t=this.tracks[s.items[s.index]],ctx=this.context();s.stage='audio';s.started=ctx.currentTime;
    const source=ctx.createBufferSource();source.buffer=t.buffer;source.connect(ctx.destination);this.source=source;
    source.onended=()=>{source.disconnect();if(this.source===source)this.source=null;if(this.session!==s||s.paused)return;this.after(s);};
    source.start(0,s.offset,Math.max(0,t.range.end-s.offset));this.status(`正在播放 · ${t.label}选段${s.loop?' · 循环':''}`);this.animate();
  }
  after(s){
    if(s.index===s.items.length-1&&!s.loop){this.stop();this.status('选段播放结束');return;}
    s.stage='gap';s.remaining=s.gap;this.wait(s);
  }
  wait(s){
    s.waitStarted=performance.now();this.status(`间隔 ${s.remaining.toFixed(2)} 秒 · ${s.loop?'循环中':'交替播放中'}`);
    this.timer=setTimeout(()=>{if(this.session!==s||s.paused)return;s.index=(s.index+1)%s.items.length;s.offset=this.tracks[s.items[s.index]].range.start;this.run(s);},s.remaining*1000);
  }
  pause(){
    const s=this.session;if(!s)return;
    if(s.paused){s.paused=false;this.context().resume().then(()=>{if(this.session===s&&!s.paused){if(s.stage==='gap')this.wait(s);else this.run(s);}}).catch(e=>{this.stop();this.notify(e.message,true);});return;}
    s.paused=true;
    if(s.stage==='audio'){const t=this.tracks[s.items[s.index]];s.offset=Math.min(t.range.end,s.offset+this.context().currentTime-s.started);this.killSource();}
    else {clearTimeout(this.timer);s.remaining=Math.max(0,s.remaining-(performance.now()-s.waitStarted)/1000);}
    cancelAnimationFrame(this.frame);this.drawAll();this.status('选段播放已暂停 · 再点“暂停 / 继续”恢复');
  }
  killSource(){if(this.source){this.source.onended=null;try{this.source.stop();}catch{}this.source.disconnect();this.source=null;}}
  stop(){
    this.session=null;clearTimeout(this.timer);cancelAnimationFrame(this.frame);this.killSource();
    if(document.getElementById('segment-status'))this.status('选段播放已停止');this.drawAll();
  }
  animate(){cancelAnimationFrame(this.frame);const tick=()=>{if(!this.session||this.session.paused)return;this.drawAll();this.frame=requestAnimationFrame(tick);};this.frame=requestAnimationFrame(tick);}
}
