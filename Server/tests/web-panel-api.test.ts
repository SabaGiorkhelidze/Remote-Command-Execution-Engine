import request from "supertest";
import { createCorsMiddleware, resolveCorsOrigins } from "../src/config/cors";
import { allowedCommands } from "../src/config/allowedCommands";
import { buildTestApp } from "./helpers/testApp";
import express from "express";

describe("web panel: lookup endpoints", () => {
  it("GET /api/servers/active -> active servers as { id, name, host } only", async () => {
    const t = await buildTestApp();
    const second = await t.serverService.create({ name: "alpha", host: "10.0.0.7", sshUser: "u", keyRef: t.key.path });
    const gone = await t.serverService.create({ name: "gone", host: "10.0.0.8", sshUser: "u", keyRef: t.key.path });
    await t.serverService.deactivate(gone.id);

    const res = await request(t.app).get("/api/servers/active").set("Authorization", `Bearer ${t.token("viewer")}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      servers: [
        { id: second.id, name: "alpha", host: "10.0.0.7" },
        { id: t.server.id, name: "test-box", host: "10.0.0.5" },
      ],
    });
    expect(JSON.stringify(res.body)).not.toContain(t.key.path);
  });

  it("GET /api/users/options -> { id, username } only", async () => {
    const t = await buildTestApp();
    const res = await request(t.app).get("/api/users/options").set("Authorization", `Bearer ${t.token("viewer")}`);
    expect(res.status).toBe(200);
    expect(res.body.users).toEqual([
      { id: t.users.admin.id, username: "admin-user" },
      { id: t.users.operator.id, username: "operator-user" },
      { id: t.users.viewer.id, username: "viewer-user" },
    ]);
  });

  it("GET /api/ssh/allowed-commands -> the allow-list regex sources", async () => {
    const t = await buildTestApp();
    const res = await request(t.app).get("/api/ssh/allowed-commands").set("Authorization", `Bearer ${t.token("operator")}`);
    expect(res.status).toBe(200);
    expect(res.body.patterns).toEqual(allowedCommands.map((r) => r.source));
    expect(res.body.patterns).toContain("^df( -h)?$");
  });

  it("lookup endpoints fail with 500 on service errors", async () => {
    const t = await buildTestApp();
    jest.spyOn(t.serverRepo, "find").mockRejectedValue(new Error("db down"));
    jest.spyOn(t.userRepo, "find").mockRejectedValue(new Error("db down"));
    const auth = `Bearer ${t.token("viewer")}`;
    expect((await request(t.app).get("/api/servers/active").set("Authorization", auth)).status).toBe(500);
    expect((await request(t.app).get("/api/users/options").set("Authorization", auth)).status).toBe(500);
  });
});

describe("web panel: CORS (CLIENT_ORIGIN)", () => {
  it("CORS: dev default is the Vite dev server", () => {
    expect(resolveCorsOrigins({ NODE_ENV: "development" })).toEqual(["http://localhost:5173"]);
  });

  it("CORS: CLIENT_ORIGIN accepts a comma-separated list", () => {
    expect(resolveCorsOrigins({ CLIENT_ORIGIN: "https://a.example, https://b.example" })).toEqual([
      "https://a.example",
      "https://b.example",
    ]);
  });

  it("CORS: production requires CLIENT_ORIGIN and refuses the wildcard", () => {
    expect(() => resolveCorsOrigins({ NODE_ENV: "production" })).toThrow("CLIENT_ORIGIN must be set in production");
    expect(() => resolveCorsOrigins({ NODE_ENV: "production", CLIENT_ORIGIN: "*" })).toThrow('must not be "*"');
    expect(resolveCorsOrigins({ NODE_ENV: "production", CLIENT_ORIGIN: "https://panel.example" })).toEqual([
      "https://panel.example",
    ]);
  });

  it("CORS: the allowed origin gets CORS headers (incl. preflight with Authorization), others do not", async () => {
    const t = await buildTestApp();
    const ok = await request(t.app)
      .options("/api/ssh/execute-command")
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "authorization,content-type");
    expect(ok.status).toBe(204);
    expect(ok.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(ok.headers["access-control-allow-headers"]).toContain("Authorization");

    const other = await request(t.app).get("/api/getCommandHistory").set("Origin", "https://evil.example");
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("CORS: a wildcard (dev only) reflects the request origin", async () => {
    const app = express();
    app.use(createCorsMiddleware(["*"]));
    app.get("/", (_req, res) => {
      res.json({});
    });
    const res = await request(app).get("/").set("Origin", "http://x.example");
    expect(res.headers["access-control-allow-origin"]).toBe("http://x.example");
  });
});
