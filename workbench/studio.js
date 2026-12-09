import {element,control,optionList,api,post,position,tileBytes,paint} from './view.js';

const root = document.querySelector('main');
const output = document.querySelector('#status');
const state = {roll:null,current:null,pixels:null,marks:[],selection:0,analysis:0,submission:null,
  assist:false,hints:null,hintIndex:-1,cursor:null,assistRun:0};
const ASSIST_THRESHOLD = 45;
const canvas = element('canvas','',{id:'swatch','aria-label':'练习布面',tabindex:0,'aria-describedby':'keys-help'});
const tiles = element('nav','',{id:'tiles','aria-label':'练习图块'});
const classify = optionList('classify',[['break','断纱'],['stain','污点'],['knot','结节']]);
const controls = element('section','',{class:'controls'});
const assist = control('辅助判读','assist');
assist.setAttribute('aria-pressed','false');
assist.dataset.state = 'off';
assist.disabled = true;
const analysis = control('亮度分析','analysis-open');
const remove = control('撤销最后标记','undo');
const submit = control('提交复核','submit');
const review = control('教师复核','review-open');
const feedback = element('section','',{id:'workspace-tools'});
const student = element('input','',{id:'student',value:'student-demo',maxlength:60,'aria-label':'学生编号'});
const summary = element('output','标记 0 处',{id:'mark-count'});
const picture = element('section','',{class:'picture'});
const keys = element('p','键盘：A 辅助判读 · 方向键移动（Shift 微调）· N 下一疑似区 · Enter 标记 · Backspace 撤销 · Ctrl+Enter 提交',
  {id:'keys-help',class:'keys'});
picture.append(canvas,keys);
controls.append(classify,assist,analysis,remove,student,submit,summary);
if (document.body.dataset.station === 'review') controls.append(review);
root.append(tiles,controls,picture,feedback);

function redraw() {
  if (state.current && state.pixels) {
    paint(canvas,state.current,state.pixels,state.marks.filter(mark => mark.tile === state.current.id),{
      enhance:state.assist,
      hints:state.assist ? state.hints : null,
      cursor:state.cursor,
    });
    if (state.cursor) canvas.dataset.cursor = state.cursor.x + ',' + state.cursor.y;
    else delete canvas.dataset.cursor;
  }
  summary.textContent = '标记 ' + state.marks.length + ' 处';
  summary.dataset.amount = state.marks.length;
  remove.disabled = !state.marks.length || Boolean(state.submission?.sending);
  submit.disabled = Boolean(state.submission?.sending);
}

async function runHints() {
  const run = ++state.assistRun;
  delete canvas.dataset.hints;
  output.textContent = '正在分析亮度线索';
  performance.mark('assist-begin');
  try {
    const tool = await import('./tools/analysis.js');
    const regions = await tool.measureRegions(document.body.dataset.worker,state.current,state.pixels,ASSIST_THRESHOLD);
    if (run !== state.assistRun) return;
    state.hints = regions;
    state.hintIndex = -1;
    canvas.dataset.hints = String(regions.length);
    output.textContent = regions.length
      ? '辅助判读标出 ' + regions.length + ' 处疑似区域，按 N 逐个定位，核对后自行确认类别与位置'
      : '辅助判读未发现疑似区域，请继续手动判读';
    performance.mark('assist-ready');
  } catch (error) {
    if (run !== state.assistRun) return;
    state.hints = [];
    canvas.dataset.hints = 'error';
    output.textContent = '辅助分析不可用：' + error.message + '，可继续手动判读';
  }
  redraw();
}

function setAssist(on) {
  if (on === state.assist || !state.pixels) return;
  state.assist = on;
  assist.setAttribute('aria-pressed',String(on));
  assist.dataset.state = on ? 'on' : 'off';
  canvas.dataset.assist = on ? 'on' : 'off';
  state.hints = null;
  state.hintIndex = -1;
  ++state.assistRun;
  if (on) {
    redraw();
    delete canvas.dataset.hints;
    void runHints();
  } else {
    delete canvas.dataset.hints;
    output.textContent = '已回到原图';
    redraw();
  }
}

async function selectTile(tile) {
  const selected = ++state.selection;
  ++state.analysis;
  ++state.assistRun;
  state.current = tile;
  state.pixels = null;
  state.hints = null;
  state.hintIndex = -1;
  state.cursor = null;
  canvas.dataset.ready = 'false';
  delete canvas.dataset.hints;
  delete canvas.dataset.cursor;
  feedback.replaceChildren();
  analysis.disabled = true;
  assist.disabled = true;
  for (const button of tiles.querySelectorAll('button')) {
    button.setAttribute('aria-pressed',String(button.dataset.tile === tile.id));
  }
  output.textContent = '正在载入 ' + tile.id;
  performance.mark('tile-begin');
  try {
    const pixels = await tileBytes(state.roll.id,tile);
    if (selected !== state.selection) return;
    state.pixels = pixels;
    redraw();
    canvas.dataset.ready = 'true';
    canvas.dataset.tile = tile.id;
    analysis.disabled = false;
    assist.disabled = false;
    output.textContent = '图块 ' + tile.id + ' 可标注';
    performance.mark('tile-end');
    if (state.assist) void runHints();
  } catch (error) {
    if (selected !== state.selection) return;
    canvas.dataset.ready = 'error';
    output.textContent = error.message;
  }
}

function addMark(x,y) {
  if (state.marks.length >= 120) {
    output.textContent = '每份练习最多 120 个标记';
    return;
  }
  const mark = {tile:state.current.id,kind:classify.value,x,y};
  if (!state.marks.some(item => item.tile === mark.tile && item.x === mark.x &&
      item.y === mark.y && item.kind === mark.kind)) {
    state.marks.push(mark);
    state.submission = null;
    redraw();
  }
}

function undoMark() {
  if (state.submission?.sending || !state.marks.length) return;
  state.marks.pop();
  state.submission = null;
  redraw();
}

function ensureCursor() {
  if (!state.cursor) {
    state.cursor = {x:Math.floor(state.current.width / 2),y:Math.floor(state.current.height / 2)};
  }
}

canvas.addEventListener('click',event => {
  if (!state.pixels || state.submission?.sending) return;
  const point = position(canvas,event.clientX,event.clientY);
  addMark(point.x,point.y);
});

remove.addEventListener('click',undoMark);

assist.addEventListener('click',() => setAssist(!state.assist));

document.addEventListener('keydown',event => {
  const tag = event.target?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (tag === 'BUTTON' && (event.key === 'Enter' || event.key === ' ')) return;
  if (!state.pixels || state.submission?.sending) return;
  const step = event.shiftKey ? 1 : 8;
  if (event.key === 'a' || event.key === 'A') {
    event.preventDefault();
    setAssist(!state.assist);
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' ||
      event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();
    ensureCursor();
    if (event.key === 'ArrowLeft') state.cursor.x = Math.max(0,state.cursor.x - step);
    if (event.key === 'ArrowRight') state.cursor.x = Math.min(state.current.width - 1,state.cursor.x + step);
    if (event.key === 'ArrowUp') state.cursor.y = Math.max(0,state.cursor.y - step);
    if (event.key === 'ArrowDown') state.cursor.y = Math.min(state.current.height - 1,state.cursor.y + step);
    redraw();
  } else if (event.key === 'n' || event.key === 'N') {
    event.preventDefault();
    if (state.assist && state.hints && state.hints.length) {
      state.hintIndex = (state.hintIndex + 1) % state.hints.length;
      const hint = state.hints[state.hintIndex];
      state.cursor = {x:hint.x,y:hint.y};
      output.textContent = '疑似区域 ' + (state.hintIndex + 1) + '/' + state.hints.length +
        ' 位于 ' + hint.x + ',' + hint.y + '，请核对纹理后确认';
      redraw();
    } else {
      output.textContent = '当前没有可定位的疑似区域';
    }
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) void doSubmit();
    else {
      ensureCursor();
      addMark(state.cursor.x,state.cursor.y);
    }
  } else if (event.key === 'Backspace' || event.key === 'Delete') {
    event.preventDefault();
    undoMark();
  }
});

analysis.addEventListener('click',async () => {
  if (!state.pixels) return;
  const count = ++state.analysis;
  performance.mark('analysis-begin');
  try {
    const tool = await import('./tools/analysis.js');
    if (count !== state.analysis) return;
    tool.mountAnalysis(feedback,document.body.dataset.worker,state.current,state.pixels);
  } catch (error) {
    if (count === state.analysis) output.textContent = error.message;
  }
});

review.addEventListener('click',async () => {
  const count = ++state.analysis;
  performance.mark('review-begin');
  try {
    const tool = await import('./tools/reviewer.js');
    if (count !== state.analysis) return;
    tool.mountReview(feedback,state.roll);
  } catch (error) {
    if (count === state.analysis) output.textContent = error.message;
  }
});

student.addEventListener('change',() => {
  if (!state.submission?.sending) state.submission = null;
});

async function doSubmit() {
  if (!state.roll || state.submission?.sending) return;
  if (!state.submission) {
    state.submission = {request:crypto.randomUUID(),student:student.value,roll:state.roll.id,marks:[...state.marks]};
  }
  const current = state.submission;
  current.sending = true;
  student.disabled = true;
  redraw();
  delete output.dataset.receipt;
  performance.mark('submit-begin');
  try {
    const receipt = await post('/api/submissions',{
      request:current.request,student:current.student,roll:current.roll,marks:current.marks,
    });
    output.dataset.receipt = receipt.id;
    output.textContent = '已提交 ' + receipt.marked + ' 个标记';
    performance.mark('submit-end');
  } catch (error) {
    output.textContent = error.message;
  } finally {
    current.sending = false;
    student.disabled = false;
    redraw();
  }
}

submit.addEventListener('click',() => {
  void doSubmit();
});

async function boot() {
  try {
    state.roll = await api('/api/roll');
    document.querySelector('#roll-title').textContent = state.roll.title;
    for (const tile of state.roll.tiles) {
      const choice = control(tile.id);
      choice.dataset.tile = tile.id;
      choice.addEventListener('click',() => selectTile(tile));
      tiles.append(choice);
    }
    redraw();
    await selectTile(state.roll.tiles[0]);
    if (canvas.dataset.ready !== 'true') throw new Error('首张图块无法显示');
    document.body.dataset.ready = 'true';
    performance.mark('studio-ready');
  } catch (error) {
    output.textContent = error.message;
    document.body.dataset.ready = 'error';
  }
}
void boot();
