/**
 * KEY-787: finds the sheet of paper (or the cover of a book) in a photo, straightens it and cleans it. Plain code with no
 * model and no outside program, because the same `findPage` runs in the phone's page while the camera is open.
 *
 * Points are shares of the picture (0 to 1), in the order top left, top right, bottom right, bottom left.
 */
export type Quad = [number, number, number, number, number, number, number, number];
export const WHOLE: Quad = [0, 0, 1, 0, 1, 1, 0, 1];
/** The long edge `findPage` is given: enough for the outline, quick enough for a phone. */
export const FIND_EDGE = 256;

/**
 * The four corners, or null when no outline is clear enough. It must stay in one piece and call nothing outside itself:
 * its text is sent to the phone. `cut` is how many sides lie outside the photo: the sheet runs off it there.
 * `leaf`: a page of an open book. A strip of the facing page beside it is left out, up to its fold (KEY-864).
 */
export function findPage(data: Uint8ClampedArray | Uint8Array, w: number, h: number, leaf = false): { quad: number[]; sure: number; cut: number } | null {
  const n = w * h;
  // Light and two colour differences, softened, so that small print does not look like an edge.
  const planes = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    planes[0][i] = 0.3 * r + 0.59 * g + 0.11 * b;
    planes[1][i] = (r - g) * 0.8;
    planes[2][i] = ((r + g) / 2 - b) * 0.8;
  }
  const line = new Float32Array(Math.max(w, h));
  const soften = (plane: Float32Array, radius: number) => {
    for (let pass = 0; pass < 2; pass++) {
      const across = pass === 0, outer = across ? h : w, inner = across ? w : h, step = across ? 1 : w;
      for (let o = 0; o < outer; o++) {
        const start = across ? o * w : o;
        let sum = 0, count = 0;
        for (let i = 0; i < Math.min(radius, inner); i++) { sum += plane[start + i * step]; count++; }
        for (let i = 0; i < inner; i++) {
          if (i + radius < inner) { sum += plane[start + (i + radius) * step]; count++; }
          if (i - radius - 1 >= 0) { sum -= plane[start + (i - radius - 1) * step]; count--; }
          line[i] = sum / count;
        }
        for (let i = 0; i < inner; i++) plane[start + i * step] = line[i];
      }
    }
  };
  const gx = new Float32Array(n), gy = new Float32Array(n), size = new Float32Array(n);
  for (const plane of planes) {
    soften(plane, 1); soften(plane, 1);
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x, dx = plane[i + 2] - plane[i - 2], dy = plane[i + 2 * w] - plane[i - 2 * w], m = Math.sqrt(dx * dx + dy * dy);
      if (m > size[i]) { size[i] = m; gx[i] = dx; gy[i] = dy; }
    }
  }
  // What counts as strong here depends on the picture: a white sheet on a white table has only faint edges.
  const steps = new Uint32Array(256);
  for (let i = 0; i < n; i++) steps[Math.min(255, size[i] | 0)]++;
  let strong = 255, left = n * 0.12;
  while (strong > 0 && (left -= steps[strong]) > 0) strong--;
  strong = Math.max(7, Math.min(60, strong));
  // A faint edge that is long and straight counts as much as strong print.
  const enough = Math.min(strong, 18);

  // Lines: every edge point votes for the lines it can lie on.
  const turns = 180, reach = Math.ceil(Math.sqrt(w * w + h * h)), votes = new Float32Array(turns * (2 * reach + 1));
  const cos = new Float32Array(turns), sin = new Float32Array(turns);
  for (let t = 0; t < turns; t++) { cos[t] = Math.cos(t * Math.PI / turns); sin[t] = Math.sin(t * Math.PI / turns); }
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x, m = size[i];
    if (m < enough * 0.6) continue;
    const at = Math.round(Math.atan2(gy[i], gx[i]) * turns / Math.PI), weight = Math.min(m, enough * 1.5);
    for (let d = -3; d <= 3; d++) {
      const t = ((at + d) % turns + turns) % turns;
      votes[t * (2 * reach + 1) + Math.round(x * cos[t] + y * sin[t]) + reach] += weight;
    }
  }
  interface Line { t: number; c: number; s: number; rho: number; votes: number; edge?: boolean }
  const wide = 2 * reach + 1;
  const pick = (upright: boolean): Line[] => {
    const found: Line[] = [];
    const cells: number[] = [];
    let most = 0;
    for (let t = 0; t < turns; t++) {
      const across = t <= 38 || t >= turns - 38;
      const down = t >= 52 && t <= 128;
      if (upright ? !across : !down) continue;
      for (let r = 1; r < wide - 1; r++) {
        const v = votes[t * wide + r];
        if (v > most) most = v;
        if (v > enough * 12 && v >= votes[t * wide + r - 1] && v >= votes[t * wide + r + 1]) cells.push(t * wide + r);
      }
    }
    cells.sort((a, b) => votes[b] - votes[a]);
    for (const cell of cells) {
      if (found.length >= 14 || votes[cell] < most * 0.1) break;
      let t = Math.floor(cell / wide), rho = cell % wide - reach;
      if (upright && t > 90) { t -= turns; rho = -rho; }
      const angle = t * Math.PI / turns, c = Math.cos(angle), s = Math.sin(angle);
      // Where the line crosses the middle of the picture tells near copies of it apart.
      const place = upright ? (rho - s * h / 2) / c : (rho - c * w / 2) / s;
      if (found.some(other => Math.abs((upright ? (other.rho - other.s * h / 2) / other.c : (other.rho - other.c * w / 2) / other.s) - place) < (upright ? w : h) * 0.025 && Math.abs(other.t - t) < 7)) continue;
      found.push({ t, c, s, rho, votes: votes[cell] });
    }
    return found;
  };
  const uprights = pick(true), levels = pick(false);
  uprights.push({ t: 0, c: 1, s: 0, rho: 0, votes: 0, edge: true }, { t: 0, c: 1, s: 0, rho: w - 1, votes: 0, edge: true });
  levels.push({ t: 90, c: 0, s: 1, rho: 0, votes: 0, edge: true }, { t: 90, c: 0, s: 1, rho: h - 1, votes: 0, edge: true });
  const place = (line_: Line, upright: boolean) => upright ? (line_.rho - line_.s * h / 2) / line_.c : (line_.rho - line_.c * w / 2) / line_.s;
  const meet = (a: Line, b: Line) => { const d = a.c * b.s - a.s * b.c; return Math.abs(d) < 1e-4 ? null : [(a.rho * b.s - b.rho * a.s) / d, (a.c * b.rho - b.c * a.rho) / d]; };

  /** How much of a side is a real edge that always goes the same way, dark to light or light to dark. */
  const side = (x1: number, y1: number, x2: number, y2: number) => {
    const long = Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1)) || 1, nx = (y2 - y1) / long, ny = (x1 - x2) / long, samples = 32;
    let up = 0, down = 0, seen = 0, near = 0, far = 0;
    for (let k = 1; k < samples; k++) {
      const f = k / samples, x = x1 + (x2 - x1) * f, y = y1 + (y2 - y1) * f;
      let best = 0;
      for (let d = -2; d <= 2; d++) {
        const px = Math.round(x + nx * d), py = Math.round(y + ny * d);
        if (px < 2 || py < 2 || px >= w - 2 || py >= h - 2) continue;
        const i = py * w + px, along = gx[i] * nx + gy[i] * ny;
        if (Math.abs(along) > Math.abs(best)) best = along;
      }
      seen++;
      const part = (Math.min(1, Math.abs(best) / enough) + Math.min(1, Math.abs(best) / strong)) / 2;
      if (best > 0) up += part; else down += part;
      if (k <= 4) near += part / 4; else if (k >= samples - 4) far += part / 4;
    }
    // A line of print stops short of the corners; the edge of a sheet goes all the way.
    const ends = Math.min(near, far) < 0.35 ? 0.75 : 1;
    return { held: ends * (Math.max(up, down) - Math.min(up, down) * 0.5) / Math.max(1, seen), out: up > down, whole: Math.min(near, far) };
  };

  let best: { quad: number[]; sure: number; cut: number; score: number; lines: Line[] } | null = null;
  const margin = 0.03;
  for (let a = 0; a < uprights.length; a++) for (let b = 0; b < uprights.length; b++) {
    const l = uprights[a], r = uprights[b];
    if (place(r, true) - place(l, true) < w * 0.22) continue;
    for (let c = 0; c < levels.length; c++) for (let d = 0; d < levels.length; d++) {
      const t = levels[c], u = levels[d];
      if (place(u, false) - place(t, false) < h * 0.22) continue;
      const cut = (l.edge ? 1 : 0) + (r.edge ? 1 : 0) + (t.edge ? 1 : 0) + (u.edge ? 1 : 0);
      if (cut > 2) continue;
      const tl = meet(l, t), tr = meet(r, t), br = meet(r, u), bl = meet(l, u);
      if (!tl || !tr || !br || !bl) continue;
      const q = [tl[0], tl[1], tr[0], tr[1], br[0], br[1], bl[0], bl[1]];
      let fine = true, area = 0;
      for (let i = 0; i < 4 && fine; i++) {
        const x = q[i * 2], y = q[i * 2 + 1], nx = q[(i * 2 + 2) % 8], ny = q[(i * 2 + 3) % 8], px = q[(i * 2 + 6) % 8], py = q[(i * 2 + 7) % 8];
        if (x < -w * margin || y < -h * margin || x > w * (1 + margin) || y > h * (1 + margin)) fine = false;
        const ax = nx - x, ay = ny - y, bx = px - x, by = py - y, angle = Math.acos((ax * bx + ay * by) / (Math.sqrt((ax * ax + ay * ay) * (bx * bx + by * by)) || 1));
        if (!(angle > 1 && angle < 2.15)) fine = false;
        area += x * ny - nx * y;
      }
      area = Math.abs(area) / 2 / n;
      if (!fine || area < 0.12) continue;
      const sides = [side(q[0], q[1], q[2], q[3]), side(q[2], q[3], q[4], q[5]), side(q[4], q[5], q[6], q[7]), side(q[6], q[7], q[0], q[1])];
      const real = [t, r, u, l].map(item => !item.edge), held = sides.map((item, i) => real[i] ? item.held : 0.6), least = Math.min(held[0], held[1], held[2], held[3]), mean = (held[0] + held[1] + held[2] + held[3]) / 4;
      if (least < 0.3) continue;
      // Seen from above, sides that face each other are nearly as long as one another.
      const long = (i: number) => Math.sqrt((q[(i + 2) % 8] - q[i]) * (q[(i + 2) % 8] - q[i]) + (q[(i + 3) % 8] - q[i + 1]) * (q[(i + 3) % 8] - q[i + 1]));
      const top = long(0), right = long(2), bottom = long(4), left_ = long(6), even = Math.min(1, 0.35 + 0.8 * Math.min(top, bottom) / Math.max(top, bottom)) * Math.min(1, 0.35 + 0.8 * Math.min(left_, right) / Math.max(left_, right));
      // A sheet differs from what is around it in one way on all its sides; larger outlines win over frames printed on the page.
      const same = sides.every((item, i) => !real[i] || item.out === sides[real.indexOf(true)].out) ? 1 : 0.86;
      const sure = (least * 0.5 + mean * 0.5) * same * even;
      // A side outside the photo is not held against the sheet, or the block of print on it would win over the paper.
      const known = held.filter((_, i) => real[i]), firm = Math.min.apply(null, known) * 0.5 + known.reduce((sum, value) => sum + value, 0) / known.length * 0.5;
      const score = firm * same * even * Math.pow(area, 0.42) * (cut === 2 ? 0.62 : cut ? 0.84 : 1);
      if (!best || score > best.score) best = { quad: q, sure, cut, score, lines: [l, r, t, u] };
    }
  }
  if (!best || best.sure < 0.5) return null;
  if (leaf) {
    // The fold runs from the upper edge to the lower one; a frame or a column of print stops short of them.
    const [l, r, t, u] = best.lines, from = place(l, true), wide_ = place(r, true) - from;
    let fold: { quad: number[]; held: number; cut: number } | null = null;
    for (const line_ of uprights) {
      if (line_.edge) continue;
      const share = (place(line_, true) - from) / wide_, right = share > 0.5, strip = right ? 1 - share : share;
      if (strip < 0.055 || strip > 0.42) continue;
      const a = meet(line_, t), b = meet(line_, u);
      if (!a || !b) continue;
      const seam = side(a[0], a[1], b[0], b[1]);
      if (seam.held < 0.42 || seam.whole < 0.45) continue;
      if (fold && fold.held >= seam.held) continue;
      const q = best.quad.slice();
      if (right) { q[2] = a[0]; q[3] = a[1]; q[4] = b[0]; q[5] = b[1]; } else { q[0] = a[0]; q[1] = a[1]; q[6] = b[0]; q[7] = b[1]; }
      fold = { quad: q, held: seam.held, cut: best.cut - ((right ? r : l).edge ? 1 : 0) };
    }
    if (fold) { best.quad = fold.quad; best.cut = fold.cut; }
  }
  return { quad: best.quad.map((value, i) => Math.min(1, Math.max(0, value / (i % 2 ? h : w)))), sure: best.sure, cut: best.cut };
}

/** Moves each side onto the edge itself, in a larger picture than the one it was found in. */
export function refinePage(data: Uint8ClampedArray | Uint8Array, w: number, h: number, quad: readonly number[]): Quad {
  const light = (x: number, y: number, c: number) => data[(Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))) * 4 + c];
  const points = quad.map((value, i) => value * (i % 2 ? h : w)), reach = Math.max(3, Math.round(Math.max(w, h) * 0.012));
  const lines: { nx: number; ny: number; d: number }[] = [];
  for (let s = 0; s < 4; s++) {
    const x1 = points[s * 2], y1 = points[s * 2 + 1], x2 = points[(s * 2 + 2) % 8], y2 = points[(s * 2 + 3) % 8];
    const long = Math.hypot(x2 - x1, y2 - y1) || 1, nx = (y2 - y1) / long, ny = (x1 - x2) / long, found: { f: number; off: number; size: number }[] = [];
    for (let k = 3; k < 61; k++) {
      const f = k / 64, x = x1 + (x2 - x1) * f, y = y1 + (y2 - y1) * f;
      let off = 0, size = 0;
      for (let d = -reach; d <= reach; d++) {
        let change = 0;
        for (let c = 0; c < 3; c++) {
          const a = light(x + nx * (d - 1.5), y + ny * (d - 1.5), c) + light(x + nx * (d - 2.5), y + ny * (d - 2.5), c);
          const b = light(x + nx * (d + 1.5), y + ny * (d + 1.5), c) + light(x + nx * (d + 2.5), y + ny * (d + 2.5), c);
          change += Math.abs(a - b);
        }
        change *= 1 - 0.35 * Math.abs(d) / reach;
        if (change > size) { size = change; off = d; }
      }
      if (size > 24) found.push({ f, off, size });
    }
    // A straight line through the offsets; what lies far from it (a finger, a shadow) is left out the second and third time.
    let slope = 0, base = 0, use = found;
    for (let round = 0; round < 3 && use.length >= 12; round++) {
      let sw = 0, sf = 0, so = 0, sff = 0, sfo = 0;
      for (const { f, off, size } of use) { sw += size; sf += size * f; so += size * off; sff += size * f * f; sfo += size * f * off; }
      const det = sw * sff - sf * sf;
      if (Math.abs(det) < 1e-9) break;
      slope = (sw * sfo - sf * so) / det; base = (so - slope * sf) / sw;
      const far = Math.max(1.5, reach / (round + 3));
      use = found.filter(({ f, off }) => Math.abs(off - base - slope * f) <= far);
    }
    if (use.length < 12) { slope = 0; base = 0; }
    const ax = x1 + nx * base, ay = y1 + ny * base, bx = x2 + nx * (base + slope), by = y2 + ny * (base + slope), len = Math.hypot(bx - ax, by - ay) || 1;
    const mx = (by - ay) / len, my = (ax - bx) / len;
    lines.push({ nx: mx, ny: my, d: mx * ax + my * ay });
  }
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = lines[(i + 3) % 4], b = lines[i], det = a.nx * b.ny - a.ny * b.nx;
    const x = det ? (a.d * b.ny - b.d * a.ny) / det : points[i * 2], y = det ? (a.nx * b.d - b.nx * a.d) / det : points[i * 2 + 1];
    const far = Math.hypot(x - points[i * 2], y - points[i * 2 + 1]) > reach * 3;
    out.push(Math.min(1, Math.max(0, (far ? points[i * 2] : x) / w)), Math.min(1, Math.max(0, (far ? points[i * 2 + 1] : y) / h)));
  }
  return out as Quad;
}

/** The size of the straightened page: as many points as the photo has for it, and no more. */
export function pageSize(quad: readonly number[], w: number, h: number, longest = 3600): { width: number; height: number } {
  const p = quad.map((value, i) => value * (i % 2 ? h : w)), side = (a: number, b: number) => Math.hypot(p[a * 2] - p[b * 2], p[a * 2 + 1] - p[b * 2 + 1]);
  const width = Math.max(side(0, 1), side(3, 2)), height = Math.max(side(0, 3), side(1, 2)), scale = Math.min(1, longest / Math.max(width, height, 1));
  return { width: Math.max(16, Math.round(width * scale)), height: Math.max(16, Math.round(height * scale)) };
}

/** The page seen from straight above. */
export function straighten(data: Uint8ClampedArray, w: number, h: number, quad: readonly number[], width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = quad.map((value, i) => value * ((i % 2 ? h : w) - 1));
  const dx1 = x1 - x2, dx2 = x3 - x2, ex = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, ey = y0 - y1 + y2 - y3, det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (ex * dy2 - dx2 * ey) / det, k = (dx1 * ey - ex * dy1) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
  const out = new Uint8ClampedArray(width * height * 4);
  for (let row = 0, at = 0; row < height; row++) {
    const v = (row + 0.5) / height;
    for (let col = 0; col < width; col++, at += 4) {
      const u = (col + 0.5) / width, z = g * u + k * v + 1;
      const sx = (a * u + b * v + x0) / z, sy = (d * u + e * v + y0) / z;
      if (sx < -2 || sy < -2 || sx > w + 1 || sy > h + 1) { out[at] = out[at + 1] = out[at + 2] = out[at + 3] = 255; continue; }
      const x = Math.min(w - 1.001, Math.max(0, sx)), y = Math.min(h - 1.001, Math.max(0, sy));
      const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, i = (iy * w + ix) * 4, below = i + w * 4;
      const p = (1 - fx) * (1 - fy), q = fx * (1 - fy), r = (1 - fx) * fy, s = fx * fy;
      out[at] = data[i] * p + data[i + 4] * q + data[below] * r + data[below + 4] * s;
      out[at + 1] = data[i + 1] * p + data[i + 5] * q + data[below + 1] * r + data[below + 5] * s;
      out[at + 2] = data[i + 2] * p + data[i + 6] * q + data[below + 2] * r + data[below + 6] * s;
      out[at + 3] = 255;
    }
  }
  return out;
}

/**
 * Evens out shadows and the colour of the lamp, and makes the paper white and the ink dark. It is gentle on purpose: dots
 * and vowel marks of Arabic are never treated as dirt, and nothing is turned into plain black and white.
 */
export function cleanPage(data: Uint8ClampedArray, w: number, h: number): void {
  const cell = Math.max(8, Math.round(Math.max(w, h) / 64)), cols = Math.ceil(w / cell), rows = Math.ceil(h / cell);
  for (let c = 0; c < 3; c++) {
    // How bright the paper is around each place: the brighter part of each square.
    let paper = new Float32Array(cols * rows);
    const steps = new Uint32Array(256), all = new Uint32Array(256);
    let total = 0;
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
      steps.fill(0);
      let count = 0;
      for (let y = r * cell; y < Math.min(h, (r + 1) * cell); y += 2) for (let x = q * cell; x < Math.min(w, (q + 1) * cell); x += 2) { steps[data[(y * w + x) * 4 + c]]++; count++; }
      let left = count * 0.15, value = 255;
      while (value > 0 && (left -= steps[value]) > 0) value--;
      paper[r * cols + q] = value; all[value]++; total++;
    }
    let left = total * 0.1, white = 255;
    while (white > 0 && (left -= all[white]) > 0) white--;
    // A picture printed on the page is not paper in the dark: it is not lit up beyond this.
    const floor = Math.max(32, white * 0.34);
    for (let i = 0; i < paper.length; i++) paper[i] = Math.max(paper[i], floor);
    // Thick writing is bridged by the paper beside it (brightest, then darkest neighbour), then all of it is smoothed.
    for (const step of ['most', 'least', 'mean'] as const) {
      const next = new Float32Array(paper.length);
      for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
        let most = 0, least = 255, sum = 0, count = 0;
        for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) for (let x = Math.max(0, q - 1); x <= Math.min(cols - 1, q + 1); x++) { const value = paper[y * cols + x]; if (value > most) most = value; if (value < least) least = value; sum += value; count++; }
        next[r * cols + q] = step === 'most' ? most : step === 'least' ? least : sum / count;
      }
      paper = next;
    }
    const tone = new Uint8ClampedArray(1025);
    for (let i = 0; i <= 1024; i++) { const v = Math.min(1, Math.max(0, (i / 1024 * 1.15 - 0.09) / 0.93)); tone[i] = 255 * Math.pow(v, 1.12); }
    for (let y = 0; y < h; y++) {
      const v = Math.min(rows - 1.001, Math.max(0, (y + 0.5) / cell - 0.5)), r = v | 0, fy = rows > 1 ? v - r : 0, below = Math.min(rows - 1, r + 1);
      for (let x = 0; x < w; x++) {
        const u = Math.min(cols - 1.001, Math.max(0, (x + 0.5) / cell - 0.5)), q = u | 0, fx = cols > 1 ? u - q : 0, beside = Math.min(cols - 1, q + 1);
        const light = (paper[r * cols + q] * (1 - fx) + paper[r * cols + beside] * fx) * (1 - fy) + (paper[below * cols + q] * (1 - fx) + paper[below * cols + beside] * fx) * fy;
        const i = (y * w + x) * 4 + c;
        data[i] = tone[Math.min(1024, Math.max(0, data[i] / light / 1.15 * 1024 | 0))];
      }
    }
  }
}

/** How sharp the writing is: the change between neighbours at the strongest edges. Below `BLURRED` it is worth another photo. */
export const BLURRED = 0.4;
export function sharpness(data: Uint8ClampedArray, w: number, h: number): number {
  const ratios: number[] = [], grey = (x: number, y: number) => { const i = (y * w + x) * 4; return data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11; };
  const stepY = Math.max(1, Math.floor(h / 500)), stepX = Math.max(1, Math.floor(w / 700));
  for (let y = 4; y < h - 4; y += stepY) for (let x = 4; x < w - 4; x += stepX) {
    // The whole height of an edge over 8 points, and the steepest single step on the way.
    let low = 255, high = 0, steep = 0, before = grey(x - 4, y);
    for (let d = -4; d <= 4; d++) { const value = grey(x + d, y); low = Math.min(low, value); high = Math.max(high, value); steep = Math.max(steep, Math.abs(value - before)); before = value; }
    if (high - low > 70) ratios.push(steep / (high - low));
  }
  // An empty page has nothing to be sharp about.
  if (ratios.length < 200) return 1;
  ratios.sort((a, b) => a - b);
  return ratios[Math.floor(ratios.length * 0.75)];
}

/** Turns the picture by quarters, clockwise. */
export function quarterTurn(data: Uint8ClampedArray, w: number, h: number, turn: number): { data: Uint8ClampedArray; width: number; height: number } {
  const quarters = ((turn % 4) + 4) % 4;
  if (!quarters) return { data, width: w, height: h };
  const from = new Uint32Array(data.buffer, data.byteOffset, w * h), to = new Uint32Array(w * h), width = quarters === 2 ? w : h, height = quarters === 2 ? h : w;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = quarters === 1 ? h - 1 - y : quarters === 2 ? w - 1 - x : y, ny = quarters === 1 ? x : quarters === 2 ? h - 1 - y : w - 1 - x;
    to[ny * width + nx] = from[y * w + x];
  }
  return { data: new Uint8ClampedArray(to.buffer), width, height };
}

/** The corners after the outline was turned by hand. They may lie outside the photo; there the page is left white. */
export function tiltQuad(quad: readonly number[], degrees: number, w: number, h: number): Quad {
  const angle = degrees * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const cx = (quad[0] + quad[2] + quad[4] + quad[6]) / 4 * w, cy = (quad[1] + quad[3] + quad[5] + quad[7]) / 4 * h, out: number[] = [];
  for (let i = 0; i < 8; i += 2) {
    const x = quad[i] * w - cx, y = quad[i + 1] * h - cy;
    out.push((cx + x * cos - y * sin) / w, (cy + x * sin + y * cos) / h);
  }
  return out as Quad;
}

/** The upright frame that holds the whole photo when it is turned: seen from the photo it is the frame that is turned. */
export function turnedFrame(degrees: number, w: number, h: number): Quad {
  if (!degrees) return [...WHOLE];
  const angle = degrees * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const across = (w * Math.abs(cos) + h * Math.abs(sin)) / 2, down = (w * Math.abs(sin) + h * Math.abs(cos)) / 2;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([i, j]) => { const x = i * across, y = j * down; return [0.5 + (x * cos - y * sin) / w, 0.5 + (x * sin + y * cos) / h]; }) as Quad;
}
/** What of the photo becomes the page: the outline as it is turned, or the whole photo with nothing cut off (KEY-864). */
export const pageFrame = (quad: readonly number[] | null, degrees: number, w: number, h: number): Quad => quad ? tiltQuad(quad, degrees, w, h) : turnedFrame(degrees, w, h);

/** The two halves of an open book, left and right. */
export function halves(quad: readonly number[]): [Quad, Quad] {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = quad, tx = (x0 + x1) / 2, ty = (y0 + y1) / 2, bx = (x3 + x2) / 2, by = (y3 + y2) / 2;
  return [[x0, y0, tx, ty, bx, by, x3, y3], [tx, ty, x1, y1, x2, y2, bx, by]];
}
