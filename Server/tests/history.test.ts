import request from "supertest";
import { parseHistoryQuery } from "../src/modules/History/history.query";
import { buildTestApp, TestApp } from "./helpers/testApp";

async function seed(t: TestApp, count: number) {
  const other = await t.serverService.create({ name: "other", host: "10.0.0.9", sshUser: "u", keyRef: t.key.path });
  for (let i = 0; i < count; i++) {
    await t.historyService.saveHistory({
      userId: i % 2 === 0 ? t.users.admin.id : t.users.operator.id,
      serverId: i % 3 === 0 ? other.id : t.server.id,
      command: `cmd-${i}`,
      output: `out-${i}`,
      exitCode: i % 4 === 0 ? 1 : 0,
      success: i % 4 !== 0,
      startedAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
      durationMs: i,
      truncated: false,
    });
  }
  return other;
}

const get = (t: TestApp, query: string) =>
  request(t.app).get(`/api/getCommandHistory${query}`).set("Authorization", `Bearer ${t.token("viewer")}`);

describe("history: GET /api/getCommandHistory", () => {
  it("history: default page 1, limit 20, newest first, with total", async () => {
    const t = await buildTestApp({ history: "repository" });
    await seed(t, 25);

    const res = await get(t, "");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, limit: 20, total: 25 });
    expect(res.body.history).toHaveLength(20);
    expect(res.body.history[0].command).toBe("cmd-24");
  });

  it("history: page 2 continues where page 1 ended", async () => {
    const t = await buildTestApp({ history: "repository" });
    await seed(t, 25);
    const res = await get(t, "?page=2&limit=10");
    expect(res.body.history.map((h: { command: string }) => h.command)).toEqual(
      Array.from({ length: 10 }, (_, i) => `cmd-${14 - i}`)
    );
  });

  it("history: limit is capped at 100", async () => {
    const t = await buildTestApp({ history: "repository" });
    const res = await get(t, "?limit=500");
    expect(res.body.limit).toBe(100);
  });

  it("history: filters by userId, serverId, success and time range", async () => {
    const t = await buildTestApp({ history: "repository" });
    const other = await seed(t, 12);

    const byUser = await get(t, `?userId=${t.users.operator.id}`);
    expect(byUser.body.total).toBe(6);
    expect(byUser.body.history.every((h: { user: { id: number } }) => h.user.id === t.users.operator.id)).toBe(true);

    const byServer = await get(t, `?serverId=${other.id}`);
    expect(byServer.body.history.map((h: { command: string }) => h.command)).toEqual(["cmd-9", "cmd-6", "cmd-3", "cmd-0"]);

    const failed = await get(t, "?success=false");
    expect(failed.body.history.map((h: { command: string }) => h.command)).toEqual(["cmd-8", "cmd-4", "cmd-0"]);

    const range = await get(t, "?from=2026-01-01T00:03:00Z&to=2026-01-01T00:05:00Z");
    expect(range.body.history.map((h: { command: string }) => h.command)).toEqual(["cmd-5", "cmd-4", "cmd-3"]);

    const fromOnly = await get(t, "?from=2026-01-01T00:10:00Z");
    expect(fromOnly.body.total).toBe(2);
    const toOnly = await get(t, "?to=2026-01-01T00:01:00Z");
    expect(toOnly.body.total).toBe(2);
  });

  it("history: rows carry user {id, username} and server {id, name, host} only", async () => {
    const t = await buildTestApp({ history: "repository" });
    await seed(t, 1);
    const res = await get(t, "");
    expect(res.body.history[0]).toEqual({
      id: expect.any(Number),
      command: "cmd-0",
      output: "out-0",
      exitCode: 1,
      success: false,
      startedAt: "2026-01-01T00:00:00.000Z",
      durationMs: 0,
      truncated: false,
      user: { id: t.users.admin.id, username: "admin-user" },
      server: { id: expect.any(Number), name: "other", host: "10.0.0.9" },
    });
  });

  it("history: startedAt is stored and returned in UTC without any shift", async () => {
    const t = await buildTestApp({ history: "repository" });
    const startedAt = new Date("2026-06-01T12:00:00.000Z");
    await t.historyService.saveHistory({
      userId: t.users.admin.id, serverId: t.server.id, command: "c", output: "", exitCode: 0, success: true, startedAt, durationMs: 1, truncated: false,
    });
    expect(t.logRepo.rows[0].startedAt.toISOString()).toBe("2026-06-01T12:00:00.000Z");
    const res = await get(t, "");
    expect(res.body.history[0].startedAt).toBe("2026-06-01T12:00:00.000Z");
  });

  it("history: invalid query values -> 400", async () => {
    const t = await buildTestApp({ history: "repository" });
    for (const q of ["?page=0", "?limit=-1", "?limit=abc", "?userId=x", "?serverId=1.5", "?success=yes", "?from=not-a-date", "?from=2026-02-01&to=2026-01-01"]) {
      const res = await get(t, q);
      expect({ q, status: res.status }).toEqual({ q, status: 400 });
    }
  });

  it("history: service failure -> 500", async () => {
    const t = await buildTestApp({ history: "repository" });
    jest.spyOn(t.logRepo, "findAndCount").mockRejectedValue(new Error("db down"));
    const res = await get(t, "");
    expect(res.status).toBe(500);
  });

  it("history: parseHistoryQuery ignores repeated (array) params", () => {
    expect(parseHistoryQuery({ page: ["1", "2"] })).toEqual({ ok: true, value: { page: 1, limit: 20 } });
  });
});

describe("I2: log rows are append-only", () => {
  it("I2: the only write is INSERT; no update/delete route exists for history", async () => {
    const t = await buildTestApp({ history: "repository" });
    const save = jest.spyOn(t.logRepo, "save");
    const insert = jest.spyOn(t.logRepo, "insert");

    await request(t.app)
      .post("/api/ssh/execute-command")
      .set("Authorization", `Bearer ${t.token("admin")}`)
      .send({ serverId: t.server.id, command: "uptime" });

    expect(insert).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();

    for (const method of ["put", "patch", "delete"] as const) {
      const res = await request(t.app)[method]("/api/getCommandHistory").set("Authorization", `Bearer ${t.token("admin")}`);
      expect(res.status).toBe(404);
    }
    expect(t.logRepo.rows).toHaveLength(1);
  });
});
