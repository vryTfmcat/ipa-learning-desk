import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeDeck} from '../static/abx.mjs';
import {interpolate, readFrame, inTarget} from '../static/vowel-lab.mjs';

test('ABX covers each pair twice, each target twice and both reference voices',()=>{
  for(let n=0;n<100;n++){
    const deck=makeDeck();
    assert.equal(deck.length,6);
    assert.deepEqual(deck.map(q=>[...q.pair].sort().join('')+q.voice).sort(),
      ['iufemale','iumale','iyfemale','iymale','uyfemale','uymale']);
    assert.equal(deck.map(q=>q.target).sort().join(''),'iiuuyy');
    for(const item of deck)assert.equal(item.pair[item.answer],item.target);
  }
});

test('glides share endpoints, pass through the middle and interpolate continuously',()=>{
  assert.deepEqual(interpolate('iyu',0),[300,2400,3050]);
  assert.deepEqual(interpolate('iyu',.5),[310,1850,2300]);
  assert.deepEqual(interpolate('iyu',1),interpolate('uoa',0));
  for(const route of ['iyu','iøo','uoa','iau']){
    for(let j=1;j<=1000;j++){
      const prev=interpolate(route,(j-1)/1000);
      assert(interpolate(route,j/1000).every((f,i)=>Math.abs(f-prev[i])<4));
    }
  }
});

test('real-time estimator rejects silence and tracks all six Chimera stimuli',()=>{
  assert.equal(readFrame(new Float32Array(4096),48000),null);
  for(const voice of ['male','female'])for(const v of 'iyu'){
    const bytes=readFileSync(new URL('../static/abx/'+voice+'-'+v+'.wav',import.meta.url));
    assert.equal(bytes.readUInt32LE(24),48000);
    const frame=Float32Array.from({length:4096},(_,i)=>bytes.readInt16LE(44+2*(9600-2048+i))/32768);
    const point=readFrame(frame,48000);
    assert(point && point[0]>=250 && point[0]<550);
    assert(Math.abs(point[1]-({i:2400,y:1950,u:1050})[v])<300);
  }
});

test('target is an ellipse with independent F1 and F2 tolerances',()=>{
  assert(inTarget([300,2400],[300,2400],[100,250]));
  assert(inTarget([400,2400],[300,2400],[100,250]));
  assert(!inTarget([400,2650],[300,2400],[100,250]));
});
