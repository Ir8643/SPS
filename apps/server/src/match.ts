import { DurableObject } from "cloudflare:workers";
import {
  MAX_PLAYERS,
  TICK_RATE,
  TICK_SECONDS,
  stepMovement,
  type ClientMessage,
  type MoveInput,
  type MoveState,
  type ServerMessage,
} from "@sps/shared";

interface Player {
  id: string;
  ws: WebSocket;
  state: MoveState;
  input: MoveInput;
  yaw: number;
  ack: number;
}

const IDLE: MoveInput = { wishX: 0, wishZ: 0, sprint: false, crouch: false, jump: false };
/** Snapshots go out at 20 Hz; the sim runs at TICK_RATE. */
const SNAPSHOT_EVERY = TICK_RATE / 20;

/** Authoritative match room. One instance per match id. */
export class Match extends DurableObject {
  private players = new Map<string, Player>();
  private tick = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    server.accept();

    if (this.players.size >= MAX_PLAYERS) {
      server.send(JSON.stringify({ t: "full" } satisfies ServerMessage));
      server.close(1013, "full");
      return new Response(null, { status: 101, webSocket: client });
    }

    const id = crypto.randomUUID().slice(0, 8);
    const player: Player = {
      id,
      ws: server,
      state: { pos: { x: (this.players.size - 2.5) * 2, y: 0, z: 8 }, vel: { x: 0, y: 0, z: 0 }, grounded: true },
      input: IDLE,
      yaw: 0,
      ack: 0,
    };
    this.players.set(id, player);
    server.addEventListener("message", (ev) => this.onMessage(player, ev.data));
    server.addEventListener("close", () => this.remove(id));
    server.addEventListener("error", () => this.remove(id));
    this.send(player, { t: "welcome", id, tick: this.tick });
    this.timer ??= setInterval(() => this.step(), 1000 / TICK_RATE);

    return new Response(null, { status: 101, webSocket: client });
  }

  private onMessage(p: Player, data: string | ArrayBuffer) {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(typeof data === "string" ? data : new TextDecoder().decode(data)) as ClientMessage;
    } catch {
      return;
    }
    if (msg.t === "input" && msg.seq > p.ack) {
      p.input = msg.input;
      p.yaw = msg.yaw;
      p.ack = msg.seq;
    }
  }

  private step() {
    this.tick++;
    for (const p of this.players.values()) p.state = stepMovement(p.state, p.input, TICK_SECONDS);
    if (this.tick % SNAPSHOT_EVERY !== 0) return;
    const players = [...this.players.values()].map((p) => ({ id: p.id, pos: p.state.pos, yaw: p.yaw }));
    for (const p of this.players.values()) {
      this.send(p, { t: "snapshot", tick: this.tick, ack: p.ack, players });
    }
  }

  private send(p: Player, m: ServerMessage) {
    try {
      p.ws.send(JSON.stringify(m));
    } catch {
      this.remove(p.id);
    }
  }

  private remove(id: string) {
    this.players.delete(id);
    if (this.players.size === 0 && this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}
