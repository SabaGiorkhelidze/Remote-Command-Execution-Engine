import jwt from "jsonwebtoken";
import request from "supertest";
import { assertRequiredEnv } from "../src/config/env";
import { buildTestApp, consoleOutput, TEST_PASSWORD } from "./helpers/testApp";

const HISTORY = "/api/getCommandHistory";

describe("auth: verify(token)", () => {
  it("auth: no token -> 400", async () => {
    const t = await buildTestApp();
    const res = await request(t.app).get(HISTORY);
    expect(res.status).toBe(400);
  });

  it("auth: malformed Authorization header -> 400", async () => {
    const t = await buildTestApp();
    for (const header of ["Token abc", "Bearer", "Bearer   ", "abc"]) {
      const res = await request(t.app).get(HISTORY).set("Authorization", header);
      expect(res.status).toBe(400);
    }
  });

  it("auth: token signed with another secret -> 401", async () => {
    const t = await buildTestApp();
    const forged = jwt.sign({ userId: 1, username: "admin-user", role: "admin" }, "not-the-secret", { algorithm: "HS256" });
    const res = await request(t.app).get(HISTORY).set("Authorization", `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it("auth: expired token -> 401", async () => {
    const t = await buildTestApp();
    const expired = jwt.sign(
      { userId: 1, username: "admin-user", role: "admin", exp: Math.floor(Date.now() / 1000) - 60 },
      process.env.JWT_SECRET!,
      { algorithm: "HS256" }
    );
    const res = await request(t.app).get(HISTORY).set("Authorization", `Bearer ${expired}`);
    expect(res.status).toBe(401);
  });

  it("auth: garbage token and the raw JWT_SECRET used as a token -> 401", async () => {
    const t = await buildTestApp();
    for (const token of ["not.a.jwt", process.env.JWT_SECRET!]) {
      const res = await request(t.app).get(HISTORY).set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(401);
    }
  });

  it("auth: unsigned (alg none) or other-algorithm token -> 401", async () => {
    const t = await buildTestApp();
    const none = jwt.sign({ userId: 1, username: "admin-user", role: "admin" }, "", { algorithm: "none" });
    const hs512 = jwt.sign({ userId: 1, username: "admin-user", role: "admin" }, process.env.JWT_SECRET!, { algorithm: "HS512" });
    for (const token of [none, hs512]) {
      const res = await request(t.app).get(HISTORY).set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(401);
    }
  });

  it("auth: valid token with an unknown role in the payload -> 401", async () => {
    const t = await buildTestApp();
    const token = jwt.sign({ userId: 1, username: "x", role: "root" }, process.env.JWT_SECRET!, { algorithm: "HS256" });
    const res = await request(t.app).get(HISTORY).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it("auth: valid token -> passes", async () => {
    const t = await buildTestApp();
    const res = await request(t.app).get(HISTORY).set("Authorization", `Bearer ${t.token("viewer")}`);
    expect(res.status).toBe(200);
  });

  it("auth: every non-login route requires a token", async () => {
    const t = await buildTestApp();
    const routes: [string, string][] = [
      ["get", "/api/getCommandHistory"],
      ["get", "/api/git/gitRepos?user=x"],
      ["get", "/api/docker/get-containers"],
      ["get", "/api/docker/get-container/abc"],
      ["get", "/api/docker/containers/abc/logs"],
      ["post", "/api/docker/start-container"],
      ["post", "/api/ssh/execute-command"],
      ["get", "/api/servers"],
      ["post", "/api/servers"],
      ["patch", "/api/servers/1"],
      ["delete", "/api/servers/1"],
      ["get", "/api/users"],
      ["post", "/api/users"],
      ["patch", "/api/users/1"],
      ["post", "/api/users/1/reset-password"],
      ["get", "/api/auth/me"],
      ["post", "/api/auth/change-password"],
    ];
    for (const [method, path] of routes) {
      const res = await (request(t.app) as unknown as Record<string, (p: string) => request.Test>)[method](path);
      expect({ method, path, status: res.status }).toEqual({ method, path, status: 400 });
    }
  });

  it("auth: rejected attempts are logged with ip, route and reason, never with the token", async () => {
    const t = await buildTestApp();
    const badToken = `${t.token("admin")}tampered`;
    await request(t.app).get(HISTORY).set("Authorization", `Bearer ${badToken}`);
    await request(t.app).get(HISTORY);
    await request(t.app)
      .post("/api/ssh/execute-command")
      .set("Authorization", `Bearer ${t.token("viewer")}`)
      .send({ serverId: 1, command: "df -h" });

    const lines = (console.warn as unknown as jest.Mock).mock.calls.map((args) => JSON.parse(String(args[0])));
    expect(lines).toEqual([
      expect.objectContaining({ message: "auth.rejected", status: 401, reason: "invalid token", route: HISTORY, ip: expect.any(String) }),
      expect.objectContaining({ message: "auth.rejected", status: 400, reason: "missing authorization header", route: HISTORY }),
      expect.objectContaining({ message: "auth.rejected", status: 403, route: "/api/ssh/execute-command" }),
    ]);
    expect(consoleOutput()).not.toContain(badToken);
    expect(consoleOutput()).not.toContain(t.token("viewer"));
  });

  it("auth: expired token is logged with reason 'token expired'", async () => {
    const t = await buildTestApp();
    const expired = jwt.sign({ userId: 1, username: "a", role: "admin", exp: 1 }, process.env.JWT_SECRET!, { algorithm: "HS256" });
    await request(t.app).get(HISTORY).set("Authorization", `Bearer ${expired}`);
    expect(consoleOutput()).toContain('"reason":"token expired"');
  });
});

describe("auth: POST /api/auth/login", () => {
  it("auth: correct credentials -> 200 { token } (HS256, 1h, with role)", async () => {
    const t = await buildTestApp();
    const res = await request(t.app).post("/api/auth/login").send({ username: "operator-user", password: TEST_PASSWORD });

    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(["token"]);
    const decoded = jwt.verify(res.body.token, process.env.JWT_SECRET!, { algorithms: ["HS256"], complete: true });
    expect(decoded.header.alg).toBe("HS256");
    const payload = decoded.payload as jwt.JwtPayload;
    expect(payload).toMatchObject({ userId: t.users.operator.id, username: "operator-user", role: "operator" });
    expect(payload.exp! - payload.iat!).toBe(3600);

    const use = await request(t.app).get(HISTORY).set("Authorization", `Bearer ${res.body.token}`);
    expect(use.status).toBe(200);
  });

  it("auth: wrong password or unknown user -> 401", async () => {
    const t = await buildTestApp();
    for (const body of [
      { username: "operator-user", password: "wrong" },
      { username: "nobody", password: TEST_PASSWORD },
    ]) {
      const res = await request(t.app).post("/api/auth/login").send(body);
      expect(res.status).toBe(401);
      expect(res.body.token).toBeUndefined();
    }
  });

  it("auth: missing username or password -> 400", async () => {
    const t = await buildTestApp();
    for (const body of [{}, { username: "x" }, { password: "y" }, { username: "", password: "" }]) {
      const res = await request(t.app).post("/api/auth/login").send(body);
      expect(res.status).toBe(400);
    }
    const noBody = await request(t.app).post("/api/auth/login");
    expect(noBody.status).toBe(400);
  });

  it("auth: login is rate limited to 10 requests per minute per IP", async () => {
    const t = await buildTestApp();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await request(t.app).post("/api/auth/login").send({})).status);
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(400));
    expect(statuses[10]).toBe(429);
  });
});

describe("auth: startup", () => {
  it("auth: fails fast when JWT_SECRET is missing", () => {
    const saved = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;
    try {
      expect(() => assertRequiredEnv()).toThrow("Missing required environment variable(s): JWT_SECRET");
    } finally {
      process.env.JWT_SECRET = saved;
    }
    expect(() => assertRequiredEnv()).not.toThrow();
  });
});
