import {estimateVowel, focusTime} from './sound-analysis.mjs';

const axes = {f1: [150, 1200], f2: [400, 3900]};
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

export function measureVowelPoint(signal, sampleRate, range) {
  const clip = range ? signal.subarray(Math.round(range.start * sampleRate), Math.round(range.end * sampleRate)) : signal;
  const duration = clip.length / sampleRate;
  if (duration < .04) return null;
  const middle = focusTime(clip, sampleRate);
  const times = [...new Set([-.04, -.02, 0, .02, .04].map(delta =>
    Math.max(.02, Math.min(duration - .02, middle + delta))))];
  const readings = times.map(time => estimateVowel(clip, sampleRate, time).peaks)
    .filter(([f1, f2]) => f1 >= axes.f1[0] && f1 <= axes.f1[1] &&
      f2 >= axes.f2[0] && f2 <= axes.f2[1] && f2 - f1 >= 150);
  if (readings.length < Math.min(2, times.length)) return null;
  const first = readings.map(([f1]) => f1);
  const second = readings.map(([, f2]) => f2);
  const variable = Math.max(...first) - Math.min(...first) > 160 ||
    Math.max(...second) - Math.min(...second) > 300;
  return {f1: median(first), f2: median(second), variable};
}

const sources = [['reference', '参考示范', '还没有参考录音'], ['recording', '我的录音', '录一遍，或从下方历史列表选一段']];
const position = (hz, [low, high]) => 4 + 92 * (hz - low) / (high - low);

export function setupVowelPlot(panel, {tracks, play}) {
  const plot = panel.querySelector('.vowel-plot-grid');
  const readings = panel.querySelector('.vowel-plot-readings');
  const cached = new WeakMap();
  let frame = 0, target = null;

  function measure(track) {
    const {buffer, range} = track;
    const previous = cached.get(buffer);
    if (previous && previous.start === range?.start && previous.end === range?.end) return previous.point;
    const point = measureVowelPoint(buffer.getChannelData(0), buffer.sampleRate, range);
    cached.set(buffer, {start: range?.start, end: range?.end, point});
    return point;
  }

  function draw() {
    frame = 0;
    if (panel.hidden) return;
    plot.replaceChildren();
    readings.replaceChildren();
    for (const [kind, label, missing] of sources) {
      const track = tracks[kind];
      const point = track.buffer ? measure(track) : null;
      const row = document.createElement('li');
      readings.append(row);
      if (!point) {
        const detail = track.loading ? '正在读取音频…' : track.error ? '无法读取音频' :
          track.buffer ? '本段未测到可靠落点，试着在波形中选稳一点的元音' : missing;
        row.textContent = `${label} · ${detail}`;
        continue;
      }
      const description = `F1 ${point.f1} Hz · F2 ${point.f2} Hz${point.variable ? ' · 这段里的落点有变化' : ''}`;
      const listen = () => play(kind);
      const marker = document.createElement('button');
      marker.type = 'button';
      marker.className = 'vowel-plot-dot ' + kind;
      marker.style.left = `${100 - position(point.f2, axes.f2)}%`;
      marker.style.top = `${position(point.f1, axes.f1)}%`;
      marker.setAttribute('aria-label', `回听${label} [${target}]，${description}`);
      marker.title = `${label} · ${description}`;
      marker.onclick = listen;
      plot.append(marker);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'quiet';
      button.textContent = '▶ ' + label;
      button.onclick = listen;
      const detail = document.createElement('span');
      detail.textContent = description + (track.range ? ' · 已选时段' : '');
      row.append(button, detail);
    }
  }

  function update() {
    if (!panel.hidden && !frame) frame = requestAnimationFrame(draw);
  }

  function setTarget(ipa) {
    target = ipa;
    panel.hidden = !target;
    panel.querySelector('.vowel-plot-target').textContent = target ? `[${target}]` : '';
    update();
  }

  return {update, setTarget};
}
