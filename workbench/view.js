export function element(tag,text='',attrs={}) {
  const node = document.createElement(tag);
  node.textContent = text;
  for (const [name,value] of Object.entries(attrs)) {
    if (value !== undefined) node.setAttribute(name,String(value));
  }
  return node;
}

export function control(text,id) {
  return element('button',text,{type:'button',id});
}

export function optionList(id,options) {
  const select = element('select','',{id});
  for (const [value,name] of options) {
    select.append(element('option',name,{value}));
  }
  return select;
}

export async function api(path,options={}) {
  const response = await fetch(path,options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? '服务暂不可用');
  return body;
}

export function post(path,value) {
  return api(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});
}

export function paint(canvas,shape,pixels,marks=[],view={}) {
  if (pixels.length !== shape.width * shape.height) throw new Error('图块不完整');
  canvas.width = shape.width;
  canvas.height = shape.height;
  const context = canvas.getContext('2d');
  const frame = context.createImageData(shape.width,shape.height);
  if (view.enhance) {
    let sum = 0;
    for (const pixel of pixels) sum += pixel;
    const mean = sum / pixels.length;
    const lut = new Uint8ClampedArray(256);
    for (let value = 0; value < 256; value++) lut[value] = 128 + (value - mean) * 4;
    for (let i = 0; i < pixels.length; i++) {
      const offset = i * 4;
      const level = lut[pixels[i]];
      frame.data[offset] = level;
      frame.data[offset + 1] = level;
      frame.data[offset + 2] = level;
      frame.data[offset + 3] = 255;
    }
  } else {
    for (let i = 0; i < pixels.length; i++) {
      const offset = i * 4;
      frame.data[offset] = pixels[i];
      frame.data[offset + 1] = pixels[i];
      frame.data[offset + 2] = pixels[i];
      frame.data[offset + 3] = 255;
    }
  }
  context.putImageData(frame,0,0);
  if (view.hints) {
    context.save();
    context.lineWidth = 2;
    context.strokeStyle = '#00b8d4';
    context.setLineDash([6,4]);
    for (const hint of view.hints) {
      context.beginPath();
      context.arc(hint.x,hint.y,hint.radius + 4,0,2 * Math.PI);
      context.stroke();
      context.beginPath();
      context.moveTo(hint.x - 3,hint.y);
      context.lineTo(hint.x + 3,hint.y);
      context.moveTo(hint.x,hint.y - 3);
      context.lineTo(hint.x,hint.y + 3);
      context.stroke();
    }
    context.restore();
  }
  context.lineWidth = 2;
  context.strokeStyle = '#ffce42';
  for (const mark of marks) {
    context.beginPath();
    context.arc(mark.x,mark.y,12,0,2 * Math.PI);
    context.stroke();
  }
  if (view.cursor) {
    context.save();
    context.lineWidth = 1;
    context.strokeStyle = '#d0006f';
    context.beginPath();
    context.moveTo(view.cursor.x + 0.5,0);
    context.lineTo(view.cursor.x + 0.5,shape.height);
    context.moveTo(0,view.cursor.y + 0.5);
    context.lineTo(shape.width,view.cursor.y + 0.5);
    context.stroke();
    context.beginPath();
    context.arc(view.cursor.x,view.cursor.y,5,0,2 * Math.PI);
    context.stroke();
    context.restore();
  }
}

export async function tileBytes(roll,shape) {
  const response = await fetch('/tiles/' + encodeURIComponent(roll) + '/' + encodeURIComponent(shape.id));
  if (!response.ok) throw new Error('无法读取图块');
  const pixels = new Uint8Array(await response.arrayBuffer());
  if (pixels.length !== shape.width * shape.height) throw new Error('图块尺寸不一致');
  return pixels;
}

export function position(canvas,clientX,clientY) {
  const box = canvas.getBoundingClientRect();
  const x = Math.floor((clientX - box.left) / box.width * canvas.width);
  const y = Math.floor((clientY - box.top) / box.height * canvas.height);
  return {
    x:Math.max(0,Math.min(canvas.width - 1,x)),
    y:Math.max(0,Math.min(canvas.height - 1,y)),
  };
}
