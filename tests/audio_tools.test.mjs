import assert from 'node:assert/strict';
import {test} from 'node:test';
import {encodeWavSlice,fftRadix2,spectrogram,wavFilename} from '../static/audio_tools.mjs';

const sine=(frequency,rate,length=rate)=>Float32Array.from({length},(_,index)=>Math.sin(2*Math.PI*frequency*index/rate));
const peakBin=values=>values.reduce((best,value,index)=>value>values[best]?index:best,0);

test('radix-2 FFT locates a sine and preserves the signed imaginary peaks',()=>{
  const rate=8192,size=1024,bin=55;
  const real=Float64Array.from(sine(440,rate,size)),imag=new Float64Array(size);
  fftRadix2(real,imag);
  assert.equal(peakBin(imag.map(Math.abs).subarray(0,size/2)),bin);
  assert.ok(Math.abs(imag[bin]+size/2)<1e-4);
  assert.ok(Math.abs(imag[size-bin]-size/2)<1e-4);
  assert.ok(real.every(value=>Math.abs(value)<1e-4));
  assert.throws(()=>fftRadix2(new Float64Array(3),new Float64Array(3)),RangeError);
});

test('Hann STFT frames peak at 440 Hz and 1000 Hz, with Nyquist/8 kHz limits',()=>{
  for(const [frequency,rate,maxFreq] of [[440,8192,4096],[1000,48000,8000]]){
    const channel=sine(frequency,rate),inverted=channel.map(value=>-value);
    const result=spectrogram([channel,inverted],rate,{frameCount:11});
    assert.equal(result.duration,1);
    assert.equal(result.maxFreq,maxFreq);
    assert.equal(result.frames.length,11);
    assert.equal(result.frames[5].time,.5);
    for(const {time,db} of result.frames){
      assert.ok(time>0&&time<1);
      assert.equal(db.length,Math.floor(maxFreq/result.binHz)+1);
      assert.equal(peakBin(db),Math.round(frequency/result.binHz));
      assert.ok(db[peakBin(db)]>-8);
    }
  }
});

test('WAV slice has valid PCM headers, exact interleave, and duration within two samples',()=>{
  const sampleRate=8000,channels=[sine(440,sampleRate),sine(1000,sampleRate)];
  const start=.12346,end=.41837,first=Math.round(start*sampleRate);
  channels[0][first]=-1.2;channels[1][first]=1.2;
  const bytes=encodeWavSlice({channels,sampleRate,numberOfChannels:2},start,end);
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),text=offset=>String.fromCharCode(...bytes.subarray(offset,offset+4));
  assert.deepEqual([0,8,12,36].map(text),['RIFF','WAVE','fmt ','data']);
  assert.deepEqual([4,16,24,28,40].map(offset=>view.getUint32(offset,true)),[bytes.length-8,16,8000,32000,bytes.length-44]);
  assert.deepEqual([20,22,32,34].map(offset=>view.getUint16(offset,true)),[1,2,4,16]);
  const samples=(bytes.length-44)/4;
  assert.equal(samples,Math.round(end*sampleRate)-first);
  assert.ok(Math.abs(samples-(end-start)*sampleRate)<=2);
  assert.deepEqual([44,46].map(offset=>view.getInt16(offset,true)),[-32768,32767]);
  const pcm=value=>Math.round(value*(value<0?32768:32767));
  assert.equal(view.getInt16(48,true),pcm(channels[0][first+1]));
  assert.equal(view.getInt16(bytes.length-2,true),pcm(channels[1][first+samples-1]));
});

test('slicing leaves channel bytes bit-identical, including signed zero',()=>{
  const sampleRate=8000,channels=[sine(440,sampleRate),sine(1000,sampleRate)];
  channels[0][1000]=-0;
  const raw=channel=>new Uint8Array(channel.buffer,channel.byteOffset,channel.byteLength);
  const snapshots=channels.map(channel=>raw(channel).slice());
  encodeWavSlice({channels,sampleRate,numberOfChannels:2},.1,.6);
  assert.deepEqual(channels.map(raw),snapshots);
});

test('invalid ranges are rejected and exact minimum/end boundaries work',()=>{
  const audio={channels:[new Float32Array(8000)],sampleRate:8000,numberOfChannels:1};
  for(const [start,end] of [[NaN,.2],[0,NaN],[0,Infinity],[-.01,.2],[.2,.1],[.2,.2],[.1,1+1e-9],[.1,.1199]]){
    assert.throws(()=>encodeWavSlice(audio,start,end),RangeError);
  }
  for(const [start,end] of [[0,.02],[.1,.12],[.98,1]])assert.equal(encodeWavSlice(audio,start,end).length,44+160*2);
});

test('WAV filenames preserve IPA and strip unsafe path characters',()=>{
  assert.equal(wavFilename('ʃ','reference',0,.2345),'ʃ-reference-0.000s-0.234s.wav');
  assert.equal(wavFilename('../[t͡ʃ]\\:*','recording',.02,.2),'t͡ʃ-recording-0.020s-0.200s.wav');
  assert.equal(wavFilename('..','<>',0,1),'ipa-segment-0.000s-1.000s.wav');
});
