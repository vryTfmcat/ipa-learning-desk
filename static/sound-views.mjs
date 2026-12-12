import {encodeWavSlice, spectrogram} from './audio_tools.mjs';
import {centeredFrame, estimateVowel, focusTime, spectrum, waveformEnvelope} from './sound-analysis.mjs';

const demos = {
  yi: ['一 yī · [i]', 'zh-yi.ogg', 'https://commons.wikimedia.org/wiki/File:Zh-yī.ogg'],
  yu: ['鱼 yú · [y]', 'zh-yu.ogg', 'https://commons.wikimedia.org/wiki/File:Zh-yú.ogg'],
};
const captions = {
  'spectrogram': '颜色越深，表示该时刻该频段的能量越强。F1、F2 标在游标处。',
  'spectrum': '这是游标附近约 40 毫秒的频率分布。横轴是频率，纵轴是相对数字满刻度的强度。',
  'waveform': '横轴是时间，纵轴是相对振幅。用它找起音、停顿和元音中间的稳定段。',
};

function renderChart(canvas, {mode, frames, wave, slice, from, to, time, maxHz, peaks}) {
  const box = canvas.getBoundingClientRect();
  if (box.width < 60 || !box.height) return;
  const colors = getComputedStyle(canvas);
  const scale = devicePixelRatio || 1;
  canvas.width = Math.round(box.width * scale);
  canvas.height = Math.round(box.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  const left = 56, right = box.width - 28, top = 28, bottom = box.height - 46;
  const width = right - left, height = bottom - top;
  const x = f => left + f * width;
  const y = f => bottom - f * height;
  const ink = colors.color, grid = colors.getPropertyValue('--line').trim() || '#a8b6aa';
  const accent = colors.getPropertyValue('--sound-accent').trim() || ink;
  ctx.font = '12px ' + colors.fontFamily;
  ctx.textBaseline = 'middle';
  const label = (text, xx, yy, align = 'left', color = ink) => {
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(text, xx, yy);
  };
  const line = (a,b,c,d,color = grid) => {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.moveTo(a,b);
    ctx.lineTo(c,d);
    ctx.stroke();
  };
  const unit = mode === 'waveform' ? '相对振幅' : mode === 'spectrum' ? 'dBFS' : '频率 kHz';
  label(unit, 2, 10);
  if (mode === 'spectrogram') {
    // Display the strongest spectral bin within each raster cell.
    const bins = Math.round(maxHz / frames.binHz);
    const rows = Math.min(120, bins);
    ctx.fillStyle = ink;
    for (const [col, frame] of frames.frames.entries()) {
      for (let row = 0; row < rows; row++) {
        const start = Math.floor(row * bins / rows);
        const end = Math.floor((row + 1) * bins / rows);
        let db = -90;
        for (let bin = start; bin <= end; bin++) db = Math.max(db, frame.db[bin] ?? -90);
        ctx.globalAlpha = Math.max(0, Math.min(.9, (db + 78) / 68));
        ctx.fillRect(x(col / frames.frames.length), y((row + 1) / rows),
          width / frames.frames.length + .3, height / rows + .4);
      }
    }
    ctx.globalAlpha = 1;
  }
  const ticks = mode === 'waveform' ? [[0,'−1'],[.5,'0'],[1,'1']] :
    mode === 'spectrum' ? [[0,'−90'],[1/3,'−60'],[2/3,'−30'],[1,'0']] :
    Array.from({length: Math.floor(maxHz / 1000) + 1}, (_, n) => [n * 1000 / maxHz,String(n)]);
  for (const [position, value] of ticks) {
    line(left, y(position), right, y(position));
    label(value, left - 6, y(position), 'right');
  }
  const tickCount = width > 440 ? 5 : 3;
  for (let i = 0; i <= tickCount; i++) {
    const fraction = i / tickCount;
    const px = x(fraction);
    line(px,bottom,px,bottom + 4);
    const value = mode === 'spectrum' ? fraction * maxHz / 1000 : from + fraction * (to - from);
    label(value.toFixed(mode === 'spectrum' ? 1 : 2), px, bottom + 14, 'center');
  }
  label(mode === 'spectrum' ? '频率（kHz）' : '时间（秒）', (left + right) / 2, box.height - 10, 'center');
  line(left,top,left,bottom); line(left,bottom,right,bottom);
  if (mode === 'spectrum') {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i <= Math.floor(maxHz / slice.binHz); i++) {
      const px = x(i * slice.binHz / maxHz), py = y(Math.min(1,Math.max(0,(slice.db[i] + 90) / 90)));
      if (i === 0) ctx.moveTo(px,py);
      else ctx.lineTo(px,py);
    }
    ctx.stroke();
    ctx.lineWidth = 1;
    peaks.forEach((f,i) => {
      if (f >= maxHz) return;
      const px = x(f / maxHz);
      ctx.setLineDash([4,3]); line(px,top + 8,px,bottom,accent); ctx.setLineDash([]);
      label('F' + (i + 1),px,top + (i % 2 ? 5 : -7),'center',accent);
    });
  } else {
    if (mode === 'waveform') {
      wave.forEach(([lo,hi],i) => line(x(i/(wave.length-1)),y((lo+1)/2),x(i/(wave.length-1)),y((hi+1)/2),accent));
    }
    const px = x((time - from) / (to - from));
    ctx.setLineDash([4,3]); line(px,top,px,bottom,accent); ctx.setLineDash([]);
    if (mode === 'spectrogram') {
      peaks.forEach((f,i) => {
        if (f >= maxHz) return;
        const py = y(f / maxHz);
        ctx.fillStyle = accent;
        ctx.beginPath(); ctx.arc(px,py,3,0,Math.PI * 2); ctx.fill();
        const placeLeft = right - px < 27;
        label('F' + (i + 1),px + (placeLeft ? -8 : 8),py - 7,placeLeft ? 'right' : 'left',accent);
      });
    }
  }
}

export function setupSoundViews(root, {audioContext, play, stop}) {
  const get = suffix => root.querySelector('#sound-' + suffix);
  const sample = get('source'), upload = get('file'), mode = get('view'), cursor = get('cursor');
  const canvas = get('plot'), status = get('status'), values = get('values'), sourceLink = get('credit');
  const playButton = get('play');
  let recording, timeWindow, custom, requestId = 0;
  const decodedDemos = new Map();

  function draw() {
    if (!recording || root.hidden) return;
    const {buffer, name} = recording;
    const rate = buffer.sampleRate, signal = buffer.getChannelData(0);
    const time = Math.min(buffer.duration, Number(cursor.value));
    const maxHz = Math.min(Math.floor(rate / 2),5000);
    const span = Math.min(3,buffer.duration);
    if (!timeWindow || time < timeWindow.from || time >= timeWindow.to) {
      const from = Math.min(Math.floor(time / span)*span, buffer.duration - span);
      timeWindow = {from,to: from + span, frames: null, wave: null};
    }
    const {from,to} = timeWindow;
    const segment = signal.subarray(Math.round(from*rate),Math.round(to*rate));
    const {f0,peaks} = estimateVowel(signal,rate,time);
    const measurements = [];
    if (f0) measurements.push(`F0 约 ${f0} Hz`);
    peaks.forEach((peak,i) => measurements.push(`F${i+1} 约 ${peak} Hz`));
    get('time').textContent = time.toFixed(2) + ' 秒';
    values.textContent = measurements.length ? measurements.join(' · ') : '这一段没有可靠的周期性读数';
    get('caption').textContent = captions[mode.value];
    canvas.setAttribute('aria-label', name + '。' + captions[mode.value] + ' ' + values.textContent);
    if (mode.value === 'spectrogram' && !timeWindow.frames) {
      const windowSize = Math.max(4,Math.round(rate*.009));
      const fftSize = 2 ** Math.ceil(Math.log2(windowSize*2));
      timeWindow.frames = spectrogram([segment],rate,{windowSize,fftSize,frameCount:Math.max(80,Math.ceil(span*95))});
    }
    if (mode.value === 'waveform' && !timeWindow.wave) timeWindow.wave = waveformEnvelope(segment,300);
    const slice = mode.value === 'spectrum' ? spectrum(centeredFrame(signal,rate,time),rate) : null;
    renderChart(canvas,{mode:mode.value,frames:timeWindow.frames,wave:timeWindow.wave,slice,from,to,time,maxHz,peaks});
  }

  async function load(input, name, credit) {
    const ticket = ++requestId;
    stop();
    status.textContent = '正在读取录音…';
    playButton.disabled = true;
    try {
      const buffer = await input();
      if (ticket !== requestId) return;
      if (buffer.duration < .025) throw new Error('请选择至少 25 毫秒的录音');
      recording = {buffer,name};
      timeWindow = null;
      cursor.max = buffer.duration;
      cursor.value = Math.min(buffer.duration,focusTime(buffer.getChannelData(0),buffer.sampleRate));
      cursor.disabled = false;
      playButton.disabled = false;
      status.textContent = name + ' · ' + buffer.duration.toFixed(2) + ' 秒' + (buffer.numberOfChannels > 1 ? ' · 图表显示第 1 声道' : '');
      sourceLink.hidden = !credit;
      if (credit) sourceLink.href = credit;
      draw();
    } catch (error) {
      if (ticket !== requestId) return;
      stop();
      recording = null;
      timeWindow = null;
      cursor.disabled = true;
      sourceLink.hidden = true;
      if (canvas.width) {
        canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
      }
      get('time').textContent = '';
      values.textContent = '';
      status.textContent = error.message || '无法打开这段录音';
    }
  }

  async function decodeResponse(input) {
    const response = await fetch(input);
    if (!response.ok) throw new Error('没能读取这段录音，请重试');
    return audioContext().decodeAudioData(await response.arrayBuffer());
  }

  function changeSource() {
    if (sample.value === 'custom') {
      if (custom) {
        const selected = custom;
        load(() => selected.pending ??= selected.decode().catch(error => {
          selected.pending = undefined;
          throw error;
        }),selected.name);
      }
      return;
    }
    const [name,path,credit] = demos[sample.value];
    load(() => {
      if (!decodedDemos.has(path)) {
        decodedDemos.set(path, decodeResponse(new URL('./vowel-listening/' + path, import.meta.url)).catch(error => {
          decodedDemos.delete(path);
          throw error;
        }));
      }
      return decodedDemos.get(path);
    },name,credit);
  }

  function selectCustom(name,decode) {
    custom = {name,decode};
    let option = sample.querySelector('[value="custom"]');
    if (!option) sample.add(option = new Option('自己的录音','custom'));
    option.textContent = name;
    sample.value = 'custom';
    changeSource();
  }

  sample.onchange = changeSource;
  mode.onchange = draw;
  cursor.oninput = draw;
  canvas.addEventListener('click', event => {
    if (!timeWindow || mode.value === 'spectrum') return;
    const left = 56, right = 28, box = canvas.getBoundingClientRect();
    const position = Math.min(1,Math.max(0,(event.clientX - box.left - left) / (box.width - left - right)));
    cursor.value = timeWindow.from + position * (timeWindow.to - timeWindow.from);
    draw();
  });
  upload.onchange = () => {
    const file = upload.files[0];
    upload.value = '';
    if (!file) return;
    if (file.size > 32 * 1024 * 1024) {
      status.textContent = '请选择 32 MiB 以内的文件，或先裁下要看的片段';
      return;
    }
    selectCustom(file.name,async () => {
      const data = await file.arrayBuffer();
      try { return await audioContext().decodeAudioData(data); }
      catch { throw new Error('浏览器无法解码，请试试 WAV、MP3 或 M4A'); }
    });
  };
  playButton.onclick = async () => {
    if (!recording || !timeWindow) return;
    const {buffer,name} = recording;
    let url;
    try {
      const channels = Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
      const wav = encodeWavSlice({channels,sampleRate:buffer.sampleRate,numberOfChannels:channels.length},
        timeWindow.from,timeWindow.to);
      url = URL.createObjectURL(new Blob([wav],{type:'audio/wav'}));
      await play(url,name + ' · 当前窗口');
    } catch (error) {
      status.textContent = error.message;
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  };

  new ResizeObserver(draw).observe(canvas);
  changeSource();
  return {
    draw,
    openAudio(input,name) {
      // Decode immediately into memory, including when the learning view owns the blob URL.
      const loading = decodeResponse(input);
      selectCustom(name,()=>loading);
    },
  };
}
