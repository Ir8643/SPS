import { PAL } from "./palette.ts";
import type { GameMap, NetPlayer } from "@sps/shared";

const SIZE = 168;
/** Meters shown from the centre to the edge. */
const RANGE = 32;

/** Rotating radar in the top-left: map outline, teammates, and enemies who just fired. */
export class Radar {
  readonly canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private base: HTMLCanvasElement;
  private scale: number;

  constructor(private map: GameMap) {
    this.canvas.id = "radar";
    this.canvas.width = this.canvas.height = SIZE * devicePixelRatio;
    this.canvas.style.width = this.canvas.style.height = `${SIZE}px`;
    this.ctx = this.canvas.getContext("2d")!;
    // Pre-draw the whole map top-down at a fixed scale.
    this.scale = (SIZE * devicePixelRatio) / (RANGE * 2);
    const px = Math.ceil(map.half * 2 * this.scale) + 4;
    this.base = document.createElement("canvas");
    this.base.width = this.base.height = px;
    const g = this.base.getContext("2d")!;
    g.fillStyle = "rgba(20, 26, 34, 0.75)";
    g.fillRect(0, 0, px, px);
    const toPx = (v: number) => (v + map.half) * this.scale + 2;
    for (const b of map.boxes) {
      const h = b.max.y - b.min.y;
      if (b.min.y > 3 || h < 0.25) continue;
      g.fillStyle = h > 2.2 ? "rgba(190, 200, 215, 0.75)" : "rgba(150, 160, 175, 0.45)";
      g.fillRect(toPx(b.min.x), toPx(b.min.z), (b.max.x - b.min.x) * this.scale, (b.max.z - b.min.z) * this.scale);
    }
    for (const z of map.zones ?? []) {
      g.fillStyle = z.kind === "fire" ? "rgba(255, 110, 40, 0.6)" : "rgba(90, 200, 255, 0.6)";
      g.fillRect(toPx(z.min.x), toPx(z.min.z), (z.max.x - z.min.x) * this.scale, (z.max.z - z.min.z) * this.scale);
    }
    // Ziplines: thin pale lines.
    for (const z of map.zips ?? []) {
      g.strokeStyle = "rgba(230, 236, 245, 0.8)";
      g.lineWidth = Math.max(1, this.scale * 0.25);
      g.setLineDash([3, 2]);
      g.beginPath();
      g.moveTo(toPx(z.a.x), toPx(z.a.z));
      g.lineTo(toPx(z.b.x), toPx(z.b.z));
      g.stroke();
      g.setLineDash([]);
    }
    // Launch pads: a green dot with a short line toward where they land.
    for (const p of map.pads ?? []) {
      g.strokeStyle = "rgba(92, 242, 181, 0.7)";
      g.lineWidth = Math.max(1, this.scale * 0.35);
      g.beginPath();
      g.moveTo(toPx(p.at.x), toPx(p.at.z));
      g.lineTo(toPx(p.to.x), toPx(p.to.z));
      g.stroke();
      g.fillStyle = "rgba(92, 242, 181, 0.95)";
      g.beginPath();
      g.arc(toPx(p.at.x), toPx(p.at.z), Math.max(2, p.r * this.scale), 0, Math.PI * 2);
      g.fill();
    }
  }

  draw(me: { x: number; z: number; yaw: number }, players: NetPlayer[], myId: string, myTeam: number, teams: boolean, pulse = false, zone: { x: number; z: number; r: number; owner: number } | null = null, cores: Array<{ p: [number, number, number]; team: number }> = [], marks: Array<{ x: number; z: number; enemy: boolean }> = [], sentries: Array<{ p: [number, number, number]; team: number; owner: string }> = [], flags: Array<{ x: number; z: number; r: number; owner: number; contested: boolean }> = []) {
    const c = this.ctx, S = SIZE * devicePixelRatio, k = this.scale;
    c.clearRect(0, 0, S, S);
    c.save();
    c.beginPath();
    c.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = "rgba(10, 14, 20, 0.6)";
    c.fillRect(0, 0, S, S);
    // World -> radar: centre on me, rotate so my facing is up.
    c.translate(S / 2, S / 2);
    c.rotate(me.yaw);
    c.translate(-(me.x + this.map.half) * k - 2, -(me.z + this.map.half) * k - 2);
    c.drawImage(this.base, 0, 0);
    const dot = (x: number, z: number, color: string, r: number) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc((x + this.map.half) * k + 2, (z + this.map.half) * k + 2, r * devicePixelRatio, 0, Math.PI * 2);
      c.fill();
    };
    if (zone) {
      c.strokeStyle = zone.owner === 2 ? "#facc15" : zone.owner === -1 ? "#e5e7eb" : zone.owner === myTeam ? "#60a5fa" : PAL.enemy;
      c.lineWidth = 2 * devicePixelRatio;
      c.beginPath();
      c.arc((zone.x + this.map.half) * k + 2, (zone.z + this.map.half) * k + 2, zone.r * k, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 0.18;
      c.fillStyle = c.strokeStyle;
      c.fill();
      c.globalAlpha = 1;
    }
    // Strongholds points: rings in the holder's colour.
    for (const f of flags) {
      c.strokeStyle = f.contested ? "#facc15" : f.owner === -1 ? "#e5e7eb" : f.owner === myTeam ? "#60a5fa" : PAL.enemy;
      c.lineWidth = 2 * devicePixelRatio;
      c.beginPath();
      c.arc((f.x + this.map.half) * k + 2, (f.z + this.map.half) * k + 2, f.r * k, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 0.18;
      c.fillStyle = c.strokeStyle;
      c.fill();
      c.globalAlpha = 1;
    }
    // Harvest cores as small diamonds.
    for (const core of cores) {
      const x = (core.p[0] + this.map.half) * k + 2, y = (core.p[2] + this.map.half) * k + 2, r = 3.5 * devicePixelRatio;
      c.fillStyle = core.team === myTeam ? "#93c5fd" : PAL.enemy;
      c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.fill();
    }
    // Sentries as small squares; they are loud, so enemy ones always show.
    for (const s of sentries) {
      const x = (s.p[0] + this.map.half) * k + 2, y = (s.p[2] + this.map.half) * k + 2, r = 3 * devicePixelRatio;
      const ours = teams ? s.team === myTeam : s.owner === myId;
      c.fillStyle = ours ? "#93c5fd" : PAL.enemy;
      c.fillRect(x - r, y - r, r * 2, r * 2);
      c.strokeStyle = "rgba(0,0,0,0.6)";
      c.lineWidth = devicePixelRatio;
      c.strokeRect(x - r, y - r, r * 2, r * 2);
    }
    // Team pings as rings.
    for (const m of marks) {
      c.strokeStyle = m.enemy ? PAL.enemy : "#fde047";
      c.lineWidth = 2 * devicePixelRatio;
      c.beginPath();
      c.arc((m.x + this.map.half) * k + 2, (m.z + this.map.half) * k + 2, 5 * devicePixelRatio, 0, Math.PI * 2);
      c.stroke();
    }
    for (const p of players) {
      if (p.id === myId || !p.alive) continue;
      const ally = teams && p.team === myTeam;
      if (ally) dot(p.pos.x, p.pos.z, "#60a5fa", 4);
      else if (p.loud || pulse) dot(p.pos.x, p.pos.z, PAL.enemy, 4.5);
    }
    c.restore();
    if (pulse) {
      // Sweeping ring while a Pulse Scan is live.
      const t = (performance.now() / 1400) % 1;
      c.strokeStyle = `rgba(250, 204, 21, ${0.7 * (1 - t)})`;
      c.lineWidth = 2 * devicePixelRatio;
      c.beginPath();
      c.arc(S / 2, S / 2, (S / 2) * t, 0, Math.PI * 2);
      c.stroke();
    }
    // Me: an arrow pointing up.
    c.fillStyle = "#facc15";
    c.beginPath();
    c.moveTo(S / 2, S / 2 - 7 * devicePixelRatio);
    c.lineTo(S / 2 - 5 * devicePixelRatio, S / 2 + 5 * devicePixelRatio);
    c.lineTo(S / 2 + 5 * devicePixelRatio, S / 2 + 5 * devicePixelRatio);
    c.closePath();
    c.fill();
    c.strokeStyle = "rgba(255,255,255,0.35)";
    c.lineWidth = 2 * devicePixelRatio;
    c.beginPath();
    c.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2);
    c.stroke();
  }
}
