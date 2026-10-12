import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const browser=await chromium.launch({...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {}),headless:true});
try {
 const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.androidBridge={};
  window.__calls=[];
  window.__entries=Array.from({length:2000},(_,i)=>({id:String(i),name:`photo${i}.jpg`,isDirectory:false,canRename:true,size:100}));
  window.Capacitor={
   PluginHeaders:[{name:'FolderRenamer',methods:[{name:'pickFolder',rtype:'promise'},{name:'renameBatch',rtype:'promise'},{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'callback'}]}],
   nativeCallback(plugin,method,options,callback){if(method==='addListener')window.__progress=callback;return 'listener1';},
   async nativePromise(plugin,method,options){
    window.__calls.push({method,length:options?.items?.length});
    if(method==='pickFolder')return {name:'2000개 테스트 폴더',entries:window.__entries};
    if(method==='renameBatch'){
     await new Promise(r=>setTimeout(r,100));window.__progress?.({completed:1000,total:options.items.length});
     await new Promise(r=>setTimeout(r,250));
     const items=window.__fail?options.items.slice(0,2):options.items;
     const byId=new Map(window.__entries.map(e=>[e.id,e]));
     const changes=items.map(p=>{const e=byId.get(p.id);e.name=p.name;e.id=p.id+'-new';return{oldId:p.id,id:e.id,name:e.name};});
     return{changes,entries:window.__entries,error:window.__fail?'저장소가 이름 변경을 거절했어요.':''};
    }
   }
  };
 });
 await page.goto('http://127.0.0.1:5173');
 await page.getByRole('button',{name:/폴더를 선택하세요/}).click();
 await page.getByRole('button',{name:'2000개 랜덤 이름 미리보기'}).waitFor();
 assert.equal(await page.locator('.file-row').count(),60);
 await page.evaluate(()=>{window.__firstRow=document.querySelector('.file-row');document.querySelector('.file-list').scrollTop=200;});
 await page.locator('.file-row input').first().evaluate(e=>e.click());
 assert(await page.evaluate(()=>window.__firstRow===document.querySelector('.file-row')),'checkbox must not rebuild list');
 assert.equal(await page.locator('.file-list').evaluate(e=>e.scrollTop),200);
 await page.getByRole('button',{name:'전체 선택',exact:true}).click();
 await page.getByRole('button',{name:'다음 목록',exact:true}).click();
 assert.equal(await page.locator('.file-row input').first().getAttribute('data-id'),'60');
 assert.equal(await page.locator('#selection-count').innerText(),'2000');
 for(const [width,height] of [[320,568],[360,640],[390,844],[412,915]]) {
  await page.setViewportSize({width,height});
  const sizes=await page.evaluate(()=>({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,button:document.getElementById('preview').getBoundingClientRect().bottom,list:document.querySelector('.file-list').clientHeight}));
  assert(sizes.width<=width,`${width}px horizontal overflow`);
  assert(sizes.height<=height+1,`${height}px endless page scrolling`);
  assert(sizes.button<=height,`${height}px action is below screen`);
  assert(sizes.list>=50,`${height}px list not usable`);
 }
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:'../numberly-v1.1-preview.png',fullPage:true});
 await page.getByRole('button',{name:'2000개 랜덤 이름 미리보기'}).click();
 assert.equal(await page.locator('.plan-row').count(),60);
 await page.getByRole('button',{name:'다음 미리보기',exact:true}).click();
 await page.getByRole('button',{name:'이름 변경 적용',exact:true}).click();
 await page.waitForFunction(()=>document.getElementById('progress-text')?.textContent.includes('1000 / 2000'));
 await page.getByRole('status').filter({hasText:'2000개 이름을 변경했어요.'}).waitFor();
 assert.equal(await page.evaluate(()=>window.__calls.filter(c=>c.method==='renameBatch').length),1);
 assert.equal(await page.locator('#selection-count').innerText(),'0');
 await page.getByRole('button',{name:'전체 선택',exact:true}).click();
 await page.evaluate(()=>window.__fail=true);
 await page.getByRole('button',{name:'2000개 랜덤 이름 미리보기'}).click();
 await page.getByRole('button',{name:'이름 변경 적용',exact:true}).click();
 await page.getByRole('status').filter({hasText:'2개 변경 완료.'}).waitFor();
 assert.equal(await page.locator('#selection-count').innerText(),'1998');
 assert.equal(await page.locator('.file-row').count(),60);
 assert.deepEqual(errors,[]);
 console.log('PASS: 2000 items use one batch bridge call; 60 rows per page; live progress; partial failures; checkbox DOM/scroll preserved; no page overflow at 320x568,360x640,390x844,412x915.');
}finally{await browser.close();}

