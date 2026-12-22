import { Entity, PrimaryGeneratedColumn, Column } from "typeorm";

/** A registered SSH target. Rows are soft-deleted (isActive=false) because log rows reference them. */
@Entity({ name: "Server" })
export class Server {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ unique: true })
  name!: string;

  @Column()
  host!: string;

  @Column({ type: "int", default: 22 })
  port!: number;

  @Column()
  sshUser!: string;

  // Path to the private key file on the API host. Never returned in responses;
  // excluded from every query unless selected explicitly.
  @Column({ select: false })
  keyRef!: string;

  @Column({ default: true })
  isActive!: boolean;
}
