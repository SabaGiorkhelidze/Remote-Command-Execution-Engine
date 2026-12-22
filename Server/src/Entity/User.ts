import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from "typeorm";
import { CommandExecutionLog } from "./CommandExecutionLog";
import { ROLES, Role } from "../types/auth";

@Entity({ name: "User" })
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ unique: true })
  username!: string;

  // bcrypt hash; excluded from every query unless selected explicitly.
  @Column({ select: false })
  passwordHash!: string;

  @Column({ type: "varchar", nullable: true })
  email!: string | null;

  @Column({ type: "enum", enum: ROLES, default: "viewer" })
  role!: Role;

  @OneToMany(() => CommandExecutionLog, (log) => log.user)
  logs!: CommandExecutionLog[];
}
