import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { createIcons, FolderOpen, Shuffle, ArrowRight, File, Image, Folder, Check, ShieldCheck, X, RefreshCw, ChevronRight, Settings2, Smartphone, Plus, Minus } from 'lucide';
import { createPlan, randomDigits } from './names.mjs';
import { drawCopies } from './draw.mjs';
import './style.css';

type Entry = {id:string; name:string; isDirectory:boolean; canRename:boolean; size?:number; mime?:string; copyable?:boolean};
type Planned = {id:string; name:string; oldName:string; isDirectory:boolean};
type BatchResult = {changes:{oldId:string;id:string;name:string}[];entries:Entry[];error?:string;historyId?:string};
type Job = {id:string;folder:string;date:number;items:{oldName:string;name:string}[];uncertain?:boolean};
const Native = registerPlugin<{
 pickFolder():Promise<{name:string;entries:Entry[];folderToken:string}>;
 renameBatch(options:{items:Planned[];folderToken:string}):Promise<BatchResult>;
 copyBatch(options:{items:Planned[];folderToken:string}):Promise<{completed:number;folder:string;error?:string;entries?:Entry[]}>;
 listHistory():Promise<{jobs:Job[]}>;
 deleteHistory(options:{id:string}|{all:true}):Promise<{deleted:number;failed:number;cleanupPending:boolean}>;
 undoBatch(options:{id:string}):Promise<{restored:number;skipped:number;entries?:Entry[];error?:string}>;
 addListener(event:string, listener:(progress:{completed:number;total:number})=>void):Promise<PluginListenerHandle>;
}>('FolderRenamer');
const native = Capacitor.isNativePlatform();
let digits = Math.min(10,Math.max(1,Number(localStorage.getItem('numberly-digits')) || 6));
let entries:Entry[] = [], selected = new Set<string>(), plan:Planned[] = [], folderName = '', demo = false, busy = false, filter = 'all';
let folderToken = '';
let message = '', failed = false, pageIndex = 0, planPage = 0, progressDone = 0, progressTotal = 0;
const PAGE_SIZE = 60;
let mode: 'rename'|'copy' = 'rename', drawType = 'image', drawCount = '10';
let recentJob = '', jobs:Job[] = [], copiedNames:string[] = [], copiedFolder = '';
let demoJobs: (Job & {changes:Planned[]})[] = [];
const sample:Entry[] = [
  {id:'1',name:'제주 여행.jpg',isDirectory:false,canRename:true,size:2450000},
  {id:'2',name:'일상 기록.png',isDirectory:false,canRename:true,size:1840000},
  {id:'3',name:'여행 메모.pdf',isDirectory:false,canRename:true,size:428000},
  {id:'4',name:'보관함',isDirectory:true,canRename:true},
];
const esc = (s:string) => s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const icon = (n:string) => `<i data-lucide="${n}"></i>`;
const isImage = (e:Entry) => !e.isDirectory && (/^image\//i.test(e.mime ?? '') || /\.(jpe?g|png|gif|webp|hei[cf]|avif|bmp|tiff?|dng|raw|arw|cr[23]|nef|orf|raf|rw2|jxl)$/i.test(e.name));
const fileIcon = (e:Entry) => e.isDirectory ? 'folder' : isImage(e) ? 'image' : 'file';
const incompleteCopy = /^numberly-incomplete-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\..*)?$/i;
const candidates = () => entries.filter(e => !e.isDirectory && e.copyable !== false && !incompleteCopy.test(e.name) && (drawType === 'all' || isImage(e)));
const modal = (id:string) => (document.getElementById(id) as HTMLDialogElement).showModal();
function render() {
 const visible = entries.filter(e=>filter==='all'||(filter==='folder'?e.isDirectory:filter==='image'?isImage(e):!e.isDirectory));
 pageIndex=Math.min(pageIndex,Math.max(0,Math.ceil(visible.length/PAGE_SIZE)-1));
 const shown=visible.slice(pageIndex*PAGE_SIZE,(pageIndex+1)*PAGE_SIZE);
 const copying = mode === 'copy';
 const sourceCount = copying ? candidates().length : 0;
 const count = copying ? Number(drawCount) : selected.size;
 const unit = copying && drawType === 'image' ? '장' : '개';
 const previewReady = Number.isInteger(count) && count > 0 && (!copying || count <= sourceCount);
 document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
 <main class="shell">
  <header><a class="brand" href="#">${icon('shuffle')}<span>넘버리<small>NUMBERLY</small></span></a><button class="icon-btn" id="help" aria-label="호환성 안내">${icon('smartphone')}</button></header>
  <nav class="mode-switch" aria-label="작업 선택"><button id="rename-mode" aria-pressed="${!copying}" ${busy?'disabled':''}>이름 변경</button><button id="copy-mode" aria-pressed="${copying}" ${busy?'disabled':''}>랜덤 뽑기</button><button id="history" ${busy?'disabled':''}>작업 기록</button></nav>
  <section class="card digit-card"><div class="card-heading"><h2>이름 자릿수</h2><span class="tag">1–10자리</span></div><div class="digit-settings"><div class="digit-control"><button id="less" class="round" aria-label="자릿수 줄이기" ${digits===1||busy?'disabled':''}>${icon('minus')}</button><div><strong>${digits}</strong><span>자리</span></div><button id="more" class="round" aria-label="자릿수 늘리기" ${digits===10||busy?'disabled':''}>${icon('plus')}</button></div><div class="range-control"><input aria-label="이름 자릿수" id="digits" type="range" min="1" max="10" value="${digits}" ${busy?'disabled':''}><div class="range-label"><span>1자리</span><span>10자리</span></div></div></div><div class="example"><span>앞자리 0 포함 · 확장자 유지</span><code id="example">${randomDigits(digits)}<small>.jpg</small></code></div></section>
  <section class="card files-card"><div class="card-heading"><h2>${copying ? '뽑을 파일 설정' : '바꿀 항목 선택'}</h2></div><button class="folder-picker" id="pick" ${busy?'disabled':''}><span class="folder-badge">${icon('folder-open')}</span><span><b>${folderName?esc(folderName):'폴더를 선택하세요'}</b><small>${folderName?'다른 폴더 선택':'휴대폰 파일 탐색기에서 찾아보기'}</small></span>${icon('chevron-right')}</button>
  ${copying ? `<div class="draw-options"><label>대상<select id="draw-type" ${busy?'disabled':''}><option value="image" ${drawType==='image'?'selected':''}>사진만</option><option value="all" ${drawType==='all'?'selected':''}>모든 파일</option></select></label><label>뽑을 개수<input id="draw-count" type="number" min="1" max="${sourceCount || 1}" value="${esc(drawCount)}" inputmode="numeric" ${busy?'disabled':''}></label><p>최대 ${sourceCount}${unit} · 새 폴더에 복사본 저장</p>${!native&&!folderName?'<button class="text-btn" id="sample">샘플로 체험하기 →</button>':''}</div>` : `${entries.length?`<div class="list-tools"><div class="filters">${[['all','전체'],['image','사진'],['file','파일'],['folder','폴더']].map(([v,t])=>`<button data-filter="${v}" class="${filter===v?'active':''}" ${busy?'disabled':''}>${t}</button>`).join('')}</div><button id="all" class="text-btn" ${busy?'disabled':''}>${visible.filter(e=>e.canRename).every(e=>selected.has(e.id))?'선택 해제':'전체 선택'}</button></div><div class="file-list">${shown.map(e=>`<label class="file-row ${!e.canRename?'locked':''}"><input type="checkbox" data-id="${esc(e.id)}" ${selected.has(e.id)?'checked':''} ${!e.canRename||busy?'disabled':''}><span class="checkmark">${icon('check')}</span><span class="file-symbol ${fileIcon(e)}">${icon(fileIcon(e))}</span><span class="file-label"><b>${esc(e.name)}</b><small>${!e.canRename?'이 저장소에서 이름 변경 불가':e.isDirectory?'폴더 · 내부 파일은 그대로 유지':e.size?`${(e.size/1024/1024).toFixed(1)} MB`:'파일'}</small></span></label>`).join('')}</div>${visible.length>PAGE_SIZE?`<div class="pagination"><button id="prev-page" aria-label="이전 목록" ${pageIndex===0||busy?'disabled':''}>←</button><span>${pageIndex*PAGE_SIZE+1}–${Math.min((pageIndex+1)*PAGE_SIZE,visible.length)} / ${visible.length}개</span><button id="next-page" aria-label="다음 목록" ${(pageIndex+1)*PAGE_SIZE>=visible.length||busy?'disabled':''}>→</button></div>`:''}`:`<div class="empty">${icon('folder')}<b>${busy?'폴더를 불러오는 중…':folderName?'폴더가 비어 있어요':'폴더를 선택하면 목록이 나타나요'}</b><p>선택한 폴더 바로 안의 파일과 폴더</p>${!native?'<button class="text-btn" id="sample">샘플로 체험하기 →</button>':''}</div>`}
  <div class="selection-footer"><span><b id="selection-count">${count}</b>개 선택</span><span>전체 ${entries.length}개</span></div>`}</section>
  ${message?`<div class="result ${failed?'error':''}" role="status">${esc(message)}${recentJob && !busy ? '<button id="undo-recent" class="text-btn">되돌리기</button>' : ''}${copiedNames.length && !busy ? '<button id="copy-result" class="text-btn">결과 보기</button>' : ''}</div>`:''}
  ${!native?`<p class="browser-note">${demo?'샘플 체험 중 · 실제 파일은 변경되지 않아요':'브라우저 미리보기 · 실제 이름 변경은 모바일 앱에서 가능해요'}</p>`:''}
  <footer class="action">${busy&&progressTotal?`<div class="batch-progress" role="status"><span id="progress-text">${progressDone} / ${progressTotal}개 ${copying?'복사':'변경'}</span><progress id="progress-bar" max="${progressTotal}" value="${progressDone}"></progress></div>`:''}<button id="preview" class="primary" ${!previewReady||busy||(!native&&!demo)?'disabled':''}>${icon('shuffle')}<span id="preview-text">${busy?(progressTotal?(copying?'파일 복사 중…':'이름 변경 중…'):'처리 중…'):copying?'랜덤 뽑기 미리보기':`${count?count+'개 ':''}랜덤 이름 미리보기`}</span>${icon('arrow-right')}</button><small>파일 내용과 확장자는 유지 · 적용 전 이름 확인</small></footer>
 </main><dialog id="preview-dialog"><div class="dialog-top"><span></span><button class="icon-btn" id="close" aria-label="닫기">${icon('x')}</button></div><h2>새 이름을 확인하세요</h2><p>${copying?`무작위로 뽑은 ${plan.length}${unit}을 새 폴더에 복사합니다.`:`선택한 ${plan.length}개 항목의 이름을 변경합니다.`}</p><div class="plan-list">${plan.slice(planPage*PAGE_SIZE,(planPage+1)*PAGE_SIZE).map(p=>`<div class="plan-row"><span>${esc(p.oldName)}</span>${icon('arrow-right')}<b>${esc(p.name)}</b></div>`).join('')}</div>${plan.length>PAGE_SIZE?`<div class="pagination"><button id="prev-plan" aria-label="이전 미리보기" ${planPage===0?'disabled':''}>←</button><span>${planPage*PAGE_SIZE+1}–${Math.min((planPage+1)*PAGE_SIZE,plan.length)} / ${plan.length}개</span><button id="next-plan" aria-label="다음 미리보기" ${(planPage+1)*PAGE_SIZE>=plan.length?'disabled':''}>→</button></div>`:''}<button id="regenerate" class="secondary">${icon('refresh-cw')}${copying?'다시 뽑기':'다시 섞기'}</button><button id="apply" class="primary">${copying?`${plan.length}${unit} 복사하기`:demo?'샘플에 적용':'이름 변경 적용'}${icon('check')}</button><p class="hint">${demo?'체험용 샘플입니다.':'하위 폴더 안의 파일 이름은 바뀌지 않습니다.'}</p></dialog>
 <dialog id="history-dialog"><div class="dialog-top"><h2>작업 기록</h2><button id="history-close" class="icon-btn" aria-label="닫기">${icon('x')}</button></div><p id="history-status" role="status" hidden></p><div id="job-list"></div><button id="delete-all-history" class="history-delete" hidden>전체 기록 삭제</button></dialog>
 <dialog id="undo-dialog"><div class="dialog-top"><h2>이름 되돌리기</h2><button id="undo-close" class="icon-btn" aria-label="닫기">${icon('x')}</button></div><div id="undo-details"></div><button id="confirm-undo" class="primary">원래 이름으로 복원</button><button id="delete-one-history" class="history-delete">이 기록 삭제</button></dialog>
 <dialog id="delete-history-dialog" aria-labelledby="delete-history-title"><h2 id="delete-history-title"></h2><p>기록을 삭제하면 이 기록으로 이름을 복원할 수 없어요. 파일과 폴더는 현재 상태로 남습니다.</p><div class="history-delete-actions"><button id="cancel-history-delete" class="secondary" autofocus>취소</button><button id="confirm-history-delete" class="history-delete confirm">삭제</button></div></dialog>
 <dialog id="result-dialog"><div class="dialog-top"><h2 id="result-title"></h2><button id="result-close" class="icon-btn" aria-label="닫기">${icon('x')}</button></div><div id="result-files" class="plan-list"></div></dialog>
 <dialog id="help-dialog"><div class="dialog-top"><h2>파일 접근 & 호환성</h2><button id="help-close" class="icon-btn" aria-label="닫기">${icon('x')}</button></div><p>Android와 iPhone의 기본 폴더 선택기를 사용합니다. 선택한 폴더에만 접근하고, 사진·파일·폴더 이름을 바꿉니다.</p><p>읽기 전용 저장소, 다른 앱의 비공개 폴더, 일부 클라우드 제공자는 이름 변경을 허용하지 않을 수 있어요. 수정 가능한 폴더로 이동한 뒤 선택해주세요.</p><p>한 번에 선택한 폴더 바로 안의 항목만 변경합니다. 폴더 이름을 바꾸어도 그 안의 파일 이름은 유지됩니다.</p><p>1자리에서는 확장자가 같은 항목에 최대 10개 이름만 만들 수 있어요. 이미 사용 중인 숫자 이름은 제외합니다.</p><p class="hint">${native?'현재 환경: '+Capacitor.getPlatform():'현재 환경: 웹 미리보기 · 실제 변경은 모바일 앱 필요'}</p></dialog><input type="file" id="web-folder" webkitdirectory multiple hidden>`;
 createIcons({icons:{FolderOpen,Shuffle,ArrowRight,File,Image,Folder,Check,ShieldCheck,X,RefreshCw,ChevronRight,Settings2,Smartphone,Plus,Minus}});
 bind();
}
function on(id:string, fn:()=>void) { document.getElementById(id)?.addEventListener('click',fn); }
function setDigits(n:number) { digits=n; localStorage.setItem('numberly-digits',String(n)); plan=[];render(); }
function showError(e:unknown) { failed=true;message=e instanceof Error?e.message:String(e);render(); }
function bind() {
 for (const next of ['rename','copy'] as const) on(next+'-mode',()=>{mode=next;message='';recentJob='';copiedNames=[];render();});
 on('history',()=>void openHistory());
 on('undo-recent',()=>void openHistory(recentJob));
 for (const id of ['history','undo','result']) on(id+'-close',()=> (document.getElementById(id+'-dialog') as HTMLDialogElement).close());
 on('copy-result',()=>{
  document.getElementById('result-title')!.textContent=copiedFolder;
  document.getElementById('result-files')!.innerHTML=copiedNames.map(name=>'<p>'+esc(name)+'</p>').join('');
  modal('result-dialog');
 });
 document.getElementById('draw-type')?.addEventListener('change',e=>{
  drawType=(e.target as HTMLSelectElement).value;drawCount=String(Math.min(Number(drawCount)||10,candidates().length||10));render();
 });
 document.getElementById('draw-count')?.addEventListener('input',e=>{
  drawCount=(e.target as HTMLInputElement).value;
  const count=Number(drawCount);
  (document.getElementById('preview') as HTMLButtonElement).disabled=!Number.isInteger(count)||count<1||count>candidates().length||(!native&&!demo);
 });
 on('less',()=>setDigits(digits-1));on('more',()=>setDigits(digits+1));
 document.getElementById('digits')!.addEventListener('change',e=>setDigits(Number((e.target as HTMLInputElement).value)));
 on('help',()=> (document.getElementById('help-dialog') as HTMLDialogElement).showModal());
 on('help-close',()=> (document.getElementById('help-dialog') as HTMLDialogElement).close());
 on('sample',()=>{entries=sample.map(e=>({...e}));selected=new Set(entries.map(e=>e.id));folderName='샘플 폴더';demo=true;demoJobs=[];message='';recentJob='';copiedNames=[];drawCount=String(Math.min(10,candidates().length||10));pageIndex=0;render();});
 on('pick',async()=>{
  if(!native){(document.getElementById('web-folder') as HTMLInputElement).click();return;}
  busy=true;render();
  try {
   const data=await Native.pickFolder();
   if(!data.folderToken)throw new Error('폴더를 다시 선택해주세요.');
   entries=data.entries;folderName=data.name;folderToken=data.folderToken;
   selected=new Set(entries.filter(e=>e.canRename).map(e=>e.id));demo=false;message='';recentJob='';copiedNames=[];
   drawCount=String(Math.min(10,candidates().length||10));failed=false;pageIndex=0;
  } catch(e) {
   if((e as {code?:string}).code!=='CANCELLED'){
    folderToken='';folderName='';entries=[];selected.clear();plan=[];recentJob='';copiedNames=[];
    message=(e as Error).message;failed=true;
   }
  } finally {busy=false;render();}
 });
 document.getElementById('web-folder')?.addEventListener('change',e=>{
  const files=Array.from((e.target as HTMLInputElement).files||[]);if(!files.length)return;
  folderName=files[0].webkitRelativePath.split('/')[0];const map=new Map<string,Entry>();
  for(const f of files){const parts=f.webkitRelativePath.split('/');const name=parts[1];if(name&&!map.has(name))map.set(name,{id:name,name,isDirectory:parts.length>2,canRename:false,size:parts.length===2?f.size:undefined,mime:parts.length===2?f.type:undefined});}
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
function preview(){try{plan=mode==='copy'?drawCopies(candidates(),Number(drawCount),digits):createPlan(entries,selected,digits);planPage=0;render();(document.getElementById('preview-dialog') as HTMLDialogElement).showModal();}catch(e){showError(e);}}
async function apply(){
 if(busy||!plan.length)return;
 if(mode==='copy'){await applyCopy();return;}
 const pending=[...plan];busy=true;message='';recentJob='';copiedNames=[];progressDone=0;progressTotal=pending.length;render();let successes=0;let error='';
 try{
  if(demo){const byId=new Map(entries.map(e=>[e.id,e]));for(const p of pending){byId.get(p.id)!.name=p.name;selected.delete(p.id);successes++;}
   const id=crypto.randomUUID();demoJobs.unshift({id,folder:folderName,date:Date.now(),items:pending,changes:pending});recentJob=id;
  }
  else{const batch=await Native.renameBatch({items:pending,folderToken});successes=batch.changes.length;if(successes)recentJob=batch.historyId||'';for(const change of batch.changes)selected.delete(change.oldId);entries=batch.entries;selected=new Set(entries.filter(e=>selected.has(e.id)).map(e=>e.id));error=batch.error||'';}
 }catch(e){error=(e as Error).message;}
 finally{busy=false;progressTotal=0;plan=[];failed=!!error;message=error?`${successes}개 변경 확인. ${error}`:`${successes}개 이름을 변경했어요${demo?' (샘플)':''}.`;render();}
}
async function applyCopy(){
 const pending=[...plan];busy=true;message='';recentJob='';copiedNames=[];progressDone=0;progressTotal=pending.length;render();
 try{
  const result=demo?{completed:pending.length,folder:'랜덤 뽑기 01 (샘플)',error:'',entries:undefined}:await Native.copyBatch({items:pending,folderToken});
  if(result.entries)entries=result.entries;
  copiedNames=pending.slice(0,result.completed).map(item=>item.name);copiedFolder=result.folder;
  failed=!!result.error;message=[result.folder?result.folder+'에 '+result.completed+'개 복사했어요.':'',result.error].filter(Boolean).join(' ');
 }catch(e){failed=true;message=(e as Error).message;}
 finally{busy=false;progressTotal=0;plan=[];render();}
}
async function openHistory(id?:string, status = ''){
 try{
  jobs=native?(await Native.listHistory()).jobs:demoJobs;
  if(id){ const job=jobs.find(item=>item.id===id);if(job){openUndo(job);return;} }
  const list=document.getElementById('job-list')!;
  const feedback=document.getElementById('history-status')!;
  feedback.hidden=!status;feedback.textContent=status;
  list.innerHTML=jobs.map((job,index)=>'<button class="history-row" data-job="'+index+'"><b>'+esc(job.folder)+'</b><span>'+new Date(job.date).toLocaleString('ko-KR')+' · '+job.items.length+'개 남음'+(job.uncertain?' · 확인 필요':'')+'</span></button>').join('')||'<p>기록된 이름 변경이 없어요.</p>';
  list.querySelectorAll<HTMLButtonElement>('[data-job]').forEach(button=>button.onclick=()=>{
   (document.getElementById('history-dialog') as HTMLDialogElement).close();openUndo(jobs[Number(button.dataset.job)]);
  });
  const deleteAll=document.getElementById('delete-all-history') as HTMLButtonElement;
  deleteAll.hidden=!jobs.length;
  deleteAll.onclick=()=>confirmHistoryDelete();
  modal('history-dialog');
 }catch(e){showError(e);}
}
function openUndo(job:Job){
 const details=document.getElementById('undo-details')!;
 details.innerHTML='<p>'+esc(job.folder)+' · '+job.items.length+'개</p>'+(job.uncertain?'<p>중단된 작업에 확인이 필요한 항목이 있어요. 확인된 변경만 복원합니다.</p>':'')
  +'<div class="plan-list">'+job.items.slice(0,60).map(item=>'<div class="plan-row"><span>'+esc(item.name)+'</span> → <b>'+esc(item.oldName)+'</b></div>').join('')+'</div>'
   +(job.items.length>60?'<p>외 '+(job.items.length-60)+'개</p>':'')+'<p>원래 이름이 이미 있거나 파일이 달라진 항목은 건너뜁니다.</p>';
 const button=document.getElementById('confirm-undo') as HTMLButtonElement;
 button.disabled=!job.items.length;button.onclick=()=>void undo(job);
 (document.getElementById('delete-one-history') as HTMLButtonElement).onclick=()=>confirmHistoryDelete(job);
 modal('undo-dialog');
}
function confirmHistoryDelete(job?:Job){
 const dialog=document.getElementById('delete-history-dialog') as HTMLDialogElement;
 document.getElementById('delete-history-title')!.textContent=job?`${job.folder} 기록을 삭제할까요?`:'전체 작업 기록을 삭제할까요?';
 (document.getElementById('cancel-history-delete') as HTMLButtonElement).onclick=()=>dialog.close();
 (document.getElementById('confirm-history-delete') as HTMLButtonElement).onclick=()=>void deleteHistory(job);
 dialog.showModal();
}
async function deleteHistory(job?:Job){
 if(busy)return;
 busy=true;render();
 let status:string;
 try {
  let deleted:number, failures=0, cleanupPending=false;
  if(native){
   const result=await Native.deleteHistory(job?{id:job.id}:{all:true});
   deleted=result.deleted;failures=result.failed;cleanupPending=result.cleanupPending;
  } else {
   const before=demoJobs.length;
   demoJobs=job?demoJobs.filter(item=>item.id!==job.id):[];
   deleted=before-demoJobs.length;
  }
  if ((!job || recentJob===job.id) && (deleted>0 || !failures)) recentJob='';
  status=deleted ? `작업 기록 ${deleted}건을 삭제했어요.` : '삭제된 기록이 없어요.';
  if(failures)status+=` ${failures}건을 삭제하지 못했어요.`;
  if(cleanupPending)status+=' 남은 기록 파일은 다음에 작업 기록을 열 때 정리해요.';
 } catch(e){status=(e as Error).message || '작업 기록을 삭제할 수 없어요.';}
 finally{busy=false;render();}
 await openHistory(undefined,status);
}
async function undo(job:Job){
 if(busy)return;
 busy=true;message='';recentJob='';copiedNames=[];render();
 try{
  let restored=0,skipped=0,error='';
  if(native){const result=await Native.undoBatch({id:job.id});restored=result.restored;skipped=result.skipped;error=result.error||'';if(result.entries){entries=result.entries;selected=new Set(entries.filter(e=>selected.has(e.id)).map(e=>e.id));}}
  else{
   const sampleJob=demoJobs.find(item=>item.id===job.id)!;
   const remaining=sampleJob.changes.filter(item=>{
    const entry=entries.find(e=>e.id===item.id&&e.name===item.name);
    if(!entry||entries.some(e=>e.name.toLowerCase()===item.oldName.toLowerCase())){skipped++;return true;}
    entry.name=item.oldName;restored++;return false;
   });
   sampleJob.changes=remaining;sampleJob.items=remaining;
  }
  failed=skipped>0||!!error;message=restored+'개 복원 · '+skipped+'개 건너뜀'+(error?' · '+error:'');
 }catch(e){failed=true;message=(e as Error).message;}
 finally{busy=false;render();}
}
if(native)void Native.addListener('renameProgress',progress=>{
 progressDone=progress.completed;
 const label=document.getElementById('progress-text');if(label)label.textContent=`${progress.completed} / ${progress.total}개 ${mode==='copy'?'복사':'변경'}`;
 const bar=document.getElementById('progress-bar') as HTMLProgressElement|null;if(bar)bar.value=progress.completed;
}).catch(()=>{});
render();
