/**
 * Đời sống đô thị quanh người chơi trên toàn TP.HCM: mạng đường stream theo ô, giao thông (ô tô/buýt/tải + xe máy có
 * người lái), người đi bộ trên vỉa hè/hẻm, hồ sơ NPC + hội thoại + giọng nói cắm-rút.
 * Tách khỏi GameRuntime để dễ bảo trì: runtime chỉ gọi create / update / interact / dispose.
 */
import type { AbstractMesh, Scene } from '@babylonjs/core';
import type { QualityTier } from '@vn/engine';
import { RoadNetwork } from '@vn/world';
import { CharacterLibrary, type HumanMeta } from '@vn/character';
import { TrafficRenderer, TrafficSim, type VehicleIndex } from '@vn/traffic';
import { Clearance, type SolidProbe } from '@vn/world';
import { BarkDialogue, ConversationService, CrowdRenderer, NpcDirectory, PedestrianSim, SilentVoiceProvider, WebSpeechVoiceProvider, type NpcProfile, type PathSeg, type Pedestrian } from '@vn/npc';

export interface LifeBudget { traffic: number; peds: number; visiblePeds: number; carModels: number; riderCombos: number }
export const LIFE_BUDGETS: Record<QualityTier, LifeBudget> = {
  low: { traffic: 50, peds: 24, visiblePeds: 3, carModels: 5, riderCombos: 3 },
  medium: { traffic: 80, peds: 36, visiblePeds: 4, carModels: 7, riderCombos: 4 },
  high: { traffic: 110, peds: 44, visiblePeds: 6, carModels: 9, riderCombos: 5 },
  ultra: { traffic: 160, peds: 64, visiblePeds: 10, carModels: 12, riderCombos: 6 },
};
export interface Subtitle { name: string; occupation: string; text: string }

interface OptimizedIndex extends VehicleIndex { humans: HumanMeta[] }

export class WorldLife {
  readonly roads: RoadNetwork;
  readonly directory = new NpcDirectory();
  readonly conversation: ConversationService;
  private chars: CharacterLibrary;
  private traffic!: TrafficSim; private trafficView!: TrafficRenderer;
  private peds!: PedestrianSim; private crowd!: CrowdRenderer;
  private crowdModels: HumanMeta[] = [];
  private obstacleBuf: { x: number; z: number; r: number }[] = [];
  private talking: Pedestrian | null = null;
  onSubtitle: (s: Subtitle | null) => void = () => {};

  constructor(private readonly scene: Scene, atlasBase: string, frameX: number, frameZ: number, private readonly budget: LifeBudget, voiceEnabled: boolean,
    /** QA: tắt từng phần để đo chi phí */ private readonly parts = { traffic: true, crowd: true, chars: true }) {
    this.roads = new RoadNetwork(atlasBase, frameX, frameZ);
    this.chars = new CharacterLibrary(scene);
    const voice = voiceEnabled && WebSpeechVoiceProvider.available() ? new WebSpeechVoiceProvider() : new SilentVoiceProvider();
    this.conversation = new ConversationService(voice, new BarkDialogue());
    this.conversation.events.on('say', e => this.onSubtitle({ name: e.npc.name, occupation: e.npc.occupation, text: e.text }));
    this.conversation.events.on('end', () => { this.onSubtitle(null); if (this.talking) { this.talking.state = 'walk'; this.talking.timer = 6; this.talking = null; } });
  }

  private removeCaster: ((m: AbstractMesh) => void) | null = null;
  async load(extraPaths: PathSeg[], addCaster: (m: AbstractMesh) => void, progress: (f: number) => void, seed: number, removeCaster?: (m: AbstractMesh) => void): Promise<void> {
    this.removeCaster = removeCaster ?? null;
    const index = await (await fetch('/assets/optimized/index.json')).json() as OptimizedIndex;
    // đám đông: người lớn đa dạng + vài nghề đặc trưng; trẻ em ít
    const pick = (re: RegExp, n: number) => index.humans.filter(h => re.test(h.id)).slice(0, n);
    this.crowdModels = [...pick(/^male-adult/, 4), ...pick(/^female-adult/, 4), ...pick(/^delivery/, 1), ...pick(/^police-male/, 1), ...pick(/^chef/, 1), ...pick(/child/, 1)];
    if (this.parts.chars) await this.chars.preload(this.crowdModels);
    progress(.35);
    const riders = this.crowdModels.filter(h => /adult|delivery/.test(h.id));
    if (!this.parts.traffic) { this.budget.traffic = 0; this.budget.riderCombos = 0; this.budget.carModels = 0; }
    if (!this.parts.crowd) { this.budget.peds = 0; this.budget.visiblePeds = 0; }
    this.trafficView = await TrafficRenderer.create(this.scene, { index, baseUrl: '/assets/optimized/', characters: this.chars, riders, cap: this.budget.traffic,
      maxCarModels: this.budget.carModels, riderCombos: this.budget.riderCombos, seed, onProgress: f => progress(.35 + f * .45) });
    for (const m of this.trafficView.casters()) addCaster(m);
    this.traffic = new TrafficSim(this.roads, this.trafficView.types, { cap: this.budget.traffic, rMin: 60, rMax: 230, rDespawn: 270, density: 1 }, seed);
    this.peds = new PedestrianSim(this.roads, { cap: this.budget.peds, rMin: 18, rMax: 95, rDespawn: 105 }, this.crowdModels.length, seed ^ 0x5bd1);
    this.peds.extra = extraPaths;
    this.crowd = new CrowdRenderer(this.scene, this.chars, this.crowdModels, this.budget.visiblePeds, this.budget.peds);
    this.crowd.shadows = { add: addCaster, remove: m => this.removeCaster?.(m) };
    if (this.parts.crowd) { await this.crowd.warm(1); await this.crowd.bakeFar(); }
    // khởi động shader: màn tải gọi scene.whenReadyAsync() rồi endWarmup()
    this.trafficView.warmup(); if (this.parts.crowd) this.crowd.warmup();
    progress(1);
  }
  /** gọi sau scene.whenReadyAsync() của màn tải */
  endWarmup(): void { this.crowd?.endWarmup(); }
  private clearance: Clearance | null = null;
  /**
   * Gắn dữ liệu va chạm thật của thế giới (XCOL + khu chi tiết): tuyến đi bộ/đoạn đường xuyên khối nhà bị cắt bỏ,
   * NPC bám mặt đất vẽ. `floor` = WalkWorld.floor (null = vật cản/nước), `ready` = dữ liệu ô đã có.
   */
  attachWorld(walk: { ready(x: number, z: number, r?: number): boolean; floor(x: number, z: number, y: number, r: number): number | null; detailed(x: number, z: number): boolean }): void {
    const probe: SolidProbe = (x, z, y, r) => walk.ready(x, z, r) ? walk.floor(x, z, y, r) === null : null;
    this.clearance = new Clearance(probe);
    this.peds.clearance = this.clearance; this.traffic.clearance = this.clearance;
    this.peds.solid = (x, z, y) => walk.ready(x, z, .25) && walk.floor(x, z, y + .3, .25) === null;
    // độ cao: mặt đường/vỉa hè vẽ (roads pack) nếu khớp va chạm trong 25 cm, ngược lại theo va chạm (hẻm, bậc, sàn gỗ)
    this.peds.ground = (x, z, y) => {
      const f = walk.ready(x, z, .2) ? walk.floor(x, z, y + .4, .2) : null, sf = walk.detailed(x, z) ? null : this.roads.surfaceAt(x, z);
      if (f === null) return sf; return sf !== null && sf > f && sf - f < .25 ? sf : f;
    };
  }
  surfaceAt(x: number, z: number): number | null { return this.roads.surfaceAt(x, z); }
  /** chờ mạng đường quanh điểm xuất phát */
  async prime(x: number, z: number, timeoutMs = 8000): Promise<void> {
    const t0 = performance.now();
    this.roads.want(x, z, 600);
    while ((this.roads.pending || !this.roads.ready(x, z)) && performance.now() - t0 < timeoutMs) { await new Promise(r => setTimeout(r, 80)); this.roads.want(x, z, 600); }
  }

  private view = { x: 0, z: 0, fx: 0, fz: 1 };
  update(dt: number, px: number, pz: number, originX: number, originZ: number, camX: number, camZ: number, fwdX = 0, fwdZ = 0): void {
    this.roads.want(px, pz, 600);
    const fl = Math.hypot(fwdX, fwdZ) || 1; this.view.x = camX; this.view.z = camZ; this.view.fx = fwdX / fl; this.view.fz = fwdZ / fl;
    this.traffic.view = this.view; this.peds.view = this.view;
    this.clearance?.process(dt, .7); // kiểm tra va chạm tuyến theo ngân sách ≤ 0,7 ms/frame
    // vật cản cho xe: người chơi + người đi bộ gần
    this.obstacleBuf.length = 0; this.obstacleBuf.push({ x: px, z: pz, r: .4 });
    for (const p of this.peds.peds) if (Math.abs(p.x - px) < 60 && Math.abs(p.z - pz) < 60) this.obstacleBuf.push({ x: p.x, z: p.z, r: .35 });
    this.traffic.obstacles = this.obstacleBuf;
    this.traffic.update(dt, px, pz);
    this.trafficView.update(this.traffic, originX, originZ, camX, camZ, fwdX, fwdZ);
    this.peds.update(dt, px, pz);
    this.crowd.update(dt, this.peds, originX, originZ, camX, camZ, key => this.conversation.mouth(key));
    if (this.talking && Math.hypot(this.talking.x - px, this.talking.z - pz) > 6) this.conversation.cancel();
  }
  /**
   * Va chạm người chơi với xe/người: chỉ chặn bước đi LÀM TĂNG chồng lấn — đang bị chồng (NPC áp sát, xe dừng sát)
   * thì vẫn được bước ra ⇒ không bao giờ kẹt cứng.
   */
  blockedMove(fromX: number, fromZ: number, toX: number, toZ: number, r: number): boolean {
    if (!this.traffic) return false;
    return (this.traffic.blocked(toX, toZ, r) && !this.traffic.blocked(fromX, fromZ, r - .05))
      || this.peds.blockedMove(fromX, fromZ, toX, toZ, r);
  }
  /** NPC có thể nói chuyện trước mặt người chơi */
  talkable(px: number, pz: number, yaw: number): { ped: Pedestrian; profile: NpcProfile } | null {
    const ped = this.peds.nearest(px, pz, 2.4, yaw); if (!ped) return null;
    const model = this.crowdModels[ped.model]!;
    return { ped, profile: this.directory.ensure(ped.key, model) };
  }
  interact(px: number, pz: number, yaw: number, hour: number): NpcProfile | null {
    if (this.conversation.current) { this.conversation.cancel(); return null; }
    const t = this.talkable(px, pz, yaw); if (!t) return null;
    t.ped.state = 'talk'; this.talking = t.ped;
    void this.conversation.start(t.profile, { hour, playerName: 'Bạn' });
    return t.profile;
  }
  stats(): { vehicles: number; peds: number; pedsVisible: number; roads: number } {
    return { vehicles: this.traffic?.count ?? 0, peds: this.peds?.peds.length ?? 0, pedsVisible: this.crowd?.visible ?? 0, roads: this.roads.segs.filter(s => s?.alive).length };
  }
  dispose(): void { this.conversation.cancel(); this.trafficView?.dispose(); this.crowd?.dispose(); }
}
