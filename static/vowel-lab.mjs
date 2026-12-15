import {estimateVowel} from './sound-analysis.mjs';

// Illustrative synthesis controls in Hz, not universal pronunciation thresholds.
const vowels = {
  i: [300, 2400, 3050, '像「衣」一样舒展嘴唇，舌身靠前。'],
  y: [310, 1850, 2300, '从 [i] 开始，保持舌位，慢慢把嘴唇收圆。'],
  u: [340, 880, 2250, '保持圆唇，把舌身向后移，试着发「乌」。'],
  o: [480, 940, 2400, '从 [u] 开始稍微放松下巴，保持圆唇。'],
  a: [800, 1550, 2650, '放松下巴，张大一些，保持声音平稳。'],
  ø: [460, 1650, 2300, '从 [y] 开始稍微放低舌身，保持圆唇。'],
};
const routes = [
  ['iyu','先收圆嘴唇，再把舌身往后移。听听哪一段变化最明显。'],
  ['iøo','从前元音滑向圆唇元音，再听舌身后移的效果。'],
  ['uoa','从小开口到大开口，留意第一共振峰上升。'],
  ['iau','从「衣」滑向「啊」，再收拢到「乌」。'],
];
const clamp = (x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const median = values => values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
const label = ([f1,f2]) => 'F1 '+Math.round(f1)+' · F2 '+Math.round(f2)+' Hz';

export function interpolate(route,t) {
  const leg=t<.5 ? 0 : 1, mix=clamp(2*t-leg,0,1);
  const from=vowels[route[leg]], to=vowels[route[leg+1]];
  return [0,1,2].map(i=>from[i]+mix*(to[i]-from[i]));
}

// Both activities use the same reversed F2 axis and the same F1 scale.
function drawMap(canvas,{route='',target,radius,current,trail=[],hit=false}) {
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w || !h)return;
  const scale=Math.min(window.devicePixelRatio||1,2);
  if(canvas.width!==Math.round(w*scale) || canvas.height!==Math.round(h*scale)){
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  }
  const c=canvas.getContext('2d');
  c.setTransform(scale,0,0,scale,0,0);c.clearRect(0,0,w,h);
  const left=40,top=25,bottom=h-29,right=w-16;
  const xMax=route ? 2750 : 3950;
  const dx=(right-left)/(xMax-(route ? 600 : 350)),dy=(bottom-top)/(route ? 850 : 1150);
  const x=f=>left+(xMax-f)*dx,y=f=>top+(f-100)*dy;
  const at=([f1,f2])=>[x(f2),y(f1)];
  function path(points,color,width) {
    c.beginPath();points.forEach(([a,b],i)=>i ? c.lineTo(a,b):c.moveTo(a,b));
    c.strokeStyle=color;c.lineWidth=width;c.stroke();
  }
  function dot(point,r,color){
    c.beginPath();c.arc(...at(point),r,0,Math.PI*2);c.fillStyle=color;c.fill();
  }
  c.font='11px system-ui';c.textAlign='center';c.fillStyle='#516962';
  c.fillText('F1',17,16);
  for(const v of [200,400,600,800,1000,1200]){
    if(y(v)>bottom)continue;
    c.fillText(v,18,y(v)+4);path([[left,y(v)],[right,y(v)]],'#d6e4dc',1);
  }
  for(let v=route?1000:500;v<xMax;v+=w<420 && !route ? 1000:500) {
    c.fillText(v,x(v),h-10);path([[x(v),top],[x(v),bottom]],'#d6e4dc',1);
  }
  c.fillText('F2',17,h-10);
  c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
  if(target){
    c.beginPath();c.ellipse(...at(target),radius[1]*dx,radius[0]*dy,0,0,Math.PI*2);
    c.fillStyle=hit?'#8bd3ab99':'#86c2af52';c.fill();c.lineWidth=2;c.strokeStyle='#256c5c';c.stroke();
    dot(target,5,'#236352');
  }
  if(route) path([...route].map(v=>at(vowels[v])),'#518978',2.5);
  trail.forEach((point,i)=>dot(point,2+2*i/trail.length,'rgba(185,83,25,'+(.1+.5*i/trail.length)+')'));
  c.restore();
  for(const v of route || Object.keys(vowels)) {
    const [a,b]=at(vowels[v]);
    if(route)dot(vowels[v],5,'#256759');
    c.font='bold 16px Georgia';c.fillStyle=route?'#225847':'#526e64';
    c.fillText(v,a,b+(v==='o'||v==='ø'||v==='a'?23:-13));
  }
  if(current){dot(current,12,'#da773833');dot(current,8,'#fff');dot(current,6,'#bd531a');}
}

export function readFrame(signal,rate) {
  const {peaks:[f1,f2]}=estimateVowel(signal,rate,signal.length/rate/2);
  return f1>=150 && f1<=1200 && f2>=400 && f2<=3900 && f2-f1>=150 ? [f1,f2] : null;
}

export function inTarget(point,target,radius) {
  return ((point[0]-target[0])/radius[0])**2+((point[1]-target[1])/radius[1])**2<=1;
}

export function setupTarget(root,{audioContext,stop:stopAll,listen,error}) {
  const $=id=>root.querySelector('#target-'+id);
  const userTargets=new Map();
  let selected='i', session=0, opening=false, stream, source, frame;
  let samples=[],trail=[],point=null,hold=0,last=0,hit=false,stable=null,interrupted=false;
  const target=()=>userTargets.get(selected) || vowels[selected];
  const radius=()=>[110,270].map(hz=>hz*Number($('size').value));
  function draw(){
    drawMap($('map'),{target:target(),radius:radius(),current:point,trail,hit});
    $('live').textContent=point?'● '+label(point):'● 等待发声';
    $('calibrate').disabled=!stable;
    $('time').textContent=(hold/1000).toFixed(1)+' / 0.8 秒';
    $('progress').value=hold;
  }
  function status(text){if($('status').textContent!==text)$('status').textContent=text;}
  function clearPoint(){
    samples=[];trail=[];point=null;hold=0;last=0;hit=false;stable=null;interrupted=false;
  }
  function select(v){
    selected=v;clearPoint();
    for(const b of $('phones').children)b.setAttribute('aria-pressed',String(b.dataset.ipa===v));
    $('kind').textContent=userTargets.has(v)?'个人靶心':'示意靶心';
    $('reset').disabled=!userTargets.has(v);
    $('aim').textContent='['+v+']  '+label(target());
    $('tip').textContent=vowels[v][3];
    status('保持元音，让橙点在靶区内停留 0.8 秒。');draw();
  }
  function buttons(){
    $('start').textContent=opening?'取消开启':stream?'关闭麦克风':'开启麦克风';
    $('start').classList.toggle('record-button',!!stream);
    $('start').classList.toggle('primary',!stream);
    $('listen').disabled=opening || !!stream;
  }
  function stop() {
    if(!stream && !opening)return;
    session++;cancelAnimationFrame(frame);
    source?.disconnect();source=null;
    stream?.getTracks().forEach(t=>t.stop());stream=null;opening=false;
    clearPoint();buttons();status('麦克风已关闭。');draw();
  }
  function analyse(reading,time){
    // Bridge a brief failed pitch estimate without crediting it as time in the target.
    if(!reading && last && time-last<135){interrupted=true;return;}
    if(!reading || (last && time-last>180))clearPoint();
    if(!reading){
      status('等待清晰元音，试着持续发声。');draw();return;
    }
    samples.push({reading,time});
    samples=samples.filter(p=>time-p.time<=650);
    const recent=samples.slice(-5);
    point=[0,1].map(i=>median(recent.map(p=>p.reading[i])));
    trail.push(point);if(trail.length>18)trail.shift();
    const steady=time-samples[0].time>=450 && samples.filter(({reading:p})=>inTarget(p,point,[95,235])).length>=.8*samples.length;
    stable=steady ? [0,1].map(i=>median(samples.map(p=>p.reading[i]))) : null;
    const inside=inTarget(point,target(),radius());
    if(!inside){hold=0;hit=false;}
    else {
      hold=Math.min(800,hold+(last && hold>0 && !interrupted ? time-last : 1));
      hit=hold>=800;
    }
    last=time;interrupted=false;
    status(hit?'命中！可以换个靶音，或试试更小的靶区。':inside?'进入靶区，保持住…':'试着让橙点靠近绿色靶心。');
    draw();
  }
  async function start(){
    stopAll();const ticket=++session;
    if(!navigator.mediaDevices?.getUserMedia){status('此页面无法使用麦克风，请通过本机地址或 HTTPS 打开。');return;}
    opening=true;buttons();status('等待麦克风权限…');
    try{
      const ctx=audioContext();
      await ctx.resume();
      if(ticket!==session)return;
      const mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
      if(ticket!==session){mic.getTracks().forEach(t=>t.stop());return;}
      stream=mic;opening=false;
      mic.getAudioTracks()[0].onended=()=>{if(ticket===session){stop();status('麦克风已断开，请重新开启。');}};
      const analyser=ctx.createAnalyser();
      analyser.fftSize=Math.min(32768,2**Math.ceil(Math.log2(ctx.sampleRate*.045)));
      const signal=new Float32Array(analyser.fftSize);
      source=ctx.createMediaStreamSource(mic);source.connect(analyser);
      buttons();
      let previous=-Infinity;
      function tick(time){
        if(ticket!==session)return;
        if(time-previous>=40){
          previous=time;
          analyser.getFloatTimeDomainData(signal);
          analyse(readFrame(signal,ctx.sampleRate),time);
        }
        frame=requestAnimationFrame(tick);
      }
      frame=requestAnimationFrame(tick);
    }catch(e){
      if(session!==ticket)return;
      stop();
      status(e.name==='NotAllowedError'?'没有麦克风权限，请在浏览器中允许后重试。':'无法开启麦克风，请检查输入设备后重试。');
    }
  }
  const keys=Object.keys(vowels);
  for(const v of keys){
    const b=document.createElement('button');b.type='button';b.textContent='['+v+']';
    b.dataset.ipa=v;b.onclick=()=>select(v);$('phones').append(b);
  }
  $('start').onclick=()=>stream||opening?stop():start();
  $('listen').onclick=async()=>{stopAll();try{await listen(selected);}catch(e){error(e);}};
  $('size').onchange=()=>select(selected);
  $('next').onclick=()=>select(keys[(keys.indexOf(selected)+1)%keys.length]);
  $('calibrate').onclick=()=>{if(stable){userTargets.set(selected,stable);select(selected);status('已设个人靶心，重新发音试一试。');}};
  $('reset').onclick=()=>{userTargets.delete(selected);select(selected);};
  select(selected);new ResizeObserver(draw).observe($('map'));
  return {stop,draw,select};
}

// A single voiced source feeds three independent resonators. Keep the oscillator
// phase continuous while dragging and smooth parameter changes between frames.
export function makeVoice(ctx, initial) {
  const osc=ctx.createOscillator(), out=ctx.createGain();
  osc.type='sawtooth';osc.frequency.value=119;
  out.gain.value=0;out.connect(ctx.destination);
  const bandwidths=[55,95,155];
  const filters=initial.map((hz,i)=>{
    const filter=ctx.createBiquadFilter();
    filter.type='bandpass';filter.frequency.value=hz;
    filter.Q.value=hz/bandwidths[i];
    osc.connect(filter);filter.connect(out);
    return filter;
  });
  osc.onended=()=>{osc.disconnect();out.disconnect();};
  osc.start();
  out.gain.setTargetAtTime(.8,ctx.currentTime,.02);
  return {
    change(values){
      filters.forEach((f,i)=>{
        f.frequency.setTargetAtTime(values[i],ctx.currentTime,.012);
        f.Q.setTargetAtTime(values[i]/bandwidths[i],ctx.currentTime,.012);
      });
    },
    stop(){
      out.gain.setTargetAtTime(0,ctx.currentTime,.009);
      osc.stop(ctx.currentTime+.06);
    },
  };
}

export function setupGlide(root,{audioContext,stop:stopAll,playing,error,practice}) {
  const $=id=>root.querySelector('#glide-'+id);
  let route, t=0, direction=1, voice, frame, mode='', session=0, last=0;
  const current=()=>interpolate(route,t);
  function draw(){
    const point=current();
    drawMap($('map'),{route,current:point});
    $('position').value=Math.round(t*1000);
    const leg=t<.5?0:1, near=Math.round(t*2);
    $('now').textContent=Math.abs(near-t*2)<.01 ? '['+route[near]+']'
      : '['+route[leg]+'] → ['+route[leg+1]+']  '+Math.round((t*2-leg)*100)+'%';
    $('values').textContent=label(point);
    $('position').setAttribute('aria-valuetext',$('now').textContent);
    const selected=route[near];
    if($('practice').dataset.ipa!==selected){
      $('practice').dataset.ipa=selected;
      $('practice').textContent='去打靶练 ['+selected+'] →';
    }
  }
  function update(){
    $('play').textContent=mode==='play'?'Ⅱ 暂停滑行':'▶ 播放滑行';
    $('hold').textContent=mode==='hold'?'■ 停止发声':'持续发当前音';
    $('hold').setAttribute('aria-pressed',String(mode==='hold'));
    $('status').textContent=mode==='hold'?'正在持续发声，可以拖动滑杆。':mode==='play'?'正在滑行，随时可以暂停。':'选择「持续发当前音」可手动控制滑行。';
  }
  function stop(){
    session++;cancelAnimationFrame(frame);
    voice?.stop();voice=null;mode='';update();
  }
  function move(value){
    t=clamp(value,0,1);
    voice?.change(current());draw();
  }
  async function start(nextMode){
    const toggle=mode===nextMode;
    stopAll();if(toggle)return;
    const ticket=++session;
    try{
      const ctx=audioContext();await ctx.resume();
      if(ticket!==session)return;
      mode=nextMode;
      if(mode==='play' && t>=1)t=0;
      voice=makeVoice(ctx,current());
      last=ctx.currentTime;
      update();draw();playing('元音滑行 · '+[...route].join(' → '));
      function tick(){
        if(ticket!==session)return;
        const now=ctx.currentTime;
        const next=t+direction*(now-last)/Number($('speed').value);
        last=now;
        if(next>=1 || next<=0 && direction<0) {
          move(direction>0?1:0);
          if(!$('loop').checked){stopAll();$('status').textContent='滑行结束。';return;}
          direction*=-1;
        }else move(next);
        frame=requestAnimationFrame(tick);
      }
      if(mode==='play')frame=requestAnimationFrame(tick);
    }catch(e){stop();error(e);}
  }
  function setRoute([path,tip]){
    route=path;direction=1;$('tip').textContent=tip;
    for(const btn of $('paths').children)btn.setAttribute('aria-pressed',String(btn.dataset.route===path));
    $('stops').replaceChildren(...[...route].map((v,i)=>{
      const b=document.createElement('button');b.type='button';b.textContent='['+v+']';
      b.onclick=()=>{move(i/2);if(mode!=='hold')start('hold');};
      return b;
    }));
    move(0);
  }
  for(const entry of routes){
    const b=document.createElement('button');b.type='button';b.dataset.route=entry[0];b.textContent=[...entry[0]].join(' → ');
    b.onclick=()=>{stopAll();setRoute(entry);};$('paths').append(b);
  }
  $('practice').onclick=()=>practice($('practice').dataset.ipa);
  $('play').onclick=()=>{direction=1;start('play');};
  $('hold').onclick=()=>start('hold');
  $('position').oninput=()=>move(Number($('position').value)/1000);
  setRoute(routes[0]);update();
  new ResizeObserver(draw).observe($('map'));
  return {stop,draw};
}
