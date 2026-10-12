import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { createIcons, FolderOpen, Shuffle, ArrowRight, File, Image, Folder, Check, ShieldCheck, X, RefreshCw, ChevronRight, Settings2, Smartphone, Plus, Minus } from 'lucide';
import { createPlan, randomDigits } from './names.mjs';
import './style.css';

type Entry = {id:string; name:string; isDirectory:boolean; canRename:boolean; size?:number};
type Planned = {id:string; name:string; oldName:string; isDirectory:boolean};
type BatchResult = {changes:{oldId:string;id:string;name:string}[];entries:Entry[];error?:string};
const Native = registerPlugin<{pickFolder():Promise<{name:string;entries:Entry[]}>;renameBatch(options:{items:Planned[]}):Promise<BatchResult>;addListener(event:string, listener:(progress:{completed:number;total:number})=>void):Promise<PluginListenerHandle>}>('FolderRenamer');
const native = Capacitor.isNativePlatform();
let digits = Math.min(10,Math.max(1,Number(localStorage.getItem('numberly-digits')) || 6));
let entries:Entry[] = [], selected = new Set<string>(), plan:Planned[] = [], folderName = '', demo = false, busy = false, filter = 'all';
let message = '', failed = false, pageIndex = 0, planPage = 0, progressDone = 0, progressTotal = 0;
const PAGE_SIZE = 60;
const sample:Entry[] = [
  {id:'1',name:'제주 여행.jpg',isDirectory:false,canRename:true,size:2450000},
  {id:'2',name:'일상 기록.png',isDirectory:false,canRename:true,size:1840000},
  {id:'3',name:'여행 메모.pdf',isDirectory:false,canRename:true,size:428000},
  {id:'4',name:'보관함',isDirectory:true,canRename:true},
];
const esc = (s:string) => s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const icon = (n:string) => `<i data-lucide="${n}"></i>`;
const isImage = (e:Entry) => /\.(jpe?g|png|gif|webp|heic|avif|bmp)$/i.test(e.name);
const fileIcon = (e:Entry) => e.isDirectory ? 'folder' : isImage(e) ? 'image' : 'file';
function render() {
 const visible = entries.filter(e=>filter==='all'||(filter==='folder'?e.isDirectory:filter==='image'?isImage(e):!e.isDirectory));
 pageIndex=Math.min(pageIndex,Math.max(0,Math.ceil(visible.length/PAGE_SIZE)-1));
 const shown=visible.slice(pageIndex*PAGE_SIZE,(pageIndex+1)*PAGE_SIZE);
 const count = selected.size;
 document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
 <main class="shell">
  <header><a class="brand" href="#">${icon('shuffle')}<span>넘버리<small>NUMBERLY</small></span></a><button class="icon-btn" id="help" aria-label="호환성 안내">${icon('smartphone')}</button></header>
  <section class="intro"><h1>새 이름, <span>숫자로 깔끔하게.</span></h1></section>
  <section class="card digit-card"><div class="card-heading"><span class="step">01</span><h2>이름 자릿수</h2><span class="tag">1–10자리</span></div><div class="digit-settings"><div class="digit-control"><button id="less" class="round" aria-label="자릿수 줄이기" ${digits===1||busy?'disabled':''}>${icon('minus')}</button><div><strong>${digits}</strong><span>자리</span></div><button id="more" class="round" aria-label="자릿수 늘리기" ${digits===10||busy?'disabled':''}>${icon('plus')}</button></div><div class="range-control"><input aria-label="이름 자릿수" id="digits" type="range" min="1" max="10" value="${digits}" ${busy?'disabled':''}><div class="range-label"><span>1자리</span><span>10자리</span></div></div></div><div class="example"><span>앞자리 0 포함 · 확장자 유지</span><code id="example">${randomDigits(digits)}<small>.jpg</small></code></div></section>
  <section class="card files-card"><div class="card-heading"><span class="step">02</span><h2>바꿀 항목 선택</h2></div><button class="folder-picker" id="pick" ${busy?'disabled':''}><span class="folder-badge">${icon('folder-open')}</span><span><b>${folderName?esc(folderName):'폴더를 선택하세요'}</b><small>${folderName?'다른 폴더 선택':'휴대폰 파일 탐색기에서 찾아보기'}</small></span>${icon('chevron-right')}</button>
  ${entries.length?`<div class="list-tools"><div class="filters">${[['all','전체'],['image','사진'],['file','파일'],['folder','폴더']].map(([v,t])=>`<button data-filter="${v}" class="${filter===v?'active':''}" ${busy?'disabled':''}>${t}</button>`).join('')}</div><button id="all" class="text-btn" ${busy?'disabled':''}>${visible.filter(e=>e.canRename).every(e=>selected.has(e.id))?'선택 해제':'전체 선택'}</button></div><div class="file-list">${shown.map(e=>`<label class="file-row ${!e.canRename?'locked':''}"><input type="checkbox" data-id="${esc(e.id)}" ${selected.has(e.id)?'checked':''} ${!e.canRename||busy?'disabled':''}><span class="checkmark">${icon('check')}</span><span class="file-symbol ${fileIcon(e)}">${icon(fileIcon(e))}</span><span class="file-label"><b>${esc(e.name)}</b><small>${!e.canRename?'이 저장소에서 이름 변경 불가':e.isDirectory?'폴더 · 내부 파일은 그대로 유지':e.size?`${(e.size/1024/1024).toFixed(1)} MB`:'파일'}</small></span></label>`).join('')}</div>${visible.length>PAGE_SIZE?`<div class="pagination"><button id="prev-page" aria-label="이전 목록" ${pageIndex===0||busy?'disabled':''}>←</button><span>${pageIndex*PAGE_SIZE+1}–${Math.min((pageIndex+1)*PAGE_SIZE,visible.length)} / ${visible.length}개</span><button id="next-page" aria-label="다음 목록" ${(pageIndex+1)*PAGE_SIZE>=visible.length||busy?'disabled':''}>→</button></div>`:''}`:`<div class="empty">${icon('folder')}<b>${busy?'폴더를 불러오는 중…':folderName?'폴더가 비어 있어요':'폴더를 선택하면 목록이 나타나요'}</b><p>선택한 폴더 바로 안의 파일과 폴더</p>${!native?'<button class="text-btn" id="sample">샘플로 체험하기 →</button>':''}</div>`}
  <div class="selection-footer"><span><b id="selection-count">${count}</b>개 선택</span><span>전체 ${entries.length}개</span></div></section>
  ${message?`<div class="result ${failed?'error':''}" role="status">${esc(message)}</div>`:''}
  ${!native?`<p class="browser-note">${demo?'샘플 체험 중 · 실제 파일은 변경되지 않아요':'브라우저 미리보기 · 실제 이름 변경은 모바일 앱에서 가능해요'}</p>`:''}
  <footer class="action">${busy&&progressTotal?`<div class="batch-progress" role="status"><span id="progress-text">${progressDone} / ${progressTotal}개 변경</span><progress id="progress-bar" max="${progressTotal}" value="${progressDone}"></progress></div>`:''}<button id="preview" class="primary" ${!count||busy||(!native&&!demo)?'disabled':''}>${icon('shuffle')}<span id="preview-text">${busy?(progressTotal?'이름을 변경하는 중…':'폴더를 불러오는 중…'):`${count?count+'개 ':''}랜덤 이름 미리보기`}</span>${icon('arrow-right')}</button><small>파일 내용과 확장자는 유지 · 적용 전 이름 확인</small></footer>
 </main><dialog id="preview-dialog"><div class="dialog-top"><span class="eyebrow">READY TO RENAME</span><button class="icon-btn" id="close" aria-label="닫기">${icon('x')}</button></div><h2>새 이름을 확인하세요</h2><p>선택한 ${plan.length}개 항목의 이름만 변경합니다.</p><div class="plan-list">${plan.slice(planPage*PAGE_SIZE,(planPage+1)*PAGE_SIZE).map(p=>`<div class="plan-row"><span>${esc(p.oldName)}</span>${icon('arrow-right')}<b>${esc(p.name)}</b></div>`).join('')}</div>${plan.length>PAGE_SIZE?`<div class="pagination"><button id="prev-plan" aria-label="이전 미리보기" ${planPage===0?'disabled':''}>←</button><span>${planPage*PAGE_SIZE+1}–${Math.min((planPage+1)*PAGE_SIZE,plan.length)} / ${plan.length}개</span><button id="next-plan" aria-label="다음 미리보기" ${(planPage+1)*PAGE_SIZE>=plan.length?'disabled':''}>→</button></div>`:''}<button id="regenerate" class="secondary">${icon('refresh-cw')}다시 섞기</button><button id="apply" class="primary">${demo?'샘플에 적용':'이름 변경 적용'}${icon('check')}</button><p class="hint">${demo?'체험용 샘플입니다.':'하위 폴더 안의 파일 이름은 바뀌지 않습니다.'}</p></dialog>
 <dialog id="help-dialog"><div class="dialog-top"><h2>파일 접근 & 호환성</h2><button id="help-close" class="icon-btn" aria-label="닫기">${icon('x')}</button></div><p>Android와 iPhone의 기본 폴더 선택기를 사용합니다. 선택한 폴더에만 접근하고, 사진·파일·폴더 이름을 바꿉니다.</p><p>읽기 전용 저장소, 다른 앱의 비공개 폴더, 일부 클라우드 제공자는 이름 변경을 허용하지 않을 수 있어요. 수정 가능한 폴더로 이동한 뒤 선택해주세요.</p><p>한 번에 선택한 폴더 바로 안의 항목만 변경합니다. 폴더 이름을 바꾸어도 그 안의 파일 이름은 유지됩니다.</p><p>1자리에서는 확장자가 같은 항목에 최대 10개 이름만 만들 수 있어요. 이미 사용 중인 숫자 이름은 제외합니다.</p><p class="hint">${native?'현재 환경: '+Capacitor.getPlatform():'현재 환경: 웹 미리보기 · 실제 변경은 모바일 앱 필요'}</p></dialog><input type="file" id="web-folder" webkitdirectory multiple hidden>`;
 createIcons({icons:{FolderOpen,Shuffle,ArrowRight,File,Image,Folder,Check,ShieldCheck,X,RefreshCw,ChevronRight,Settings2,Smartphone,Plus,Minus}});
 bind();
}
function on(id:string, fn:()=>void) { document.getElementById(id)?.addEventListener('click',fn); }
function setDigits(n:number) { digits=n; localStorage.setItem('numberly-digits',String(n)); plan=[];render(); }
function showError(e:unknown) { failed=true;message=e instanceof Error?e.message:String(e);render(); }
function bind() {
 on('less',()=>setDigits(digits-1));on('more',()=>setDigits(digits+1));
 document.getElementById('digits')!.addEventListener('change',e=>setDigits(Number((e.target as HTMLInputElement).value)));
 on('help',()=> (document.getElementById('help-dialog') as HTMLDialogElement).showModal());
 on('help-close',()=> (document.getElementById('help-dialog') as HTMLDialogElement).close());
 on('sample',()=>{entries=sample.map(e=>({...e}));selected=new Set(entries.map(e=>e.id));folderName='샘플 폴더';demo=true;message='';pageIndex=0;render();});
 on('pick',async()=>{
  if(!native){(document.getElementById('web-folder') as HTMLInputElement).click();return;}
  busy=true;render();try{const data=await Native.pickFolder();entries=data.entries;folderName=data.name;selected=new Set(entries.filter(e=>e.canRename).map(e=>e.id));demo=false;message='';failed=false;pageIndex=0;}catch(e){if((e as {code?:string}).code!=='CANCELLED'){message=(e as Error).message;failed=true;}}finally{busy=false;render();}
 });
 document.getElementById('web-folder')?.addEventListener('change',e=>{
  const files=Array.from((e.target as HTMLInputElement).files||[]);if(!files.length)return;
  folderName=files[0].webkitRelativePath.split('/')[0];const map=new Map<string,Entry>();
  for(const f of files){const parts=f.webkitRelativePath.split('/');const name=parts[1];if(name&&!map.has(name))map.set(name,{id:name,name,isDirectory:parts.length>2,canRename:false,size:parts.length===2?f.size:undefined});}
  entries=Array.from(map.values());selected=new Set();demo=false;message='폴더 목록을 불러왔어요. 실제 이름 변경은 Android·iPhone 앱에서 진행해주세요.';failed=false;render();
 });
 document.querySelectorAll<HTMLInputElement>('[data-id]').forEach(el=>el.addEventListener('change',()=>{el.checked?selected.add(el.dataset.id!):selected.delete(el.dataset.id!);updateSelection();}));
 document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach(el=>el.addEventListener('click',()=>{filter=el.dataset.filter!;pageIndex=0;render();}));
 on('all',()=>{const visible=entries.filter(e=>e.canRename&&(filter==='all'||(filter==='folder'?e.isDirectory:filter==='image'?isImage(e):!e.isDirectory)));const all=visible.every(e=>selected.has(e.id));visible.forEach(e=>all?selected.delete(e.id):selected.add(e.id));document.querySelectorAll<HTMLInputElement>('[data-id]').forEach(el=>el.checked=selected.has(el.dataset.id!));updateSelection();});
 on('prev-page',()=>{pageIndex--;render();});on('next-page',()=>{pageIndex++;render();});
 on('prev-plan',()=>{planPage--;render();(document.getElementById('preview-dialog') as HTMLDialogElement).showModal();});
 on('next-plan',()=>{planPage++;render();(document.getElementById('preview-dialog') as HTMLDialogElement).showModal();});
 on('preview',()=>preview());on('regenerate',()=>preview());on('close',()=> (document.getElementById('preview-dialog') as HTMLDialogElement).close());on('apply',()=>apply());
}
function updateSelection(){
 document.getElementById('selection-count')!.textContent=String(selected.size);
 document.getElementById('preview-text')!.textContent=`${selected.size?selected.size+'개 ':''}랜덤 이름 미리보기`;
 (document.getElementById('preview') as HTMLButtonElement).disabled=!selected.size||busy||(!native&&!demo);
 const visible=entries.filter(e=>e.canRename&&(filter==='all'||(filter==='folder'?e.isDirectory:filter==='image'?isImage(e):!e.isDirectory)));
 const all=document.getElementById('all');if(all)all.textContent=visible.every(e=>selected.has(e.id))?'선택 해제':'전체 선택';
}
function preview(){try{plan=createPlan(entries,selected,digits);planPage=0;render();(document.getElementById('preview-dialog') as HTMLDialogElement).showModal();}catch(e){showError(e);}}
async function apply(){
 if(busy||!plan.length)return;
 const pending=[...plan];busy=true;message='';progressDone=0;progressTotal=pending.length;render();let successes=0;let error='';
 try{
  if(demo){const byId=new Map(entries.map(e=>[e.id,e]));for(const p of pending){byId.get(p.id)!.name=p.name;selected.delete(p.id);successes++;}}
  else{const batch=await Native.renameBatch({items:pending});successes=batch.changes.length;for(const change of batch.changes)selected.delete(change.oldId);entries=batch.entries;selected=new Set(entries.filter(e=>selected.has(e.id)).map(e=>e.id));error=batch.error||'';}
 }catch(e){error=(e as Error).message;}
 finally{busy=false;progressTotal=0;plan=[];failed=!!error;message=error?`${successes}개 변경 완료. 나머지는 변경하지 않았어요. ${error}`:`${successes}개 이름을 변경했어요${demo?' (샘플)':''}.`;render();}
}
if(native)void Native.addListener('renameProgress',progress=>{
 progressDone=progress.completed;
 const label=document.getElementById('progress-text');if(label)label.textContent=`${progress.completed} / ${progress.total}개 변경`;
 const bar=document.getElementById('progress-bar') as HTMLProgressElement|null;if(bar)bar.value=progress.completed;
}).catch(()=>{});
render();
