import request from "supertest";
import { Ssh2Executor } from "../src/modules/Command/ssh2.executor";
import { SshConnectionError, SshTimeoutError } from "../src/utils/errors";
import { FakeSsh2Client, FakeSshExecutor, succeed } from "./helpers/fakes";
import { buildTestApp, consoleOutput } from "./helpers/testApp";

const execute = (app: Parameters<typeof request>[0], token: string, body: object) =>
  request(app).post("/api/ssh/execute-command").set("Authorization", `Bearer ${token}`).send(body);

describe("I1: exactly one log row per authorised request, written before the response", () => {
  const scenarios: [string, FakeSshExecutor, number][] = [
    ["success (exit 0)", new FakeSshExecutor(succeed("hello\n")), 200],
    [
      "non-zero exit",
      new FakeSshExecutor(async () => ({ stdout: "", stderr: "boom\n", exitCode: 2, truncated: false })),
      500,
    ],
    [
      "connection error",
      new FakeSshExecutor(async () => {
        throw new SshConnectionError("connect ECONNREFUSED 10.0.0.5:22");
      }),
      500,
    ],
    [
      "timeout",
      new FakeSshExecutor(async () => {
        throw new SshTimeoutError(1000);
      }),
      500,
    ],
  ];

  it.each(scenarios)("I1: %s -> saveHistory called exactly once, before the response", async (_name, ssh, status) => {
    const t = await buildTestApp({ ssh });

    const res = await execute(t.app, t.token("admin"), { serverId: t.server.id, command: "some command" });

    expect(res.status).toBe(status);
    expect(t.recording.calls).toBe(1);
    expect(t.recording.records).toHaveLength(1);
    expect(t.events).toEqual(["saveHistory", "response"]);
  });

  it("I1: a request rejected before permission (403) writes no log row", async () => {
    const t = await buildTestApp();
    const res = await execute(t.app, t.token("viewer"), { serverId: t.server.id, command: "df -h" });
    expect(res.status).toBe(403);
    expect(t.recording.calls).toBe(0);
  });

  it("I1: unreadable key file is logged as a failure (one row, before the response)", async () => {
    const t = await buildTestApp();
    await t.serverService.update(t.server.id, { keyRef: "/definitely/missing/key" });

    const res = await execute(t.app, t.token("admin"), { serverId: t.server.id, command: "uptime" });

    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ success: false, error: "SSH key could not be loaded", exitCode: null });
    expect(t.recording.calls).toBe(1);
    expect(t.events).toEqual(["saveHistory", "response"]);
  });
});

describe("I1-fail-closed: a failed log write never returns command output", () => {
  it("I1-fail-closed: saveHistory throws -> 500 'Audit log write failed', no stdout, no hang", async () => {
    const t = await buildTestApp({ ssh: new FakeSshExecutor(succeed("TOP-SECRET-OUTPUT\n")) });
    t.recording.fail = true;

    const res = await execute(t.app, t.token("admin"), { serverId: t.server.id, command: "uptime" }).timeout(3000);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Audit log write failed" });
    expect(JSON.stringify(res.body)).not.toContain("TOP-SECRET-OUTPUT");
    expect(t.recording.calls).toBe(1);
  });

  it("I1-fail-closed: saveHistory throws after a failed command -> still 500 and settles", async () => {
    const t = await buildTestApp({
      ssh: new FakeSshExecutor(async () => {
        throw new SshConnectionError("Connection lost before handshake");
      }),
    });
    t.recording.fail = true;

    const res = await execute(t.app, t.token("admin"), { serverId: t.server.id, command: "uptime" }).timeout(3000);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Audit log write failed" });
  });

  it("I1-fail-closed: with the real Ssh2Executor the request settles when saveHistory throws inside the close path", async () => {
    const client = new FakeSsh2Client("ready", (ch) => {
      ch.emit("data", Buffer.from("out"));
      ch.emit("exit", 0);
      ch.emit("close", 0);
    });
    const t = await buildTestApp({ ssh: new Ssh2Executor(() => client.asClient()) });
    t.recording.fail = true;

    const res = await execute(t.app, t.token("admin"), { serverId: t.server.id, command: "uptime" }).timeout(3000);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Audit log write failed" });
    expect(client.endCalls).toBeGreaterThanOrEqual(1);
  });
});

describe("I3: stored output is stdout on success, stderr / error text on failure", () => {
  it("I3: success -> output = stdout (and response carries stdout)", async () => {
    const t = await buildTestApp({
      ssh: new FakeSshExecutor(async () => ({ stdout: "Filesystem 1K-blocks\n", stderr: "warning: x\n", exitCode: 0, truncated: false })),
    });

    const res = await execute(t.app, t.token("admin"), { serverId: t.server.id, command: "df" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, stdout: "Filesystem 1K-blocks\n", exitCode: 0, durationMs: expect.any(Number), truncated: false });
    expect(t.recording.records[0]).toMatchObject({ output: "Filesystem 1K-blocks\n", success: true, exitCode: 0 });
  });

  it("I3: non-zero exit -> output = stderr", async () => {
    const t = await buildTestApp({
      ssh: new FakeSshExecutor(async () => ({ stdout: "partial\n", stderr: "ls: cannot access 'x'\n", exitCode: 2, truncated: false })),
    });

    const res = await execute(t.app, t.token("admin"), { serverId: t.server.id, command: "ls x" });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, stderr: "ls: cannot access 'x'\n", exitCode: 2, durationMs: expect.any(Number), truncated: false });
    expect(t.recording.records[0]).toMatchObject({ output: "ls: cannot access 'x'\n", success: false, exitCode: 2 });
  });

  it("I3: non-zero exit with empty stderr -> output = error text", async () => {
    const t = await buildTestApp({
      ssh: new FakeSshExecutor(async () => ({ stdout: "", stderr: "", exitCode: 1, truncated: false })),
    });
    await execute(t.app, t.token("admin"), { serverId: t.server.id, command: "false" });
    expect(t.recording.records[0]).toMatchObject({ output: "Command failed with exit code 1", success: false });
  });

  it("I3: connection error -> output = error text, exitCode null", async () => {
    const t = await buildTestApp({
      ssh: new FakeSshExecutor(async () => {
        throw new SshConnectionError("All configured authentication methods failed");
      }),
    });

    const res = await execute(t.app, t.token("admin"), { serverId: t.server.id, command: "uptime" });

    expect(res.body).toMatchObject({
      success: false,
      error: "SSH connection error: All configured authentication methods failed",
      exitCode: null,
    });
    expect(t.recording.records[0]).toMatchObject({
      output: "SSH connection error: All configured authentication methods failed",
      success: false,
      exitCode: null,
    });
  });
});

describe("I4: history is returned newest first", () => {
  it("I4: rows inserted out of order come back ordered by startedAt DESC", async () => {
    const t = await buildTestApp({ history: "repository" });
    const base = { userId: t.users.admin.id, serverId: t.server.id, output: "", exitCode: 0, success: true, durationMs: 5, truncated: false };
    for (const [command, iso] of [
      ["middle", "2026-03-02T10:00:00.000Z"],
      ["oldest", "2026-03-01T10:00:00.000Z"],
      ["newest", "2026-03-03T10:00:00.000Z"],
      ["middle-later", "2026-03-02T10:00:00.001Z"],
    ] as const) {
      await t.historyService.saveHistory({ ...base, command, startedAt: new Date(iso) });
    }

    const res = await request(t.app).get("/api/getCommandHistory").set("Authorization", `Bearer ${t.token("viewer")}`);

    expect(res.status).toBe(200);
    expect(res.body.history.map((h: { command: string }) => h.command)).toEqual(["newest", "middle-later", "middle", "oldest"]);
    const times = res.body.history.map((h: { startedAt: string }) => Date.parse(h.startedAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it("I4: rows written by real executions come back newest first", async () => {
    const t = await buildTestApp({ history: "repository" });
    for (const command of ["uptime", "whoami", "df -h"]) {
      await execute(t.app, t.token("operator"), { serverId: t.server.id, command });
      await new Promise((r) => setTimeout(r, 5));
    }
    const res = await request(t.app).get("/api/getCommandHistory").set("Authorization", `Bearer ${t.token("viewer")}`);
    expect(res.body.history.map((h: { command: string }) => h.command)).toEqual(["df -h", "whoami", "uptime"]);
  });
});

describe("I5: keyRef, key content and JWT_SECRET never leak", () => {
  it("I5: responses, log rows and console output never contain keyRef, key content or JWT_SECRET", async () => {
    const secret = process.env.JWT_SECRET!;
    const keyBodies: Buffer[] = [];
    const t = await buildTestApp({
      history: "repository",
      ssh: new FakeSshExecutor(async (_cmd, target) => {
        keyBodies.push(target.privateKey);
        return { stdout: "up 3 days\n", stderr: "", exitCode: 0, truncated: false };
      }),
    });
    const admin = `Bearer ${t.token("admin")}`;
    const bodies: unknown[] = [];
    const call = async (req: request.Test) => {
      const res = await req;
      bodies.push(res.body, res.headers);
      return res;
    };

    // server registry
    await call(request(t.app).get("/api/servers").set("Authorization", admin));
    const created = await call(
      request(t.app)
        .post("/api/servers")
        .set("Authorization", admin)
        .send({ name: "second", host: "10.0.0.6", sshUser: "ops", keyRef: t.key.path })
    );
    await call(request(t.app).patch(`/api/servers/${created.body.server.id}`).set("Authorization", admin).send({ keyRef: t.key.path }));
    await call(request(t.app).delete(`/api/servers/${created.body.server.id}`).set("Authorization", admin));
    // execution: success, then failure with a missing key file (path must not leak)
    await call(request(t.app).post("/api/ssh/execute-command").set("Authorization", admin).send({ serverId: t.server.id, command: "uptime" }));
    await t.serverService.update(t.server.id, { keyRef: "/secret/location/id_ed25519" });
    await call(request(t.app).post("/api/ssh/execute-command").set("Authorization", admin).send({ serverId: t.server.id, command: "uptime" }));
    // history and users (relations hydrated with full rows incl. keyRef / passwordHash)
    await call(request(t.app).get("/api/getCommandHistory").set("Authorization", admin));
    await call(request(t.app).get("/api/users").set("Authorization", admin));
    // login + rejected auth attempts
    await call(request(t.app).post("/api/auth/login").send({ username: "admin-user", password: "wrong" }));
    await call(request(t.app).get("/api/getCommandHistory").set("Authorization", `Bearer ${t.token("admin")}x`));

    // the executor did get the key, read from keyRef for this request
    expect(keyBodies[0].toString()).toBe(t.key.content);

    const haystacks = {
      responses: JSON.stringify(bodies),
      logRows: JSON.stringify(t.logRepo.rows.map(({ id, userId, serverId, command, output, exitCode, success, startedAt, durationMs, truncated }) => ({ id, userId, serverId, command, output, exitCode, success, startedAt, durationMs, truncated }))),
      console: consoleOutput(),
    };
    for (const [where, text] of Object.entries(haystacks)) {
      for (const needle of [t.key.path, JSON.stringify(t.key.path).slice(1, -1), "/secret/location/id_ed25519", t.key.content.trim(), "FAKE-KEY-MATERIAL", secret, "keyRef", "passwordHash", "$2"]) {
        if (where === "console" && needle === "$2") continue;
        expect({ where, leaked: text.includes(needle) ? needle : null }).toEqual({ where, leaked: null });
      }
    }
    expect(t.logRepo.rows).toHaveLength(2);
  });
});
