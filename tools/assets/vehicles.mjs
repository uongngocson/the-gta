/**
 * Danh mục xe dùng trong game: chỉ lấy model "chuyên nghiệp" (tả thực, đúng tỉ lệ) từ thư viện vehicles-200, phân lớp
 * theo vai trò giao thông TP.HCM, kèm thông số chuẩn hoá. Dữ liệu khảo sát: assets/catalog/audit.json.
 * Model Kenney/polyfork/airport/military/space bị loại (đồ chơi low-poly, thiếu texture ngoài, hoặc sai bối cảnh).
 */
/** lớp giao thông: chiều dài chuẩn (m) để sửa đơn vị/tỉ lệ, kiểu dáng để đoán đầu xe, tỉ trọng xuất hiện */
export const CLASSES = {
  scooter: { length: 1.9, shape: 'two-wheel', weight: 0, lanes: 'edge' },  // xe máy do pipeline rider sinh riêng
  car: { length: 4.5, shape: 'car', weight: 0.55 },
  suv: { length: 4.7, shape: 'car', weight: 0.15 },
  van: { length: 5.3, shape: 'car', weight: 0.1 },
  minibus: { length: 4.3, shape: 'car', weight: 0.06 },
  bus: { length: 12.2, shape: 'box', weight: 0.06 },
  truck: { length: 6.5, shape: 'car', weight: 0.05 },
  ambulance: { length: 5.6, shape: 'car', weight: 0.03 },
};

const pack2 = n => `sim-sim-models-pack2-${n}.glb`, pack1 = n => `sim-sim-models-pack1-id-${n}.glb`;
/** [file, lớp, ghi chú] — đầu xe được tự đoán; `flip` sửa khi đoán sai (kiểm bằng ảnh QA) */
export const VEHICLES = [
  [pack2('generic-sedan-1990'), 'car'], [pack2('generic-sedan-1991'), 'car'], [pack2('generic-sedan-1994'), 'car'],
  [pack2('generic-sedan-1995'), 'car'], [pack2('generic-sedan-1998'), 'car'], [pack2('generic-sedan-1999'), 'car'],
  [pack2('generic-sedan-2003'), 'car'], [pack2('generic-hatchback-2007'), 'car'], [pack2('generic-hatchback-2011'), 'car'],
  [pack2('toyota-corolla-2014'), 'car'], [pack2('tesla-model3-2017'), 'car'], [pack2('honda-prelude-1983'), 'car'],
  [pack2('audi-tt-2014-roadster'), 'car'], [pack2('nissan-350z-2003'), 'car'], [pack2('nissan-skyline-gtr-1989'), 'car'],
  [pack2('mercedes-sl65amg-2008-black'), 'car'],
  [pack2('audi-q7-2015'), 'suv'], [pack2('bmw-x4-2014'), 'suv'], [pack2('dacia-duster-2010'), 'suv'],
  [pack2('mercedes-g-class-2008'), 'suv'], [pack2('generic-suv-1965'), 'suv'], [pack1('toyota-avanza'), 'suv'],
  [pack2('fiat-ducato-2014'), 'van'], [pack2('mercedes-sprinter-2006'), 'van'], [pack2('generic-van-1992'), 'van'],
  [pack1('angkot-dki'), 'minibus'],
  [pack1('bus-ecolin'), 'bus'], [pack1('jetbus'), 'bus'],
  [pack1('ambulans'), 'ambulance'],
  ['axis-2018-ford-f-150-raptor.glb', 'truck'],
  ['auto-bmw-m3-e30.glb', 'car'], ['axis-mazda-rx-7-car.glb', 'car'],
].map(([file, cls, flip]) => ({ file, cls, flip: !!flip }));

/** xe tay ga dùng cho đám đông xe máy (có người lái do runtime ghép) — biến thể màu bằng xoay hue texture */
export const SCOOTERS = [{ file: pack1('honda-vario'), variants: [0, 140, 215, 330] }];
