import "./style.css";
import {
  PERKS, PERK_TIERS, validPerks, type PerkId,
  GEAR, LETHAL_IDS, TACTICAL_IDS, type GearId, type LethalId, type TacticalId,
  MAPS, MAP_IDS, MODES, MODE_IDS, MODE_GROUPS, MUTATORS, MUTATOR_IDS, type Mutator, modeLimits, MATCH_LENGTHS, type MatchLength, PRIMARY_IDS, SECONDARY_IDS, WEAPONS, closeTtk, weapon,
  sourceName, type KillSource, type LobbyState, type TimeOfDay, type BotSkill, type ModeId, type MapId, type MatchResult, type ServerMessage, type WeaponId,
} from "@sps/shared";
import { Sfx } from "./audio.ts";
import { Music } from "./music.ts";
import { ACTIONS, RESERVED, keyName, type Action } from "./keybinds.ts";
import { setColorblind } from "./palette.ts";
import { accessToken, ensureProfile, initAuth, leaderboard, refreshSession, sendMagicLink, signOut, type Account } from "./auth.ts";
import { Game } from "./game.ts";
import { loadAssets } from "./assets.ts";
import { announcer } from "./announcer.ts";
import { Hud, styleCrosshair } from "./hud.ts";
import { Connection } from "./net.ts";
import { MenuBackdrop } from "./backdrop.ts";
import { GunPreview, gunStats, type ClassSlot } from "./armory.ts";
import { CAMOS, camoHow, camoSwatch, camoUnlocked } from "./camo.ts";
import { TOUCH } from "./touch.ts";
import { IS_IOS, resolveQuality } from "./quality.ts";
document.body.classList.toggle("touch", TOUCH);
// iOS: sound and speech only start from a user gesture; pinch-zoom gestures would fight the controls.
let audioReady = false;
const unlockAudio = () => { sfx.unlock(); announcer.unlock(); audioReady = true; if (!game) music.play("menu"); removeEventListener("pointerdown", unlockAudio); removeEventListener("keydown", unlockAudio); };
addEventListener("pointerdown", unlockAudio);
addEventListener("keydown", unlockAudio);
for (const ev of ["gesturestart", "gesturechange"]) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
const standalone = (navigator as Navigator & { standalone?: boolean }).standalone || matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches;
if (IS_IOS && !standalone) queueMicrotask(() => { document.getElementById("ios-tip")!.hidden = false; });
import { ATTACHMENTS, ATTACHMENT_IDS, type AttachmentId } from "@sps/shared";
import { bestTime, fmtTime } from "./course.ts";
import { isUnlocked, newlyUnlocked, nextUnlock, unlockLevel } from "./unlocks.ts";
import { dailyView, recordDaily, resetsIn } from "./challenges.ts";
import { accuracy, CARDS, cardUrl, drawCard, favouriteWeapon, levelOf, loadCareer, MAX_LEVEL, recordMatch, saveCareer, xpToReach } from "./profile.ts";
import { loadSettings, saveSettings, type Settings } from "./settings.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let settings: Settings = loadSettings();
const career = loadCareer();
// Older saves had no classes: seed the first one from the loadout they were using.
if (!localStorage.getItem("sps.settings")?.includes('"classes"')) {
  settings.classes[0] = { name: "Custom", primary: settings.primary, secondary: settings.secondary, lethal: settings.lethal, tactical: settings.tactical, perks: [...settings.perks] };
}
let preview: GunPreview | null = null;
let armoryTab = "primary";
let armoryReturn: "menu" | "lobby" | "pause" = "menu";
const sfx = new Sfx();
sfx.volume = settings.volume;
const music = new Music(() => sfx.context());
music.volume = settings.music;
setInterval(() => { if (game && audioReady && lobby?.phase === "playing") music.play(game.tense() ? "tense" : "match"); }, 1000);
announcer.enabled = settings.announcer;
announcer.subtitles = !!settings.subtitles;
const hud = new Hud();
hud.styleCrosshair(settings.crosshair);
setColorblind(!!settings.colorblind);
let conn: Connection | null = null;
let game: Game | null = null;
let myId = "";
let lobby: LobbyState | null = null;
let ready = false;
let account: Account | null = null;
let settingsReturn: "menu" | "pause" | "lobby" = "menu";
let pendingBots = 0;
let pendingMode: LobbyState["mode"] | null = null;

type ScreenId = "menu" | "lobby" | "pause" | "settings" | "controls" | "end" | "profile" | "armory" | "browser" | null;
let backdrop: MenuBackdrop | null = null;
function show(screen: ScreenId) {
  // One WebGL scene at a time: phones have little GPU memory to spare.
  if (screen === "menu" && !backdrop) backdrop = new MenuBackdrop($("menu"), "downtown", resolveQuality(settings.quality));
  for (const id of ["menu", "lobby", "pause", "settings", "controls", "end", "profile", "armory", "browser"]) $(id).hidden = id !== screen;
  if (screen !== "browser" && browserTimer) { clearInterval(browserTimer); browserTimer = 0; }
  if (audioReady && !game && screen && screen !== "end") music.play("menu");
  document.body.classList.toggle("unlocked", screen === null && !!game && !game.locked);
}

// ------------------------------------------------------------ home

const nameInput = $<HTMLInputElement>("name");
nameInput.value = settings.name;
const params = new URLSearchParams(location.search);
// Test hook for the automated browser checks.
if (params.has("autotest")) (window as unknown as { __sps: unknown }).__sps = { get game() { return game; } };
const urlCode = params.get("match");
if (urlCode) {
  $<HTMLInputElement>("code").value = urlCode;
  // Invited by link: offer a one-tap join instead of hunting for the Join button.
  const banner = $("invite-banner");
  banner.hidden = false;
  $("invite-code").textContent = urlCode;
  $("invite-join").onclick = () => $("join").click();
}

function randomCode() {
  const words = ["amber", "brisk", "cobalt", "delta", "ember", "frost", "grit", "halo", "iron", "jolt", "krait", "lumen", "mako", "nova", "onyx", "pike"];
  return `${words[Math.floor(Math.random() * words.length)]}-${Math.floor(100 + Math.random() * 900)}`;
}

function playerName() {
  const n = nameInput.value.trim() || `Player${Math.floor(Math.random() * 900 + 100)}`;
  settings.name = n;
  saveSettings(settings);
  return n;
}

/** Quick play: join the busiest public match with room, or host a new public one filled with bots. */
$("quick").onclick = async () => {
  const open = (await fetchLobbies()).filter((m) => m.mode !== "range" && m.phase !== "ended" && m.humans < 6);
  if (open[0]) { pendingBots = 0; pendingMode = null; pendingListed = false; void joinMatch(open[0].code, false); return; }
  pendingBots = 5; pendingMode = null; pendingListed = true; void joinMatch(randomCode(), true);
};
$("browse").onclick = () => { show("browser"); void renderBrowser(); browserTimer = window.setInterval(() => void renderBrowser(), 5000); };
$("browser-back").onclick = () => show("menu");
$("browser-host").onclick = () => { pendingListed = true; void joinMatch(randomCode(), false); };
// A solo Parkour run with a how-to line for every ring.
$("learn").onclick = () => { pendingListed = false; pendingBots = 1; pendingMode = "parkour"; void joinMatch(randomCode(), true); };
$("range").onclick = () => { pendingListed = false; pendingBots = 4; pendingMode = "range"; void joinMatch(randomCode(), true); };
$("create").onclick = () => { pendingListed = false; void joinMatch(randomCode(), false); };

// ------------------------------------------------------------ match browser

interface Listed { code: string; mode: ModeId; map: MapId; phase: string; humans: number; bots: number; host: string }
let browserTimer = 0;
let pendingListed = false;

async function fetchLobbies(): Promise<Listed[]> {
  try {
    const res = await fetch("/api/lobbies", { cache: "no-store" });
    if (!res.ok) return [];
    return ((await res.json()) as Listed[]).filter((m) => m.mode in MODES && m.map in MAPS);
  } catch { return []; }
}

async function renderBrowser() {
  const list = await fetchLobbies();
  const el = $("browser-list");
  if (!list.length) { el.innerHTML = `<p class="muted">No public matches right now. Host one, or use Quick play.</p>`; return; }
  el.innerHTML = list.map((m) => `<div class="listed"><div><b>${esc(m.host || "Match")}</b> <span class="muted">${esc(MODES[m.mode].name)} &middot; ${esc(MAPS[m.map].name)}</span><br><span class="muted">${m.humans} player${m.humans === 1 ? "" : "s"}${m.bots ? `, ${m.bots} bot${m.bots === 1 ? "" : "s"}` : ""} &middot; ${m.phase === "playing" ? "in progress" : m.phase === "lobby" ? "in lobby" : esc(m.phase)}</span></div><button class="primary" data-code="${esc(m.code)}" ${m.humans >= 6 ? "disabled" : ""}>${m.humans >= 6 ? "Full" : "Join"}</button></div>`).join("");
  for (const b of el.querySelectorAll<HTMLButtonElement>("button[data-code]")) b.onclick = () => { pendingListed = false; void joinMatch(b.dataset.code!, false); };
}
$("join").onclick = () => {
  const code = $<HTMLInputElement>("code").value.trim().toLowerCase();
  if (!/^[a-z0-9-]{1,32}$/.test(code)) { $("menu-error").textContent = "Codes use letters, numbers and dashes."; return; }
  void joinMatch(code, false);
};
$("open-settings").onclick = () => openSettings("menu");
$("open-controls").onclick = () => { renderKeybinds(); show("controls"); };
$("controls-done").onclick = () => { capturing = null; show(game ? "pause" : "menu"); };
$("keys-reset").onclick = () => { settings.keys = {}; saveSettings(settings); game?.applySettings(settings); renderKeybinds(); };

let capturing: Action | null = null;
function renderKeybinds() {
  const keys = settings.keys ?? {};
  $("keybinds").innerHTML = ACTIONS.map((a) => {
    const code = keys[a.id] ?? a.key;
    return `<tr><td>${esc(a.label)}</td><td><button class="keybtn${capturing === a.id ? " wait" : ""}" data-a="${a.id}">${capturing === a.id ? "Press a key" : esc(keyName(code))}</button></td></tr>`;
  }).join("");
  for (const b of document.querySelectorAll<HTMLButtonElement>("#keybinds .keybtn")) b.onclick = () => { capturing = b.dataset.a as Action; renderKeybinds(); };
}
addEventListener("keydown", (e) => {
  if (!capturing) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.code !== "Escape" && !RESERVED.has(e.code)) {
    const next = { ...(settings.keys ?? {}) };
    // One action per key: whoever had this key loses it back to its default.
    for (const a of ACTIONS) if ((next[a.id] ?? a.key) === e.code && a.id !== capturing) next[a.id] = a.key === e.code ? "" : a.key;
    next[capturing] = e.code;
    settings.keys = next;
    saveSettings(settings);
    game?.applySettings(settings);
  }
  capturing = null;
  renderKeybinds();
}, true);

/** Auto-reconnect: the match we were in, and how many tries in a row. Phones drop sockets when the app is backgrounded. */
let lastCode: string | null = null;
let retries = 0;
const MAX_RETRIES = 3;
function retryJoin(code: string) {
  retries++;
  $("menu-error").textContent = `Connection lost. Reconnecting (${retries}/${MAX_RETRIES})...`;
  setTimeout(() => { if (!conn && lastCode === code) void joinMatch(code, false); }, 700 * 2 ** (retries - 1));
}

async function joinMatch(code: string, quick: boolean) {
  const reconnecting = retries > 0;
  if (!reconnecting) $("menu-error").textContent = "";
  sfx.click();
  const name = playerName();
  if (account?.userId) await ensureProfile(name);
  conn?.close();
  conn = new Connection(code);
  try {
    await conn.whenOpen();
  } catch (e) {
    conn = null;
    if (reconnecting && retries < MAX_RETRIES) { retryJoin(code); return; }
    retries = 0;
    lastCode = null;
    $("menu-error").textContent = (e as Error).message;
    return;
  }
  lastCode = code;
  conn.onMessage(onServer);
  conn.onClose((reason) => {
    if (!conn) return;
    const code = lastCode;
    leaveMatch();
    // Dropped (not kicked): try to get back into the same match.
    if (code && reason !== "full" && reason !== "idle" && retries < MAX_RETRIES) { lastCode = code; retryJoin(code); return; }
    retries = 0;
    $("menu-error").textContent = reason === "full" ? "That match is full." : reason === "idle" ? "You were removed from the public match for being idle." : "Disconnected from the match.";
  });
  conn.send({ t: "hello", name, token: await accessToken(), card: career.card });
  sendLoadout();
  history.replaceState(null, "", `?match=${encodeURIComponent(code)}`);
  void quick;
}

function leaveMatch() {
  lastCode = null;
  const c = conn;
  conn = null;
  c?.close();
  game?.dispose();
  game = null;
  lobby = null;
  ready = false;
  hud.show(false);
  history.replaceState(null, "", location.pathname);
  show("menu");
  void refreshLeaderboard();
}

// ------------------------------------------------------------ server messages

function onServer(m: ServerMessage) {
  switch (m.t) {
    case "welcome":
      if (retries > 0) { $("menu-error").textContent = ""; hud.message("Reconnected", 2); }
      retries = 0;
      myId = m.id;
      updateLobby(m.lobby);
      show("lobby");
      if (pendingListed) { conn?.send({ t: "config", listed: true }); pendingListed = false; }
      if (pendingBots > 0) {
        if (pendingMode) conn?.send({ t: "config", mode: pendingMode });
        pendingMode = null;
        for (let i = 0; i < pendingBots; i++) conn?.send({ t: "addBot" });
        pendingBots = 0;
        setTimeout(() => conn?.send({ t: "start" }), 300);
      }
      break;
    case "lobby":
      updateLobby(m.lobby);
      break;
    case "start":
      startGame(m.mode, m.map);
      break;
    case "end":
      // Play the last kill back for everyone first, then the results.
      if (game) void game.finalKillcam().then(() => showEnd(m.result));
      else showEnd(m.result);
      break;
    case "error":
      $("menu-error").textContent = m.message;
      break;
    default:
      break;
  }
}

function startGame(mode: LobbyState["mode"], map: LobbyState["map"]) {
  if (!conn) return;
  game?.dispose();
  backdrop?.dispose();
  backdrop = null;
  game = new Game(conn, myId, mode, map, lobby?.tod ?? "default", settings, sfx, hud, () => { if (game && lobby?.phase !== "ended") show("pause"); });
  game.setHardcore(!!lobby?.hardcore);
  game.setLength(lobby?.length);
  game.setMutator(lobby?.mutator);
  game.setFakeLag(Number($<HTMLInputElement>("lag").value));
  if (lobby) for (const p of lobby.players) { game.names.set(p.id, p.name); game.cards.set(p.id, p.card ?? "dawn"); }
  game.phase = "countdown";
  if (audioReady) music.play("match");
  hud.show(true);
  show(null);
  game.lock();
  hud.message(`<b>${esc(MODES[mode].name)}</b> on ${esc(MAPS[map].name)}<br><span style="font-size:14px">${esc(MODES[mode].blurb)}</span>`, 3.5);
}

let lastCountdown = -1;
let myVote: string | null = null;
/** Next-map vote on the end screen. */
function renderVote(l: LobbyState) {
  const box = $("end-vote");
  if (!l.vote) { box.innerHTML = ""; myVote = null; return; }
  const total = l.vote.counts.reduce((a, b) => a + b, 0) || 1;
  box.innerHTML = `<h3>Vote for the next map</h3><div class="votes">${l.vote.options.map((m, i) =>
    `<button class="vote${myVote === m ? " on" : ""}" data-map="${m}"><b>${esc(MAPS[m].name)}</b>${m === l.map ? '<span class="muted">play again</span>' : ""}<i style="width:${(100 * l.vote!.counts[i]!) / total}%"></i><span class="n">${l.vote!.counts[i]}</span></button>`).join("")}</div>`;
  for (const b of box.querySelectorAll<HTMLButtonElement>("button.vote")) b.onclick = () => {
    myVote = b.dataset.map!;
    conn?.send({ t: "vote", map: myVote as LobbyState["map"] });
    sfx.click();
    renderVote(l);
  };
}

let autoTimer = 0;
/** "Starting in 30" under the lobby title for public lobbies; ticks down locally between updates. */
function startAutoCountdown(secs: number | null) {
  clearInterval(autoTimer);
  const el = $("lobby-auto");
  if (secs === null) { el.textContent = ""; return; }
  const end = performance.now() + secs * 1000;
  const tick = () => { el.textContent = `Public match: starting in ${Math.max(0, Math.ceil((end - performance.now()) / 1000))} s`; };
  tick();
  autoTimer = window.setInterval(tick, 500);
}

function updateLobby(l: LobbyState) {
  const prev = lobby;
  lobby = l;
  renderVote(l);
  if (game) {
    game.phase = l.phase;
    for (const p of l.players) { game.names.set(p.id, p.name); game.cards.set(p.id, p.card ?? "dawn"); }
    if (l.phase === "countdown") {
      const c = Math.ceil(l.timer);
      if (c !== lastCountdown && c > 0) { hud.message(`<span style="font-size:48px;font-weight:900">${c}</span>`, 0.9); sfx.countdown(false); }
      lastCountdown = c;
    }
    if (l.phase === "playing" && prev?.phase === "countdown") { hud.message('<span style="font-size:40px;font-weight:900">GO</span>', 0.8); sfx.countdown(true); }
    if (l.phase === "lobby") {
      game.dispose();
      game = null;
      hud.show(false);
      show("lobby");
    }
  }
  const me = l.players.find((p) => p.id === myId);
  const host = !!me?.host;
  $("lobby-code").textContent = l.code;
  $("lobby-title").textContent = l.phase === "lobby" ? "Lobby" : `Match in progress`;
  for (const el of document.querySelectorAll<HTMLElement>(".host-only")) el.hidden = !host;
  const modeSel = $<HTMLSelectElement>("mode"), mapSel = $<HTMLSelectElement>("map");
  const todSel = $<HTMLSelectElement>("tod");
  const skillSel = $<HTMLSelectElement>("bot-skill");
  modeSel.disabled = mapSel.disabled = todSel.disabled = skillSel.disabled = !host;
  skillSel.value = l.bots ?? "normal";
  $<HTMLInputElement>("listed").checked = !!l.listed;
  $<HTMLInputElement>("hardcore").checked = !!l.hardcore;
  $<HTMLInputElement>("hardcore").disabled = !host || l.phase !== "lobby";
  $<HTMLSelectElement>("length").value = l.length ?? "normal";
  $<HTMLSelectElement>("mutator").value = l.mutator ?? "none";
  $<HTMLSelectElement>("mutator").disabled = !host || l.phase !== "lobby";
  $<HTMLSelectElement>("length").disabled = !host || l.phase !== "lobby";
  if (l.phase === "lobby" && l.autoStart !== undefined) startAutoCountdown(l.autoStart); else startAutoCountdown(null);
  $<HTMLInputElement>("listed").disabled = l.phase !== "lobby";
  modeSel.value = l.mode;
  // Parkour only runs on maps with a course.
  for (const o of mapSel.options) o.disabled = l.mode === "parkour" && !MAPS[o.value as MapId].course;
  mapSel.value = l.map;
  todSel.value = l.tod ?? "default";
  $("map-credit").textContent = MAPS[l.map].credit ? `Map built from ${MAPS[l.map].credit}` : "";
  const lim = modeLimits(l.mode, l.length);
  $("mode-blurb").textContent = (l.mutator && l.mutator !== "none" ? `${MUTATORS[l.mutator].name}: ${MUTATORS[l.mutator].blurb} ` : "") + MODES[l.mode].blurb + (l.length && l.length !== "normal" ? ` ${MATCH_LENGTHS[l.length].name} match: ${lim.timeLimit / 60} min${lim.scoreLimit !== MODES[l.mode].scoreLimit ? `, score limit ${lim.scoreLimit}` : ""}.` : "");
  const teams = MODES[l.mode].teams;
  (document.querySelector(".team.ffa") as HTMLElement).hidden = teams;
  (document.querySelector(".team.team0") as HTMLElement).hidden = !teams;
  (document.querySelector(".team.team1") as HTMLElement).hidden = !teams;
  $("switch-team").hidden = !teams;
  const li = (p: LobbyState["players"][number]) =>
    `<li class="${p.id === myId ? "me" : ""}"><span><img class="mini" src="${miniCard(p.card ?? "dawn", p.name)}" alt=""> ${esc(p.name)}${p.host ? ' <span class="tag">HOST</span>' : ""}</span><span class="tag">${p.bot ? "BOT" : p.ready ? "READY" : ""}</span></li>`;
  $("team0").innerHTML = l.players.filter((p) => p.team === 0).map(li).join("");
  $("team1").innerHTML = l.players.filter((p) => p.team === 1).map(li).join("");
  $("ffa").innerHTML = l.players.map(li).join("");
  const humans = l.players.filter((p) => !p.bot);
  const notReady = humans.filter((p) => !p.ready && !p.host).length;
  $("lobby-status").textContent = `${l.players.length} / 6 players. ${host ? (notReady ? `${notReady} not ready yet; you can still start.` : "Everyone is ready.") : "Waiting for the host to start."}`;
  $<HTMLButtonElement>("add-bot").disabled = $<HTMLButtonElement>("fill-bots").disabled = l.players.length >= 6;
  const gunGame = l.mode === "gungame" || l.mode === "teamgungame";
  $("loadout-note").textContent = gunGame ? "Gun Game picks your guns for you; this loadout is used in other modes." : "";
}

// Start fetching the models while the player is in the menus.
void loadAssets();

$<HTMLSelectElement>("mode").innerHTML = MODE_GROUPS.map((g) => `<optgroup label="${g.name}">${g.modes.map((id) => `<option value="${id}">${MODES[id].name}</option>`).join("")}</optgroup>`).join("");
$<HTMLSelectElement>("map").innerHTML = MAP_IDS.map((id) => `<option value="${id}">${MAPS[id].name}</option>`).join("");
$<HTMLSelectElement>("mode").onchange = (e) => conn?.send({ t: "config", mode: (e.target as HTMLSelectElement).value as LobbyState["mode"] });
$<HTMLInputElement>("listed").onchange = (e) => conn?.send({ t: "config", listed: (e.target as HTMLInputElement).checked });
$<HTMLSelectElement>("bot-skill").onchange = (e) => conn?.send({ t: "config", bots: (e.target as HTMLSelectElement).value as BotSkill });
$<HTMLSelectElement>("mutator").innerHTML = MUTATOR_IDS.map((id) => `<option value="${id}">${MUTATORS[id].name}</option>`).join("");
$<HTMLSelectElement>("mutator").onchange = (e) => conn?.send({ t: "config", mutator: (e.target as HTMLSelectElement).value as Mutator });
$<HTMLSelectElement>("length").onchange = (e) => conn?.send({ t: "config", length: (e.target as HTMLSelectElement).value as MatchLength });
$<HTMLInputElement>("hardcore").onchange = (e) => conn?.send({ t: "config", hardcore: (e.target as HTMLInputElement).checked });
$<HTMLSelectElement>("tod").onchange = (e) => conn?.send({ t: "config", tod: (e.target as HTMLSelectElement).value as TimeOfDay });
$<HTMLSelectElement>("map").onchange = (e) => conn?.send({ t: "config", map: (e.target as HTMLSelectElement).value as LobbyState["map"] });
$("switch-team").onclick = () => { const me = lobby?.players.find((p) => p.id === myId); if (me) conn?.send({ t: "team", team: 1 - me.team }); };
$("add-bot").onclick = () => conn?.send({ t: "addBot" });
$("remove-bot").onclick = () => conn?.send({ t: "removeBot" });
$("fill-bots").onclick = () => { for (let i = lobby?.players.length ?? 6; i < 6; i++) conn?.send({ t: "addBot" }); };
$("ready").onclick = () => { ready = !ready; $("ready").textContent = ready ? "Not ready" : "Ready"; conn?.send({ t: "ready", ready }); };
$("start").onclick = () => conn?.send({ t: "start" });
$("leave").onclick = () => leaveMatch();
$("copy-link").onclick = async () => {
  const url = `${location.origin}/?match=${encodeURIComponent(lobby?.code ?? "")}`;
  // Phones get the system share sheet (Messages, Discord...); desktops copy the link.
  if (TOUCH && "share" in navigator) {
    try { await navigator.share({ title: "Join my SPS match", text: `Join my SPS match (${lobby?.code ?? ""})`, url }); return; } catch { /* cancelled: fall back to copy */ }
  }
  try { await navigator.clipboard.writeText(url); $("copy-link").textContent = "Copied!"; } catch { $("copy-link").textContent = url; }
  setTimeout(() => ($("copy-link").textContent = TOUCH && "share" in navigator ? "Share invite" : "Copy invite link"), 2000);
};
if (TOUCH && "share" in navigator) $("copy-link").textContent = "Share invite";


// ------------------------------------------------------------ loadout cards

function maxOf(ids: WeaponId[], f: (id: WeaponId) => number) { return Math.max(...ids.map(f)); }
function card(id: WeaponId, selected: boolean, ids: WeaponId[]) {
  const w = weapon(id);
  const ttk = closeTtk(w);
  const dmg = w.damage[0] * (w.pellets ?? 1);
  const bars: Array<[string, number]> = [
    ["DMG", dmg / maxOf(ids, (i) => weapon(i).damage[0] * (weapon(i).pellets ?? 1))],
    ["RATE", w.rpm / maxOf(ids, (i) => weapon(i).rpm)],
    ["RANGE", w.range[1] / maxOf(ids, (i) => Math.min(weapon(i).range[1], 70))],
    ["HANDLE", 1 - (w.adsMs - 100) / 400],
  ];
  const lvl = account?.allGuns ? Infinity : levelOf(career.xp).level;
  if (!selected && !isUnlocked(id, lvl)) return `<div class="card locked" data-id="${id}" data-locked="1"><b>${esc(w.name)}</b>${esc(w.type)}<div class="lock">&#128274; Unlocks at level ${unlockLevel(id)}</div></div>`;
  return `<div class="card ${selected ? "sel" : ""}" data-id="${id}"><b>${esc(w.name)}</b>${esc(w.type)}<div class="bars">${bars.map(([k, v]) => `<span>${k}</span><div class="bar"><i style="width:${Math.max(5, Math.min(100, v * 100))}%"></i></div>`).join("")}</div><div style="margin-top:4px">TTK ${Math.round(ttk)} ms &middot; ${w.mag} rds</div></div>`;
}
function renderLoadout() {
  $("primaries").innerHTML = PRIMARY_IDS.map((id) => card(id, settings.primary === id, PRIMARY_IDS)).join("");
  $("secondaries").innerHTML = SECONDARY_IDS.map((id) => card(id, settings.secondary === id, SECONDARY_IDS)).join("");
  for (const el of document.querySelectorAll<HTMLElement>("#primaries .card, #secondaries .card")) {
    el.onclick = () => {
      const id = el.dataset.id as WeaponId;
      if (el.dataset.locked) { sfx.click(); return; }
      if (WEAPONS[id].slot === "primary") settings.primary = id; else settings.secondary = id;
      saveSettings(settings);
      sfx.click();
      renderLoadout();
      sendLoadout();
    };
  }
  $("gearcards").innerHTML = [...LETHAL_IDS, ...TACTICAL_IDS].map((id) => {
    const g = GEAR[id];
    const sel = settings.lethal === id || settings.tactical === id;
    return `<div class="card gear ${sel ? "sel" : ""}" data-gear="${id}"><b>${esc(g.name)}</b><span class="muted">${g.slot === "lethal" ? "Lethal (G)" : "Tactical (Q)"}</span><div style="margin-top:4px">${esc(g.blurb)}</div></div>`;
  }).join("");
  renderCamos();
  renderAttachments();
  for (const el of document.querySelectorAll<HTMLElement>("#gearcards .card")) {
    el.onclick = () => {
      const id = el.dataset.gear as GearId;
      if (GEAR[id].slot === "lethal") settings.lethal = id; else settings.tactical = id;
      saveSettings(settings);
      sfx.click();
      renderLoadout();
      sendLoadout();
    };
  }
}
/** Keep the active class in step with the loadout fields and refresh every view of it. */
function loadoutChanged() {
  const c = settings.classes[settings.activeClass] ?? settings.classes[0]!;
  Object.assign(c, { primary: settings.primary, secondary: settings.secondary, lethal: settings.lethal, tactical: settings.tactical, perks: [...validPerks(settings.perks)] });
  saveSettings(settings);
  renderClassViews();
  const shown = (armoryTab === "secondary" ? settings.secondary : settings.primary) as WeaponId;
  preview?.show(shown, settings.camos[shown] ?? "factory");
  const gs = document.getElementById("gun-stats");
  if (gs) gs.innerHTML = gunStats(shown, attOf(shown));
}

function classLine(c: ClassSlot) {
  const perks = validPerks(c.perks).map((p) => PERKS[p].name).join(", ");
  return `<b>${esc(WEAPONS[c.primary as WeaponId]?.name ?? c.primary)}</b> + ${esc(WEAPONS[c.secondary as WeaponId]?.name ?? c.secondary)}<br>${esc(GEAR[c.lethal as GearId]?.name ?? "")}, ${esc(GEAR[c.tactical as GearId]?.name ?? "")}<br><span class="muted">${esc(perks)}</span>`;
}

function selectClass(i: number) {
  const c = settings.classes[i];
  if (!c) return;
  settings.activeClass = i;
  Object.assign(settings, { primary: c.primary, secondary: c.secondary, lethal: c.lethal, tactical: c.tactical, perks: [...c.perks] });
  saveSettings(settings);
  sfx.click();
  renderLoadout();
  renderPerks();
  sendLoadout();
  game?.applySettings(settings);
}

function renderClassViews() {
  const chips = settings.classes.map((c, i) => `<button class="classchip ${i === settings.activeClass ? "sel" : ""}" data-i="${i}">${esc(c.name)}</button>`).join("");
  const list = document.getElementById("classes");
  if (list) list.innerHTML = settings.classes.map((c, i) => `<div class="classitem ${i === settings.activeClass ? "sel" : ""}" data-i="${i}"><b>${esc(c.name)}</b><div>${esc(WEAPONS[c.primary as WeaponId]?.name ?? "")}</div></div>`).join("");
  const lc = document.getElementById("lobby-classes");
  if (lc) lc.innerHTML = chips;
  const active = settings.classes[settings.activeClass]!;
  for (const id of ["class-summary", "lobby-class-summary"]) { const el = document.getElementById(id); if (el) el.innerHTML = classLine(active); }
  const nameIn = document.getElementById("class-name") as HTMLInputElement | null;
  if (nameIn && document.activeElement !== nameIn) nameIn.value = active.name;
  for (const el of document.querySelectorAll<HTMLElement>("#classes .classitem, #lobby-classes .classchip")) el.onclick = () => selectClass(Number(el.dataset.i));
}

function openArmory(from: "menu" | "lobby" | "pause") {
  armoryReturn = from;
  show("armory");
  // Mid-match there is already a 3D scene running: skip the gun preview (phones have little GPU memory).
  const inMatch = from === "pause";
  $("gun-preview").hidden = inMatch;
  $("armory-midmatch").hidden = !inMatch;
  $("drag-hint").hidden = inMatch;
  if (!inMatch) {
    preview ??= new GunPreview($<HTMLCanvasElement>("gun-preview"));
    preview.start();
  }
  loadoutChanged();
}
function closeArmory() {
  preview?.stop();
  preview = null;
  show(armoryReturn);
}

function renderCamos() {
  const row = (wid: string) => {
    const chosen = settings.camos[wid] ?? "factory";
    const sw = CAMOS.map((d) => {
      const open = camoUnlocked(career, wid, d);
      return `<button class="camo ${d.id === chosen ? "sel" : ""} ${open ? "" : "locked"}" data-w="${wid}" data-c="${d.id}" title="${esc(d.name)}${open ? "" : ` - ${esc(camoHow(d))}`}" style="background:${camoSwatch(d)}" ${open ? "" : "disabled"}></button>`;
    }).join("");
    const kills = career.byWeapon[wid] ?? 0;
    return `<div class="camorow"><span><b>${esc(WEAPONS[wid as WeaponId].name)}</b> <span class="muted">${kills} kills</span></span><div>${sw}</div></div>`;
  };
  $("camos").innerHTML = row(settings.primary) + row(settings.secondary);
  for (const el of document.querySelectorAll<HTMLButtonElement>("#camos .camo:not(.locked)")) {
    el.onclick = () => {
      settings.camos = { ...settings.camos, [el.dataset.w!]: el.dataset.c! };
      saveSettings(settings);
      sfx.click();
      renderCamos();
      game?.applySettings(settings);
    };
  }
  loadoutChanged();
}
function renderPerks() {
  const chosen = validPerks(settings.perks);
  $("perkcards").innerHTML = PERK_TIERS.map((tier, i) =>
    tier.map((id) => `<div class="card perk ${chosen[i] === id ? "sel" : ""}" data-perk="${id}"><b>${esc(PERKS[id].name)}</b><span class="muted">Perk ${i + 1}</span><div style="margin-top:4px">${esc(PERKS[id].blurb)}</div></div>`).join(""),
  ).join("");
  for (const el of document.querySelectorAll<HTMLElement>("#perkcards .card")) {
    el.onclick = () => {
      const id = el.dataset.perk as PerkId;
      const next = validPerks(settings.perks);
      next[PERKS[id].tier] = id;
      settings.perks = next;
      saveSettings(settings);
      sfx.click();
      renderPerks();
      sendLoadout();
      game?.applySettings(settings);
    };
  }
  loadoutChanged();
}
renderPerks();

/** The attachment chosen for a gun, if it is still unlocked. */
function attOf(wid: string): AttachmentId | null {
  const a = settings.attachments?.[wid];
  return a && ATTACHMENTS[a] && (career.byWeapon[wid] ?? 0) >= ATTACHMENTS[a].kills ? a : null;
}

function renderAttachments() {
  const row = (wid: string) => {
    const kills = career.byWeapon[wid] ?? 0;
    const chosen = attOf(wid);
    const opts = [`<div class="card att ${chosen ? "" : "sel"}" data-w="${wid}" data-a=""><b>None</b><span class="muted">Stock</span></div>`].concat(ATTACHMENT_IDS.map((id) => {
      const d = ATTACHMENTS[id];
      const open = kills >= d.kills;
      return `<div class="card att ${chosen === id ? "sel" : ""} ${open ? "" : "locked"}" data-w="${wid}" data-a="${id}" ${open ? "" : 'data-locked="1"'}><b>${esc(d.name)}</b><span class="muted">${open ? esc(d.blurb) : `&#128274; ${d.kills} kills with this gun (${kills})`}</span></div>`;
    }));
    return `<h3>${esc(WEAPONS[wid as WeaponId].name)} <span class="muted">${kills} kills</span></h3><div class="cards attcards">${opts.join("")}</div>`;
  };
  $("attachments").innerHTML = row(settings.primary) + row(settings.secondary);
  for (const el of document.querySelectorAll<HTMLElement>("#attachments .card.att")) el.onclick = () => {
    if (el.dataset.locked) return;
    const next = { ...settings.attachments };
    if (el.dataset.a) next[el.dataset.w!] = el.dataset.a as AttachmentId; else delete next[el.dataset.w!];
    settings.attachments = next;
    saveSettings(settings);
    sfx.click();
    renderAttachments();
    sendLoadout();
    loadoutChanged();
  };
}

function sendLoadout() {
  conn?.send({
    t: "loadout", primary: settings.primary as WeaponId, secondary: settings.secondary as WeaponId,
    lethal: settings.lethal as LethalId, tactical: settings.tactical as TacticalId, perks: validPerks(settings.perks),
    att: [attOf(settings.primary), attOf(settings.secondary)],
  });
}
renderLoadout();
$("open-armory").onclick = () => openArmory("menu");
$("lobby-armory").onclick = () => openArmory("lobby");
$("armory-done").onclick = () => closeArmory();
$<HTMLInputElement>("class-name").oninput = (e) => {
  const v = (e.target as HTMLInputElement).value.slice(0, 16);
  settings.classes[settings.activeClass]!.name = v || `Class ${settings.activeClass + 1}`;
  saveSettings(settings);
  renderClassViews();
};
for (const b of document.querySelectorAll<HTMLButtonElement>("#arm-tabs button")) {
  b.onclick = () => {
    armoryTab = b.dataset.tab!;
    for (const x of document.querySelectorAll<HTMLElement>("#arm-tabs button")) x.classList.toggle("on", x === b);
    for (const p of document.querySelectorAll<HTMLElement>(".tabpane")) p.hidden = p.dataset.pane !== armoryTab;
    sfx.click();
    loadoutChanged();
  };
}

// ------------------------------------------------------------ end screen

/** End-of-match awards: one holder each, ties go to the higher score. */
function accolades(players: MatchResult["players"]) {
  const out = new Map<string, { name: string; how: string }[]>();
  const give = (id: string | undefined, name: string, how: string) => { if (id) out.set(id, [...(out.get(id) ?? []), { name, how }]); };
  // Spread the awards: prefer someone without one yet when they qualify too.
  const by = (f: (p: MatchResult["players"][number]) => number, ok: (p: MatchResult["players"][number]) => boolean) => {
    const list = [...players].filter(ok).sort((a, b) => f(b) - f(a) || b.score - a.score);
    const best = list[0];
    if (!best) return undefined;
    const fresh = list.find((p) => !out.has(p.id) && f(p) >= f(best) * 0.75);
    return fresh ?? best;
  };
  if (players.length < 2) return out;
  give(by((p) => p.score, () => true)?.id, "MVP", "Top score");
  give(by((p) => p.kills, (p) => p.kills > 0)?.id, "Top Gun", "Most kills");
  give(by((p) => p.kills / Math.max(1, p.deaths), (p) => p.kills >= 3)?.id, "Clinical", "Best kill/death ratio");
  give(by((p) => 1 / (1 + p.deaths), (p) => p.kills > 0)?.id, "Survivor", "Fewest deaths");
  return out;
}

function showEnd(r: MatchResult) {
  if (!lobby) return;
  const me = r.players.find((p) => p.id === myId);
  const teams = MODES[lobby.mode].teams;
  let title: string;
  if (teams) title = r.winnerTeam === null ? "Draw" : r.winnerTeam === me?.team ? "Victory" : "Defeat";
  else title = r.winnerId === myId ? "Victory" : `${esc(r.players.find((p) => p.id === r.winnerId)?.name ?? "Someone")} wins`;
  $("end-title").innerHTML = title;
  music.stinger(title === "Victory");
  setTimeout(() => { if (!$("end").hidden || !game) music.play("menu"); }, 4500);
  announcer.say(title === "Victory" ? "win" : title === "Defeat" ? "lose" : title === "Draw" ? "draw" : "lose");
  const awards = accolades(r.players);
  const rows = [...r.players].sort((a, b) => b.score - a.score || b.kills - a.kills)
    .map((p) => `<tr class="${p.id === myId ? "me" : ""}"><td>${esc(p.name)}${(awards.get(p.id) ?? []).map((a) => ` <span class="award" title="${esc(a.how)}">${esc(a.name)}</span>`).join("")}</td><td>${teams ? (p.team === 0 ? "Blue" : "Red") : ""}</td><td>${p.score}</td><td>${p.kills}</td><td>${p.deaths}</td></tr>`).join("");
  $("end-board").innerHTML = `<table><tr><th>Player</th><th>${teams ? "Team" : ""}</th><th>Score</th><th>K</th><th>D</th></tr>${rows}</table>`;
  // Range kills are practice: no XP or challenge progress.
  if (me && game && lobby.mode !== "range") {
    const stats = { ...game.stats, score: me.score };
    const before = levelOf(career.xp).level;
    const prevCareer = JSON.parse(JSON.stringify(career)) as typeof career;
    const { xp: matchXp, newCards } = recordMatch(career, stats, title === "Victory", lobby.mode);
    const finished = recordDaily(stats, title === "Victory");
    const bonus = finished.reduce((n, c) => n + c.xp, 0);
    if (bonus) { career.xp += bonus; saveCareer(career); }
    const xp = matchXp + bonus;
    const lv = levelOf(career.xp);
    const camoUnlocks = Object.keys(stats.byWeapon).filter((w) => w in WEAPONS).flatMap((w) =>
      CAMOS.filter((d) => !d.rule && camoUnlocked(career, w, d) && !camoUnlocked(prevCareer, w, d)).map((d) =>
        `<div class="unlock"><span class="camo" style="display:inline-block;background:${camoSwatch(d)}"></span><div><b>New camo:</b> ${esc(d.name)} for ${esc(WEAPONS[w as WeaponId].name)}</div></div>`));
    const guns = newlyUnlocked(before, lv.level).map((id) => `<div class="unlock"><span class="chk">&#9733;</span><div><b>New weapon:</b> ${esc(WEAPONS[id].name)} <span class="muted">${esc(WEAPONS[id].type)}</span></div></div>`).join("");
    const nu = nextUnlock(lv.level);
    const hint = nu ? `<p class="muted">Next unlock: ${esc(WEAPONS[nu.id].name)} at level ${nu.level}</p>` : "";
    const unlocks = guns + hint + finished.map((c) => `<div class="unlock"><span class="chk">&#10003;</span><div><b>Challenge complete:</b> ${esc(c.text)} <span class="muted">+${c.xp} XP</span></div></div>`).join("") + camoUnlocks.join("") + newCards.map((c) => `<div class="unlock"><img src="${cardUrl(c.id, settings.name || "You", lv.level, 300)}" alt=""><div><b>New calling card:</b> ${esc(c.name)}<br><span class="muted">${esc(c.how)}</span></div></div>`).join("");
    const mine = `<div class="end-mine">${[["K/D", stats.deaths ? (stats.kills / stats.deaths).toFixed(2) : String(stats.kills)], ["Accuracy", accuracy(stats.shots, stats.hits)], ["Damage", String(stats.damage ?? 0)], ["Headshots", String(stats.headshots)], ["Best streak", String(stats.bestStreak)]].map(([k, v]) => `<div><b>${v}</b>${k}</div>`).join("")}</div>`;
    $("end-progress").innerHTML = mine + `<h3>+${xp} XP${lv.level > before ? ` &middot; <span style="color:var(--accent)">Level up! ${lv.level}</span>` : ` &middot; Level ${lv.level}`}</h3><div class="xpbar"><i style="width:${(100 * lv.into) / lv.need}%"></i></div>${unlocks}`;
    renderProfile();
  } else $("end-progress").innerHTML = "";
  if (document.pointerLockElement) document.exitPointerLock();
  show("end");
}

// ------------------------------------------------------------ profile and calling cards

const miniCache = new Map<string, string>();
function miniCard(id: string, name: string) {
  const key = `${id}|${name}`;
  let url = miniCache.get(key);
  if (!url) { url = cardUrl(id, name, 0, 180); miniCache.set(key, url); }
  return url;
}

function renderDaily() {
  $("daily").innerHTML = `<h3>Daily challenges <span class="muted">${resetsIn()} left</span></h3>` + dailyView().map(({ def, progress, done }) =>
    `<div class="challenge${done ? " done" : ""}"><div class="ctext">${done ? "&#10003; " : ""}${esc(def.text)}<span>${progress}/${def.goal} &middot; +${def.xp} XP</span></div><div class="cbar"><i style="width:${(100 * progress) / def.goal}%"></i></div></div>`).join("");
}

function renderProfile() {
  const name = nameInput.value.trim() || settings.name || "Player";
  const lv = levelOf(career.xp);
  drawCard($<HTMLCanvasElement>("my-card"), career.card, name, lv.level);
  drawCard($<HTMLCanvasElement>("profile-card"), career.card, name, lv.level);
  const pct = `${(100 * lv.into) / lv.need}%`;
  $("my-xp").style.width = $("profile-xp").style.width = pct;
  const kd = career.deaths ? (career.kills / career.deaths).toFixed(2) : career.kills.toFixed(2);
  $("my-summary").textContent = career.matches
    ? `Level ${lv.level} · ${career.matches} matches · ${career.wins} wins · K/D ${kd}`
    : `Level ${lv.level} · play a match to start your career`;
  renderDaily();
  $("profile-level").textContent = `Level ${lv.level} · ${lv.into} / ${lv.need} XP to next level`;
  const fav = favouriteWeapon(career);
  const stat = (label: string, v: string | number) => `<div><b>${esc(String(v))}</b>${label}</div>`;
  $("profile-stats").innerHTML = [
    stat("Matches", career.matches), stat("Wins", career.wins),
    stat("Win rate", career.matches ? `${Math.round((100 * career.wins) / career.matches)}%` : "-"),
    stat("Kills", career.kills), stat("Deaths", career.deaths), stat("K/D", kd),
    stat("Headshots", career.headshots), stat("Gear kills", career.gearKills), stat("Melee kills", career.knifeKills),
    stat("Best streak", career.bestStreak), stat("Accuracy", accuracy(career.shots, career.hits)), stat("Damage", career.damage ?? 0), stat("Favourite", fav ? sourceName(fav as KillSource) : "-"),
  ].join("");
  // Weapons: kills with each, as bars against the favourite.
  const weapons = Object.entries(career.byWeapon).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const topW = weapons[0]?.[1] ?? 1;
  $("profile-weapons").innerHTML = weapons.length
    ? weapons.map(([id, n]) => `<div class="bar"><span>${esc(sourceName(id as KillSource))}</span><i style="width:${(100 * n) / topW}%"></i><b>${n}</b></div>`).join("")
    : `<p class="muted">Get some kills to see your weapon stats.</p>`;
  // Modes: matches, win rate and K/D for each mode played.
  const modes = Object.entries(career.byMode ?? {}).filter(([id]) => id in MODES).sort((a, b) => b[1].matches - a[1].matches);
  $("profile-modes").innerHTML = modes.length
    ? `<table><tr><th>Mode</th><th>Played</th><th>Win %</th><th>K/D</th></tr>${modes.map(([id, r]) => `<tr><td>${esc(MODES[id as ModeId].name)}</td><td>${r.matches}</td><td>${Math.round((100 * r.wins) / Math.max(1, r.matches))}%</td><td>${r.kills + r.deaths ? (r.kills / Math.max(1, r.deaths)).toFixed(2) : "-"}</td></tr>`).join("")}</table>`
    : `<p class="muted">Finish a match to start your mode record.</p>`;
  // Parkour personal bests.
  const runs = MAP_IDS.filter((id) => MAPS[id].course).map((id) => [id, bestTime(id)] as const);
  $("profile-parkour").innerHTML = runs.map(([id, ms]) => `<div><b>${ms ? fmtTime(ms) : "&mdash;"}</b>${esc(MAPS[id].name)}</div>`).join("");
  $("card-grid").innerHTML = CARDS.map((c) => {
    const owned = career.unlocked.includes(c.id);
    return `<div class="cc ${owned ? "" : "locked"} ${c.id === career.card ? "sel" : ""}" data-id="${c.id}" title="${esc(c.how)}"><img src="${cardUrl(c.id, owned ? c.name : "Locked", 0, 300)}" alt="${esc(c.name)}"><div class="how">${owned ? esc(c.name) : esc(c.how)}</div></div>`;
  }).join("");
  for (const el of document.querySelectorAll<HTMLElement>("#card-grid .cc:not(.locked)")) {
    el.onclick = () => { career.card = el.dataset.id!; saveCareer(career); sfx.click(); renderProfile(); };
  }
}
$("open-profile").onclick = () => { renderProfile(); show("profile"); };
$("change-card").onclick = () => { renderProfile(); show("profile"); };
$("profile-done").onclick = () => show("menu");
nameInput.addEventListener("input", () => renderProfile());
renderProfile();
show("menu");

// ------------------------------------------------------------ pause and settings

$("resume").onclick = () => { show(null); game?.lock(); };
// A controller's Start button resumes from the pause screen.
addEventListener("sps-resume", () => { if (game && !$("pause").hidden) show(null); });
$("pause-leave").onclick = () => leaveMatch();
$("pause-settings").onclick = () => openSettings("pause");
$("pause-loadout").onclick = () => openArmory("pause");

function openSettings(from: typeof settingsReturn) {
  settingsReturn = from;
  const s = settings;
  const bind = (id: string, value: number, fmt: (v: number) => string, set: (v: number) => void) => {
    const input = $<HTMLInputElement>(id);
    input.value = String(value);
    const label = $(`${id}-val`);
    label.textContent = fmt(value);
    input.oninput = () => { const v = Number(input.value); label.textContent = fmt(v); set(v); };
  };
  bind("sens", s.sensitivity, (v) => v.toFixed(2), (v) => (s.sensitivity = v));
  bind("tsens", s.touchSens ?? 1, (v) => v.toFixed(2), (v) => (s.touchSens = v));
  bind("psens", s.padSens ?? 1, (v) => v.toFixed(2), (v) => (s.padSens = v));
  bind("adssens", s.adsSens ?? 1, (v) => `${Math.round(v * 100)}%`, (v) => (s.adsSens = v));
  bind("tscale", s.touchScale ?? 1, (v) => `${Math.round(v * 100)}%${game ? " (next match)" : ""}`, (v) => (s.touchScale = v));
  bind("fov", s.fov, (v) => `${v}°`, (v) => (s.fov = v));
  bind("bright", s.brightness ?? 1, (v) => `${Math.round(v * 100)}%`, (v) => { s.brightness = v; game?.applySettings(s); });
  bind("vol", s.volume, (v) => `${Math.round(v * 100)}%`, (v) => { s.volume = v; sfx.volume = v; });
  bind("music", s.music, (v) => `${Math.round(v * 100)}%`, (v) => { s.music = v; music.setVolume(v); if (v > 0 && audioReady) music.play(game ? "match" : "menu"); });
  bind("lag", Number($<HTMLInputElement>("lag").value), (v) => `${v} ms`, (v) => game?.setFakeLag(v));
  const ann = $<HTMLInputElement>("announcer");
  ann.checked = s.announcer;
  ann.onchange = () => { s.announcer = ann.checked; announcer.enabled = ann.checked; saveSettings(s); };
  const sub = $<HTMLInputElement>("subtitles");
  sub.checked = !!s.subtitles;
  sub.onchange = () => { s.subtitles = sub.checked; announcer.subtitles = sub.checked; saveSettings(s); };
  const ql = $<HTMLSelectElement>("quality");
  ql.value = s.quality;
  ql.onchange = () => { s.quality = ql.value as Settings["quality"]; saveSettings(s); $("quality-note").hidden = !game; };
  const xh = s.crosshair ??= { color: "#ffffff", size: 8, thick: 2, dot: false, dynamic: true };
  const preview = $("xh-preview");
  const restyle = () => { styleCrosshair(preview, xh); preview.style.setProperty("--gap", "6px"); hud.styleCrosshair(xh); };
  bind("xh-size", xh.size, (v) => `${v}px`, (v) => { xh.size = v; restyle(); });
  bind("xh-thick", xh.thick, (v) => `${v}px`, (v) => { xh.thick = v; restyle(); });
  const xc = $<HTMLSelectElement>("xh-color");
  xc.value = xh.color;
  xc.onchange = () => { xh.color = xc.value; restyle(); };
  const xd = $<HTMLInputElement>("xh-dot");
  xd.checked = xh.dot;
  xd.onchange = () => { xh.dot = xd.checked; restyle(); };
  const xy = $<HTMLInputElement>("xh-dynamic");
  xy.checked = xh.dynamic;
  xy.onchange = () => { xh.dynamic = xy.checked; restyle(); };
  restyle();
  const cb = $<HTMLInputElement>("colorblind");
  cb.checked = !!s.colorblind;
  cb.onchange = () => { s.colorblind = cb.checked; setColorblind(cb.checked); saveSettings(s); };
  const dn = $<HTMLInputElement>("damage-nums");
  dn.checked = s.damageNumbers !== false;
  dn.onchange = () => { s.damageNumbers = dn.checked; saveSettings(s); game?.applySettings(s); };
  const aa = $<HTMLInputElement>("aim-assist");
  aa.checked = s.aimAssist !== false;
  aa.onchange = () => { s.aimAssist = aa.checked; saveSettings(s); game?.applySettings(s); };
  const rb = $<HTMLInputElement>("rumble");
  rb.checked = s.rumble !== false;
  rb.onchange = () => { s.rumble = rb.checked; saveSettings(s); game?.applySettings(s); };
  const ta = $<HTMLInputElement>("toggle-ads");
  ta.checked = !!s.toggleAds;
  ta.onchange = () => { s.toggleAds = ta.checked; saveSettings(s); game?.applySettings(s); };
  const tc = $<HTMLInputElement>("toggle-crouch");
  tc.checked = !!s.toggleCrouch;
  tc.onchange = () => { s.toggleCrouch = tc.checked; saveSettings(s); game?.applySettings(s); };
  const kc = $<HTMLInputElement>("killcam-opt");
  kc.checked = s.killcam;
  kc.onchange = () => { s.killcam = kc.checked; saveSettings(s); game?.applySettings(s); };
  show("settings");
}
$("settings-done").onclick = () => {
  saveSettings(settings);
  game?.applySettings(settings);
  if (settingsReturn === "pause") show("pause");
  else show(settingsReturn);
};

addEventListener("keydown", (e) => {
  if (e.code === "Escape" && !$("settings").hidden && settingsReturn === "pause") { show("pause"); }
  if (e.code === "Escape" && !$("armory").hidden && armoryReturn === "pause") closeArmory();
});
document.addEventListener("pointerlockchange", () => document.body.classList.toggle("unlocked", !!game && !game.locked && $("pause").hidden === false));

// ------------------------------------------------------------ accounts

async function refreshAccount() {
  if (!account) return;
  $("signin").hidden = false;
  if (account.userId) {
    $("signin").textContent = "Sign out";
    $("account").innerHTML = `Signed in as <b>${esc(account.username ?? account.email ?? "")}</b> &middot; level ${account.level}`;
    if (account.username && !nameInput.value) nameInput.value = account.username;
  } else {
    $("signin").textContent = "Sign in";
    $("account").textContent = "Playing as a guest. Sign in to save stats and XP.";
  }
  // Account grants: max level lifts this device's career to the top level.
  if (account.maxLevel && career.xp < xpToReach(MAX_LEVEL)) { career.xp = xpToReach(MAX_LEVEL); saveCareer(career); }
  // Account grants (every gun, max level) change which cards are locked.
  renderLoadout();
}
async function refreshLeaderboard() {
  const rows = await leaderboard();
  $("leaderboard").innerHTML = rows.length
    ? `<h3>Leaderboard</h3><table><tr><th>Player</th><th>Lvl</th><th>Kills</th><th>K/D</th></tr>${rows.map((r) => `<tr><td>${esc(r.username)}</td><td>${r.level}</td><td>${r.kills}</td><td>${r.kills + r.deaths ? (r.kills / Math.max(1, r.deaths)).toFixed(2) : "-"}</td></tr>`).join("")}</table>`
    : "";
}
$("signin").onclick = async () => {
  if (account?.userId) { await signOut(); await refreshAccount(); return; }
  const email = prompt("Email for a sign-in link:");
  if (!email) return;
  const err = await sendMagicLink(email);
  $("menu-error").textContent = err ?? "Check your email for a sign-in link.";
};

void (async () => {
  account = await initAuth();
  await refreshAccount();
  await refreshLeaderboard();
  account?.client.auth.onAuthStateChange(() => { setTimeout(() => void refreshSession().then(refreshAccount), 0); });
})();

show("menu");
if (urlCode && settings.name) nameInput.focus();
