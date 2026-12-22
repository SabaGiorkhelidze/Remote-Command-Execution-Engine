import Docker from "dockerode";
import request from "supertest";
import { DockerService } from "../src/modules/docker/docker.service";
import { demuxDockerLogs } from "../src/utils/dockerLogs";
import { buildTestApp, fakeDockerService } from "./helpers/testApp";

function frame(stream: 1 | 2, text: string): Buffer {
  const payload = Buffer.from(text);
  const header = Buffer.alloc(8);
  header[0] = stream;
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

describe("UC6: container logs", () => {
  it("UC6: demultiplexes stdout + stderr frames in order", () => {
    const buf = Buffer.concat([frame(1, "2026-01-01T00:00:00Z out\n"), frame(2, "2026-01-01T00:00:01Z err\n")]);
    expect(demuxDockerLogs(buf)).toBe("2026-01-01T00:00:00Z out\n2026-01-01T00:00:01Z err\n");
    expect(demuxDockerLogs(Buffer.from("plain tty output\n"))).toBe("plain tty output\n");
    expect(demuxDockerLogs(Buffer.concat([frame(1, "abc")]).subarray(0, 9))).toContain("a");
  });

  it("UC6: DockerService asks dockerode for the last N lines of stdout+stderr with timestamps", async () => {
    const logs = jest.fn().mockResolvedValue(Buffer.concat([frame(1, "t1 a\n"), frame(2, "t2 b\n")]));
    const inspect = jest.fn().mockResolvedValue({ Config: { Tty: false } });
    const docker = { getContainer: jest.fn().mockReturnValue({ logs, inspect }) } as unknown as Docker;

    const lines = await new DockerService(docker).getLogsFromContainerById("abc", 5);

    expect(logs).toHaveBeenCalledWith({ stdout: true, stderr: true, timestamps: true, tail: 5, follow: false });
    expect(lines).toEqual(["t1 a", "t2 b"]);
  });

  it("UC6: TTY containers are returned as raw lines", async () => {
    const logs = jest.fn().mockResolvedValue(Buffer.from("t1 a\r\nt2 b\n"));
    const inspect = jest.fn().mockResolvedValue({ Config: { Tty: true } });
    const docker = { getContainer: jest.fn().mockReturnValue({ logs, inspect }) } as unknown as Docker;
    await expect(new DockerService(docker).getLogsFromContainerById("abc", 100)).resolves.toEqual(["t1 a", "t2 b"]);
  });

  it("UC6: GET /api/docker/containers/:id/logs?tail=N", async () => {
    const docker = fakeDockerService();
    const t = await buildTestApp({ docker });
    const auth = `Bearer ${t.token("operator")}`;

    const res = await request(t.app).get("/api/docker/containers/abc/logs?tail=50").set("Authorization", auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, id: "abc", tail: 50, logs: ["2026-01-01T00:00:00Z hello"] });
    expect(docker.getLogsFromContainerById).toHaveBeenCalledWith("abc", 50);

    await request(t.app).get("/api/docker/containers/abc/logs").set("Authorization", auth);
    expect(docker.getLogsFromContainerById).toHaveBeenLastCalledWith("abc", 100);

    for (const tail of ["0", "-1", "abc", "10001"]) {
      const bad = await request(t.app).get(`/api/docker/containers/abc/logs?tail=${tail}`).set("Authorization", auth);
      expect(bad.status).toBe(400);
    }

    docker.getLogsFromContainerById.mockRejectedValueOnce(Object.assign(new Error("no such container"), { statusCode: 404 }));
    expect((await request(t.app).get("/api/docker/containers/nope/logs").set("Authorization", auth)).status).toBe(404);

    docker.getLogsFromContainerById.mockRejectedValueOnce(new Error("daemon down"));
    expect((await request(t.app).get("/api/docker/containers/abc/logs").set("Authorization", auth)).status).toBe(500);
  });
});
