import { lazy, Suspense, memo, useCallback, useEffect, useState } from 'react';
import type { NavigationSource, NavigationRoute } from './types';
import { MinimapPanel } from './MinimapPanel';
const CityMap = lazy(() => import('./CityMap').then(module => ({default:module.CityMap})));
import { MapIcon } from './MapIcon';
import { useUi, disposeMapSession } from './mapSession';
import './navigation.css';

interface Props { source: NavigationSource; expanded: boolean; active: boolean; onExpandedChange(open: boolean): void }
function preference(key: string, fallback: string): string {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function persist(key: string, value: string): void { try { localStorage.setItem(key, value); } catch { /* session only */ } }

/** The map is a UI consumer. Its camera and pin state never write into the simulation. */
export const NavigationHud = memo(function NavigationHud({ source, expanded, active, onExpandedChange }: Props) {
  const [folded, setFolded] = useState(() => preference('vn.navigation.folded', 'false') === 'true');
  const [mode, setMode] = useState<'north' | 'heading'>(() => preference('vn.navigation.mode', 'heading') === 'north' ? 'north' : 'heading');
  const [navigation, setNavigation] = useState<NavigationRoute | null>(null);
  const notice = useUi(state => state.notice);
  useEffect(() => () => disposeMapSession(), []);
  const close = useCallback(() => onExpandedChange(false), [onExpandedChange]);
  const open = useCallback(() => onExpandedChange(true), [onExpandedChange]);
  useEffect(() => {
    if (!active) return;
    const key = (event: KeyboardEvent) => {
      const text = event.target instanceof HTMLElement && !!event.target.closest('input, textarea, select, [contenteditable="true"]');
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || text && event.code !== 'Escape') return;
      if (event.code === 'KeyM') {
        event.preventDefault(); event.stopImmediatePropagation(); onExpandedChange(!expanded);
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [active, expanded, onExpandedChange]);
  const fold = () => { setFolded(true); persist('vn.navigation.folded', 'true'); };
  const unfold = () => { setFolded(false); persist('vn.navigation.folded', 'false'); };
  const toggleMode = () => setMode(value => { const next = value === 'north' ? 'heading' : 'north'; persist('vn.navigation.mode', next); return next; });
  if (!active) return null;
  return <>
    {!expanded && (folded ? <button type="button" className="nav-map-fab" aria-label="Hiện bản đồ nhỏ" aria-expanded={false}
      onClick={unfold} onKeyDown={event => event.stopPropagation()}><MapIcon /><span>BẢN ĐỒ</span>{navigation && <i aria-label="Có điểm đánh dấu" />}</button>
      : <MinimapPanel source={source} mode={mode} waypoint={navigation ? {x:navigation.destination.x,z:navigation.destination.z,label:navigation.destination.name} : null} route={navigation?.route ?? null} onOpen={open} onFold={fold} onMode={toggleMode} />)}
    {notice && <div className="nav-notice" role="status">{notice}</div>}
    {expanded && <Suspense fallback={null}><CityMap source={source} navigation={navigation} onNavigation={setNavigation} onClose={close} /></Suspense>}
  </>;
});
