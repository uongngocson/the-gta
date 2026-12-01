/**
 * Phiên bản đồ của GTA = adapter MapHost cho UI bản đồ dùng chung @vnhcm/map-react (vn-hcm-platform
 * docs/ARCHITECTURE.md §6). Khi mở bản đồ, game tạm dừng: ảnh chụp tư thế/giờ được chốt một lần (activateMap).
 * Danh mục địa điểm và tuyến đường hỏi máy chủ `/navigation-api` (@vnhcm/authority trong plugin Vite).
 */
import { create } from 'zustand';
import { BranchIndex, decodeBranchPack } from '@vnhcm/venues';
import type { MapHost, MapHostState } from '@vnhcm/map-react';
import type { Route } from '@vnhcm/routing';
import type { PlacesQuery, PlacesAnswer } from '@vnhcm/places';
import type { NavigationPose, NavigationSource, NavigationRoute } from './types';
import { hcmMapData } from './mapData';

interface Session { pose: NavigationPose | null; waypoint: string | null; route: Route | null; notice: string | null; toast(text: string): void }
let timer: ReturnType<typeof setTimeout> | undefined;
export const useUi = create<Session>(set => ({
  pose: null, waypoint: null, route: null, notice: null,
  toast: text => { clearTimeout(timer); set({ notice: text }); timer = setTimeout(() => set({ notice: null }), 4000); },
}));

let activeSource: NavigationSource | null = null, notify: ((n: NavigationRoute | null) => void) | null = null, routeRequest = 0;
export function activateMap(source: NavigationSource, onNavigation: (n: NavigationRoute | null) => void, current: NavigationRoute | null) {
  activeSource = source; notify = onNavigation;
  useUi.setState({ pose: source.getNavigationPose(), waypoint: current?.destination.id ?? null, route: current?.route ?? null });
}

async function request<T>(query: unknown): Promise<T> {
  const response = await fetch(`/navigation-api/?q=${encodeURIComponent(JSON.stringify(query))}`);
  if (!response.ok) throw Error('MAP_QUERY_UNAVAILABLE');
  return response.json() as Promise<T>;
}

async function setWaypoint(id: string | null): Promise<boolean> {
  const serial = ++routeRequest;
  if (!id) { useUi.setState({ route: null, waypoint: null }); notify?.(null); return true; }
  const pose = activeSource?.getNavigationPose(); if (!pose) return false;
  try {
    const answer = await request<{ route: Route | null; destination: NavigationRoute['destination'] }>({ kind: 'route', id, x: pose.x, z: pose.z });
    if (serial !== routeRequest) return false;
    if (!answer.route) { useUi.getState().toast('Chưa tìm được tuyến đường tới điểm này.'); return false; }
    useUi.setState({ route: answer.route, waypoint: id }); notify?.({ route: answer.route, destination: answer.destination });
    return true;
  } catch {
    if (serial === routeRequest) useUi.getState().toast('Chưa tải được tuyến đường. Vui lòng thử lại.');
    return false;
  }
}

let branches: Promise<BranchIndex> | null = null;
/** Gói 534 chi nhánh (@vnhcm/venues, ~130 KB): chunk JSON riêng, tải lười một lần khi mở bản đồ — không qua máy chủ. */
const loadBranches = () => branches ??= import('@vnhcm/venues/data/branches.json')
  .then(m => new BranchIndex(decodeBranchPack(m.default))).catch((e: unknown) => { branches = null; throw e; });

let cache: { pose: unknown; waypoint: unknown; route: unknown; state: MapHostState | null } | null = null;
/** ảnh chụp ổn định cho useSyncExternalStore */
function getState(): MapHostState | null {
  const { pose, waypoint, route } = useUi.getState();
  if (cache && cache.pose === pose && cache.waypoint === waypoint && cache.route === route) return cache.state;
  const state: MapHostState | null = pose ? { player: { x: pose.x, z: pose.z, yaw: pose.yaw }, worldMinute: pose.hour * 60, waypoint, route, blocked: false } : null;
  cache = { pose, waypoint, route, state };
  return state;
}

let host: MapHost | null = null;
export function gtaMapHost(): MapHost {
  return host ??= {
    data: hcmMapData(),
    savedPlacesKey: 'vn.navigation.savedPlaces',
    subscribe: listener => useUi.subscribe(listener),
    getState,
    mapPlaces: (query: PlacesQuery) => request<PlacesAnswer>({ ...query, worldMinute: ((h?: number) => h === undefined ? undefined : h * 60)(useUi.getState().pose?.hour) }),
    setWaypoint,
    toast: text => useUi.getState().toast(text),
    loadBranches,
  };
}

/** Drop the UI's reference to the disposed runtime when leaving gameplay. */
export function disposeMapSession() {
  routeRequest++; activeSource = null; notify = null; clearTimeout(timer); timer = undefined;
  useUi.setState({ pose: null, waypoint: null, route: null, notice: null });
}
