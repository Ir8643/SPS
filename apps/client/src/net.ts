import { decodeFrame, decodePlayers, type ClientMessage, type ServerMessage } from "@sps/shared";

/** WebSocket wrapper with optional fake latency for testing netcode. */
export class Connection {
  ws: WebSocket;
  fakeLagMs = 0;
  fakeJitterMs = 0;
  rtt = 0;
  private slots = new Map<number, string>();
  open = false;
  private handlers: Array<(m: ServerMessage) => void> = [];
  private closeHandlers: Array<(reason: string) => void> = [];
  private pingTimer: ReturnType<typeof setInterval>;

  constructor(code: string) {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    this.ws = new WebSocket(`${proto}://${location.host}/match/${encodeURIComponent(code)}`);
    this.ws.onopen = () => { this.open = true; };
    this.ws.binaryType = "arraybuffer";
    this.ws.onmessage = (ev) => {
      let m: ServerMessage;
      if (ev.data instanceof ArrayBuffer) {
        // Binary snapshot: JSON for the rest, packed player records keyed by slot.
        const { rest, players } = decodeFrame(ev.data);
        m = { ...(rest as object), players: decodePlayers(players, (s) => this.slots.get(s) ?? `slot${s}`) } as ServerMessage;
      } else {
        m = JSON.parse(String(ev.data)) as ServerMessage;
        if (m.t === "lobby" || m.t === "welcome") for (const p of m.lobby.players) if (p.slot !== undefined) this.slots.set(p.slot, p.id);
      }
      this.delay(() => {
        if (m.t === "pong") this.rtt = performance.now() - m.c;
        for (const h of this.handlers) h(m);
      });
    };
    this.ws.onclose = (ev) => { this.open = false; for (const h of this.closeHandlers) h(ev.reason || "Disconnected"); };
    this.pingTimer = setInterval(() => this.send({ t: "ping", c: performance.now(), rtt: Math.round(this.rtt) }), 1000);
  }

  private delay(fn: () => void) {
    const ms = this.fakeLagMs / 2 + Math.random() * this.fakeJitterMs;
    if (ms <= 0) fn();
    else setTimeout(fn, ms);
  }

  onMessage(h: (m: ServerMessage) => void) { this.handlers.push(h); }
  onClose(h: (reason: string) => void) { this.closeHandlers.push(h); }

  send(m: ClientMessage) {
    const data = JSON.stringify(m);
    this.delay(() => { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(data); });
  }

  whenOpen(): Promise<void> {
    if (this.open) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.ws.addEventListener("open", () => resolve(), { once: true });
      this.ws.addEventListener("error", () => reject(new Error("Could not connect to the match server.")), { once: true });
    });
  }

  close() {
    clearInterval(this.pingTimer);
    this.ws.close();
  }
}
