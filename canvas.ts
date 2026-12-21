import { deflateSync } from 'node:zlib';

export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface Point {
  x: number;
  y: number;
}

export function rgba(r: number, g: number, b: number, a = 255): RGBA {
  return { r, g, b, a };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function mixColor(c1: RGBA, c2: RGBA, t: number): RGBA {
  const k = clamp(t, 0, 1);
  return {
    r: lerp(c1.r, c2.r, k),
    g: lerp(c1.g, c2.g, k),
    b: lerp(c1.b, c2.b, k),
    a: lerp(c1.a, c2.a, k),
  };
}

/** Deterministic 2D hash in [0, 1) for subtle texture without randomness drift. */
export function hash2D(ix: number, iy: number, seed = 1337): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967296;
}

/** Smooth 2D value noise in [0, 1]. */
export function valueNoise2D(x: number, y: number, seed = 1337): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

export function fbm2D(x: number, y: number, octaves = 3, seed = 1337): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, y * freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

function distPointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-9) return Math.hypot(px - ax, py - ay);
  const t = clamp((wx * vx + wy * vy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

/**
 * Software 2D RGBA rasterizer with anti-aliased SDF primitives and fast PNG encoding.
 */
export class Canvas {
  readonly width: number;
  readonly height: number;
  readonly buf: Uint8ClampedArray;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.buf = new Uint8ClampedArray(width * height * 4);
  }

  blendPixel(x: number, y: number, r: number, g: number, b: number, alpha01: number): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height || alpha01 <= 0) return;
    const a = alpha01 >= 1 ? 1 : alpha01;
    const idx = (y * this.width + x) * 4;
    if (a >= 0.999) {
      this.buf[idx] = r;
      this.buf[idx + 1] = g;
      this.buf[idx + 2] = b;
      this.buf[idx + 3] = 255;
      return;
    }
    const inv = 1 - a;
    this.buf[idx] = this.buf[idx] * inv + r * a;
    this.buf[idx + 1] = this.buf[idx + 1] * inv + g * a;
    this.buf[idx + 2] = this.buf[idx + 2] * inv + b * a;
    this.buf[idx + 3] = 255;
  }

  fillRegion(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    shader: (x: number, y: number) => RGBA | null,
  ): void {
    const minX = Math.max(0, Math.floor(x0));
    const minY = Math.max(0, Math.floor(y0));
    const maxX = Math.min(this.width - 1, Math.ceil(x1));
    const maxY = Math.min(this.height - 1, Math.ceil(y1));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const c = shader(x, y);
        if (c && c.a > 0) {
          this.blendPixel(x, y, c.r, c.g, c.b, c.a / 255);
        }
      }
    }
  }

  fillCircle(cx: number, cy: number, r: number, color: RGBA, strokeColor?: RGBA, strokeW = 0): void {
    const pad = r + strokeW + 2;
    const outerR = r + strokeW * 0.5;
    const innerR = r - strokeW * 0.5;
    this.fillRegion(cx - pad, cy - pad, cx + pad, cy + pad, (x, y) => {
      const d = Math.hypot(x - cx, y - cy);
      if (strokeColor && strokeW > 0) {
        const outerCov = clamp(outerR + 0.6 - d, 0, 1);
        if (outerCov <= 0) return null;
        const fillCov = clamp(innerR + 0.6 - d, 0, 1);
        const mixed = mixColor(strokeColor, color, fillCov);
        return { r: mixed.r, g: mixed.g, b: mixed.b, a: mixed.a * outerCov };
      }
      const cov = clamp(r + 0.6 - d, 0, 1);
      if (cov <= 0) return null;
      return { r: color.r, g: color.g, b: color.b, a: color.a * cov };
    });
  }

  fillEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    angleRad: number,
    color: RGBA,
    strokeColor?: RGBA,
    strokeW = 0,
  ): void {
    const cosA = Math.cos(angleRad);
    const sinA = Math.sin(angleRad);
    const pad = Math.max(rx, ry) + strokeW + 3;
    this.fillRegion(cx - pad, cy - pad, cx + pad, cy + pad, (x, y) => {
      const dx = x - cx;
      const dy = y - cy;
      const lx = dx * cosA + dy * sinA;
      const ly = -dx * sinA + dy * cosA;
      const k0 = Math.hypot(lx / rx, ly / ry);
      const k1 = Math.hypot(lx / (rx * rx), ly / (ry * ry));
      const d = k1 > 1e-8 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, ry);
      if (strokeColor && strokeW > 0) {
        const outerCov = clamp(strokeW * 0.5 + 0.6 - d, 0, 1);
        if (outerCov <= 0) return null;
        const fillCov = clamp(-strokeW * 0.5 + 0.6 - d, 0, 1);
        const mixed = mixColor(strokeColor, color, fillCov);
        return { r: mixed.r, g: mixed.g, b: mixed.b, a: mixed.a * outerCov };
      }
      const cov = clamp(0.6 - d, 0, 1);
      if (cov <= 0) return null;
      return { r: color.r, g: color.g, b: color.b, a: color.a * cov };
    });
  }

  fillRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    color: RGBA,
    strokeColor?: RGBA,
    strokeW = 0,
  ): void {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const hx = w * 0.5;
    const hy = h * 0.5;
    const r = Math.min(radius, hx, hy);
    const pad = strokeW + 2;
    this.fillRegion(x - pad, y - pad, x + w + pad, y + h + pad, (px, py) => {
      const qx = Math.abs(px - cx) - (hx - r);
      const qy = Math.abs(py - cy) - (hy - r);
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      if (strokeColor && strokeW > 0) {
        const outerCov = clamp(strokeW * 0.5 + 0.6 - d, 0, 1);
        if (outerCov <= 0) return null;
        const fillCov = clamp(-strokeW * 0.5 + 0.6 - d, 0, 1);
        const mixed = mixColor(strokeColor, color, fillCov);
        return { r: mixed.r, g: mixed.g, b: mixed.b, a: mixed.a * outerCov };
      }
      const cov = clamp(0.6 - d, 0, 1);
      if (cov <= 0) return null;
      return { r: color.r, g: color.g, b: color.b, a: color.a * cov };
    });
  }

  drawCapsule(ax: number, ay: number, bx: number, by: number, radius: number, color: RGBA, strokeColor?: RGBA, strokeW = 0): void {
    const pad = radius + strokeW + 2;
    const minX = Math.min(ax, bx) - pad;
    const minY = Math.min(ay, by) - pad;
    const maxX = Math.max(ax, bx) + pad;
    const maxY = Math.max(ay, by) + pad;
    this.fillRegion(minX, minY, maxX, maxY, (x, y) => {
      const d = distPointToSegment(x, y, ax, ay, bx, by) - radius;
      if (strokeColor && strokeW > 0) {
        const outerCov = clamp(strokeW * 0.5 + 0.6 - d, 0, 1);
        if (outerCov <= 0) return null;
        const fillCov = clamp(-strokeW * 0.5 + 0.6 - d, 0, 1);
        const mixed = mixColor(strokeColor, color, fillCov);
        return { r: mixed.r, g: mixed.g, b: mixed.b, a: mixed.a * outerCov };
      }
      const cov = clamp(0.6 - d, 0, 1);
      if (cov <= 0) return null;
      return { r: color.r, g: color.g, b: color.b, a: color.a * cov };
    });
  }

  drawPolyline(pts: Point[], width: number, color: RGBA, closed = false): void {
    const r = width * 0.5;
    const count = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      this.drawCapsule(a.x, a.y, b.x, b.y, r, color);
    }
  }

  /**
   * Anti-aliased filled polygon with optional outline and per-pixel fill shader.
   */
  fillPolygon(
    pts: Point[],
    fill: RGBA | ((x: number, y: number) => RGBA),
    strokeColor?: RGBA,
    strokeW = 0,
  ): void {
    if (pts.length < 3) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = strokeW + 2;
    const x0 = Math.max(0, Math.floor(minX - pad));
    const y0 = Math.max(0, Math.floor(minY - pad));
    const x1 = Math.min(this.width - 1, Math.ceil(maxX + pad));
    const y1 = Math.min(this.height - 1, Math.ceil(maxY + pad));
    const n = pts.length;
    const halfStroke = strokeW * 0.5;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        let inside = false;
        let minDist = Infinity;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const xi = pts[i].x;
          const yi = pts[i].y;
          const xj = pts[j].x;
          const yj = pts[j].y;
          if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
            inside = !inside;
          }
          const d = distPointToSegment(x, y, xi, yi, xj, yj);
          if (d < minDist) minDist = d;
        }
        const signedD = inside ? -minDist : minDist;
        if (strokeColor && strokeW > 0) {
          const outerCov = clamp(halfStroke + 0.6 - signedD, 0, 1);
          if (outerCov <= 0) continue;
          const fillCov = clamp(-halfStroke + 0.6 - signedD, 0, 1);
          const fc = typeof fill === 'function' ? fill(x, y) : fill;
          const mixed = mixColor(strokeColor, fc, fillCov);
          this.blendPixel(x, y, mixed.r, mixed.g, mixed.b, (mixed.a / 255) * outerCov);
        } else {
          const cov = clamp(0.6 - signedD, 0, 1);
          if (cov <= 0) continue;
          const fc = typeof fill === 'function' ? fill(x, y) : fill;
          this.blendPixel(x, y, fc.r, fc.g, fc.b, (fc.a / 255) * cov);
        }
      }
    }
  }

  /** Encode framebuffer as a standard 24-bit RGB PNG (smaller file size, full compatibility). */
  toPNG(): Buffer {
    const w = this.width;
    const h = this.height;
    const stride = w * 3 + 1;
    const raw = Buffer.allocUnsafe(stride * h);
    for (let y = 0; y < h; y++) {
      const rowOff = y * stride;
      raw[rowOff] = 1; // PNG Sub filter for strong compression of gradients & flat areas
      const srcRow = y * w * 4;
      for (let x = 0; x < w; x++) {
        const si = srcRow + x * 4;
        const di = rowOff + 1 + x * 3;
        if (x === 0) {
          raw[di] = this.buf[si];
          raw[di + 1] = this.buf[si + 1];
          raw[di + 2] = this.buf[si + 2];
        } else {
          const pi = srcRow + (x - 1) * 4;
          raw[di] = (this.buf[si] - this.buf[pi]) & 0xff;
          raw[di + 1] = (this.buf[si + 1] - this.buf[pi + 1]) & 0xff;
          raw[di + 2] = (this.buf[si + 2] - this.buf[pi + 2]) & 0xff;
        }
      }
    }

    const compressed = deflateSync(raw, { level: 9 });
    const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

    const ihdr = Buffer.allocUnsafe(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 2; // RGB
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    return Buffer.concat([
      sig,
      makePngChunk('IHDR', ihdr),
      makePngChunk('IDAT', compressed),
      makePngChunk('IEND', Buffer.alloc(0)),
    ]);
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.allocUnsafe(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  data.copy(out, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

export function sampleQuadBezier(p0: Point, p1: Point, p2: Point, steps = 20): Point[] {
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push({
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    });
  }
  return out;
}

export function sampleCubicBezier(p0: Point, p1: Point, p2: Point, p3: Point, steps = 24): Point[] {
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return out;
}
