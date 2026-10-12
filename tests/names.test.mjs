import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlan, randomDigits, extension } from '../src/names.mjs';
const entry = (id,name,isDirectory=false)=>({id,name,isDirectory});
test('1–10 digits, preserves zeros and invalid widths rejected',()=>{
 const zero={getRandomValues:b=>b.fill(0)};
 for(let i=1;i<=10;i++)assert.equal(randomDigits(i,zero),'0'.repeat(i));
 for(const n of [0,11,1.5,NaN])assert.throws(()=>randomDigits(n));
});
test('preserves extension; dotted folders and hidden files are handled',()=>{
 assert.equal(extension('a.jpeg',false),'.jpeg');
 assert.equal(extension('archive.tar.gz',false),'.gz');
 assert.equal(extension('folder.name',true),'');
 assert.equal(extension('.hidden',false),'');
});
test('avoids current names and planned case-insensitive collisions',()=>{
 const entries=[entry('1','0.JPG'),entry('2','a.jpg'),entry('3','b.jpg')];
 const plan=createPlan(entries,new Set(['2','3']),1,{getRandomValues:b=>b.fill(0)});
 assert.equal(plan[0].name,'1.jpg');assert.equal(plan[1].name,'2.jpg');
});
test('rejects impossible space before mutation',()=>{
 const entries=Array.from({length:11},(_,i)=>entry(String(i),`photo${i}.jpg`));
 assert.throws(()=>createPlan(entries,new Set(entries.map(e=>e.id)),1),/자릿수를 늘려/);
});
test('mixed extensions get separate numeric spaces; selected folders have no extension',()=>{
 const entries=[entry('a','a.jpg'),entry('b','b.png'),entry('c','folder.dot',true)];
 const plan=createPlan(entries,new Set(entries.map(e=>e.id)),1,{getRandomValues:b=>b.fill(3)});
 assert.deepEqual(plan.map(p=>p.name),['3.jpg','3.png','3']);
});
test('10-digit values remain exact strings, not 32-bit integers',()=>{
 assert.equal(randomDigits(10,{getRandomValues:b=>b.fill(9)}),'9999999999');
});
test('random byte rejection avoids modulo bias',()=>{
 let n=0;const rng={getRandomValues:b=>{b.fill(n++===0?255:7);return b;}};
 assert.equal(randomDigits(3,rng),'777');
});
test('unselected entries remain untouched',()=>{
 const entries=[entry('a','original.png'),entry('b','leave.pdf')];
 const before=JSON.stringify(entries);const plan=createPlan(entries,new Set(['a']),6);
 assert.equal(plan.length,1);assert.equal(JSON.stringify(entries),before);
});
