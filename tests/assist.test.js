import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {compile} from '../lab/publish.js';
import {startMill} from '../mill/server.js';
import {launch} from '../lab/journey.js';
import {renderTile} from '../mill/pattern.js';
import {suspectRegions} from '../workbench/tools/histogram.js';

let directory,service,browser;

before(async()=>{
  directory=await mkdtemp(path.join(os.tmpdir(),'loom-assist-'));
  await compile(path.join(directory,'modular'));
  service=await startMill(path.join(directory,'modular'));
  browser=await launch();
});

after(async()=>{
  await browser.close();
  await service.close();
  await rm(directory,{recursive:true,force:true});
});

const workerPath=()=>'/'+service.manifest.worker;
const analysisPath=()=>'/'+service.manifest.features.analysis;
const workerRequests=()=>service.requests.filter(row=>row.path===workerPath()).length;
const analysisRequests=()=>service.requests.filter(row=>row.path===analysisPath()).length;

async function studioPage() {
  const page=await browser.newPage({viewport:{width:820,height:920}});
  page.setDefaultTimeout(15000);
  await page.goto(service.url);
  await page.waitForFunction(()=>document.body.dataset.ready==='true');
  return page;
}

function canvasPixel(page,x,y,selector='#swatch') {
  return page.locator(selector).evaluate((canvas,[px,py])=>
    [...canvas.getContext('2d').getImageData(px,py,1,1).data],[x,y]);
}

async function cursor(page) {
  const value=await page.locator('#swatch').getAttribute('data-cursor');
  return value.split(',').map(Number);
}

async function moveCursor(page,tx,ty) {
  let [x,y]=await cursor(page);
  while (x!==tx||y!==ty) {
    if (x!==tx) {
      const d=tx-x;
      if (Math.abs(d)>=8) await page.keyboard.press(d>0?'ArrowRight':'ArrowLeft');
      else {
        await page.keyboard.down('Shift');
        await page.keyboard.press(d>0?'ArrowRight':'ArrowLeft');
        await page.keyboard.up('Shift');
      }
      x+=Math.sign(d)*(Math.abs(d)>=8?8:1);
    } else {
      const d=ty-y;
      if (Math.abs(d)>=8) await page.keyboard.press(d>0?'ArrowDown':'ArrowUp');
      else {
        await page.keyboard.down('Shift');
        await page.keyboard.press(d>0?'ArrowDown':'ArrowUp');
        await page.keyboard.up('Shift');
      }
      y+=Math.sign(d)*(Math.abs(d)>=8?8:1);
    }
  }
  assert.deepEqual(await cursor(page),[tx,ty]);
}

function contrastLut(pixels) {
  const mean=pixels.reduce((sum,value)=>sum+value,0)/pixels.length;
  const lut=new Uint8ClampedArray(256);
  for (let value=0;value<256;value++) lut[value]=128+(value-mean)*4;
  return lut;
}

test('keyboard assist on flawed tile: hints, positioning, confirmed marks only, teacher checks original',async()=>{
  const page=await studioPage();
  const tile=service.roll.tiles[1];
  const witness=tile.witnesses[0];
  const raw=renderTile(service.roll,tile.id);
  const regions=suspectRegions(raw,tile.width,tile.height,45);
  assert.ok(regions.length>0);
  // 手动模式启动后不提前执行辅助分析
  assert.equal(workerRequests(),0);
  assert.equal(analysisRequests(),0);
  await page.locator('#tiles [data-tile="swatch-02"]').click();
  await page.waitForFunction(()=>document.querySelector('#swatch').dataset.tile==='swatch-02'&&
    document.querySelector('#swatch').dataset.ready==='true');
  assert.equal(workerRequests(),0);
  // 画布可聚焦，聚焦后走完整键盘路径
  await page.locator('#swatch').focus();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'swatch');
  // 真实键盘开启辅助模式
  await page.keyboard.press('a');
  await page.waitForFunction(()=>document.querySelector('#swatch').dataset.hints!==undefined);
  assert.equal(await page.locator('#swatch').getAttribute('data-hints'),String(regions.length));
  assert.equal(await page.locator('#assist').getAttribute('aria-pressed'),'true');
  assert.equal(workerRequests(),1);
  assert.equal(analysisRequests(),1);
  // 高对比渲染：画布像素等于拉伸后的灰阶而非原图
  const lut=contrastLut(raw);
  const changed=raw.findIndex((value,index)=>lut[value]!==value&&Math.floor(index/tile.width)<60);
  const cx=changed%tile.width;
  const cy=Math.floor(changed/tile.width);
  assert.deepEqual((await canvasPixel(page,cx,cy)).slice(0,3),[lut[raw[changed]],lut[raw[changed]],lut[raw[changed]]]);
  // 提示画在原始像素坐标上，浏览器缩放后仍指向同一纹理位置
  const hintPixel=await canvasPixel(page,regions[0].x,regions[0].y);
  assert.deepEqual(hintPixel,[0,184,212,255]);
  await page.evaluate(()=>{document.body.style.zoom='1.6';});
  assert.deepEqual(await canvasPixel(page,regions[0].x,regions[0].y),hintPixel);
  await page.evaluate(()=>{document.body.style.zoom='1';});
  // N 键定位到疑似区域，方向键粗调、Shift 微调
  await page.keyboard.press('n');
  assert.deepEqual(await cursor(page),[regions[0].x,regions[0].y]);
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await cursor(page),[regions[0].x+8,regions[0].y]);
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.up('Shift');
  assert.deepEqual(await cursor(page),[regions[0].x+7,regions[0].y]);
  // 移动到缺陷真实位置并确认标记
  await moveCursor(page,witness.x,witness.y);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#mark-count').getAttribute('data-amount'),'1');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#mark-count').getAttribute('data-amount'),'1');
  await page.keyboard.press('Backspace');
  assert.equal(await page.locator('#mark-count').getAttribute('data-amount'),'0');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#mark-count').getAttribute('data-amount'),'1');
  // 随时回到原图：像素与提示都恢复
  await page.keyboard.press('a');
  await page.waitForFunction(()=>document.querySelector('#swatch').dataset.assist==='off');
  assert.equal(await page.locator('#swatch').getAttribute('data-hints'),null);
  assert.deepEqual((await canvasPixel(page,cx,cy)).slice(0,3),[raw[changed],raw[changed],raw[changed]]);
  // 再次开启不重复请求 Worker
  await page.keyboard.press('a');
  await page.waitForFunction(()=>document.querySelector('#swatch').dataset.hints!==undefined);
  assert.equal(workerRequests(),1);
  // Ctrl+Enter 提交，只保存学员确认的标记
  await page.keyboard.down('Control');
  await page.keyboard.press('Enter');
  await page.keyboard.up('Control');
  await page.waitForFunction(()=>Boolean(document.querySelector('#status').dataset.receipt));
  const id=await page.locator('#status').getAttribute('data-receipt');
  const record=service.records.get(id);
  assert.deepEqual(record.marks,[{tile:tile.id,kind:witness.kind,x:witness.x,y:witness.y}]);
  assert.equal(record.accuracy.matched,1);
  // 教师在原图上核对同一原始坐标
  const teacher=await browser.newPage();
  teacher.setDefaultTimeout(15000);
  await teacher.goto(service.url+'/review');
  await teacher.waitForFunction(()=>document.body.dataset.ready==='true');
  await teacher.locator('#review-open').click();
  await teacher.locator('[data-review]').click();
  await teacher.waitForFunction(rid=>document.querySelector('#review-detail')?.dataset.record===rid,id);
  const preview=teacher.locator('[data-preview="swatch-02"]');
  assert.match(await preview.textContent(),new RegExp(witness.x+','+witness.y));
  await preview.click();
  await teacher.waitForFunction(()=>document.querySelector('#review-canvas')?.dataset.tile==='swatch-02');
  const seen=await canvasPixel(teacher,cx,cy,'#review-canvas');
  assert.deepEqual(seen.slice(0,3),[raw[changed],raw[changed],raw[changed]]);
  await teacher.locator('#teacher-note').fill('原图核对一致');
  await teacher.locator('#decision-accepted').click();
  await teacher.locator('#review-list [data-state="accepted"]').waitFor();
  assert.equal(service.records.get(id).state,'accepted');
  await teacher.close();
  await page.close();
});

test('clean tile shows no suspect regions and hints never leak across tiles',async()=>{
  const page=await studioPage();
  const flawed=service.roll.tiles[1];
  const clean=service.roll.tiles[0];
  assert.notEqual(flawed.width,clean.width);
  const flawedRegions=suspectRegions(renderTile(service.roll,flawed.id),flawed.width,flawed.height,45);
  assert.equal(suspectRegions(renderTile(service.roll,clean.id),clean.width,clean.height,45).length,0);
  // 在有缺陷图块上开启辅助
  await page.locator('#tiles [data-tile="swatch-02"]').click();
  await page.waitForFunction(()=>document.querySelector('#swatch').dataset.tile==='swatch-02'&&
    document.querySelector('#swatch').dataset.ready==='true');
  await page.locator('#swatch').focus();
  await page.keyboard.press('a');
  await page.waitForFunction(()=>document.querySelector('#swatch').dataset.hints!==undefined);
  assert.equal(await page.locator('#swatch').getAttribute('data-hints'),String(flawedRegions.length));
  const spot=await canvasPixel(page,flawedRegions[0].x,flawedRegions[0].y);
  assert.deepEqual(spot,[0,184,212,255]);
  // 切到不同尺寸的干净图块：上一块提示不得混入，按当前块重算
  await page.locator('#tiles [data-tile="swatch-01"]').click();
  await page.waitForFunction(()=>document.querySelector('#swatch').dataset.tile==='swatch-01'&&
    document.querySelector('#swatch').dataset.ready==='true');
  await page.waitForFunction(()=>document.querySelector('#swatch').dataset.hints==='0');
  assert.equal(await page.locator('#assist').getAttribute('aria-pressed'),'true');
  assert.match(await page.locator('#status').textContent(),/未发现疑似区域/);
  const stale=await canvasPixel(page,flawedRegions[0].x,flawedRegions[0].y);
  assert.notDeepEqual(stale,[0,184,212,255]);
  // 没有疑似区域时键盘路径照常可用
  await page.locator('#swatch').focus();
  await page.keyboard.press('n');
  assert.match(await page.locator('#status').textContent(),/没有可定位/);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#mark-count').getAttribute('data-amount'),'1');
  assert.deepEqual(await cursor(page),[Math.floor(clean.width/2),Math.floor(clean.height/2)]);
  await page.keyboard.press('Backspace');
  assert.equal(await page.locator('#mark-count').getAttribute('data-amount'),'0');
  await page.keyboard.press('a');
  await page.waitForFunction(()=>document.querySelector('#swatch').dataset.assist==='off');
  await page.close();
});

test('worker failure keeps contrast and the full keyboard path available',async()=>{
  const context=await browser.newContext({viewport:{width:820,height:920}});
  await context.route('**/analyzer-worker.*.js',route=>route.abort());
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(service.url);
  await page.waitForFunction(()=>document.body.dataset.ready==='true');
  const tile=service.roll.tiles[0];
  const raw=renderTile(service.roll,tile.id);
  const before=workerRequests();
  await page.keyboard.press('a');
  await page.waitForFunction(()=>document.querySelector('#swatch').dataset.hints==='error');
  assert.match(await page.locator('#status').textContent(),/可继续手动判读/);
  assert.equal(workerRequests(),before);
  // 高对比不依赖 Worker，仍然生效
  const lut=contrastLut(raw);
  const changed=raw.findIndex(value=>lut[value]!==value);
  const px=await canvasPixel(page,changed%tile.width,Math.floor(changed/tile.width));
  assert.equal(px[0],lut[raw[changed]]);
  // 键盘定位、标记、撤销、提交全部可用
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const [kx,ky]=await cursor(page);
  assert.deepEqual([kx,ky],[Math.floor(tile.width/2),Math.floor(tile.height/2)+16]);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#mark-count').getAttribute('data-amount'),'1');
  await page.keyboard.press('Backspace');
  assert.equal(await page.locator('#mark-count').getAttribute('data-amount'),'0');
  await page.keyboard.press('Enter');
  await page.keyboard.down('Control');
  await page.keyboard.press('Enter');
  await page.keyboard.up('Control');
  await page.waitForFunction(()=>Boolean(document.querySelector('#status').dataset.receipt));
  const id=await page.locator('#status').getAttribute('data-receipt');
  assert.deepEqual(service.records.get(id).marks,[{tile:tile.id,kind:'break',x:kx,y:ky}]);
  await context.close();
});
