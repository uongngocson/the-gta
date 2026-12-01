/**
 * Phục vụ atlas TP.HCM cho dev/QA (port từ shipper build/droneAtlas.mjs — cùng định dạng với endpoint production
 * /api/drone-map/ của xeomvn.online): manifest gốc + trang con được CẮT ĐỘNG từ tileset.json (≈ 49 MB) thành trang
 * ≤ 3 tầng, tile/XCOL trả gzip có sẵn, danh sách đường dẫn cho phép (chống path traversal), chỉ GET/HEAD.
 */
import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

export function atlasPage(node, key = 'r', depth = 3) {
  const out = { boundingVolume: node.boundingVolume, geometricError: node.geometricError, content: node.content };
  if (node.children?.length) {
    if (depth <= 0) out.childrenPage = `pages/${key}.json`;
    else out.children = node.children.map((child, i) => atlasPage(child, `${key}.${i}`, depth - 1));
  }
  return out;
}

/** directory: atlas (tileset.json, tiles/, collision.json); mapDirectory: gói bản đồ 2D (overview.json, cells/) */
export function createAtlasHandler(directory, mapDirectory, roadsDirectory) {
  let documentPromise;
  const document = () => documentPromise ??= readFile(path.join(directory, 'tileset.json'), 'utf8').then(JSON.parse).catch(e => { documentPromise = undefined; throw e; });
  const pages = new Map();
  return async (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method ?? '')) { res.statusCode = 405; res.end(); return; }
    try {
      const u = new URL(req.url ?? '/', 'http://local.invalid'), page = /^\/pages\/(r(?:\.[0-7]){0,24})\.json$/.exec(u.pathname);
      if (u.pathname === '/manifest.json' || page) {
        const doc = await document();
        const key = page?.[1] ?? 'r'; let body = pages.get(key);
        if (!body) {
          let node = doc.root;
          for (const index of key.split('.').slice(1)) { node = node.children?.[Number(index)]; if (!node) throw Error('PAGE_NOT_FOUND'); }
          body = JSON.stringify(page ? { children: (node.children ?? []).map((child, i) => atlasPage(child, `${key}.${i}`, 2)) } : { asset: doc.asset, root: atlasPage(node), transform: node.transform });
          if (pages.size < 512) pages.set(key, body);
        }
        res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'public,max-age=3600');
        res.end(req.method === 'HEAD' ? undefined : body); return;
      }
      const relative = decodeURIComponent(u.pathname).replace(/^\//, '');
      if (!/^(meta\.json|collision\.json|map\/(overview|cells\/-?\d+_-?\d+)\.json|roads\/(index|-?\d+_-?\d+)\.json|tiles\/[a-zA-Z0-9_./-]+\.(glb|bin|png))$/.test(relative) || relative.includes('..')) throw Error('PATH_NOT_ALLOWED');
      const map = relative.startsWith('map/'), road = relative.startsWith('roads/');
      if ((map && !mapDirectory) || (road && !roadsDirectory)) throw Error('NOT_FOUND');
      const root = await realpath(map ? mapDirectory : road ? roadsDirectory : directory), requested = path.resolve(root, map ? relative.slice(4) : road ? relative.slice(6) : relative);
      if (!requested.startsWith(root + path.sep)) throw Error('PATH_NOT_ALLOWED');
      const gzip = !requested.endsWith('.png') && /gzip/.test(req.headers['accept-encoding'] ?? '');
      let file = requested, compressed = false;
      if (gzip) try { await stat(requested + '.gz'); file += '.gz'; compressed = true; } catch { /* bản không nén */ }
      const resolved = await realpath(file); if (!resolved.startsWith(root + path.sep)) throw Error('PATH_NOT_ALLOWED');
      const info = await stat(resolved); if (!info.isFile()) throw Error('NOT_FOUND');
      const mime = { '.json': 'application/json', '.png': 'image/png', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream' }[path.extname(requested)];
      res.setHeader('content-type', mime ?? 'application/octet-stream'); res.setHeader('content-length', info.size); res.setHeader('vary', 'Accept-Encoding');
      // tile bất biến theo build atlas: cache dài
      res.setHeader('cache-control', relative.startsWith('tiles/') ? 'public,max-age=604800,immutable' : 'public,max-age=3600');
      if (compressed) res.setHeader('content-encoding', 'gzip');
      if (req.method === 'HEAD') res.end(); else createReadStream(resolved).on('error', () => res.destroy()).pipe(res);
    } catch { res.statusCode = 404; res.setHeader('content-type', 'application/json'); res.end('{"error":"ATLAS_UNAVAILABLE"}'); }
  };
}

/** Phục vụ /models/** (chỉ .glb/.json) từ thư viện model của repo — dev; bản build chép đúng các file được dùng. */
export function createModelsHandler(directory) {
  return async (req, res) => {
    try {
      const rel = decodeURIComponent(new URL(req.url ?? '/', 'http://local.invalid').pathname).replace(/^\//, '');
      if (!/^[A-Za-z0-9_./-]+\.(glb|json)$/.test(rel) || rel.includes('..')) throw Error('PATH_NOT_ALLOWED');
      const root = await realpath(directory), file = path.resolve(root, rel);
      if (!file.startsWith(root + path.sep)) throw Error('PATH_NOT_ALLOWED');
      const info = await stat(file);
      res.setHeader('content-type', file.endsWith('.json') ? 'application/json' : 'model/gltf-binary'); res.setHeader('content-length', info.size);
      res.setHeader('cache-control', 'public,max-age=86400');
      createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch { res.statusCode = 404; res.end(); }
  };
}
