import { useEffect, useRef, useState } from 'react';
import { NavigationCamera, describePoint, renderHcmMap } from '@vnhcm/map2d';
import { hcmMapData } from './mapData';
import { routeReadout, formatRouteDistance, formatRouteTime } from '@vnhcm/routing';
import { MapIcon } from './MapIcon';
import type { NavigationSource, Waypoint } from './types';
import type { Route } from '@vnhcm/routing';

interface Props { source: NavigationSource; mode: 'north' | 'heading'; waypoint: Waypoint | null; route: Route | null; onOpen(): void; onFold(): void; onMode(): void }

/** A bounded 2D overlay: at most 10 paints/s, no stationary paints, no 3D camera or render target. */
export function MinimapPanel({ source, mode, waypoint, route, onOpen, onFold, onMode }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), north = useRef<HTMLSpanElement>(null), travel = useRef<HTMLSpanElement>(null), scaleBar = useRef<HTMLSpanElement>(null);
  const [location, setLocation] = useState({ street: 'TP. Hồ Chí Minh', area: 'Khám phá tự do' });
  const [mapState, setMapState] = useState<'loading' | 'ready' | 'error'>('loading');
  const data = hcmMapData();
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const camera = new NavigationCamera(), reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let active = true, timer: ReturnType<typeof setTimeout>, width = 0, height = 0, stamp = '', last = performance.now();
    let lastLabel = 0, labelX = Infinity, labelZ = Infinity, labelRevision = -1, paints = 0, routeHint = 0;
    const state = () => setMapState(data.error ? 'error' : data.overview ? 'ready' : 'loading');
    const unsubscribe = data.subscribe(state); state();
    const observer = new ResizeObserver(([entry]) => { if (entry) { width = entry.contentRect.width; height = entry.contentRect.height; stamp = ''; } });
    observer.observe(cv);
    const tick = () => {
      if (!active) return;
      let duration = 0;
      if (!document.hidden && width > 0 && height > 0) {
        const pose = source.getNavigationPose(), now = performance.now();
        if (pose && [pose.x, pose.z, pose.yaw, pose.speed].every(Number.isFinite)) {
          const view = camera.update(pose, mode, (now - last) / 1000, reduced.matches);
          const dark = pose.hour >= 19 || pose.hour < 5.5;
          const next = `${view.x.toFixed(2)}:${view.z.toFixed(2)}:${view.scale.toFixed(3)}:${view.bearing?.toFixed(3)}:${pose.yaw.toFixed(3)}:${data.revision}:${devicePixelRatio}:${dark}`;
          if (next !== stamp) {
            const started = performance.now();
            renderHcmMap(cv, { width, height }, view, data, { player: pose, compact: true, dark, game: true, destination: waypoint, route: route?.polyline });
            duration = performance.now() - started; stamp = next; paints++;
            if (scaleBar.current) scaleBar.current.style.width = String(50 * view.scale) + 'px';
            if (north.current) north.current.style.transform = `rotate(${-(view.bearing ?? 0)}rad)`;
            if (import.meta.env.DEV) { cv.dataset.paints = String(paints); cv.dataset.paintMs = duration.toFixed(3); }
          }
          if (route && travel.current) {const nav=routeReadout(route,pose,routeHint);routeHint=nav.index;travel.current.textContent=formatRouteDistance(nav.remainingM)+' · '+formatRouteTime(nav.etaSec);}
          else if (travel.current) travel.current.textContent = waypoint ? formatRouteDistance(Math.hypot(waypoint.x - pose.x, waypoint.z - pose.z)) : pose.speed > 4 ? 'ĐANG CHẠY' : pose.speed > .2 ? 'ĐANG DI CHUYỂN' : 'ĐI BỘ';
          if (now - lastLabel >= 1000 && (Math.hypot(pose.x - labelX, pose.z - labelZ) > 15 || labelRevision !== data.revision)) {
            const point = describePoint(data, pose.x, pose.z);
            setLocation(previous => { const street = point.street ?? 'TP. Hồ Chí Minh', area = point.area ?? 'Khám phá tự do'; return previous.street === street && previous.area === area ? previous : { street, area }; });
            lastLabel = now; labelX = pose.x; labelZ = pose.z; labelRevision = data.revision;
          }
        }
        last = now;
      }
      timer = setTimeout(tick, duration > 4 ? 200 : 100);
    };
    tick();
    return () => { active = false; clearTimeout(timer); observer.disconnect(); unsubscribe(); };
  }, [source, mode, waypoint, route, data]);
  return <section className="nav-radar nav-radar--round" aria-label="Bản đồ thu nhỏ TP.HCM" data-mode={mode} onKeyDown={event => event.stopPropagation()}>
    <div className="nav-radar-drawing">
      <canvas ref={canvas} role="img" aria-label="Đường phố, sông, công viên, vị trí và hướng nhân vật" />
      <span className="nav-compass" aria-hidden="true"><span ref={north}>N<span>▲</span></span></span>
      {mapState !== 'ready' && <div className="nav-map-status" role="status">{mapState === 'loading' ? 'Đang tải bản đồ…' : <><span>Chưa tải được bản đồ</span><button type="button" onClick={() => void data.load()}>Thử lại</button></>}</div>}
      <span ref={scaleBar} className="nav-map-scale" aria-hidden="true">50 m</span>
      {mapState === 'ready' && <button type="button" className="nav-circle-hit" aria-label="Mở bản đồ thành phố" aria-keyshortcuts="M" onClick={onOpen} />}
    </div>
    <footer className="nav-radar-footer">
      <button className="nav-round-title" type="button" onClick={onOpen}><span>{location.street}</span><MapIcon/><kbd>M</kbd></button>
      <div className="nav-round-actions" role="group" aria-label="Điều khiển bản đồ nhỏ">
        <button className="nav-icon-button" type="button" onClick={onMode} aria-label={mode === 'north' ? 'Đổi sang bản đồ theo hướng nhân vật' : 'Đổi sang bản đồ hướng Bắc'} title={mode === 'north' ? 'Bắc ở trên' : 'Theo hướng nhân vật'} aria-pressed={mode === 'north'}>
          {mode === 'north' ? <span>B</span> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 7 18-7-4-7 4z"/></svg>}
        </button>
        <button className="nav-icon-button" type="button" onClick={onFold} aria-label="Thu gọn bản đồ nhỏ" title="Thu gọn bản đồ"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
      </div>
      {waypoint && <div className="nav-route-summary"><span className="nav-location-dot"/><span className="nav-location-label">{waypoint.label}</span><span ref={travel} className="nav-travel"/></div>}
    </footer>
  </section>;
}
