import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const browser=await chromium.launch({...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {}),headless:true});
try {
 const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5173');
 await page.getByRole('button',{name:'샘플로 체험하기'}).click();
 await page.screenshot({path:'../numberly-preview.png',fullPage:true});
 await page.getByRole('button',{name:'4개 랜덤 이름 미리보기'}).click();
 await page.locator('#preview-dialog').waitFor({state:'visible'});
 assert.equal(await page.locator('.plan-row').count(),4);
 const generated=await page.locator('.plan-row b').allTextContents();
 for(const name of generated)assert.match(name,/^\d{6}(\.(jpg|png|pdf))?$/);
 await page.getByRole('button',{name:'샘플에 적용'}).click();
 await page.getByRole('status').waitFor();
 assert.match(await page.getByRole('status').innerText(),/4개 이름을 변경/);
 assert.equal(await page.locator('.file-row input:checked').count(),0);
 await page.getByRole('button',{name:'자릿수 늘리기'}).click();
 await page.reload();assert.equal(await page.locator('#digits').inputValue(),'7');
 await page.locator('#digits').evaluate(el=>el.value='10');await page.locator('#digits').dispatchEvent('change');
 await page.getByRole('button',{name:'샘플로 체험하기'}).click();
 await page.getByRole('button',{name:'4개 랜덤 이름 미리보기'}).click();
 for(const name of await page.locator('.plan-row b').allTextContents())assert.match(name,/^\d{10}(\.(jpg|png|pdf))?$/);
 await page.getByRole('button',{name:'닫기',exact:true}).first().click();
 await page.getByRole('button',{name:'사진',exact:true}).click();assert.equal(await page.locator('.file-row').count(),2);
 await page.getByRole('button',{name:'호환성 안내'}).click();await page.locator('#help-dialog').waitFor({state:'visible'});
 await page.locator('#help-close').click();
 for(const width of [320,390,768]) {
  await page.setViewportSize({width,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),`${width}px overflow`);
 }
 assert.deepEqual(errors,[]);console.log('UI verified: preview/apply, selection, 10 digits, persistence, filters, help, 320/390/768px, no runtime errors.');
} finally {await browser.close();}

