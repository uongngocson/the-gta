/**
 * Retarget mocap từ rig Mixamo (models/mock/Xbot.glb) sang rig 3ds Max Biped "Bip01" của nhân vật #80
 * (models/humans-100/male-adult-10.glb — file gốc không có animation nào).
 *
 * Phương pháp (chuẩn công nghiệp, giống retarget runtime của các engine lớn):
 *  1. Đưa hai skeleton về cùng hướng mặt (F: xoay quanh trục đứng).
 *  2. Với mỗi cặp xương, dựng khung tham chiếu nghỉ từ hướng xương (khớp → khớp con) + trục bên chung (trái/trước)
 *     → A = phép xoay căn khung nghỉ của đích về khung nghỉ của nguồn. Hai trục nên giữ đúng độ xoắn (twist),
 *     không chỉ hướng.
 *  3. Mỗi frame: R_đích(t) = F·R_nguồn(t)·R_nguồn0⁻¹·F⁻¹ · A · R_đích0 (thế giới) → đổi về cục bộ theo cha đã retarget.
 *  4. Hông: dịch chuyển dọc theo tỉ lệ chiều cao hông; khử trôi ngang (clip tại chỗ, tốc độ do controller quyết định).
 *  5. Đo tốc độ gốc của clip đi/chạy từ bàn chân đang chạm đất → runtime chỉnh tốc độ phát để KHÔNG trượt chân.
 * Đầu ra: JSON nhỏ, nạp thẳng thành AnimationGroup ở runtime (không retarget lúc chơi → không tốn CPU).
 *
 * Dùng: node tools/retarget/retarget.mjs [nguồn.glb] [đích.glb] [ra.json]
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { readGlb, restPose, animationSampler, worldPose, qmul, qinv, qnorm, qrot, frame, sub, dot, cross, norm, scale } from './gltf.mjs';

const [SRC = 'models/mock/Xbot.glb', DST = 'models/humans-100/male-adult-10.glb', OUT = 'apps/web/public/assets/generated/anim/male-adult-10.anim.json'] = process.argv.slice(2);
const FPS = 30;
const CLIPS = [
  { name: 'idle', source: 'idle', loop: true },
  { name: 'walk', source: 'walk', loop: true },
  { name: 'run', source: 'run', loop: true },
  { name: 'sneak', source: 'sneak_pose', loop: true },
];

const m = s => `mixamorig:${s}`;
/** [nguồn, đích, con nguồn (hướng xương), con đích] — con null: dùng hướng từ cha */
const MAP = [
  ['Hips', 'Bip01 Pelvis', 'Spine', 'Bip01 Spine'],
  ['Spine', 'Bip01 Spine', 'Spine1', 'Bip01 Spine1'],
  ['Spine1', 'Bip01 Spine1', 'Spine2', 'Bip01 Spine2'],
  ['Spine2', 'Bip01 Spine2', 'Neck', 'Bip01 Neck'],
  ['Neck', 'Bip01 Neck', 'Head', 'Bip01 Head'],
  ['Head', 'Bip01 Head', null, null],
];
for (const [S, T] of [['Left', 'L'], ['Right', 'R']]) {
  MAP.push(
    [`${S}Shoulder`, `Bip01 ${T} Clavicle`, `${S}Arm`, `Bip01 ${T} UpperArm`],
    [`${S}Arm`, `Bip01 ${T} UpperArm`, `${S}ForeArm`, `Bip01 ${T} Forearm`],
    [`${S}ForeArm`, `Bip01 ${T} Forearm`, `${S}Hand`, `Bip01 ${T} Hand`],
    [`${S}Hand`, `Bip01 ${T} Hand`, `${S}HandMiddle1`, `Bip01 ${T} Finger2`],
    [`${S}UpLeg`, `Bip01 ${T} Thigh`, `${S}Leg`, `Bip01 ${T} Calf`],
    [`${S}Leg`, `Bip01 ${T} Calf`, `${S}Foot`, `Bip01 ${T} Foot`],
    [`${S}Foot`, `Bip01 ${T} Foot`, `${S}ToeBase`, `Bip01 ${T} Toe0`],
    [`${S}ToeBase`, `Bip01 ${T} Toe0`, null, null],
  );
  const fingers = [['Thumb', '0'], ['Index', '1'], ['Middle', '2'], ['Ring', '3'], ['Pinky', '4']];
  for (const [F, k] of fingers) {
    const tg = [`Bip01 ${T} Finger${k}`, `Bip01 ${T} Finger${k}1`, `Bip01 ${T} Finger${k}2`];
    MAP.push([`${S}Hand${F}1`, tg[0], `${S}Hand${F}2`, tg[1]], [`${S}Hand${F}2`, tg[1], `${S}Hand${F}3`, tg[2]], [`${S}Hand${F}3`, tg[2], null, null]);
  }
}

const src = readGlb(SRC), dst = readGlb(DST);
const sIdx = n => { const i = src.byName.get(m(n)); if (i === undefined) throw Error(`nguồn thiếu xương ${n}`); return i; };
const tIdx = n => { const i = dst.byName.get(n); if (i === undefined) throw Error(`đích thiếu xương ${n}`); return i; };
const pairs = MAP.map(([s, t, sc, tc]) => ({ s: sIdx(s), t: tIdx(t), sc: sc ? sIdx(sc) : -1, tc: tc ? tIdx(tc) : -1, name: t }));
const tParentMapped = new Map(); // xương đích → xương đích cha gần nhất có trong bảng
for (const p of pairs) { let q = dst.parent[p.t]; while (q >= 0 && !pairs.some(x => x.t === q)) q = dst.parent[q]; tParentMapped.set(p.t, q); }
const sParentOf = new Map(pairs.map(p => [p.t, pairs.find(x => x.t === tParentMapped.get(p.t))?.s ?? -1]));

const sRest = restPose(src), tRest = restPose(dst);
const sW0 = worldPose(src, sRest), tW0 = worldPose(dst, tRest);
const UP = [0, 1, 0];
const horiz = v => norm([v[0], 0, v[2]]);
const sLeft = horiz(sub(sW0.pos[sIdx('LeftUpLeg')], sW0.pos[sIdx('RightUpLeg')]));
const tLeft = horiz(sub(tW0.pos[tIdx('Bip01 L Thigh')], tW0.pos[tIdx('Bip01 R Thigh')]));
const sFwd = cross(sLeft, UP), tFwd = cross(tLeft, UP);
const yaw = Math.atan2(tFwd[0], tFwd[2]) - Math.atan2(sFwd[0], sFwd[2]);
const F = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], Fi = qinv(F);
console.log(`hướng mặt: nguồn ${sFwd.map(v => v.toFixed(2))}, đích ${tFwd.map(v => v.toFixed(2))}, bù ${(yaw * 180 / Math.PI).toFixed(1)}°`);

const footY = (w, doc, names) => Math.min(...names.map(n => w.pos[doc.byName.get(n)][1]));
const sHipH = sW0.pos[sIdx('Hips')][1] - footY(sW0, src, [m('LeftFoot'), m('RightFoot')]);
const tHipH = tW0.pos[tIdx('Bip01 Pelvis')][1] - footY(tW0, dst, ['Bip01 L Foot', 'Bip01 R Foot']);
const ratio = tHipH / sHipH;
console.log(`chiều cao hông: nguồn ${sHipH.toFixed(3)} m, đích ${tHipH.toFixed(3)} m, tỉ lệ ${ratio.toFixed(3)}`);

/** hướng xương nghỉ (thế giới) — nguồn đã xoay theo F để cùng hướng mặt với đích */
const boneDir = (w, i, child, parent) => norm(child >= 0 ? sub(w.pos[child], w.pos[i]) : sub(w.pos[i], w.pos[parent]));
const A = new Map();
for (const p of pairs) {
  const tp = tParentMapped.get(p.t) ?? dst.parent[p.t];
  const ps = qrot(F, boneDir(sW0, p.s, p.sc, src.parent[p.s]));
  const pt = boneDir(tW0, p.t, p.tc, tp);
  const side = Math.abs(dot(pt, tLeft)) > 0.7 ? tFwd : tLeft;
  // A·khung_đích = khung_nguồn  ⇒  A = Fs · Ft⁻¹
  A.set(p.t, qmul(frame(ps, side), qinv(frame(pt, side))));
}

const out = { version: 1, source: 'Mixamo Xbot (models/mock/Xbot.glb)', target: path.basename(DST), fps: FPS,
  forward: tFwd.map(v => +v.toFixed(5)), hipHeight: +tHipH.toFixed(4), clips: {} };
const pelvis = tIdx('Bip01 Pelvis'), sHips = sIdx('Hips');

for (const clip of CLIPS) {
  const sampler = animationSampler(src, clip.source);
  const frames = Math.max(2, Math.round(sampler.duration * FPS) + 1);
  const tracks = Object.fromEntries(pairs.map(p => [p.name, []]));
  const hips = [];
  const feet = { L: [], R: [] }, hipsWorld = [];
  for (let f = 0; f < frames; f++) {
    const time = Math.min(sampler.duration, f / FPS);
    const sPose = sRest.map(n => ({ t: [...n.t], r: [...n.r], s: [...n.s] }));
    sampler.sample(sPose, time);
    const sW = worldPose(src, sPose);
    const tPose = tRest.map(n => ({ t: [...n.t], r: [...n.r], s: [...n.s] }));
    const tWorldRot = new Map();
    // cha trước con (thứ tự MAP đã theo phân cấp)
    for (const p of pairs) {
      const delta = qmul(qmul(F, qmul(sW.rot[p.s], qinv(sW0.rot[p.s]))), Fi);
      const world = qnorm(qmul(qmul(delta, A.get(p.t)), tW0.rot[p.t]));
      tWorldRot.set(p.t, world);
      // xoay thế giới của cha thật (gồm xương không ánh xạ giữa hai xương có ánh xạ)
      let parentRot = [0, 0, 0, 1], chain = [], q = dst.parent[p.t];
      while (q >= 0 && !tWorldRot.has(q)) { chain.push(q); q = dst.parent[q]; }
      if (q >= 0) parentRot = tWorldRot.get(q);
      for (let k = chain.length - 1; k >= 0; k--) { parentRot = qnorm(qmul(parentRot, tPose[chain[k]].r)); tWorldRot.set(chain[k], parentRot); }
      const local = qnorm(qmul(qinv(parentRot), world));
      tPose[p.t].r = local;
      tracks[p.name].push(...local.map(v => +v.toFixed(5)));
    }
    // hông: dịch chuyển thế giới của nguồn, xoay theo F, đổi tỉ lệ
    const d = scale(qrot(F, sub(sW.pos[sHips], sW0.pos[sHips])), ratio);
    hips.push([tRest[pelvis].t[0] + d[0], tRest[pelvis].t[1] + d[1], tRest[pelvis].t[2] + d[2]]);
    tPose[pelvis].t = hips[hips.length - 1];
    const tW = worldPose(dst, tPose);
    feet.L.push(tW.pos[tIdx('Bip01 L Foot')]); feet.R.push(tW.pos[tIdx('Bip01 R Foot')]); hipsWorld.push(tW.pos[pelvis]);
  }
  // khử trôi ngang tuyến tính (clip tại chỗ); giữ nhấp nhô dọc và lắc ngang trong chu kỳ
  const h0 = hips[0], h1 = hips[hips.length - 1];
  const hipsFlat = hips.map((h, i) => { const u = i / (hips.length - 1); return [h[0] - (h1[0] - h0[0]) * u, h[1], h[2] - (h1[2] - h0[2]) * u]; });
  // tốc độ gốc: vận tốc lùi của bàn chân đang chạm đất so với hông
  let speed = 0;
  if (clip.name === 'walk' || clip.name === 'run') {
    const v = [];
    for (let i = 1; i < feet.L.length; i++) {
      const planted = feet.L[i][1] < feet.R[i][1] ? feet.L : feet.R;
      const a = dot(sub(planted[i - 1], hipsWorld[i - 1]), tFwd), b = dot(sub(planted[i], hipsWorld[i]), tFwd);
      v.push(Math.max(0, (a - b) * FPS));
    }
    v.sort((x, y) => x - y);
    speed = v[Math.floor(v.length * 0.6)];
  }
  out.clips[clip.name] = { duration: +((frames - 1) / FPS).toFixed(4), frames, loop: clip.loop, nativeSpeed: +speed.toFixed(3), tracks,
    hips: hipsFlat.flat().map(v => +v.toFixed(4)) };
  console.log(`✓ ${clip.name}: ${frames} frame, ${pairs.length} xương${speed ? `, tốc độ gốc ${speed.toFixed(2)} m/s` : ''}`);
}

/* ---------- tư thế tĩnh dựng từ HƯỚNG XƯƠNG mong muốn (ngồi xe máy, ngồi ghế nhựa) ----------
 * Hướng khai báo trong hệ nhân vật (trước, lên, trái). Xương có khai báo: R_thế_giới = Δ·R_nghỉ với Δ căn khung
 * (hướng nghỉ, trục bên) → (hướng mong muốn, trục bên) — cùng phép căn hai trục như retarget nên giữ đúng độ xoắn.
 * Xương không khai báo giữ xoay cục bộ nghỉ so với cha đã tạo dáng. */
const V = (f, u, l) => norm([f * tFwd[0] + u * UP[0] + l * tLeft[0], f * tFwd[1] + u * UP[1] + l * tLeft[1], f * tFwd[2] + u * UP[2] + l * tLeft[2]]);
function staticPose(desired) {
  const tracks = Object.fromEntries(pairs.map(p => [p.name, []])), world = new Map();
  for (const p of pairs) {
    let parentRot = [0, 0, 0, 1], q = dst.parent[p.t]; const chain = [];
    while (q >= 0 && !world.has(q)) { chain.push(q); q = dst.parent[q]; }
    if (q >= 0) parentRot = world.get(q);
    for (let k = chain.length - 1; k >= 0; k--) { parentRot = qnorm(qmul(parentRot, tRest[chain[k]].r)); world.set(chain[k], parentRot); }
    let rot;
    const d = desired[p.name];
    if (d) {
      const tp = tParentMapped.get(p.t) ?? dst.parent[p.t], pt = boneDir(tW0, p.t, p.tc, tp);
      const side = Math.abs(dot(pt, tLeft)) > 0.7 ? tFwd : tLeft, want = V(...d);
      const sideW = Math.abs(dot(want, side)) > 0.9 ? (side === tLeft ? tFwd : tLeft) : side;
      rot = qnorm(qmul(qmul(frame(want, sideW), qinv(frame(pt, sideW))), tW0.rot[p.t]));
    } else rot = qnorm(qmul(parentRot, tRest[p.t].r));
    world.set(p.t, rot);
    const local = qnorm(qmul(qinv(parentRot), rot)).map(v => +v.toFixed(5));
    tracks[p.name].push(...local, ...local);
  }
  const h = tRest[pelvis].t.map(v => +v.toFixed(4));
  return { duration: 1, frames: 2, loop: true, nativeSpeed: 0, tracks, hips: [...h, ...h] };
}
const sym = (name, f, u, l) => ({ [`Bip01 L ${name}`]: [f, u, l], [`Bip01 R ${name}`]: [f, u, -l] });
// ngồi xe tay ga: lưng thẳng hơi đổ trước, đùi gần ngang, cẳng chân thả xuống sàn để chân, tay vươn tới ghi đông
out.clips.ride = staticPose({
  'Bip01 Spine': [.12, 1, 0], 'Bip01 Spine1': [.14, 1, 0], 'Bip01 Spine2': [.16, 1, 0], 'Bip01 Neck': [.1, 1, 0],
  ...sym('Thigh', .96, -.1, .2), ...sym('Calf', .12, -1, .05), ...sym('Foot', 1, -.25, 0),
  ...sym('UpperArm', .62, -.62, .32), ...sym('Forearm', .95, -.12, .08), ...sym('Hand', 1, -.15, 0),
});
// ngồi ghế nhựa thấp (quán cóc): đầu gối cao, khuỷu tay tì gối
out.clips.sit = staticPose({
  'Bip01 Spine': [.25, 1, 0], 'Bip01 Spine1': [.2, 1, 0], 'Bip01 Spine2': [.15, 1, 0],
  ...sym('Thigh', .9, .28, .16), ...sym('Calf', .1, -1, .04), ...sym('Foot', 1, -.2, 0),
  ...sym('UpperArm', .35, -.93, .12), ...sym('Forearm', .95, -.28, .05), ...sym('Hand', 1, -.3, 0),
});
console.log('✓ ride, sit (tư thế tĩnh)');
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out));
console.log(`→ ${OUT}`);
