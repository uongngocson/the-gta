/**
 * API bản đồ TP.HCM cho dev/preview (plugin Vite): `GET /navigation-api/?q=<JSON>`.
 * Toàn bộ logic (giao thức + kiểm hợp lệ, danh mục địa điểm, tìm đường, chi nhánh, worker_threads có hàng đợi/timeout)
 * là @vnhcm/authority dùng chung với shipper — xem C:\vn-hcm-platform\docs\ARCHITECTURE.md. Chỉ đọc gói mapgen cục bộ:
 * không database, không cloud, không thay đổi trạng thái chơi; danh mục 300 000 địa điểm không bao giờ gửi về client.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { MapWorker, createMapHttpHandler, DEFAULT_GRAPH, DEFAULT_PLACES } from '@vnhcm/authority';

export function navigationAssets(atlas) {
  let worker = null;
  const backend = {
    query(q) {
      if (!atlas || !existsSync(path.join(atlas, DEFAULT_PLACES)) || !existsSync(path.join(atlas, DEFAULT_GRAPH))) return Promise.reject(Error('MAP_PLACES_UNAVAILABLE'));
      worker ??= new MapWorker({ dataRoot: atlas }, { maxPending: 24, timeoutMs: 30_000 });
      return worker.query(q);
    },
  };
  const handler = createMapHttpHandler(backend);
  const close = () => { const w = worker; worker = null; void w?.close(); };
  const mount = server => { server.middlewares.use('/navigation-api', handler); server.httpServer?.once('close', close); };
  return { name: 'vn-navigation-data', configureServer: mount, configurePreviewServer: mount };
}
