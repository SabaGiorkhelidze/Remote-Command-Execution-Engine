import request from "supertest";
import { Ssh2Executor } from "../src/modules/Command/ssh2.executor";
import { SshConnectionError, SshTimeoutError } from "../src/utils/errors";
import { BoundedBuffer } from "../src/utils/boundedBuffer";
import { FakeSsh2Client } from "./helpers/fakes";
import { buildTestApp } from "./helpers/testApp";

const target = { host: "10.0.0.5", port: 22, username: "deploy", privateKey: Buffer.from("k") };
const limits = { timeoutMs: 1000, maxOutputBytes: 1024 };

function executorFor(client: FakeSsh2Client): Ssh2Executor {
  return new Ssh2Executor(() => client.asClient());
}

describe("Ssh2Executor: result o = (stdout, stderr, exitCode)", () => {
  it("collects stdout/stderr, takes the exit code, ends the connection", async () => {
    const client = new FakeSsh2Client("ready", (ch) => {
      ch.emit("data", Buffer.from("hello "));
      ch.stderr.emit("data", Buffer.from("warn"));
      ch.emit("data", Buffer.from("world"));
      ch.emit("exit", 0);
      ch.emit("close");
    });

    await expect(executorFor(client).run(target, "echo", limits)).resolves.toEqual({
      stdout: "hello world",
      stderr: "warn",
      exitCode: 0,
      truncated: false,
    });
    expect(client.command).toBe("echo");
    expect(client.endCalls).toBe(1);
  });

  it("reports a non-zero exit code (from the close event as fallback)", async () => {
    const client = new FakeSsh2Client("ready", (ch) => {
      ch.stderr.emit("data", Buffer.from("nope"));
      ch.emit("close", 3);
    });
    await expect(executorFor(client).run(target, "x", limits)).resolves.toMatchObject({ exitCode: 3, stderr: "nope" });
    expect(client.endCalls).toBe(1);
  });

  it("connection error -> SshConnectionError and end()", async () => {
    const client = new FakeSsh2Client({ error: new Error("connect ECONNREFUSED") });
    await expect(executorFor(client).run(target, "x", limits)).rejects.toEqual(new SshConnectionError("connect ECONNREFUSED"));
    expect(client.endCalls).toBe(1);
  });

  it("exec error -> SshConnectionError and end()", async () => {
    const client = new FakeSsh2Client("ready", { error: new Error("Unable to exec") });
    await expect(executorFor(client).run(target, "x", limits)).rejects.toBeInstanceOf(SshConnectionError);
    expect(client.endCalls).toBe(1);
  });

  it("connection closed before the command finished -> SshConnectionError", async () => {
    const client = new FakeSsh2Client("ready", () => client.emit("close"));
    await expect(executorFor(client).run(target, "x", limits)).rejects.toBeInstanceOf(SshConnectionError);
  });

  it("late events after settling are ignored (no double settle, no throw)", async () => {
    const client = new FakeSsh2Client("ready", (ch) => {
      ch.emit("exit", 0);
      ch.emit("close");
      ch.emit("close");
      client.emit("error", new Error("late"));
      client.emit("close");
    });
    await expect(executorFor(client).run(target, "x", limits)).resolves.toMatchObject({ exitCode: 0 });
    expect(client.endCalls).toBe(1);
  });
});

describe("timeout (COMMAND_TIMEOUT_MS)", () => {
  it("timeout: a command that never finishes is cut off; channel and connection are closed", async () => {
    const client = new FakeSsh2Client("ready", (ch) => ch.emit("data", Buffer.from("still running")));
    const started = Date.now();

    await expect(executorFor(client).run(target, "sleep 999", { timeoutMs: 50, maxOutputBytes: 1024 })).rejects.toEqual(
      new SshTimeoutError(50)
    );

    expect(Date.now() - started).toBeLessThan(1000);
    expect(client.channel!.closeCalls).toBe(1);
    expect(client.endCalls).toBe(1);
    // a close arriving after the timeout must not change anything
    client.channel!.emit("close", 0);
    expect(client.endCalls).toBe(1);
  });

  it("timeout: also applies while connecting (host never answers)", async () => {
    const client = new FakeSsh2Client("hang");
    await expect(executorFor(client).run(target, "x", { timeoutMs: 30, maxOutputBytes: 1024 })).rejects.toBeInstanceOf(
      SshTimeoutError
    );
    expect(client.endCalls).toBe(1);
  });

  it("timeout: end-to-end -> 500, row logged with success=false, exitCode=null, output='timeout after Xms'", async () => {
    const client = new FakeSsh2Client("ready", () => undefined);
    const t = await buildTestApp({ ssh: executorFor(client), limits: { timeoutMs: 60, maxOutputBytes: 1024 } });

    const res = await request(t.app)
      .post("/api/ssh/execute-command")
      .set("Authorization", `Bearer ${t.token("admin")}`)
      .send({ serverId: t.server.id, command: "sleep 999" });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, error: "timeout after 60ms", exitCode: null, durationMs: expect.any(Number), truncated: false });
    expect(res.body.durationMs).toBeGreaterThanOrEqual(50);
    expect(t.recording.records).toEqual([
      expect.objectContaining({ success: false, exitCode: null, output: "timeout after 60ms", command: "sleep 999" }),
    ]);
    expect(t.events).toEqual(["saveHistory", "response"]);
  });

  it("timeout: COMMAND_TIMEOUT_MS / MAX_OUTPUT_BYTES env with defaults 30000 / 1 MB", async () => {
    const { getExecutionLimits } = await import("../src/config/env");
    expect(getExecutionLimits()).toEqual({ timeoutMs: 30000, maxOutputBytes: 1048576 });
    process.env.COMMAND_TIMEOUT_MS = "1234";
    process.env.MAX_OUTPUT_BYTES = "99";
    expect(getExecutionLimits()).toEqual({ timeoutMs: 1234, maxOutputBytes: 99 });
    process.env.COMMAND_TIMEOUT_MS = "not-a-number";
    expect(getExecutionLimits().timeoutMs).toBe(30000);
    delete process.env.COMMAND_TIMEOUT_MS;
    delete process.env.MAX_OUTPUT_BYTES;
  });
});

describe("truncation (MAX_OUTPUT_BYTES)", () => {
  it("truncation: stops appending at the limit per stream, sets truncated, keeps running until close", async () => {
    const client = new FakeSsh2Client("ready", (ch) => {
      for (let i = 0; i < 5; i++) ch.emit("data", Buffer.from("AAAAAAAA")); // 40 bytes
      ch.stderr.emit("data", Buffer.from("EEEE")); // under the limit
      setTimeout(() => {
        ch.emit("data", Buffer.from("LATE"));
        ch.emit("exit", 0);
        ch.emit("close");
      }, 10);
    });

    const result = await executorFor(client).run(target, "yes", { timeoutMs: 1000, maxOutputBytes: 10 });

    expect(result).toEqual({ stdout: "AAAAAAAAAA", stderr: "EEEE", exitCode: 0, truncated: true });
    expect(client.endCalls).toBe(1);
  });

  it("truncation: stderr over the limit also sets truncated", async () => {
    const client = new FakeSsh2Client("ready", (ch) => {
      ch.stderr.emit("data", Buffer.from("0123456789abcdef"));
      ch.emit("exit", 1);
      ch.emit("close");
    });
    const result = await executorFor(client).run(target, "x", { timeoutMs: 1000, maxOutputBytes: 8 });
    expect(result).toMatchObject({ stderr: "01234567", truncated: true, exitCode: 1 });
  });

  it("truncation: output exactly at the limit is not truncated", async () => {
    const buffer = new BoundedBuffer(4);
    buffer.push("abcd");
    buffer.push("");
    expect(buffer.toString()).toBe("abcd");
    expect(buffer.truncated).toBe(false);
    buffer.push("e");
    expect(buffer.truncated).toBe(true);
  });

  it("truncation: end-to-end -> truncated=true stored in the log row", async () => {
    const client = new FakeSsh2Client("ready", (ch) => {
      ch.emit("data", Buffer.from("x".repeat(100)));
      ch.emit("exit", 0);
      ch.emit("close");
    });
    const t = await buildTestApp({ ssh: executorFor(client), limits: { timeoutMs: 1000, maxOutputBytes: 16 } });

    const res = await request(t.app)
      .post("/api/ssh/execute-command")
      .set("Authorization", `Bearer ${t.token("admin")}`)
      .send({ serverId: t.server.id, command: "cat big" });

    expect(res.status).toBe(200);
    expect(res.body.stdout).toBe("x".repeat(16));
    expect(res.body.truncated).toBe(true);
    expect(t.recording.records[0]).toMatchObject({ truncated: true, output: "x".repeat(16), success: true });
  });
});
