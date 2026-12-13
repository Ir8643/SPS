import type { Settings } from "./settings.ts";
import { cardUrl } from "./profile.ts";
import { fmtTime } from "./course.ts";
import { GEAR, MODES, ONESHOT, isRoundMode, PLAYER, weapon, type GearCount, type ModeId, type NetPlayer, type WeaponState } from "@sps/shared";

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class Hud {
  root = $<HTMLDivElement>("#hud");
  private hp = $<HTMLDivElement>("#hp-fill");
  private hpText = $<HTMLDivElement>("#hp-text");
  private ammo = $<HTMLDivElement>("#ammo");
  private wname = $<HTMLDivElement>("#weapon-name");
  private score = $<HTMLDivElement>("#score");
  private feed = $<HTMLDivElement>("#killfeed");
  private center = $<HTMLDivElement>("#center-msg");
  private hit = $<HTMLDivElement>("#hitmarker");
  private cross = $<HTMLDivElement>("#crosshair");
  private dmg = $<HTMLDivElement>("#damage");
  private board = $<HTMLDivElement>("#scoreboard");
  private debug = $<HTMLDivElement>("#debug");
  private scope = $<HTMLDivElement>("#scope");
  private popups = $<HTMLDivElement>("#popups");
  private gearEl = $<HTMLDivElement>("#gear");
  private flashEl = $<HTMLDivElement>("#flash");
  private stunEl = $<HTMLDivElement>("#stun-vignette");
  private flashT = 0;
  private lowhp = $<HTMLDivElement>("#lowhp");
  private medalEl = $<HTMLDivElement>("#medal");
  private medalT = 0;
  private gearKey = "";
  private streakEl = $<HTMLDivElement>("#streak");
  private streakText = "";
  private hitT = 0;
  private dmgT = 0;
  private centerT = 0;

  /** Full health this match (hardcore lowers it). */
  maxHp: number = PLAYER.maxHealth;
  /** Shown after the mode name. */
  tag = "";
  /** Score limit for this match (after the lobby's match length). */
  scoreLimit = 0;

  show(v: boolean) { this.root.style.display = v ? "block" : "none"; document.body.classList.toggle("ingame", v); }

  vitals(hp: number, ws: WeaponState | null) {
    const pct = (Math.max(0, hp) / this.maxHp) * 100;
    this.hp.style.width = `${pct}%`;
    this.hp.style.background = pct > 60 ? "#e5e7eb" : pct > 30 ? "#fbbf24" : "#ef4444";
    this.hpText.textContent = String(Math.max(0, Math.ceil(hp)));
    this.lowhp.style.opacity = pct > 0 && pct < 40 ? String((1 - pct / 40) * (0.75 + Math.sin(performance.now() / 180) * 0.25)) : "0";
    if (!ws) return;
    const w = weapon(ws.loadout[ws.slot] ?? ws.loadout[0]);
    this.wname.textContent = w.name;
    if (w.mode === "melee") this.ammo.innerHTML = "&mdash;";
    else {
      const a = ws.ammo[ws.slot] ?? 0;
      const low = a <= Math.ceil(w.mag * 0.25);
      this.ammo.innerHTML = `<span class="${low ? "low" : ""}">${a}</span><small> / ${ws.reserve[ws.slot] ?? 0}</small>${ws.reload > 0 ? '<div class="reloading">RELOADING</div>' : a === 0 && (ws.reserve[ws.slot] ?? 0) === 0 ? '<div class="reloading">NO AMMO</div>' : ""}`;
    }
  }

  scoreline(mode: ModeId, myTeam: number, teamScore: [number, number], timeLeft: number, me: NetPlayer | undefined, leader: NetPlayer | undefined, alive?: { us: boolean[]; them: boolean[] }, alivePlayers?: number) {
    const info = MODES[mode];
    const m = Math.floor(timeLeft / 60), s = Math.floor(timeLeft % 60).toString().padStart(2, "0");
    if (mode === "infected") {
      this.score.innerHTML = `<div class="mode">${esc(info.name)}${this.tag} &middot; ${m}:${s}</div><div class="teams infected"><span class="${myTeam === 0 ? "us" : "them"}">${teamScore[0]}</span><span class="vs">ALIVE &middot; INFECTED</span><span class="${myTeam === 1 ? "us" : "them"}">${teamScore[1]}</span></div>`;
    } else if (mode === "parkour") {
      this.score.innerHTML = `<div class="mode">${esc(info.name)}${this.tag} &middot; ${m}:${s}</div>`;
    } else if (mode === "oneshot") {
      const lives = me?.level ?? 0;
      const hearts = Array.from({ length: ONESHOT.lives }, (_, i) => `<i class="${i < lives ? "on" : ""}"></i>`).join("");
      this.score.innerHTML = `<div class="mode">${esc(info.name)}${this.tag} &middot; ${m}:${s}</div><div class="teams oneshot"><span class="pips lives" title="lives">${hearts}</span><span class="us" title="kills">${me?.kills ?? 0}</span><span class="vs">${alivePlayers ?? 0} LEFT</span></div>`;
    } else if (isRoundMode(mode) && alive) {
      const ours = teamScore[myTeam as 0 | 1], theirs = teamScore[(1 - myTeam) as 0 | 1];
      const pips = (a: boolean[], cls: string) => `<span class="pips ${cls}">${a.map((x) => `<i class="${x ? "on" : ""}"></i>`).join("")}</span>`;
      this.score.innerHTML = `<div class="mode">${esc(info.name)}${this.tag} &middot; ${m}:${s}</div><div class="teams">${pips(alive.us, "us")}<span class="us">${ours}</span><span class="vs">${this.scoreLimit}</span><span class="them">${theirs}</span>${pips(alive.them, "them")}</div>`;
    } else if (info.teams) {
      const ours = teamScore[myTeam as 0 | 1], theirs = teamScore[(1 - myTeam) as 0 | 1];
      this.score.innerHTML = `<div class="mode">${esc(info.name)}${this.tag} &middot; ${m}:${s}</div><div class="teams"><span class="us">${ours}</span><span class="vs">${this.scoreLimit}</span><span class="them">${theirs}</span></div>`;
    } else {
      this.score.innerHTML = `<div class="mode">${esc(info.name)}${this.tag} &middot; ${m}:${s}</div><div class="teams"><span class="us">${(mode === "juggernaut" ? me?.score : me?.level) ?? 0}</span><span class="vs">${this.scoreLimit}</span><span class="them" title="leader">${(mode === "juggernaut" ? leader?.score : leader?.level) ?? 0}</span></div>`;
    }
  }

  private xhDynamic = true;
  /** Apply the player's crosshair style. */
  styleCrosshair(x: Settings["crosshair"]) {
    styleCrosshair(this.cross, x);
    this.xhDynamic = x.dynamic;
  }

  crosshair(spreadPx: number, hidden: boolean) {
    this.cross.style.setProperty("--gap", `${this.xhDynamic ? Math.max(3, spreadPx) : 5}px`);
    this.cross.style.opacity = hidden ? "0" : "1";
  }

  /** Lethal and tactical counts next to the ammo, and the stun vignette. */
  gear(g: { lethal: GearCount; tactical: GearCount } | null, stun: number) {
    this.stunEl.style.opacity = stun > 0 ? String(Math.min(1, stun)) : "0";
    if (!g) return;
    const key = `${g.lethal.id}${g.lethal.n}${g.tactical.id}${g.tactical.n}`;
    if (key === this.gearKey) return;
    this.gearKey = key;
    const slot = (k: string, c: GearCount) => `<div class="slot ${c.n ? "" : "empty"}"><kbd>${k}</kbd>${esc(GEAR[c.id].name)} <b>${c.n}</b></div>`;
    this.gearEl.innerHTML = slot("G", g.lethal) + slot("Q", g.tactical);
  }

  /** Big banner for multikills and streaks. */
  medal(title: string, sub = "") {
    this.medalEl.innerHTML = `${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ""}`;
    this.medalEl.classList.add("on");
    this.medalT = 1.8;
  }

  /** White-out from a stun blast. */
  flash(amount: number) { this.flashT = Math.max(this.flashT, Math.min(1, amount)); }

  scoped(on: boolean) { this.scope.style.display = on ? "block" : "none"; }

  hitmarker(kill: boolean, head: boolean) {
    this.hitT = 0.25;
    this.hit.className = kill ? "kill" : head ? "head" : "";
    this.hit.style.opacity = "1";
  }

  damage(fromAngle: number | null) {
    this.dmgT = 0.6;
    this.dmg.style.opacity = "1";
    if (fromAngle !== null) this.dmg.style.setProperty("--angle", `${fromAngle}rad`);
  }

  popup(text: string) {
    const el = document.createElement("div");
    el.className = "popup";
    el.textContent = text;
    this.popups.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }

  killfeed(html: string) {
    const el = document.createElement("div");
    el.innerHTML = html;
    this.feed.prepend(el);
    while (this.feed.children.length > 5) this.feed.lastChild?.remove();
    setTimeout(() => el.remove(), 6000);
  }

  /** Death banner with the killer's calling card. */
  killedBy(name: string, source: string, card: string | null) {
    const img = card ? `<img class="killcard" src="${cardUrl(card, name, 0, 360)}" alt="">` : "";
    this.message(`${img}<div>Killed by <b>${esc(name)}</b> &middot; ${esc(source)}</div>`, 3);
  }

  private zoneEl = $<HTMLDivElement>("#zone-status");
  private zoneHtml = "";
  zone(html: string, cls: string) {
    if (html === this.zoneHtml) return;
    this.zoneHtml = html;
    this.zoneEl.innerHTML = html;
    this.zoneEl.className = cls;
    this.zoneEl.hidden = !html;
  }

  private kcEl = $<HTMLDivElement>("#killcam");
  killcam(html: string, on: boolean) {
    this.kcEl.innerHTML = html;
    this.kcEl.hidden = !on;
    document.body.classList.toggle("killcam", on);
  }

  streak(text: string) {
    if (text === this.streakText) return;
    this.streakText = text;
    this.streakEl.textContent = text;
    this.streakEl.hidden = !text;
  }

  message(text: string, seconds = 2) {
    this.center.innerHTML = text;
    this.center.style.opacity = "1";
    this.centerT = seconds;
  }

  scoreboard(show: boolean, mode: ModeId, players: NetPlayer[], names: Map<string, string>, myId: string) {
    this.board.style.display = show ? "block" : "none";
    if (!show) return;
    const teams = MODES[mode].teams;
    const row = (p: NetPlayer) =>
      `<tr class="${p.id === myId ? "me" : ""} ${p.alive ? "" : "dead"}"><td>${esc(names.get(p.id) ?? p.id)}</td><td>${mode === "parkour" ? (p.score ? fmtTime(p.score * 100) : "&mdash;") : teams || mode === "oneshot" || mode === "juggernaut" ? p.score : p.level}</td>${mode === "oneshot" ? `<td>${p.level}</td>` : ""}<td>${p.kills}</td><td>${p.deaths}</td><td>${p.ping || "BOT"}</td></tr>`;
    const head = `<tr><th>Player</th><th>${mode === "parkour" ? "Best" : teams || mode === "oneshot" || mode === "juggernaut" ? "Score" : "Level"}</th>${mode === "oneshot" ? "<th>Lives</th>" : ""}<th>K</th><th>D</th><th>Ping</th></tr>`;
    const sorted = [...players].sort((a, b) => (mode === "parkour" ? (a.score || 1e9) - (b.score || 1e9) : teams || mode === "juggernaut" ? b.score - a.score : b.level - a.level) || b.kills - a.kills);
    if (teams) {
      const t = (n: number) => `<h3 class="team${n}">${n === 0 ? "Blue" : "Red"}</h3><table>${head}${sorted.filter((p) => p.team === n).map(row).join("")}</table>`;
      this.board.innerHTML = t(0) + t(1);
    } else {
      this.board.innerHTML = `<table>${head}${sorted.map(row).join("")}</table>`;
    }
  }

  debugInfo(text: string | null) {
    this.debug.style.display = text === null ? "none" : "block";
    if (text !== null) this.debug.querySelector("pre")!.textContent = text;
  }

  update(dt: number) {
    if ((this.hitT -= dt) <= 0) this.hit.style.opacity = "0";
    if ((this.dmgT -= dt) <= 0) this.dmg.style.opacity = "0";
    else this.dmg.style.opacity = String(Math.min(1, this.dmgT / 0.3));
    if ((this.centerT -= dt) <= 0) this.center.style.opacity = "0";
    this.flashT = Math.max(0, this.flashT - dt * 0.8);
    if (this.medalT > 0 && (this.medalT -= dt) <= 0) this.medalEl.classList.remove("on");
    this.flashEl.style.opacity = String(this.flashT * 0.9);
  }
}

export function styleCrosshair(el: HTMLElement, x: Settings["crosshair"]) {
  el.style.setProperty("--xc", x.color);
  el.style.setProperty("--xl", `${x.size}px`);
  el.style.setProperty("--xt", `${x.thick}px`);
  el.classList.toggle("dot", x.dot);
}
