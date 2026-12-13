import { describe, expect, it } from "vitest";
import { Directory } from "./directory.ts";

const post = (d: Directory, path: string, body: unknown) => d.fetch(new Request(`https://directory${path}`, { method: "POST", body: JSON.stringify(body) }));
const list = async (d: Directory) => (await (await d.fetch(new Request("https://directory/list"))).json()) as Array<{ code: string; humans: number }>;

describe("match directory", () => {
  it("lists reported matches with people in them, busiest first, and drops removed ones", async () => {
    const d = new Directory({} as DurableObjectState, {});
    await post(d, "/report", { code: "a-1", mode: "tdm", map: "yard", phase: "lobby", humans: 1, bots: 3, host: "Ana" });
    await post(d, "/report", { code: "b-2", mode: "ffa", map: "foundry", phase: "playing", humans: 3, bots: 0, host: "Bo" });
    await post(d, "/report", { code: "c-3", mode: "tdm", map: "yard", phase: "lobby", humans: 0, bots: 5, host: "" });
    expect((await list(d)).map((m) => m.code)).toEqual(["b-2", "a-1"]);
    await post(d, "/remove", { code: "b-2" });
    expect((await list(d)).map((m) => m.code)).toEqual(["a-1"]);
  });

  it("rejects bad codes", async () => {
    const d = new Directory({} as DurableObjectState, {});
    expect((await post(d, "/report", { code: "../x", humans: 1 })).status).toBe(400);
  });
});
