import * as THREE from "three";
import {
  TICK_SECONDS,
  stepMovement,
  type ClientMessage,
  type MoveInput,
  type MoveState,
  type ServerMessage,
} from "@sps/shared";

const EYE_HEIGHT = 1.7;
const hud = document.getElementById("hud")!;

// --- Scene: gray-box placeholder ---
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb4c7);
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.5));
const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.05, 500);
camera.rotation.order = "YXZ";

const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x777777 }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const grid = new THREE.GridHelper(60, 60, 0x555555, 0x666666);
scene.add(grid);
for (const [x, z, w, h, d] of [[8, 0, 4, 1.2, 4], [-10, 6, 2, 2, 8], [0, -12, 10, 1, 2]] as const) {
  const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: 0x8a8a8a }));
  box.position.set(x, h / 2, z);
  scene.add(box);
}

// --- Input ---
const keys = new Set<string>();
let yaw = 0;
let pitch = 0;
addEventListener("keydown", (e) => keys.add(e.code));
addEventListener("keyup", (e) => keys.delete(e.code));
renderer.domElement.addEventListener("click", () => renderer.domElement.requestPointerLock());
addEventListener("mousemove", (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  yaw -= e.movementX * 0.0022;
  pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * 0.0022));
});

function readInput(): MoveInput {
  const f = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
  const r = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
  // Rotate local (right, forward) into world XZ. Camera looks down -Z at yaw 0.
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return {
    wishX: r * cos - f * sin,
    wishZ: -r * sin - f * cos,
    sprint: keys.has("ShiftLeft"),
    crouch: keys.has("KeyC"),
    jump: keys.has("Space"),
  };
}

// --- Network: connect to a match room (Durable Object) ---
const matchId = new URLSearchParams(location.search).get("match") ?? "lobby";
const proto = location.protocol === "https:" ? "wss" : "ws";
let ws: WebSocket | null = null;
let myId = "";
let seq = 0;
const others = new Map<string, THREE.Mesh>();
let ping = 0;

function connect() {
  ws = new WebSocket(`${proto}://${location.host}/match/${encodeURIComponent(matchId)}`);
  ws.onopen = () => send({ t: "hello", name: "player" });
  ws.onmessage = (ev) => onServer(JSON.parse(String(ev.data)) as ServerMessage);
  ws.onclose = () => setTimeout(connect, 2000);
}
function send(m: ClientMessage) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
}
function onServer(m: ServerMessage) {
  if (m.t === "welcome") myId = m.id;
  if (m.t === "full") hud.textContent = "Match is full (6 players).";
  if (m.t === "snapshot") {
    ping = seq - m.ack;
    const seen = new Set<string>();
    for (const p of m.players) {
      if (p.id === myId) continue;
      seen.add(p.id);
      let mesh = others.get(p.id);
      if (!mesh) {
        mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1.0), new THREE.MeshStandardMaterial({ color: 0xd9534f }));
        scene.add(mesh);
        others.set(p.id, mesh);
      }
      mesh.position.set(p.pos.x, p.pos.y + 0.9, p.pos.z);
    }
    for (const [id, mesh] of others) {
      if (!seen.has(id)) {
        scene.remove(mesh);
        others.delete(id);
      }
    }
  }
}
connect();

// --- Fixed-step loop with local prediction ---
let me: MoveState = { pos: { x: 0, y: 0, z: 8 }, vel: { x: 0, y: 0, z: 0 }, grounded: true };
let acc = 0;
let last = performance.now();
function frame(now: number) {
  acc += Math.min((now - last) / 1000, 0.25);
  last = now;
  while (acc >= TICK_SECONDS) {
    const input = readInput();
    me = stepMovement(me, input, TICK_SECONDS);
    send({ t: "input", seq: ++seq, input, yaw, pitch });
    acc -= TICK_SECONDS;
  }
  camera.position.set(me.pos.x, me.pos.y + EYE_HEIGHT, me.pos.z);
  camera.rotation.set(pitch, yaw, 0);
  const speed = Math.hypot(me.vel.x, me.vel.z).toFixed(1);
  if (myId) hud.textContent = `match ${matchId} | ${others.size + 1} players | ${speed} m/s | ${ping} ticks behind`;
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
