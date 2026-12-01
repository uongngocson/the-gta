/** Đọc GLB (JSON + BIN) và lấy mẫu animation glTF — không phụ thuộc thư viện, chỉ phần cần cho retarget. */
import { readFileSync } from 'node:fs';

export function readGlb(file) {
  const b = readFileSync(file);
  if (b.readUInt32LE(0) !== 0x46546c67) throw Error(`${file}: không phải GLB`);
  const jsonLen = b.readUInt32LE(12), json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8, binLen = b.readUInt32LE(20 + jsonLen);
  const bin = b.subarray(binStart, binStart + binLen);
  const parent = new Array(json.nodes.length).fill(-1);
  json.nodes.forEach((n, i) => (n.children ?? []).forEach(c => { parent[c] = i; }));
  const byName = new Map(json.nodes.map((n, i) => [n.name, i]));
  return { json, bin, parent, byName };
}

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
export function accessor(doc, index) {
  const a = doc.json.accessors[index], v = doc.json.bufferViews[a.bufferView];
  if (a.componentType !== 5126) throw Error('chỉ hỗ trợ accessor float (animation đã nén chưa được hỗ trợ)');
  const n = COMPONENTS[a.type], stride = v.byteStride ?? n * 4, off = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = doc.bin.readFloatLE(off + i * stride + k * 4);
  return out;
}

/** pose cục bộ nghỉ của mọi node: {t, r, s} */
export function restPose(doc) {
  return doc.json.nodes.map(n => ({ t: [...(n.translation ?? [0, 0, 0])], r: [...(n.rotation ?? [0, 0, 0, 1])], s: [...(n.scale ?? [1, 1, 1])] }));
}

/** chuẩn bị bộ lấy mẫu cho một animation */
export function animationSampler(doc, name) {
  const anim = doc.json.animations.find(a => a.name === name);
  if (!anim) throw Error(`không có animation "${name}"`);
  const channels = anim.channels.map(c => {
    const s = anim.samplers[c.sampler];
    return { node: c.target.node, path: c.target.path, interp: s.interpolation ?? 'LINEAR', input: accessor(doc, s.input), output: accessor(doc, s.output) };
  });
  const duration = Math.max(...channels.map(c => c.input[c.input.length - 1]));
  return {
    duration,
    /** ghi đè pose (bản sao của rest) tại thời điểm time */
    sample(pose, time) {
      for (const c of channels) {
        const n = c.path === 'rotation' ? 4 : 3, inp = c.input, last = inp.length - 1;
        let i = 0; while (i < last && inp[i + 1] <= time) i++;
        const j = Math.min(last, i + 1), span = inp[j] - inp[i], u = span > 0 && c.interp !== 'STEP' ? Math.min(1, Math.max(0, (time - inp[i]) / span)) : 0;
        const pick = k => (c.interp === 'CUBICSPLINE' ? c.output.subarray((k * 3 + 1) * n, (k * 3 + 2) * n) : c.output.subarray(k * n, k * n + n));
        const a = pick(i), b = pick(j);
        const target = c.path === 'rotation' ? pose[c.node].r : c.path === 'translation' ? pose[c.node].t : pose[c.node].s;
        if (c.path === 'rotation') { const q = slerp([...a], [...b], u); for (let k = 0; k < 4; k++) target[k] = q[k]; }
        else for (let k = 0; k < n; k++) target[k] = a[k] + (b[k] - a[k]) * u;
      }
    },
  };
}

/* ---------- toán quaternion / vector (glTF: [x, y, z, w], hệ tay phải) ---------- */
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qinv = q => [-q[0], -q[1], -q[2], q[3]];
export const qnorm = q => { const l = Math.hypot(...q) || 1; return q.map(v => v / l); };
export function qrot(q, v) {
  const p = qmul(qmul(q, [v[0], v[1], v[2], 0]), qinv(q));
  return [p[0], p[1], p[2]];
}
export function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map(v => -v); d = -d; }
  if (d > 0.9995) return qnorm(a.map((v, i) => v + (b[i] - v) * t));
  const th = Math.acos(d), s = Math.sin(th);
  return a.map((v, i) => (v * Math.sin((1 - t) * th) + b[i] * Math.sin(t * th)) / s);
}
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };

/** quaternion từ ma trận cơ sở trực chuẩn (cột x, y, z) */
export function quatFromBasis(x, y, z) {
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
  const tr = m00 + m11 + m22; let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
  return qnorm(q);
}
/** khung trực chuẩn từ trục chính p và trục phụ s */
export function frame(p, s) {
  const x = norm(p), z = norm(cross(x, s)), y = cross(z, x);
  return quatFromBasis(x, y, z);
}

/** world (vị trí + quaternion) của mọi node từ pose cục bộ — giả định scale đều (đúng cho cả hai rig) */
export function worldPose(doc, pose) {
  const n = doc.json.nodes.length, pos = new Array(n), rot = new Array(n), sc = new Array(n);
  const visit = i => {
    if (pos[i]) return;
    const p = doc.parent[i], l = pose[i];
    if (p < 0) { pos[i] = [...l.t]; rot[i] = qnorm([...l.r]); sc[i] = l.s[0]; return; }
    visit(p);
    pos[i] = add(pos[p], qrot(rot[p], scale(l.t, sc[p])));
    rot[i] = qnorm(qmul(rot[p], l.r)); sc[i] = sc[p] * l.s[0];
  };
  for (let i = 0; i < n; i++) visit(i);
  return { pos, rot, sc };
}
