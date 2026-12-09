function checkInput(pixels,width,height,threshold) {
  if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1 ||
      pixels.length !== width * height || !Number.isInteger(threshold) || threshold < 1 || threshold > 110) {
    throw new Error('无法分析图块或阈值无效');
  }
}

export function analyzePixels(pixels,width,height,threshold) {
  checkInput(pixels,width,height,threshold);
  const histogram = Array(16).fill(0);
  let sum = 0;
  for (const pixel of pixels) {
    histogram[pixel >> 4]++;
    sum += pixel;
  }
  const mean = sum / pixels.length;
  const rows = [];
  let flagged = 0;
  const stride = Math.max(8,Math.floor(height / 12));
  for (let start = 0; start < height; start += stride) {
    const end = Math.min(height,start + stride);
    let difference = 0;
    let extreme = 0;
    for (let y = start; y < end; y++) {
      for (let x = 0; x < width; x++) {
        const delta = Math.abs(pixels[y * width + x] - mean);
        difference += delta;
        if (delta >= threshold) extreme++;
      }
    }
    flagged += extreme;
    rows.push({
      start,end,extreme,
      averageDelta:Math.round(difference / ((end - start) * width) * 100) / 100,
    });
  }
  return {histogram,mean:Math.round(mean * 100) / 100,flagged,rows};
}

// 把亮度异常像素按 8px 网格聚类为疑似区域，仅作教学线索，坐标为原始像素。
export function suspectRegions(pixels,width,height,threshold,limit=48) {
  checkInput(pixels,width,height,threshold);
  let sum = 0;
  for (const pixel of pixels) sum += pixel;
  const mean = sum / pixels.length;
  const cols = Math.ceil(width / 8);
  const rows = Math.ceil(height / 8);
  const count = new Int32Array(cols * rows);
  const sumX = new Float64Array(cols * rows);
  const sumY = new Float64Array(cols * rows);
  for (let y = 0; y < height; y++) {
    const line = y * width;
    const band = (y >> 3) * cols;
    for (let x = 0; x < width; x++) {
      if (Math.abs(pixels[line + x] - mean) >= threshold) {
        const at = band + (x >> 3);
        count[at]++;
        sumX[at] += x;
        sumY[at] += y;
      }
    }
  }
  const seen = new Uint8Array(cols * rows);
  const stack = [];
  const regions = [];
  for (let seed = 0; seed < count.length; seed++) {
    if (!count[seed] || seen[seed]) continue;
    let total = 0,centreX = 0,centreY = 0;
    let minX = cols,maxX = 0,minY = rows,maxY = 0;
    seen[seed] = 1;
    stack.push(seed);
    while (stack.length) {
      const at = stack.pop();
      const gx = at % cols;
      const gy = Math.floor(at / cols);
      total += count[at];
      centreX += sumX[at];
      centreY += sumY[at];
      if (gx < minX) minX = gx;
      if (gx > maxX) maxX = gx;
      if (gy < minY) minY = gy;
      if (gy > maxY) maxY = gy;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = gx + dx;
          const ny = gy + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const next = ny * cols + nx;
          if (count[next] && !seen[next]) {
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
    }
    regions.push({
      x:Math.round(centreX / total),
      y:Math.round(centreY / total),
      radius:Math.max(6,Math.ceil(Math.max(maxX - minX + 1,maxY - minY + 1) * 4)),
      count:total,
    });
  }
  regions.sort((a,b) => b.count - a.count);
  const top = regions.slice(0,limit);
  top.sort((a,b) => a.y - b.y || a.x - b.x);
  return top;
}
