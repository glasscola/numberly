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
    window.__calls.push({method,length:options?.items?.length,folderToken:options?.folderToken});
    if(method==='pickFolder'){
     if(window.__pickFails)throw Object.assign(new Error('폴더를 읽을 수 없어요.'),{code:'READ_FAILED'});
     return {name:'2000개 테스트 폴더',entries:window.__entries,folderToken:'folder-1'};
    }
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
 await page.goto(process.env.NUMBERLY_PREVIEW_URL || 'http://127.0.0.1:5173');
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
  const sizes=await page.evaluate(()=>({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,button:document.getElementById('preview').getBoundingClientRect().bottom,list:document.querySelector('.file-list').clientHeight,
   blocks:Array.from(document.querySelectorAll('.shell > *, .files-card > *'),el=>[el.className,Math.round(el.getBoundingClientRect().height)])}));
  assert(sizes.width<=width,`${width}px horizontal overflow`);
  assert(sizes.height<=height+1,`${height}px endless page scrolling`);
  assert(sizes.button<=height,`${height}px action is below screen`);
  assert(sizes.list>=50,`${width}×${height}px file list is only ${sizes.list}px tall: ${JSON.stringify(sizes.blocks)}`);
 }
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'2000개 랜덤 이름 미리보기'}).click();
 assert.equal(await page.locator('.plan-row').count(),60);
 await page.getByRole('button',{name:'다음 미리보기',exact:true}).click();
 await page.getByRole('button',{name:'이름 변경 적용',exact:true}).click();
 await page.waitForFunction(()=>document.getElementById('progress-text')?.textContent.includes('1000 / 2000'));
 await page.getByRole('status').filter({hasText:'2000개 이름을 변경했어요.'}).waitFor();
 assert.equal(await page.evaluate(()=>window.__calls.filter(c=>c.method==='renameBatch').length),1);
 assert.equal(await page.evaluate(()=>window.__calls.find(c=>c.method==='renameBatch')?.folderToken),'folder-1');
 assert.equal(await page.locator('#selection-count').innerText(),'0');
 await page.getByRole('button',{name:'전체 선택',exact:true}).click();
 await page.evaluate(()=>window.__fail=true);
 await page.getByRole('button',{name:'2000개 랜덤 이름 미리보기'}).click();
 await page.getByRole('button',{name:'이름 변경 적용',exact:true}).click();
 await page.getByRole('status').filter({hasText:'2개 변경 확인.'}).waitFor();
 assert.equal(await page.locator('#selection-count').innerText(),'1998');
 assert.equal(await page.locator('.file-row').count(),60);
 await page.evaluate(()=>window.__pickFails=true);
 await page.locator('#pick').click();
 await page.getByRole('status').filter({hasText:'폴더를 읽을 수 없어요.'}).waitFor();
 assert(await page.locator('#preview').isDisabled());
 assert.equal(await page.locator('.file-row').count(),0);
 await page.evaluate(()=>{
  window.__pickFails=false;
  window.__entries=[
   {id:'1',name:'scan.tiff',isDirectory:false,canRename:true},
   {id:'2',name:'photo.dng',isDirectory:false,canRename:true},
   {id:'3',name:'camera',mime:'image/png',isDirectory:false,canRename:true},
   {id:'4',name:'folder.jpg',isDirectory:true,canRename:true},
  ];
 });
 await page.locator('#pick').click();
 await page.getByRole('button',{name:'사진',exact:true}).click();
 assert.deepEqual(await page.locator('.file-label b').allTextContents(),['scan.tiff','photo.dng','camera']);
 await page.getByRole('button',{name:'랜덤 뽑기',exact:true}).click();
 assert.match(await page.locator('.draw-options p').innerText(),/최대 3장/);
 assert.deepEqual(errors,[]);
 console.log('PASS: batch token, 2000-item paging, progress, partial failure, failed folder switch, photo filter and compact layouts.');
}finally{await browser.close();}
