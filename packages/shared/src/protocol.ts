import type { MoveInput, Vec3 } from "./movement.ts";

/** Client -> server */
export type ClientMessage =
  | { t: "hello"; name: string }
  | { t: "input"; seq: number; input: MoveInput; yaw: number; pitch: number };

/** Server -> client */
export type ServerMessage =
  | { t: "welcome"; id: string; tick: number }
  | { t: "snapshot"; tick: number; ack: number; players: Array<{ id: string; pos: Vec3; yaw: number }> }
  | { t: "full" };
