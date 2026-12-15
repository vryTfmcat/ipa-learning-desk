import {waveformEnvelope} from './sound-analysis.mjs';

// Chimera: first 0.5 s of each isolated IPA render, 48 kHz mono.
// Phonia formantSpanMeans: 155–255 ms, ceilings 5000/5500/6000, 5 formants, smoothed.
const f2 = {
  male: {i: [2251,2254,2335], y: [1656,1969,1979], u: [954,989,1060]},
  female: {i: [2620,2617,2673], y: [2113,2227,1963], u: [1148,1120,1117]},
};
const letters = 'ABX';
const opposite = voice => voice === 'male' ? 'female' : 'male';

export function makeDeck() {
  const deck = [];
  for (const vowels of ['iy','iu','yu']) {
    const first = Math.random() < .5 ? 0 : 1;
    for (const [i,voice] of ['male','female'].entries()) {
      const pair = Math.random() < .5 ? vowels : vowels[1]+vowels[0];
      const target = vowels[(first+i)%2];
      deck.push({pair, target, voice, answer: pair.indexOf(target)});
    }
  }
  for (let i=deck.length-1; i>0; i--) {
    const j = Math.floor(Math.random()*(i+1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function wave(buffer) {
  const canvas = document.createElement('canvas');
  canvas.width=360; canvas.height=94;
  canvas.setAttribute('aria-label','声音波形');
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#357469';
  waveformEnvelope(buffer.getChannelData(0),120).forEach(([lo,hi],i) => {
    ctx.fillRect(i*3,47-44*hi,2,Math.max(1,44*(hi-lo)));
  });
  return canvas;
}

export function setupABX(root, {audioContext, stop: stopAll, playing, save}) {
  const $ = id => root.querySelector('#abx-'+id);
  const cache = new Map(), heard = new Set();
  let deck = makeDeck(), index = 0, clips, guesses = [];
  let serial = 0, nodes = [], timers = [];
  const revealed = () => guesses.length > index;

  function highlight(k) {
    [...$('clips').children].forEach((el,i) => el.classList.toggle('is-playing',i===k));
  }
  function stop() {
    serial++;
    timers.forEach(clearTimeout); timers=[];
    for (const node of nodes) { node.onended=null; node.stop(); node.disconnect(); }
    nodes=[];
    highlight(-1);
    $('play').textContent=heard.size ? '▶ 重听 A B X' : '▶ 连听 A B X';
  }
  async function load(ctx,{sym,voice}) {
    const key=voice+'-'+sym;
    if (!cache.has(key)) {
      const res=await fetch(new URL('./abx/'+key+'.wav',import.meta.url));
      if (!res.ok) throw new Error('题目音频载入失败，请重试。');
      const buf=await ctx.decodeAudioData(await res.arrayBuffer());
      const samples=buf.getChannelData(0);
      const peak=samples.reduce((v,x)=>Math.max(v,Math.abs(x)),.001);
      for(let i=0;i<samples.length;i++) samples[i]*=.32/peak;
      cache.set(key,buf);
    }
    return cache.get(key);
  }
  async function listen(order) {
    stopAll();
    const ticket=serial;
    try {
      const ctx=audioContext();
      await ctx.resume();
      if(ticket!==serial)return;
      const buffers=await Promise.all(order.map(i=>load(ctx,clips[i])));
      if(ticket!==serial)return;
      const start=ctx.currentTime+.03;
      playing('换嗓音听辨 · '+order.map(i=>letters[i]).join(' '));
      buffers.forEach((buffer,j)=>{
        const i=order[j], node=ctx.createBufferSource();
        node.buffer=buffer; node.connect(ctx.destination);
        node.onended=()=>{
          if(ticket!==serial)return;
          heard.add(i);
          if(!revealed() && heard.size===3) {
            $('a').disabled=$('b').disabled=false;
            $('feedback').textContent='X 和哪一个相同？';
          }
          if(j===order.length-1) {
            highlight(-1);
            $('play').textContent='▶ 重听 A B X';
            playing('播放结束 · 换嗓音听辨');
          }
        };
        nodes.push(node);
        node.start(start+j*.68);
        timers.push(setTimeout(()=>highlight(i),30+j*680));
      });
    } catch(err) {
      if(ticket===serial){stop();$('feedback').textContent='暂时无法播放，点击重试。'+err.message;}
    }
  }
  function render() {
    const {pair,voice,target,answer}=deck[index];
    const score=guesses.filter((pick,i)=>deck[i].answer===pick).length;
    $('count').textContent='第 '+(index+1)+' / 6 题 · 答对 '+score;
    $('track').replaceChildren(...deck.map((q,i)=>{
      const dot=document.createElement('span');
      dot.className=i<guesses.length ? (guesses[i]===q.answer?'hit':'miss') : (i===index?'now':'');
      return dot;
    }));
    clips=[...pair,target].map((sym,i)=>({sym,voice:i===2?opposite(voice):voice}));
    $('clips').replaceChildren();
    $('range').replaceChildren();
    clips.forEach((clip,i)=>{
      const btn=document.createElement('button');
      btn.type='button';
      const letter=document.createElement('strong'), info=document.createElement('span');
      letter.textContent=letters[i]+(revealed()?'  ['+clip.sym+']':'');
      info.textContent='▶ '+(clip.voice==='male'?'男声':'女声');
      btn.append(letter,info);
      btn.onclick=()=>listen([i]);
      if(revealed()) {
        btn.append(wave(cache.get(clip.voice+'-'+clip.sym)));
        if(i===answer || i===2)btn.classList.add('match');
        const values=f2[clip.voice][clip.sym], lo=Math.min(...values), hi=Math.max(...values);
        const row=document.createElement('div');
        row.className='abx-reading';
        row.innerHTML='<b></b><span><i></i><em></em></span><output></output>';
        row.firstChild.textContent=letters[i]+' ['+clip.sym+']';
        const pct=v=>(3000-v)/22.5+'%';
        const range=row.querySelector('i');
        range.style.left=pct(hi); range.style.width=(hi-lo)/22.5+'%';
        row.querySelector('em').style.left=pct(values[0]);
        row.lastChild.textContent=values[0]+' Hz';
        row.title='估计范围 '+lo+'–'+hi+' Hz';
        $('range').append(row);
      }
      $('clips').append(btn);
    });
    $('a').disabled=$('b').disabled=true;
    $('result').hidden=$('next').hidden=!revealed();
    $('next').textContent=index===5?'再玩一轮 ↻':'下一题 →';
    $('feedback').textContent=revealed()
      ? (guesses[index]===answer?'答对了':'你选了 '+letters[guesses[index]])+' · X 和 '+letters[answer]+' 都是 ['+target+']'+(index===5?'　这轮答对 '+score+' / 6':'')
      : '先听完 A、B、X 再选答案。';
  }
  async function choose(i) {
    if(revealed() || heard.size!==3)return;
    stopAll();
    guesses.push(i);
    const q=deck[index];
    render();
    $('next').focus({preventScroll:true});
    $('save').textContent='正在保存…';
    try {
      await save({pair:q.pair,voice:q.voice,target:q.target,choice:q.pair[i]});
      if(deck[index]===q)$('save').textContent='已存入听辨记录';
    } catch(e) {
      if(deck[index]===q)$('save').textContent='本题仅在本轮计数，未存入历史。'+(e.message==='接口不存在'?'新版记录功能将在音素机服务重启后生效。':e.message);
    }
  }
  $('a').onclick=()=>choose(0);
  $('b').onclick=()=>choose(1);
  $('play').onclick=()=>listen([0,1,2]);
  $('next').onclick=()=>{
    stopAll();heard.clear();$('save').textContent='';
    if(++index===deck.length){index=0;deck=makeDeck();guesses=[];}
    render();$('play').focus({preventScroll:true});
  };
  render();
  return {stop};
}
