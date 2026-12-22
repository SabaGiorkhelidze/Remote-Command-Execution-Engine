import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, OneToMany } from "typeorm";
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

  /** Users are deactivated, never deleted: log rows reference them (I2). */
  @Column({ default: true })
  isActive!: boolean;

  @CreateDateColumn({ type: "timestamptz" })
  createdAt!: Date;

  @OneToMany(() => CommandExecutionLog, (log) => log.user)
  logs!: CommandExecutionLog[];
}
