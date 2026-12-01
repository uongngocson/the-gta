import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {HcmCityMap} from '@vnhcm/map-react';
import '@vnhcm/map-react/hcm-map.css';
import {activateMap,gtaMapHost,useUi} from './mapSession';
import type { NavigationSource, NavigationRoute } from './types';
interface Props{source:NavigationSource;navigation:NavigationRoute|null;onNavigation(value:NavigationRoute|null):void;onClose():void}
/** Bản đồ thành phố = UI dùng chung của shipper (@vnhcm/map-react) trong hộp thoại gốc; game tạm dừng khi mở. */
export function CityMap({source,navigation,onNavigation,onClose}:Props){
 const notice=useUi(state=>state.notice);
 const dialog=useRef<HTMLDialogElement>(null),[prepared,setPrepared]=useState(false);
 useLayoutEffect(()=>{activateMap(source,onNavigation,navigation);setPrepared(true);},[source,onNavigation,navigation]);
 useEffect(()=>{const el=dialog.current;if(el&&!el.open)el.showModal();return()=>{if(el?.open)el.close();};},[]);
 return <dialog ref={dialog} className="hcm-map-modal" role="presentation" onCancel={event=>{event.preventDefault();onClose();}} onKeyDown={event=>event.stopPropagation()}>{prepared&&<HcmCityMap host={gtaMapHost()} onClose={onClose}/>}{notice&&<div className="hcm-query-notice" role="status">{notice}</div>}</dialog>;
}
