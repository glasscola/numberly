import test from 'node:test';
import assert from 'node:assert/strict';
import { drawCopies } from '../src/draw.mjs';

test('draws unique files, keeps extensions, and leaves originals intact', () => {
  const files = [
    {id:'1', name:'0.jpg', isDirectory:false},
    {id:'2', name:'clip.mov', isDirectory:false},
    {id:'3', name:'.hidden', isDirectory:false},
    {id:'4', name:'folder', isDirectory:true},
  ];
  const original = structuredClone(files);
  const plan = drawCopies(files, 3, 1, {getRandomValues: bytes => bytes.fill(0)});
  assert.deepEqual(plan.map(item => [item.id,item.name]), [['1','0.jpg'],['2','0.mov'],['3','0']]);
  assert.deepEqual(files, original);
  assert.throws(() => drawCopies(files, 4, 1), /최대 3개/);
});

test('rejects a draw that exceeds the numeric namespace for one extension', () => {
  const files = Array.from({length:11}, (_,index) => ({id:String(index), name:`photo${index}.jpg`, isDirectory:false}));
  assert.throws(() => drawCopies(files, 11, 1), /자릿수를 늘려/);
});

test('a trailing dot is not a file extension', () => {
  const files = [{id:'1',name:'memo.',isDirectory:false}];
  const [item] = drawCopies(files, 1, 2, {getRandomValues: bytes => bytes.fill(0)});
  assert.equal(item.name, '00');
});
