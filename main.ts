import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Canvas,
  clamp,
  fbm2D,
  lerp,
  mixColor,
  type Point,
  type RGBA,
  rgba,
  sampleQuadBezier,
  smoothstep,
} from './canvas.ts';

const W = 1024;
const H = 1024;
const INK = rgba(30, 28, 40, 255);

function clotheslineY(x: number): number {
  const t = clamp((x - 125) / (895 - 125), 0, 1);
  return lerp(304, 318, t) + Math.sin(t * Math.PI) * 26;
}

function drawSkyAndSun(c: Canvas): void {
  const skyTopLeft = rgba(76, 176, 248);
  const skyTopRight = rgba(114, 152, 198);
  const skyHorizonSun = rgba(238, 248, 220);
  const skyHorizonShade = rgba(186, 206, 222);

  const sunX = 108;
  const sunY = 108;

  for (let y = 0; y < 560; y++) {
    const ty = y / 560;
    for (let x = 0; x < W; x++) {
      const tx = smoothstep(130, 720, x);
      const top = mixColor(skyTopLeft, skyTopRight, tx);
      const bot = mixColor(skyHorizonSun, skyHorizonShade, tx);
      let col = mixColor(top, bot, Math.pow(ty, 0.85));

      // Warm golden sun glow and clean sunbeam rays on the left half
      const dx = x - sunX;
      const dy = y - sunY;
      const dist = Math.hypot(dx, dy);
      const glow = Math.exp(-dist / 175) * 0.58;
      col = mixColor(col, rgba(255, 245, 175), glow);

      if (dx > -40 && dy > -40) {
        const angle = Math.atan2(dy, dx);
        const beamWave = 0.5 + 0.5 * Math.sin(angle * 10 - 0.5);
        const beamFade = Math.exp(-dist / 460) * smoothstep(0.58, 0.98, beamWave) * (1 - tx * 0.9);
        col = mixColor(col, rgba(255, 247, 196), beamFade * 0.26);
      }
      c.blendPixel(x, y, col.r, col.g, col.b, 1);
    }
  }

  // Cheerful sun disc
  c.fillCircle(sunX, sunY, 55, rgba(255, 232, 108), rgba(255, 200, 62), 4);
  c.fillCircle(sunX - 11, sunY - 11, 31, rgba(255, 250, 206));

  // Small peaceful white cloud on the sunny side
  const puff = rgba(252, 254, 255, 238);
  c.fillEllipse(244, 174, 48, 20, 0, puff);
  c.fillCircle(224, 162, 22, puff);
  c.fillCircle(252, 154, 26, puff);
  c.fillCircle(276, 166, 18, puff);
}

function drawYard(c: Canvas): void {
  const horizonY = 478;
  const grassY = 660;

  // Distant hedges behind fence
  for (let i = 0; i < 12; i++) {
    const bx = 35 + i * 92;
    const by = 462 + ((i * 37) % 22);
    const r = 64 + ((i * 19) % 20);
    const sunMix = smoothstep(250, 560, bx);
    const col = mixColor(rgba(104, 180, 90), rgba(70, 114, 92), sunMix);
    c.fillCircle(bx, by, r, col, rgba(50, 82, 62), 2.5);
  }

  // Classic dog-ear wooden fence planks (clean flat boards, no ovals)
  const plankW = 62;
  for (let px = 0; px < W; px += plankW) {
    const cx = px + plankW * 0.5;
    const shade = smoothstep(275, 530, cx);
    const xL = px + 1;
    const xR = px + plankW - 2;
    const plankPts: Point[] = [
      { x: xL, y: horizonY + 14 },
      { x: xL + 11, y: horizonY },
      { x: xR - 11, y: horizonY },
      { x: xR, y: horizonY + 14 },
      { x: xR, y: grassY + 12 },
      { x: xL, y: grassY + 12 },
    ];
    c.fillPolygon(
      plankPts,
      (x, y) => {
        const grain = (fbm2D(x * 0.08, y * 0.015, 2, 71 + px) - 0.5) * 18;
        const topHighlight = smoothstep(horizonY + 140, horizonY, y) * 16;
        const sunWood = rgba(216, 168, 108);
        const shadeWood = rgba(124, 108, 102);
        const base = mixColor(sunWood, shadeWood, shade);
        return rgba(
          clamp(base.r + grain + topHighlight, 0, 255),
          clamp(base.g + grain + topHighlight * 0.7, 0, 255),
          clamp(base.b + grain + topHighlight * 0.3, 0, 255),
        );
      },
      rgba(82, 68, 62),
      2.5,
    );
  }

  // Horizontal fence rail
  c.fillRegion(0, 548, W, 572, (x, y) => {
    const shade = smoothstep(275, 530, x);
    const col = mixColor(rgba(190, 140, 86), rgba(108, 94, 88), shade);
    if (y === 548 || y === 571) return rgba(76, 62, 56);
    return col;
  });

  // Lawn with dramatic sunlight-vs-cloud-shadow split
  c.fillRegion(0, grassY, W, H, (x, y) => {
    const ty = (y - grassY) / (H - grassY);
    const shadowEdge = 342 - ty * 72;
    const inShadow = smoothstep(shadowEdge - 32, shadowEdge + 42, x);

    const n = fbm2D(x * 0.025, y * 0.045, 3, 404);
    const sunGrass = mixColor(rgba(142, 210, 78), rgba(108, 184, 62), ty);
    const shadeGrass = mixColor(rgba(70, 128, 80), rgba(52, 104, 68), ty);
    let col = mixColor(sunGrass, shadeGrass, inShadow);
    col = mixColor(col, rgba(174, 228, 98), (n - 0.5) * 0.35 * (1 - inShadow * 0.65));

    // Cast cloud shadow under laundry & person
    const ovalDx = (x - 595) / 315;
    const ovalDy = (y - 835) / 138;
    const cloudShadow = clamp(1 - Math.hypot(ovalDx, ovalDy), 0, 1);
    col = mixColor(col, rgba(40, 68, 58), cloudShadow * 0.28);
    return col;
  });

  // Sunlit daisies on the dry sunny left grass
  const daisies: Array<[number, number]> = [
    [82, 738],
    [168, 818],
    [118, 912],
    [228, 722],
  ];
  for (const [dx, dy] of daisies) {
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      c.fillCircle(dx + Math.cos(a) * 8, dy + Math.sin(a) * 8, 5, rgba(255, 253, 240));
    }
    c.fillCircle(dx, dy, 5, rgba(255, 202, 46));
  }

  // Dry orange tabby cat sitting happily on the sunny left fence post
  drawSunnyCat(c, 58, 462);
}

function drawSunnyCat(c: Canvas, x: number, y: number): void {
  const fur = rgba(242, 148, 58);
  const furLight = rgba(254, 202, 134);
  const stripe = rgba(188, 92, 28);

  const tailPts = sampleQuadBezier({ x: x - 18, y: y + 14 }, { x: x - 48, y: y + 36 }, { x: x - 26, y: y + 72 }, 16);
  c.drawPolyline(tailPts, 13, INK);
  c.drawPolyline(tailPts, 8, fur);

  c.fillEllipse(x, y, 25, 29, 0, fur, INK, 3);
  c.fillEllipse(x + 5, y + 6, 12, 17, 0, furLight);

  c.fillPolygon(
    [
      { x: x - 20, y: y - 34 },
      { x: x - 23, y: y - 55 },
      { x: x - 5, y: y - 42 },
    ],
    fur,
    INK,
    2.5,
  );
  c.fillPolygon(
    [
      { x: x + 20, y: y - 34 },
      { x: x + 23, y: y - 55 },
      { x: x + 5, y: y - 42 },
    ],
    fur,
    INK,
    2.5,
  );
  c.fillCircle(x, y - 30, 21, fur, INK, 3);
  // Happy squinted eyes
  c.drawPolyline(
    sampleQuadBezier({ x: x - 11, y: y - 32 }, { x: x - 6, y: y - 37 }, { x: x - 1, y: y - 32 }, 8),
    2.6,
    INK,
  );
  c.drawPolyline(
    sampleQuadBezier({ x: x + 3, y: y - 32 }, { x: x + 8, y: y - 37 }, { x: x + 13, y: y - 32 }, 8),
    2.6,
    INK,
  );
  c.fillCircle(x + 2, y - 24, 3, rgba(226, 112, 118));
  c.drawCapsule(x - 10, y - 9, x - 2, y - 9, 2, stripe);
  c.drawCapsule(x - 11, y + 3, x - 3, y + 3, 2, stripe);
}

function drawClotheslineStructure(c: Canvas): void {
  c.fillRoundedRect(108, 284, 24, 420, 6, rgba(164, 118, 76), INK, 3);
  c.fillRoundedRect(92, 288, 56, 14, 5, rgba(184, 134, 88), INK, 3);

  c.fillRoundedRect(888, 296, 24, 420, 6, rgba(112, 96, 90), INK, 3);
  c.fillRoundedRect(872, 300, 56, 14, 5, rgba(126, 108, 100), INK, 3);

  const ropePts: Point[] = [];
  for (let x = 125; x <= 895; x += 15) {
    ropePts.push({ x, y: clotheslineY(x) });
  }
  c.drawPolyline(ropePts, 7, INK);
  c.drawPolyline(ropePts, 3.5, rgba(228, 212, 178));
}

function drawClothespin(c: Canvas, x: number, y: number, angle = 0): void {
  const dx = Math.sin(angle) * 14;
  const dy = Math.cos(angle) * 14;
  c.drawCapsule(x - dx, y - dy - 4, x + dx, y + dy + 2, 5.5, rgba(214, 158, 92), INK, 2.5);
  c.drawCapsule(x - 3, y - 6, x + 3, y - 6, 1.8, rgba(120, 128, 138));
}

function organicWetSpotDistance(x: number, y: number, cx: number, cy: number, rx: number, ry: number, phase: number): number {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  const ang = Math.atan2(dy, dx);
  const wobble = 1 + 0.22 * Math.sin(ang * 3 + phase) + 0.14 * Math.cos(ang * 5 - phase * 1.4);
  return Math.hypot(dx, dy) / wobble;
}

function drawLaundry(c: Canvas): void {
  // 1. Pair of coral-orange socks (x ~ 162..240)
  const sock1: Point[] = [
    { x: 162, y: clotheslineY(170) + 2 },
    { x: 186, y: clotheslineY(180) + 2 },
    { x: 182, y: 392 },
    { x: 200, y: 408 },
    { x: 182, y: 422 },
    { x: 158, y: 406 },
  ];
  c.fillPolygon(sock1, rgba(244, 112, 92), INK, 3);
  drawClothespin(c, 174, clotheslineY(174));

  const sock2: Point[] = [
    { x: 204, y: clotheslineY(212) + 2 },
    { x: 228, y: clotheslineY(222) + 2 },
    { x: 222, y: 396 },
    { x: 240, y: 412 },
    { x: 222, y: 426 },
    { x: 200, y: 410 },
  ];
  c.fillPolygon(sock2, rgba(235, 96, 78), INK, 3);
  drawClothespin(c, 216, clotheslineY(216));

  // 2. Blue denim jeans (x ~ 254..358)
  const jTopL = clotheslineY(264) + 2;
  const jTopR = clotheslineY(348) + 2;
  const jeansPts: Point[] = [
    { x: 264, y: jTopL },
    { x: 348, y: jTopR },
    { x: 356, y: 536 },
    { x: 318, y: 538 },
    { x: 308, y: 418 },
    { x: 298, y: 418 },
    { x: 288, y: 538 },
    { x: 252, y: 536 },
  ];
  c.fillPolygon(
    jeansPts,
    (x, y) => {
      const fold = Math.sin((x - 260) * 0.14) * 10;
      const wet = organicWetSpotDistance(x, y, 324, 366, 15, 19, 0.7) < 1 ? -34 : 0;
      return rgba(clamp(74 + fold + wet, 0, 255), clamp(124 + fold + wet, 0, 255), clamp(188 + fold + wet, 0, 255));
    },
    INK,
    3.5,
  );
  c.drawCapsule(272, jTopL + 18, 340, jTopR + 18, 1.5, rgba(226, 184, 96));
  drawClothespin(c, 276, clotheslineY(276));
  drawClothespin(c, 336, clotheslineY(336));

  // 3. HERO CENTERPIECE: Crisp Bright White Button-Down Shirt (x ~ 370..570)
  const sTopL = clotheslineY(408) + 2;
  const sTopR = clotheslineY(534) + 2;
  const shirtPts: Point[] = [
    { x: 408, y: sTopL },
    { x: 536, y: sTopR },
    { x: 576, y: 446 },
    { x: 548, y: 458 },
    { x: 536, y: 388 },
    { x: 540, y: 530 },
    { x: 472, y: 538 },
    { x: 404, y: 530 },
    { x: 408, y: 388 },
    { x: 394, y: 458 },
    { x: 366, y: 446 },
  ];

  // Organic, irregular rain-soaked splotches where the FIRST drops just struck!
  const wetSplatters: Array<{ x: number; y: number; rx: number; ry: number; phase: number }> = [
    { x: 436, y: 368, rx: 24, ry: 28, phase: 0.4 },
    { x: 450, y: 386, rx: 12, ry: 14, phase: 1.9 },
    { x: 504, y: 356, rx: 28, ry: 24, phase: 2.3 },
    { x: 492, y: 374, rx: 14, ry: 16, phase: 0.9 },
    { x: 426, y: 418, rx: 11, ry: 14, phase: 3.1 },
  ];

  c.fillPolygon(
    shirtPts,
    (x, y) => {
      const shade = smoothstep(375, 570, x) * 12 + smoothstep(320, 538, y) * 10;
      const fold = Math.sin((x - 406) * 0.11 + y * 0.02) * 4;
      let col = rgba(253 - shade + fold, 254 - shade + fold, 255 - shade * 0.5 + fold);

      let maxSoak = 0;
      let rim = 0;
      for (const sp of wetSplatters) {
        const d = organicWetSpotDistance(x, y, sp.x, sp.y, sp.rx, sp.ry, sp.phase);
        if (d < 1.05) {
          const inner = smoothstep(1.05, 0.78, d);
          if (inner > maxSoak) maxSoak = inner;
          const ring = smoothstep(0.68, 0.9, d) * smoothstep(1.05, 0.88, d);
          if (ring > rim) rim = ring;
        }
      }
      if (maxSoak > 0) {
        const wetBody = mixColor(rgba(154, 182, 210), rgba(114, 146, 182), rim);
        col = mixColor(col, wetBody, maxSoak * 0.88);
      }
      return col;
    },
    INK,
    4,
  );

  // Shirt collar, button placket, and buttons
  c.fillPolygon(
    [
      { x: 446, y: sTopL },
      { x: 472, y: sTopL + 26 },
      { x: 454, y: sTopL + 36 },
    ],
    rgba(232, 238, 246),
    INK,
    2.5,
  );
  c.fillPolygon(
    [
      { x: 498, y: sTopR },
      { x: 472, y: sTopL + 26 },
      { x: 490, y: sTopR + 36 },
    ],
    rgba(232, 238, 246),
    INK,
    2.5,
  );
  c.drawCapsule(472, sTopL + 28, 472, 524, 1.8, rgba(196, 206, 220));
  for (let by = sTopL + 54; by <= 498; by += 36) {
    c.fillCircle(472, by, 4, rgba(182, 196, 214), INK, 1.5);
  }
  drawClothespin(c, 418, clotheslineY(418), -0.08);
  drawClothespin(c, 530, clotheslineY(530), 0.12);

  // 4. Sunny-yellow towel on the right (x ~ 580..646), clear of the owner's face
  const tTopL = clotheslineY(582) + 2;
  const tTopR = clotheslineY(644) + 2;
  c.fillPolygon(
    [
      { x: 582, y: tTopL },
      { x: 644, y: tTopR },
      { x: 648, y: 486 },
      { x: 580, y: 484 },
    ],
    (_x, y) => (y > 448 && y < 464 ? rgba(235, 160, 56) : rgba(252, 218, 96)),
    INK,
    3.5,
  );
  drawClothespin(c, 594, clotheslineY(594));
  // The very last clothespin on the yellow towel's right corner (just clipped!)
  drawClothespin(c, 634, clotheslineY(634), 0.12);
}

function drawEmptyBasket(c: Canvas, cx: number, cy: number): void {
  // Slightly tilted woven laundry basket clearly showing its hollow EMPTY interior
  const bodyPts: Point[] = [
    { x: cx - 76, y: cy - 18 },
    { x: cx + 76, y: cy - 30 },
    { x: cx + 62, y: cy + 68 },
    { x: cx - 54, y: cy + 78 },
  ];
  c.fillPolygon(
    bodyPts,
    (x, y) => {
      const weave = (Math.floor(x / 16) + Math.floor(y / 14)) % 2 === 0 ? 14 : -12;
      return rgba(200 + weave, 150 + weave, 92 + weave);
    },
    INK,
    4,
  );
  // Wide open tilted rim revealing empty basket bottom!
  c.fillEllipse(cx, cy - 24, 78, 28, -0.08, rgba(164, 118, 66), INK, 4);
  c.fillEllipse(cx, cy - 22, 65, 19, -0.08, rgba(102, 72, 42));
  // Tiny stray clothespin sitting alone at the bottom of the empty basket
  c.drawCapsule(cx - 10, cy - 18, cx + 10, cy - 16, 3.2, rgba(214, 158, 92), INK, 1.8);
}

function drawOwner(c: Canvas): void {
  // Ground contact shadow
  c.fillEllipse(765, 924, 96, 24, 0, rgba(36, 56, 48, 125));

  // Legs with slight knee-bend shock stance & comfy slippers
  const legL = sampleQuadBezier({ x: 742, y: 710 }, { x: 722, y: 805 }, { x: 714, y: 896 }, 12);
  const legR = sampleQuadBezier({ x: 794, y: 710 }, { x: 818, y: 805 }, { x: 822, y: 896 }, 12);
  c.drawPolyline(legL, 50, INK);
  c.drawPolyline(legL, 42, rgba(58, 72, 104));
  c.drawPolyline(legR, 50, INK);
  c.drawPolyline(legR, 42, rgba(50, 64, 94));
  c.fillEllipse(698, 906, 38, 17, 0.04, rgba(176, 78, 70), INK, 3.5);
  c.fillEllipse(824, 908, 38, 17, -0.04, rgba(176, 78, 70), INK, 3.5);

  // Right arm holding EMPTY laundry basket out in front-right so its hollow top is unmistakable
  c.drawCapsule(816, 558, 860, 654, 19, rgba(212, 146, 50), INK, 4);
  // Torso (warm mustard sweater) drawn over shoulder joint cleanly
  const torsoPts: Point[] = [
    { x: 708, y: 528 },
    { x: 818, y: 534 },
    { x: 834, y: 720 },
    { x: 698, y: 714 },
  ];
  c.fillPolygon(
    torsoPts,
    (x, y) => {
      const shade = smoothstep(710, 825, x) * 28;
      const rib = y > 692 ? -18 : 0;
      return rgba(238 - shade + rib, 170 - shade + rib, 58 - shade * 0.5);
    },
    INK,
    4,
  );
  c.fillEllipse(754, 528, 34, 14, -0.06, rgba(248, 248, 250), INK, 3);

  // Left arm RAISED right to the last clothespin on the yellow towel!
  const armPts = sampleQuadBezier({ x: 716, y: 552 }, { x: 668, y: 468 }, { x: 652, y: 344 }, 18);
  c.drawPolyline(armPts, 42, INK);
  c.drawPolyline(armPts, 34, rgba(236, 168, 58));
  // Seamlessly blend left shoulder into sweater body
  c.fillCircle(720, 552, 18, rgba(234, 166, 58));
  // Raised hand frozen inches from the last clothespin
  c.fillCircle(648, 338, 17, rgba(246, 196, 164), INK, 3.5);
  c.drawCapsule(646, 334, 636, 316, 6, rgba(246, 196, 164), INK, 2.5);
  c.drawCapsule(655, 332, 646, 312, 6, rgba(246, 196, 164), INK, 2.5);

  drawEmptyBasket(c, 852, 706);
  c.fillCircle(860, 660, 16, rgba(246, 196, 164), INK, 3.5);

  // Neck
  c.drawCapsule(756, 522, 766, 480, 20, rgba(234, 180, 146), INK, 3.5);

  // Expressive upturned 3/4 profile head facing LEFT and looking STRAIGHT UP!
  const hx = 760;
  const hy = 432;

  // Hair back silhouette
  c.fillCircle(hx + 28, hy - 10, 56, rgba(58, 42, 36), INK, 4);
  c.fillCircle(hx + 54, hy + 10, 24, rgba(58, 42, 36), INK, 3.5);

  // Unified face + upturned nose silhouette (no floating triangle!)
  const skin = rgba(248, 200, 168);
  c.fillEllipse(hx, hy, 64, 56, -0.36, skin, INK, 4);
  // Upturned nose seamlessly extending from upper-left cheek silhouette
  c.fillEllipse(hx - 62, hy - 10, 18, 12, 0.35, skin, INK, 3.5);
  // Cover inner nose seam cleanly with skin
  c.fillEllipse(hx - 48, hy - 6, 18, 16, 0, skin);

  // Cheek flush
  c.fillEllipse(hx - 14, hy + 12, 18, 11, -0.2, rgba(238, 134, 122, 125));

  // Hair bangs cleanly overlapping top of forehead
  c.fillEllipse(hx + 14, hy - 48, 46, 22, -0.36, rgba(64, 46, 40), INK, 3.5);
  c.fillPolygon(
    [
      { x: hx - 30, y: hy - 46 },
      { x: hx - 10, y: hy - 70 },
      { x: hx + 22, y: hy - 54 },
    ],
    rgba(64, 46, 40),
    INK,
    3,
  );
  // Ear blended cleanly into side of face (C-curve, no harsh inner circle seam)
  c.fillCircle(hx + 46, hy + 14, 14, rgba(242, 188, 154), INK, 3);
  c.fillCircle(hx + 38, hy + 12, 12, skin);
  c.drawPolyline(
    sampleQuadBezier({ x: hx + 46, y: hy + 8 }, { x: hx + 52, y: hy + 14 }, { x: hx + 46, y: hy + 20 }, 8),
    2.4,
    rgba(182, 126, 98),
  );

  // Huge wide-open eyes looking STRAIGHT UP at the cloud
  c.fillEllipse(hx - 30, hy - 14, 16, 21, -0.22, rgba(255, 255, 255), INK, 3.2);
  c.fillEllipse(hx + 8, hy - 20, 17, 22, -0.22, rgba(255, 255, 255), INK, 3.2);
  c.fillCircle(hx - 33, hy - 25, 5.8, INK);
  c.fillCircle(hx - 35, hy - 27, 2, rgba(255, 255, 255));
  c.fillCircle(hx + 5, hy - 31, 5.8, INK);
  c.fillCircle(hx + 3, hy - 33, 2, rgba(255, 255, 255));

  // High disbelief / betrayed eyebrows
  c.drawCapsule(hx - 48, hy - 40, hx - 16, hy - 44, 4, INK);
  c.drawCapsule(hx - 8, hy - 46, hx + 22, hy - 36, 4, INK);

  // Open horrified "ARE YOU KIDDING ME?!" mouth with upper teeth & tongue
  c.fillEllipse(hx - 22, hy + 28, 19, 15, -0.25, rgba(124, 34, 46), INK, 3.5);
  c.fillEllipse(hx - 28, hy + 19, 11, 5, -0.25, rgba(252, 252, 254));
  c.fillEllipse(hx - 18, hy + 36, 11, 6, -0.25, rgba(226, 112, 122));
}

function cloudSdf(x: number, y: number): number {
  const circles: Array<[number, number, number]> = [
    [392, 168, 64],
    [468, 120, 84],
    [570, 94, 98],
    [676, 110, 90],
    [774, 146, 72],
    [838, 178, 50],
    [452, 184, 54],
    [550, 186, 56],
    [652, 186, 56],
    [748, 184, 52],
  ];
  let d = Infinity;
  for (const [cx, cy, cr] of circles) {
    const cd = Math.hypot(x - cx, y - cy) - cr;
    if (cd < d) d = cd;
  }
  // Smooth intersection (smax) to flatten the storm cloud's heavy underside cleanly
  const bellyCut = y - 224;
  const k = 16;
  const h = clamp(0.5 + (0.5 * (bellyCut - d)) / k, 0, 1);
  return lerp(d, bellyCut, h) + k * h * (1 - h);
}

function drawStormCloud(c: Canvas): void {
  c.fillRegion(315, 0, 910, 245, (x, y) => {
    const d = cloudSdf(x, y);
    const outerCov = clamp(4.5 - d, 0, 1);
    if (outerCov <= 0) return null;

    const fillCov = clamp(-0.5 - d, 0, 1);
    // Volumetric storm cloud shading: silver-lit top-left edge, dark bruised slate-indigo belly
    const heightGrad = smoothstep(32, 222, y);
    const sunRim = smoothstep(520, 340, x) * smoothstep(200, 65, y);
    const puffNoise = (fbm2D(x * 0.025, y * 0.025, 2, 911) - 0.5) * 0.25;

    let body = mixColor(rgba(88, 98, 128), rgba(40, 46, 72), clamp(heightGrad + puffNoise, 0, 1));
    body = mixColor(body, rgba(164, 180, 212), sunRim * 0.52);

    const mixed = mixColor(INK, body, fillCov);
    return { r: mixed.r, g: mixed.g, b: mixed.b, a: 255 * outerCov };
  });
}

function drawRaindrop(c: Canvas, x: number, y: number, scale: number): void {
  const rx = 11 * scale;
  const ry = 17.5 * scale;
  c.drawCapsule(x, y - ry * 2.1, x, y - ry * 1.12, 2.0 * scale, rgba(218, 246, 255, 175));

  const pts: Point[] = [];
  const steps = 22;
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const py = y - ry + (1 - Math.cos(t)) * ry * 0.95;
    const widthFactor = Math.pow(Math.sin(t * 0.5), 1.35) * Math.sin(t);
    pts.push({
      x: x + widthFactor * rx * 1.35,
      y: py,
    });
  }

  c.fillPolygon(
    pts,
    (px, py) => {
      const grad = smoothstep(y - ry, y + ry * 0.9, py);
      const spec = smoothstep(x + 2 * scale, x - 5 * scale, px);
      let col = mixColor(rgba(148, 232, 255), rgba(36, 134, 226), grad);
      col = mixColor(col, rgba(246, 253, 255), spec * 0.48);
      return col;
    },
    INK,
    2.8 * scale,
  );
  c.fillEllipse(x - 3.2 * scale, y + 3.2 * scale, 2.8 * scale, 5 * scale, 0.2, rgba(255, 255, 255, 240));
}

function drawSplashCrown(c: Canvas, x: number, y: number, scale = 1): void {
  const rays: Array<[number, number]> = [
    [-18, -14],
    [-8, -22],
    [8, -22],
    [18, -14],
  ];
  for (const [dx, dy] of rays) {
    c.drawCapsule(x, y, x + dx * scale, y + dy * scale, 3 * scale, INK);
    c.drawCapsule(x, y, x + dx * scale, y + dy * scale, 1.6 * scale, rgba(168, 238, 255));
    c.fillCircle(x + dx * 1.15 * scale, y + dy * 1.15 * scale, 3.2 * scale, rgba(186, 246, 255), INK, 1.6);
  }
}

function drawFirstRaindrops(c: Canvas): void {
  // Bold, spaced-out FIRST fat raindrops descending from the isolated cloud
  const drops: Array<[number, number, number]> = [
    [398, 256, 1.2],
    [452, 274, 1.25],
    [514, 258, 1.2],
    [584, 276, 1.18],
    [648, 258, 1.25],
    [734, 286, 1.18],
    [694, 384, 1.02], // Dropping cleanly below the clothesline onto the owner's nose!
    [378, 578, 1.15],
    [546, 594, 1.12],
    [612, 622, 1.2],
  ];
  for (const [dx, dy, sc] of drops) {
    drawRaindrop(c, dx, dy, sc);
  }

  // Impact splash crowns right where the very first drops just landed:
  // 1) White shirt left shoulder & collar
  drawSplashCrown(c, 434, 340, 1.1);
  drawSplashCrown(c, 504, 336, 1.15);
  // 2) Splatting right on the tip of the owner's upturned nose!
  drawSplashCrown(c, 690, 412, 1.05);
}

function main(): void {
  const canvas = new Canvas(W, H);
  drawSkyAndSun(canvas);
  drawYard(canvas);
  drawClotheslineStructure(canvas);
  drawLaundry(canvas);
  drawOwner(canvas);
  drawStormCloud(canvas);
  drawFirstRaindrops(canvas);

  const outDir = process.env.MAKEFUN_OUTPUT_DIR || process.env.MAKEFUN_OUTPUT || '/output';
  if (!existsSync(outDir)) {
    mkdirSync(outDir, { recursive: true, mode: 0o755 });
  }

  const outPath = join(outDir, 'entry.png');
  const png = canvas.toPNG();
  writeFileSync(outPath, png, { mode: 0o644 });
  chmodSync(outPath, 0o644);
  console.log(`wrote ${outPath} (${png.length} bytes)`);
}

main();
