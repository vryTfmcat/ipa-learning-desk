import {fftRadix2} from './audio_tools.mjs';

export function focusTime(signal, rate) {
  const levels = [];
  const step = Math.max(1, Math.round(rate / 100));
  let peak = 0;
  for (let start = 0; start < signal.length; start += step) {
    let power = 0;
    for (let i = start; i < Math.min(signal.length, start + step); i++) power += signal[i] ** 2;
    peak = Math.max(peak, power);
    levels.push(power);
  }
  const voiced = levels.flatMap((level, index) => level > peak * .05 ? [index] : []);
  return voiced.length ? (voiced[Math.floor(voiced.length / 2)] + .5) * step / rate : signal.length / rate / 2;
}

export function waveformEnvelope(signal, bins) {
  return Array.from({length: bins}, (_, index) => {
    const start = Math.floor(index * signal.length / bins);
    const end = Math.min(signal.length, Math.max(start + 1, Math.floor((index + 1) * signal.length / bins)));
    let lo = 0, hi = 0;
    for (let i = start; i < end; i++) {
      lo = Math.min(lo, signal[i]);
      hi = Math.max(hi, signal[i]);
    }
    return [lo, hi];
  });
}

export function centeredFrame(signal, rate, time, targetRate = rate, seconds = .04) {
  const ratio = rate / targetRate;
  const length = Math.round(targetRate * seconds);
  const start = Math.round((time - seconds / 2) * rate);
  return Float64Array.from({length}, (_, i) => {
    const left = Math.floor(start + i * ratio), right = Math.floor(start + (i + 1) * ratio);
    let sum = 0;
    for (let k = left; k < right; k++) sum += signal[k] ?? 0;
    return sum / (right - left);
  });
}

export function spectrum(frame, rate) {
  const size = 2 ** Math.ceil(Math.log2(frame.length * 2));
  const re = new Float64Array(size), im = new Float64Array(size);
  for (let i = 0; i < frame.length; i++) {
    re[i] = frame[i] * (.5 - .5 * Math.cos(2 * Math.PI * i / frame.length));
  }
  fftRadix2(re, im);
  return {
    binHz: rate / size,
    db: Float32Array.from({length: size / 2 + 1}, (_, i) =>
      20 * Math.log10(Math.max(1e-7, Math.hypot(re[i], im[i]) * 4 / frame.length))),
  };
}

function pitch(frame, rate) {
  const mean = frame.reduce((sum, value) => sum + value, 0) / frame.length;
  const minimum = Math.round(rate / 480), maximum = Math.round(rate / 75);
  const strengths = [];
  for (let lag = minimum - 1; lag <= maximum + 1; lag++) {
    let covariance = 0, powerA = 0, powerB = 0;
    for (let i = 0; i < frame.length - lag; i++) {
      const a = frame[i] - mean, b = frame[i + lag] - mean;
      covariance += a * b;
      powerA += a * a;
      powerB += b * b;
    }
    strengths.push(covariance / Math.max(1e-10, Math.sqrt(powerA * powerB)));
  }
  const threshold = Math.max(.67, Math.max(...strengths) * .91);
  const firstPeak = strengths.findIndex((strength, index) =>
    strength >= threshold && strength > strengths[index - 1] && strength >= strengths[index + 1]);
  return firstPeak > 0 ? Math.round(rate / (minimum - 1 + firstPeak)) : null;
}

function formants(frame, rate) {
  const order = Math.min(16, Math.round(rate / 1000) + 2);
  const input = frame.map((value, i) =>
    (value - .96 * (frame[i - 1] ?? value)) * (.5 - .5 * Math.cos(2 * Math.PI * i / frame.length)));
  const corr = Array.from({length: order + 1}, (_, lag) => {
    let sum = 0;
    for (let i = lag; i < input.length; i++) sum += input[i] * input[i - lag];
    return sum;
  });
  if (!(corr[0] > 1e-8)) return [];
  const a = [1];
  let error = corr[0] * 1.0001;
  for (let k = 1; k <= order; k++) {
    let delta = corr[k];
    for (let j = 1; j < k; j++) delta += a[j] * corr[k - j];
    const reflection = -delta / error;
    if (!Number.isFinite(reflection) || Math.abs(reflection) >= 1) return [];
    const prev = a.slice();
    for (let j = 1; j < k; j++) a[j] = prev[j] + reflection * prev[k - j];
    a[k] = reflection;
    error *= 1 - reflection * reflection;
  }
  const step = 15, start = 150;
  const curve = Array.from({length: Math.floor((Math.min(4600, rate * .45) - start) / step)}, (_, index) => {
    const omega = 2 * Math.PI * (start + step * index) / rate;
    let re = 1, im = 0;
    for (let k = 1; k < a.length; k++) {
      re += a[k] * Math.cos(k * omega);
      im -= a[k] * Math.sin(k * omega);
    }
    return -10 * Math.log10(Math.max(1e-12, re * re + im * im));
  });
  return curve.flatMap((power, i) => {
    if (!(power > curve[i - 1] && power >= curve[i + 1])) return [];
    const wing = 7;
    const lo = Math.min(...curve.slice(Math.max(0, i - wing), i + 1));
    const hi = Math.min(...curve.slice(i, i + wing + 1));
    return power - Math.max(lo, hi) > .85 ? [start + step * i] : [];
  }).slice(0, 2);
}

export function estimateVowel(signal, rate, time) {
  const analysisRate = Math.min(rate, 12000);
  const frame = centeredFrame(signal, rate, time, analysisRate);
  const rms = Math.sqrt(frame.reduce((sum, value) => sum + value ** 2, 0) / frame.length);
  if (rms < .0015) return {f0: null, peaks: []};
  const f0 = pitch(frame, analysisRate);
  return {f0, peaks: f0 ? formants(frame, analysisRate) : []};
}
