import request from "supertest";
import { FakeSshExecutor } from "./helpers/fakes";
import { buildTestApp, TestApp } from "./helpers/testApp";

const admin = (t: TestApp) => `Bearer ${t.token("admin")}`;

describe("Server registry (admin)", () => {
  it("servers: create -> 201 with defaults, no keyRef; duplicate name -> 409", async () => {
    const t = await buildTestApp();
    const res = await request(t.app)
      .post("/api/servers")
      .set("Authorization", admin(t))
      .send({ name: "web-1", host: "10.1.1.1", sshUser: "ops", keyRef: "/keys/web1" });

    expect(res.status).toBe(201);
    expect(res.body.server).toEqual({ id: expect.any(Number), name: "web-1", host: "10.1.1.1", port: 22, sshUser: "ops", isActive: true });
    expect(t.serverRepo.rows.find((s) => s.name === "web-1")!.keyRef).toBe("/keys/web1");

    const dup = await request(t.app)
      .post("/api/servers")
      .set("Authorization", admin(t))
      .send({ name: "web-1", host: "h", sshUser: "u", keyRef: "/k" });
    expect(dup.status).toBe(409);
  });

  it("servers: validation -> 400", async () => {
    const t = await buildTestApp();
    for (const body of [{}, { name: "a", host: "h", sshUser: "u" }, { name: "a", host: "h", sshUser: "u", keyRef: "/k", port: 70000 }]) {
      const res = await request(t.app).post("/api/servers").set("Authorization", admin(t)).send(body);
      expect(res.status).toBe(400);
    }
    for (const body of [{ name: "" }, { port: "22" }, { isActive: "no" }]) {
      const res = await request(t.app).patch(`/api/servers/${t.server.id}`).set("Authorization", admin(t)).send(body);
      expect(res.status).toBe(400);
    }
    expect((await request(t.app).patch("/api/servers/abc").set("Authorization", admin(t)).send({})).status).toBe(400);
    expect((await request(t.app).delete("/api/servers/0").set("Authorization", admin(t))).status).toBe(400);
  });

  it("servers: list and patch", async () => {
    const t = await buildTestApp();
    const patched = await request(t.app)
      .patch(`/api/servers/${t.server.id}`)
      .set("Authorization", admin(t))
      .send({ host: "10.0.0.50", port: 2222, sshUser: "root", name: "renamed" });
    expect(patched.status).toBe(200);
    expect(patched.body.server).toMatchObject({ host: "10.0.0.50", port: 2222, sshUser: "root", name: "renamed" });

    const list = await request(t.app).get("/api/servers").set("Authorization", admin(t));
    expect(list.body.servers).toHaveLength(1);
    expect(list.body.servers[0]).not.toHaveProperty("keyRef");

    const missing = await request(t.app).patch("/api/servers/999").set("Authorization", admin(t)).send({ host: "x" });
    expect(missing.status).toBe(404);
  });

  it("servers: DELETE is a soft delete; executing on an inactive server -> 404, no log row", async () => {
    const t = await buildTestApp();
    const del = await request(t.app).delete(`/api/servers/${t.server.id}`).set("Authorization", admin(t));
    expect(del.status).toBe(200);
    expect(del.body.server.isActive).toBe(false);
    expect(t.serverRepo.rows).toHaveLength(1);

    const exec = await request(t.app)
      .post("/api/ssh/execute-command")
      .set("Authorization", admin(t))
      .send({ serverId: t.server.id, command: "uptime" });
    expect(exec.status).toBe(404);
    expect(t.recording.calls).toBe(0);
    expect((t.ssh as FakeSshExecutor).calls).toHaveLength(0);

    // re-activate
    await request(t.app).patch(`/api/servers/${t.server.id}`).set("Authorization", admin(t)).send({ isActive: true });
    const again = await request(t.app)
      .post("/api/ssh/execute-command")
      .set("Authorization", admin(t))
      .send({ serverId: t.server.id, command: "uptime" });
    expect(again.status).toBe(200);
  });

  it("servers: unknown serverId -> 404; missing / invalid serverId -> 400", async () => {
    const t = await buildTestApp();
    const send = (body: object) => request(t.app).post("/api/ssh/execute-command").set("Authorization", admin(t)).send(body);
    expect((await send({ serverId: 999, command: "uptime" })).status).toBe(404);
    expect((await send({ command: "uptime" })).status).toBe(400);
    expect((await send({ serverId: "1", command: "uptime" })).status).toBe(400);
  });

  it("servers: the ssh2 target is built from the Server row and the key file is read per request", async () => {
    const t = await buildTestApp();
    await request(t.app).post("/api/ssh/execute-command").set("Authorization", admin(t)).send({ serverId: t.server.id, command: "uptime" });
    const fake = t.ssh as FakeSshExecutor;
    expect(fake.calls[0].target).toEqual({ host: "10.0.0.5", port: 22, username: "deploy", privateKey: Buffer.from(t.key.content) });
  });

  it("servers: unexpected service failure -> 500 without details", async () => {
    const t = await buildTestApp();
    jest.spyOn(t.serverRepo, "find").mockRejectedValue(new Error("db down"));
    const res = await request(t.app).get("/api/servers").set("Authorization", admin(t));
    expect(res.status).toBe(500);
    jest.spyOn(t.serverRepo, "findOne").mockRejectedValue(new Error("db down"));
    const exec = await request(t.app).post("/api/ssh/execute-command").set("Authorization", admin(t)).send({ serverId: 1, command: "uptime" });
    expect(exec.status).toBe(500);
    expect(exec.body).toEqual({ success: false, error: "Command execution failed" });
  });
});

describe("User management (admin)", () => {
  it("users: create, list, update role/password; never returns passwordHash", async () => {
    const t = await buildTestApp();
    const created = await request(t.app)
      .post("/api/users")
      .set("Authorization", admin(t))
      .send({ username: "new-op", password: "s3cret-pass", role: "operator", email: "op@example.test" });
    expect(created.status).toBe(201);
    expect(created.body.user).toEqual({
      id: expect.any(Number),
      username: "new-op",
      email: "op@example.test",
      role: "operator",
      isActive: true,
      createdAt: expect.any(String),
    });

    const stored = t.userRepo.rows.find((u) => u.username === "new-op")!;
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(stored.passwordHash).not.toContain("s3cret-pass");

    const login = await request(t.app).post("/api/auth/login").send({ username: "new-op", password: "s3cret-pass" });
    expect(login.status).toBe(200);

    const updated = await request(t.app)
      .patch(`/api/users/${created.body.user.id}`)
      .set("Authorization", admin(t))
      .send({ role: "admin", password: "another-pass", email: null });
    expect(updated.status).toBe(200);
    expect(updated.body.user).toMatchObject({ role: "admin", email: null });
    expect((await request(t.app).post("/api/auth/login").send({ username: "new-op", password: "s3cret-pass" })).status).toBe(401);
    expect((await request(t.app).post("/api/auth/login").send({ username: "new-op", password: "another-pass" })).status).toBe(200);

    const list = await request(t.app).get("/api/users").set("Authorization", admin(t));
    expect(list.body.users).toHaveLength(4);
    expect(JSON.stringify(list.body)).not.toContain("passwordHash");
  });

  it("users: validation, conflicts and not found", async () => {
    const t = await buildTestApp();
    const post = (body: object) => request(t.app).post("/api/users").set("Authorization", admin(t)).send(body);
    expect((await post({ username: "x" })).status).toBe(400);
    expect((await post({ username: "x", password: "long-enough-1", role: "root" })).status).toBe(400);
    expect((await post({ username: "x", password: "long-enough-1", email: 5 })).status).toBe(400);
    expect((await post({ username: "viewer-user", password: "long-enough-1" })).status).toBe(409);

    const patch = (id: string, body: object) => request(t.app).patch(`/api/users/${id}`).set("Authorization", admin(t)).send(body);
    expect((await patch("abc", {})).status).toBe(400);
    expect((await patch("1", { role: "root" })).status).toBe(400);
    expect((await patch("1", { password: "" })).status).toBe(400);
    expect((await patch("2", { password: "short" })).status).toBe(400);
    expect((await patch("2", { isActive: "no" })).status).toBe(400);
    expect((await patch("1", { email: 1 })).status).toBe(400);
    expect((await patch("999", { role: "viewer" })).status).toBe(404);
  });

  it("users: default role is viewer", async () => {
    const t = await buildTestApp();
    const res = await request(t.app).post("/api/users").set("Authorization", admin(t)).send({ username: "plain", password: "plain-password" });
    expect(res.body.user.role).toBe("viewer");
  });
});
