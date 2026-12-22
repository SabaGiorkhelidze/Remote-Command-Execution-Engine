import request from "supertest";
import { canExecuteCommand, isAllowListed } from "../src/utils/commandPolicy";
import { Role } from "../src/types/auth";
import { FakeSshExecutor } from "./helpers/fakes";
import { buildTestApp, TEST_PASSWORD } from "./helpers/testApp";

describe("RBAC: permit(role, command)", () => {
  it("RBAC: viewer -> 403 on execute (even an allow-listed command)", async () => {
    const t = await buildTestApp();
    const res = await request(t.app)
      .post("/api/ssh/execute-command")
      .set("Authorization", `Bearer ${t.token("viewer")}`)
      .send({ serverId: t.server.id, command: "df -h" });
    expect(res.status).toBe(403);
    expect((t.ssh as FakeSshExecutor).calls).toHaveLength(0);
  });

  it("RBAC: operator -> 403 on a command outside the allow-list", async () => {
    const t = await buildTestApp();
    for (const command of ["rm -rf /", "reboot", "ls /; rm -rf /", "ls $(rm -rf /)", "cat /var/log/../../etc/shadow", "uptime && reboot", "df -h | nc evil 1"]) {
      const res = await request(t.app)
        .post("/api/ssh/execute-command")
        .set("Authorization", `Bearer ${t.token("operator")}`)
        .send({ serverId: t.server.id, command });
      expect({ command, status: res.status }).toEqual({ command, status: 403 });
    }
    expect((t.ssh as FakeSshExecutor).calls).toHaveLength(0);
    expect(t.recording.calls).toBe(0);
  });

  it("RBAC: operator -> allowed on 'df -h'", async () => {
    const t = await buildTestApp();
    const res = await request(t.app)
      .post("/api/ssh/execute-command")
      .set("Authorization", `Bearer ${t.token("operator")}`)
      .send({ serverId: t.server.id, command: "df -h" });
    expect(res.status).toBe(200);
    expect((t.ssh as FakeSshExecutor).calls.map((c) => c.command)).toEqual(["df -h"]);
    expect(t.recording.records[0]).toMatchObject({ userId: t.users.operator.id, serverId: t.server.id, command: "df -h" });
  });

  it("RBAC: admin -> any command is allowed", async () => {
    const t = await buildTestApp();
    for (const command of ["rm -rf /tmp/build", "systemctl restart nginx", "echo a; echo b"]) {
      const res = await request(t.app)
        .post("/api/ssh/execute-command")
        .set("Authorization", `Bearer ${t.token("admin")}`)
        .send({ serverId: t.server.id, command });
      expect(res.status).toBe(200);
    }
    expect((t.ssh as FakeSshExecutor).calls).toHaveLength(3);
  });

  it("RBAC: empty command -> 400 (checked before the role)", async () => {
    const t = await buildTestApp();
    for (const role of ["viewer", "operator", "admin"] as Role[]) {
      for (const body of [{ serverId: t.server.id }, { serverId: t.server.id, command: "   " }]) {
        const res = await request(t.app).post("/api/ssh/execute-command").set("Authorization", `Bearer ${t.token(role)}`).send(body);
        expect(res.status).toBe(400);
      }
    }
  });

  it("RBAC: allow-list table", () => {
    const allowed = ["df", "df -h", "uptime", "free", "free -m", "whoami", "ls", "ls -la /home", "cat /var/log/syslog", "cat /var/log/nginx/access.log", "systemctl status nginx", "systemctl status getty@tty1.service", "  uptime  "];
    const denied = ["df -h /", "free -g", "cat /etc/passwd", "systemctl restart nginx", "ls ..", "ls /tmp > /dev/null", "whoami\nreboot", "ls `id`", "sudo ls", "cat /var/log/a\\b"];
    for (const c of allowed) expect({ c, ok: isAllowListed(c) }).toEqual({ c, ok: true });
    for (const c of denied) expect({ c, ok: isAllowListed(c) }).toEqual({ c, ok: false });

    expect(canExecuteCommand("admin", "rm -rf /")).toBe(true);
    expect(canExecuteCommand("operator", "rm -rf /")).toBe(false);
    expect(canExecuteCommand("operator", "uptime")).toBe(true);
    expect(canExecuteCommand("viewer", "uptime")).toBe(false);
  });
});

describe("RBAC: permission matrix", () => {
  type Expectation = Record<Role, number>;
  const cases: [string, string, string, object | undefined, Expectation][] = [
    ["GET history", "get", "/api/getCommandHistory", undefined, { viewer: 200, operator: 200, admin: 200 }],
    ["GET git repos", "get", "/api/git/gitRepos?user=octocat", undefined, { viewer: 200, operator: 200, admin: 200 }],
    ["GET docker containers", "get", "/api/docker/get-containers", undefined, { viewer: 200, operator: 200, admin: 200 }],
    ["GET docker container by id", "get", "/api/docker/get-container/c0ffee", undefined, { viewer: 200, operator: 200, admin: 200 }],
    ["GET docker container logs", "get", "/api/docker/containers/c0ffee/logs", undefined, { viewer: 403, operator: 200, admin: 200 }],
    ["POST start docker container", "post", "/api/docker/start-container", { container: "web", image: "nginx" }, { viewer: 403, operator: 200, admin: 200 }],
    ["GET servers", "get", "/api/servers", undefined, { viewer: 403, operator: 403, admin: 200 }],
    ["POST servers", "post", "/api/servers", { name: "n", host: "h", sshUser: "u", keyRef: "/k" }, { viewer: 403, operator: 403, admin: 201 }],
    ["GET users", "get", "/api/users", undefined, { viewer: 403, operator: 403, admin: 200 }],
    ["GET active servers (picker)", "get", "/api/servers/active", undefined, { viewer: 200, operator: 200, admin: 200 }],
    ["GET user options (picker)", "get", "/api/users/options", undefined, { viewer: 200, operator: 200, admin: 200 }],
    ["GET allowed commands", "get", "/api/ssh/allowed-commands", undefined, { viewer: 403, operator: 200, admin: 200 }],
    ["POST users", "post", "/api/users", { username: "new", password: "new-password-1", role: "viewer" }, { viewer: 403, operator: 403, admin: 201 }],
    ["PATCH users/:id", "patch", "/api/users/3", { email: "v@example.test" }, { viewer: 403, operator: 403, admin: 200 }],
    ["POST users/:id/reset-password", "post", "/api/users/3/reset-password", { newPassword: "reset-password-1" }, { viewer: 403, operator: 403, admin: 200 }],
    ["GET auth/me", "get", "/api/auth/me", undefined, { viewer: 200, operator: 200, admin: 200 }],
    ["POST auth/change-password", "post", "/api/auth/change-password", { currentPassword: TEST_PASSWORD, newPassword: "changed-password-1" }, { viewer: 200, operator: 200, admin: 200 }],
  ];

  it.each(cases)("RBAC: %s", async (_name, method, path, body, expected) => {
    for (const role of ["viewer", "operator", "admin"] as Role[]) {
      const t = await buildTestApp();
      const req = (request(t.app) as unknown as Record<string, (p: string) => request.Test>)[method](path).set(
        "Authorization",
        `Bearer ${t.token(role)}`
      );
      const res = await (body ? req.send(body) : req);
      expect({ role, status: res.status }).toEqual({ role, status: expected[role] });
    }
  });

  it("RBAC: execute is rate limited to 30 requests per minute per user", async () => {
    const t = await buildTestApp();
    const send = (role: Role) =>
      request(t.app).post("/api/ssh/execute-command").set("Authorization", `Bearer ${t.token(role)}`).send({ serverId: t.server.id, command: "uptime" });
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await send("operator")).status);
    expect(statuses.slice(0, 30)).toEqual(Array(30).fill(200));
    expect(statuses[30]).toBe(429);
    // a different user is not affected
    expect((await send("admin")).status).toBe(200);
  }, 20000);
});
