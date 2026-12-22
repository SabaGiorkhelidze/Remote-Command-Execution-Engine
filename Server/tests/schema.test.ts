import { getMetadataArgsStorage } from "typeorm";
import { CommandExecutionLog } from "../src/Entity/CommandExecutionLog";
import { Server } from "../src/Entity/Server";
import { User } from "../src/Entity/User";

// Reads the TypeORM decorator metadata (no database needed).
const storage = getMetadataArgsStorage();
const columns = (target: Function) =>
  Object.fromEntries(storage.columns.filter((c) => c.target === target).map((c) => [c.propertyName, c.options]));
const relations = (target: Function) =>
  Object.fromEntries(storage.relations.filter((r) => r.target === target).map((r) => [r.propertyName, r]));

describe("schema: Command_Execution_LOGS", () => {
  const cols = columns(CommandExecutionLog);

  it("schema: columns and types match the model", () => {
    expect(cols.command.type).toBe("text");
    expect(cols.output.type).toBe("text");
    expect(cols.exitCode).toMatchObject({ type: "int", nullable: true });
    expect(cols.success.type).toBe("boolean");
    expect(cols.startedAt.type).toBe("timestamptz");
    expect(cols.durationMs.type).toBe("int");
    expect(cols.truncated).toMatchObject({ type: "boolean", default: false });
    expect(cols.userId.type).toBe("int");
    expect(cols.serverId.type).toBe("int");
    expect(cols).not.toHaveProperty("host");
    expect(cols).not.toHaveProperty("timestamp");
  });

  it("schema: user and server are NOT NULL many-to-one FKs on userId / serverId", () => {
    const rels = relations(CommandExecutionLog);
    for (const name of ["user", "server"]) {
      expect(rels[name].relationType).toBe("many-to-one");
      expect(rels[name].options.nullable).toBe(false);
    }
    const joins = storage.joinColumns.filter((j) => j.target === CommandExecutionLog);
    expect(joins.map((j) => [j.propertyName, j.name])).toEqual(
      expect.arrayContaining([
        ["user", "userId"],
        ["server", "serverId"],
      ])
    );
  });

  it("schema: indexes on startedAt, userId, serverId", () => {
    const indexed = storage.indices
      .filter((i) => i.target === CommandExecutionLog)
      .flatMap((i) => (Array.isArray(i.columns) ? i.columns : []));
    expect(indexed).toEqual(expect.arrayContaining(["startedAt", "userId", "serverId"]));
  });
});

describe("schema: User and Server", () => {
  it("schema: User.passwordHash is hidden by default, role enum defaults to viewer", () => {
    const cols = columns(User);
    expect(cols).not.toHaveProperty("password");
    expect(cols.passwordHash.select).toBe(false);
    expect(cols.username.unique).toBe(true);
    expect(cols.role).toMatchObject({ type: "enum", enum: ["viewer", "operator", "admin"], default: "viewer" });
  });

  it("schema: User.isActive defaults to true (deactivate, never delete); createdAt is a timestamptz create date", () => {
    const cols = columns(User);
    expect(cols.isActive.default).toBe(true);
    const createdAt = storage.columns.find((c) => c.target === User && c.propertyName === "createdAt")!;
    expect(createdAt.mode).toBe("createDate");
    expect(createdAt.options.type).toBe("timestamptz");
  });

  it("schema: Server has unique name, port default 22, hidden keyRef, isActive default true", () => {
    const cols = columns(Server);
    expect(cols.name.unique).toBe(true);
    expect(cols.port.default).toBe(22);
    expect(cols.keyRef.select).toBe(false);
    expect(cols.isActive.default).toBe(true);
  });
});
