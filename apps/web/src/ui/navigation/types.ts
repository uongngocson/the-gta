/**
 * Kiểu RIÊNG của GTA cho bản đồ/điều hướng. Kiểu dữ liệu bản đồ dùng chung (MapPlace, PlaceDetail, Route, BranchIndex…)
 * lấy từ @vnhcm/* (vn-hcm-platform) — không định nghĩa lại ở đây.
 */
import type { MapPlace } from '@vnhcm/core';
import type { Route } from '@vnhcm/routing';

/** vị trí/hướng/tốc độ người chơi và giờ trong game — nguồn: GameRuntime */
export interface NavigationPose { x: number; z: number; yaw: number; speed: number; hour: number }
export interface NavigationSource { getNavigationPose(): NavigationPose | null }
export interface Waypoint { x: number; z: number; label: string }
/** tuyến đang dẫn và điểm đến của nó */
export interface NavigationRoute { route: Route; destination: MapPlace }
