import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, Index } from "typeorm";
import { User } from "./User";
import { Server } from "./Server";

/**
 * One row per authorised execution request (I1). Append-only (I2): the code
 * only ever INSERTs into this table; there is no update/delete path.
 */
@Entity({ name: "Command_Execution_LOGS" })
export class CommandExecutionLog {
  @PrimaryGeneratedColumn()
  id!: number;

  @ManyToOne(() => User, (user) => user.logs, { nullable: false, onDelete: "RESTRICT" })
  @JoinColumn({ name: "userId" })
  user!: User;

  @Index()
  @Column({ type: "int" })
  userId!: number;

  @ManyToOne(() => Server, { nullable: false, onDelete: "RESTRICT" })
  @JoinColumn({ name: "serverId" })
  server!: Server;

  @Index()
  @Column({ type: "int" })
  serverId!: number;

  @Column({ type: "text" })
  command!: string;

  /** I3: stdout on success, stderr or error text on failure. */
  @Column({ type: "text" })
  output!: string;

  /** null when no exit code exists (connection error, timeout). */
  @Column({ type: "int", nullable: true })
  exitCode!: number | null;

  @Column({ type: "boolean" })
  success!: boolean;

  /** Stored in UTC; converting to local time is the client's job. */
  @Index()
  @Column({ type: "timestamptz" })
  startedAt!: Date;

  @Column({ type: "int" })
  durationMs!: number;

  @Column({ type: "boolean", default: false })
  truncated!: boolean;
}
