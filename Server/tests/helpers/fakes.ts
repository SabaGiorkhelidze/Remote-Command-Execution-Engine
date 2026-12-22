import { EventEmitter } from "events";
import { Client } from "ssh2";
import { HistoryPage, HistoryQuery, IHistoryService } from "../../src/Interfaces/IHistoryService";
import { ISshExecutor, SshRunOptions, SshRunResult, SshTarget } from "../../src/Interfaces/ISshExecutor";
import { ExecutionRecord } from "../../src/types/types";

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** IHistoryService mock: records every saveHistory call and its order relative to the HTTP response. */
export class RecordingHistoryService implements IHistoryService {
  calls = 0;
  records: ExecutionRecord[] = [];
  fail = false;

  constructor(private events: string[], private delayMs = 15) {}

  async saveHistory(record: ExecutionRecord): Promise<void> {
    this.calls += 1;
    await sleep(this.delayMs); // make a "response before log" ordering bug observable
    if (this.fail) throw new Error("connection to database lost");
    this.records.push(record);
    this.events.push("saveHistory");
  }

  async getHistory(query: HistoryQuery): Promise<HistoryPage> {
    return { items: [], page: query.page, limit: query.limit, total: 0 };
  }
}

export type SshBehavior = (command: string, target: SshTarget, opts: SshRunOptions) => Promise<SshRunResult>;

export const succeed = (stdout: string): SshBehavior => async () => ({ stdout, stderr: "", exitCode: 0, truncated: false });

/** ISshExecutor mock: no network. */
export class FakeSshExecutor implements ISshExecutor {
  calls: { target: SshTarget; command: string; opts: SshRunOptions }[] = [];

  constructor(public behavior: SshBehavior = succeed("ok\n")) {}

  run(target: SshTarget, command: string, opts: SshRunOptions): Promise<SshRunResult> {
    this.calls.push({ target, command, opts });
    return this.behavior(command, target, opts);
  }
}

/** Stand-in for an ssh2 channel (ClientChannel). */
export class FakeChannel extends EventEmitter {
  stderr = new EventEmitter();
  closeCalls = 0;
  close(): void {
    this.closeCalls += 1;
  }
}

type ConnectBehavior = "ready" | "hang" | { error: Error };

/** Stand-in for an ssh2 Client, driven by a small script. */
export class FakeSsh2Client extends EventEmitter {
  endCalls = 0;
  channel?: FakeChannel;
  command?: string;

  constructor(
    private connectBehavior: ConnectBehavior,
    private onExec: ((channel: FakeChannel) => void) | { error: Error } = () => undefined
  ) {
    super();
  }

  connect(): this {
    setImmediate(() => {
      if (this.connectBehavior === "ready") this.emit("ready");
      else if (this.connectBehavior !== "hang") this.emit("error", this.connectBehavior.error);
    });
    return this;
  }

  exec(command: string, callback: (err: Error | undefined, channel: FakeChannel) => void): this {
    this.command = command;
    const channel = new FakeChannel();
    this.channel = channel;
    setImmediate(() => {
      if ("error" in this.onExec) {
        callback(this.onExec.error, channel);
        return;
      }
      callback(undefined, channel);
      (this.onExec as (channel: FakeChannel) => void)(channel);
    });
    return this;
  }

  end(): this {
    this.endCalls += 1;
    return this;
  }

  asClient(): Client {
    return this as unknown as Client;
  }
}
