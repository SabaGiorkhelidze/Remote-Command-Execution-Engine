import request from "supertest";
import { Role } from "../src/types/auth";
import { BadRequestError, ConflictError } from "../src/utils/errors";
import { buildTestApp, consoleOutput, TEST_PASSWORD, TestApp } from "./helpers/testApp";

const bearer = (t: TestApp, role: Role) => `Bearer ${t.token(role)}`;
const login = (t: TestApp, username: string, password: string) =>
  request(t.app).post("/api/auth/login").send({ username, password });
const execute = (t: TestApp, token: string) =>
  request(t.app).post("/api/ssh/execute-command").set("Authorization", token).send({ serverId: t.server.id, command: "uptime" });

describe("User management: access", () => {
  it("users: non-admins get 403 on every /api/users management route", async () => {
    const t = await buildTestApp();
    const routes: [string, string, object | undefined][] = [
      ["get", "/api/users", undefined],
      ["get", "/api/users?role=admin&isActive=true&page=1&limit=5", undefined],
      ["post", "/api/users", { username: "x", password: "long-enough-1", role: "admin" }],
      ["patch", "/api/users/1", { role: "viewer" }],
      ["patch", "/api/users/2", { isActive: false }],
      ["post", "/api/users/1/reset-password", { newPassword: "long-enough-1" }],
    ];
    for (const role of ["viewer", "operator"] as Role[]) {
      for (const [method, path, body] of routes) {
        const req = (request(t.app) as unknown as Record<string, (p: string) => request.Test>)[method](path).set("Authorization", bearer(t, role));
        const res = await (body ? req.send(body) : req);
        expect({ role, method, path, status: res.status }).toEqual({ role, method, path, status: 403 });
      }
    }
    // nothing changed
    expect(t.userRepo.rows.map((u) => [u.username, u.role, u.isActive])).toEqual([
      ["admin-user", "admin", true],
      ["operator-user", "operator", true],
      ["viewer-user", "viewer", true],
    ]);
  });
});

describe("User management: create and list", () => {
  it("users: duplicate username -> 409; password shorter than 8 -> 400", async () => {
    const t = await buildTestApp();
    const post = (body: object) => request(t.app).post("/api/users").set("Authorization", bearer(t, "admin")).send(body);

    expect((await post({ username: "nino", email: "n@example.test", password: "nino-password", role: "operator" })).status).toBe(201);
    const dup = await post({ username: "nino", password: "another-password", role: "viewer" });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatch(/already exists/);

    const short = await post({ username: "short", password: "1234567", role: "viewer" });
    expect(short.status).toBe(400);
    expect(short.body.error).toMatch(/at least 8 characters/);
    expect(t.userRepo.rows.some((u) => u.username === "short")).toBe(false);
    expect((await post({ username: "eight", password: "12345678" })).status).toBe(201);
    expect((await post({ username: "long", password: "x".repeat(73) })).status).toBe(400);
  });

  it("users: list is paginated and filtered by role and isActive", async () => {
    const t = await buildTestApp();
    const admin = bearer(t, "admin");
    for (let i = 1; i <= 5; i++) {
      await request(t.app).post("/api/users").set("Authorization", admin).send({ username: `v${i}`, password: "viewer-pass-1", role: "viewer" });
    }
    await request(t.app).patch("/api/users/4").set("Authorization", admin).send({ isActive: false });
    const list = (q: string) => request(t.app).get(`/api/users${q}`).set("Authorization", admin);

    const page2 = await list("?page=2&limit=3");
    expect(page2.status).toBe(200);
    expect(page2.body).toMatchObject({ page: 2, limit: 3, total: 8 });
    expect(page2.body.users.map((u: { username: string }) => u.username)).toEqual(["v1", "v2", "v3"]);

    const viewers = await list("?role=viewer");
    expect(viewers.body.total).toBe(6);
    expect(viewers.body.users.every((u: { role: string }) => u.role === "viewer")).toBe(true);

    const inactive = await list("?isActive=false");
    expect(inactive.body.users.map((u: { username: string }) => u.username)).toEqual(["v1"]);
    expect((await list("?role=viewer&isActive=true")).body.total).toBe(5);

    const defaults = await list("");
    expect(defaults.body).toMatchObject({ page: 1, limit: 20, total: 8 });

    for (const q of ["?page=0", "?limit=101", "?limit=abc", "?role=root", "?isActive=yes"]) {
      expect({ q, status: (await list(q)).status }).toEqual({ q, status: 400 });
    }
  });

  it("users: passwordHash never appears in any response", async () => {
    const t = await buildTestApp();
    const admin = bearer(t, "admin");
    const bodies: string[] = [];
    const keep = (res: request.Response) => {
      bodies.push(JSON.stringify(res.body), JSON.stringify(res.headers));
      return res;
    };

    const created = keep(await request(t.app).post("/api/users").set("Authorization", admin).send({ username: "nino", password: "nino-password", role: "operator" }));
    const id = created.body.user.id;
    keep(await request(t.app).get("/api/users").set("Authorization", admin));
    keep(await request(t.app).get("/api/users?isActive=true&role=operator").set("Authorization", admin));
    keep(await request(t.app).get("/api/users/options").set("Authorization", admin));
    keep(await request(t.app).patch(`/api/users/${id}`).set("Authorization", admin).send({ role: "viewer", email: "n@example.test", isActive: false }));
    keep(await request(t.app).patch(`/api/users/${id}`).set("Authorization", admin).send({ isActive: true, password: "patched-password" }));
    keep(await request(t.app).post(`/api/users/${id}/reset-password`).set("Authorization", admin).send({ newPassword: "reset-password" }));
    keep(await request(t.app).post("/api/users").set("Authorization", admin).send({ username: "nino", password: "nino-password" }));
    const nino = keep(await login(t, "nino", "reset-password"));
    keep(await request(t.app).get("/api/auth/me").set("Authorization", `Bearer ${nino.body.token}`));
    keep(await request(t.app).post("/api/auth/change-password").set("Authorization", `Bearer ${nino.body.token}`).send({ currentPassword: "reset-password", newPassword: "changed-password" }));
    keep(await request(t.app).post("/api/auth/change-password").set("Authorization", `Bearer ${nino.body.token}`).send({ currentPassword: "wrong-password", newPassword: "changed-password" }));

    const all = bodies.join("\n");
    expect(all).not.toContain("passwordHash");
    expect(all).not.toMatch(/\$2[aby]\$/);
    for (const pw of ["nino-password", "patched-password", "reset-password", "changed-password", "wrong-password"]) {
      expect(all).not.toContain(pw);
    }
  });
});

describe("User management: safety rules", () => {
  it("users: an admin cannot demote or deactivate themselves (400)", async () => {
    const t = await buildTestApp();
    const patchSelf = (body: object) =>
      request(t.app).patch(`/api/users/${t.users.admin.id}`).set("Authorization", bearer(t, "admin")).send(body);

    for (const body of [{ role: "operator" }, { role: "viewer" }, { isActive: false }]) {
      const res = await patchSelf(body);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("You cannot demote or deactivate your own account");
    }
    expect(t.userRepo.rows[0]).toMatchObject({ role: "admin", isActive: true });
    // harmless self-edits still work
    expect((await patchSelf({ role: "admin", isActive: true, email: "me@example.test" })).status).toBe(200);
  });

  it("users: the last active admin cannot be demoted or deactivated (409)", async () => {
    const t = await buildTestApp();
    const admin = bearer(t, "admin");
    // second admin
    const second = await request(t.app).post("/api/users").set("Authorization", admin).send({ username: "admin-2", password: "admin-2-password", role: "admin" });
    const secondId: number = second.body.user.id;

    // with two active admins, one may demote the other
    expect((await request(t.app).patch(`/api/users/${secondId}`).set("Authorization", admin).send({ role: "operator" })).status).toBe(200);
    expect((await request(t.app).patch(`/api/users/${secondId}`).set("Authorization", admin).send({ role: "admin" })).status).toBe(200);
    // and deactivate them
    expect((await request(t.app).patch(`/api/users/${secondId}`).set("Authorization", admin).send({ isActive: false })).status).toBe(200);

    // admin-user is now the last active admin. Through the API only they could touch
    // themselves (blocked by the self rule), so the service rule is exercised with
    // another actor id (e.g. the now-deactivated admin-2 acting with a stale view).
    for (const input of [{ role: "viewer" as Role }, { isActive: false }]) {
      await expect(t.userService.updateUser(secondId, t.users.admin.id, input)).rejects.toThrow(ConflictError);
      await expect(t.userService.updateUser(secondId, t.users.admin.id, input)).rejects.toThrow("Cannot demote or deactivate the last active admin");
    }
    // self rule wins over the last-admin rule (400, not 409)
    await expect(t.userService.updateUser(t.users.admin.id, t.users.admin.id, { isActive: false })).rejects.toThrow(BadRequestError);
    // an INACTIVE admin can be demoted: it is not counted as an active admin
    expect((await request(t.app).patch(`/api/users/${secondId}`).set("Authorization", admin).send({ role: "viewer" })).status).toBe(200);
    expect(t.userRepo.rows[0]).toMatchObject({ role: "admin", isActive: true });
  });
});

describe("User management: deactivation and role changes apply immediately", () => {
  it("users: a deactivated user's existing token -> 401, login -> 401; reactivation restores access", async () => {
    const t = await buildTestApp();
    const opToken = bearer(t, "operator");
    expect((await execute(t, opToken)).status).toBe(200);

    const off = await request(t.app).patch(`/api/users/${t.users.operator.id}`).set("Authorization", bearer(t, "admin")).send({ isActive: false });
    expect(off.status).toBe(200);
    expect(off.body.user.isActive).toBe(false);

    const logsBefore = t.recording.records.length;
    const res = await execute(t, opToken);
    expect(res.status).toBe(401);
    expect(t.recording.records.length).toBe(logsBefore); // rejected before the log (I1)
    expect((await request(t.app).get("/api/getCommandHistory").set("Authorization", opToken)).status).toBe(401);
    expect((await request(t.app).get("/api/auth/me").set("Authorization", opToken)).status).toBe(401);
    expect((await login(t, "operator-user", TEST_PASSWORD)).status).toBe(401);
    expect(consoleOutput()).toContain("user inactive or missing");

    await request(t.app).patch(`/api/users/${t.users.operator.id}`).set("Authorization", bearer(t, "admin")).send({ isActive: true });
    expect((await execute(t, opToken)).status).toBe(200);
    expect((await login(t, "operator-user", TEST_PASSWORD)).status).toBe(200);
  });

  it("users: a token whose user no longer exists -> 401; identity lookup failure -> 500", async () => {
    const t = await buildTestApp();
    const viewer = bearer(t, "viewer");
    t.userRepo.rows = t.userRepo.rows.filter((u) => u.username !== "viewer-user");
    expect((await request(t.app).get("/api/getCommandHistory").set("Authorization", viewer)).status).toBe(401);

    jest.spyOn(t.userRepo, "findOne").mockRejectedValueOnce(new Error("db down"));
    const res = await request(t.app).get("/api/getCommandHistory").set("Authorization", bearer(t, "admin"));
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Authentication failed" });
  });

  it("users: a role change applies on the next request with the same token", async () => {
    const t = await buildTestApp();
    const admin = bearer(t, "admin");
    const opToken = bearer(t, "operator");
    const viewerToken = bearer(t, "viewer");

    expect((await execute(t, opToken)).status).toBe(200);
    expect((await execute(t, viewerToken)).status).toBe(403);

    await request(t.app).patch(`/api/users/${t.users.operator.id}`).set("Authorization", admin).send({ role: "viewer" });
    await request(t.app).patch(`/api/users/${t.users.viewer.id}`).set("Authorization", admin).send({ role: "operator" });

    expect((await execute(t, opToken)).status).toBe(403);
    expect((await execute(t, viewerToken)).status).toBe(200);
    // the log row carries the DB identity
    expect(t.recording.records.at(-1)).toMatchObject({ userId: t.users.viewer.id });
    expect((await request(t.app).get("/api/auth/me").set("Authorization", viewerToken)).body).toEqual({
      user: { id: t.users.viewer.id, username: "viewer-user", role: "operator" },
    });

    // promoting to admin opens the admin routes for the old token too
    expect((await request(t.app).get("/api/users").set("Authorization", viewerToken)).status).toBe(403);
    await request(t.app).patch(`/api/users/${t.users.viewer.id}`).set("Authorization", admin).send({ role: "admin" });
    expect((await request(t.app).get("/api/users").set("Authorization", viewerToken)).status).toBe(200);
  });
});

describe("Passwords", () => {
  it("auth: change password requires the correct current password", async () => {
    const t = await buildTestApp();
    const viewer = bearer(t, "viewer");
    const change = (body: object) => request(t.app).post("/api/auth/change-password").set("Authorization", viewer).send(body);

    const wrong = await change({ currentPassword: "not-my-password", newPassword: "brand-new-password" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toBe("Current password is incorrect");
    expect((await login(t, "viewer-user", "brand-new-password")).status).toBe(401);

    expect((await change({ currentPassword: TEST_PASSWORD, newPassword: "short" })).status).toBe(400);
    expect((await change({ newPassword: "brand-new-password" })).status).toBe(400);

    const ok = await change({ currentPassword: TEST_PASSWORD, newPassword: "brand-new-password" });
    expect(ok.status).toBe(200);
    expect((await login(t, "viewer-user", TEST_PASSWORD)).status).toBe(401);
    expect((await login(t, "viewer-user", "brand-new-password")).status).toBe(200);
    // the session stays valid
    expect((await request(t.app).get("/api/auth/me").set("Authorization", viewer)).status).toBe(200);
  });

  it("auth: change password is rate limited to 5 attempts per minute per user", async () => {
    const t = await buildTestApp();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      statuses.push(
        (await request(t.app).post("/api/auth/change-password").set("Authorization", bearer(t, "viewer")).send({ currentPassword: `guess-${i}-xx`, newPassword: "brand-new-password" })).status
      );
    }
    expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
    expect((await request(t.app).post("/api/auth/change-password").set("Authorization", bearer(t, "operator")).send({ currentPassword: "guess-x-xx", newPassword: "brand-new-password" })).status).toBe(400);
  });

  it("users: admin reset-password sets a new password (policy enforced, 404 for unknown user)", async () => {
    const t = await buildTestApp();
    const reset = (id: number | string, body: object) =>
      request(t.app).post(`/api/users/${id}/reset-password`).set("Authorization", bearer(t, "admin")).send(body);

    expect((await reset(t.users.operator.id, { newPassword: "short" })).status).toBe(400);
    expect((await reset(t.users.operator.id, {})).status).toBe(400);
    expect((await reset("abc", { newPassword: "long-enough-1" })).status).toBe(400);
    expect((await reset(999, { newPassword: "long-enough-1" })).status).toBe(404);

    const ok = await reset(t.users.operator.id, { newPassword: "operator-reset-1" });
    expect(ok.status).toBe(200);
    expect(ok.body.user).toMatchObject({ id: t.users.operator.id, username: "operator-user" });
    expect((await login(t, "operator-user", TEST_PASSWORD)).status).toBe(401);
    expect((await login(t, "operator-user", "operator-reset-1")).status).toBe(200);
  });
});

describe("Admin action log", () => {
  it("users: create, role change, deactivate and password reset are logged with admin and target ids, never passwords", async () => {
    const t = await buildTestApp();
    const admin = bearer(t, "admin");
    const created = await request(t.app).post("/api/users").set("Authorization", admin).send({ username: "nino", password: "create-secret-1", role: "viewer" });
    const id = created.body.user.id;
    await request(t.app).patch(`/api/users/${id}`).set("Authorization", admin).send({ role: "operator" });
    await request(t.app).patch(`/api/users/${id}`).set("Authorization", admin).send({ isActive: false });
    await request(t.app).patch(`/api/users/${id}`).set("Authorization", admin).send({ isActive: true });
    await request(t.app).post(`/api/users/${id}/reset-password`).set("Authorization", admin).send({ newPassword: "reset-secret-1" });
    await request(t.app).patch(`/api/users/${id}`).set("Authorization", admin).send({ password: "patch-secret-1" });
    await request(t.app).post("/api/auth/change-password").set("Authorization", bearer(t, "viewer")).send({ currentPassword: TEST_PASSWORD, newPassword: "change-secret-1" });
    await request(t.app).post("/api/users").set("Authorization", admin).send({ username: "bad", password: "short-1", role: "viewer" });

    const lines = consoleOutput()
      .split("\n")
      .filter((l) => l.startsWith("{"))
      .map((l) => JSON.parse(l));
    const actions = lines.filter((l) => String(l.message).startsWith("admin."));
    expect(actions.map((l) => [l.message, l.adminId, l.targetUserId])).toEqual([
      ["admin.user_created", t.users.admin.id, id],
      ["admin.user_role_changed", t.users.admin.id, id],
      ["admin.user_deactivated", t.users.admin.id, id],
      ["admin.user_activated", t.users.admin.id, id],
      ["admin.user_password_reset", t.users.admin.id, id],
      ["admin.user_password_reset", t.users.admin.id, id],
    ]);
    expect(actions[1]).toMatchObject({ from: "viewer", to: "operator" });
    expect(lines.find((l) => l.message === "auth.password_changed")).toMatchObject({ userId: t.users.viewer.id });

    const all = consoleOutput();
    for (const secret of ["create-secret-1", "reset-secret-1", "patch-secret-1", "change-secret-1", "short-1", TEST_PASSWORD]) {
      expect(all).not.toContain(secret);
    }
    expect(all).not.toMatch(/\$2[aby]\$/);
  });
});
