import { FindOperator, Repository } from "typeorm";

type Row = Record<string, unknown>;

function comparable(value: unknown): unknown {
  return value instanceof Date ? value.getTime() : value;
}

function matchesValue(actual: unknown, expected: unknown): boolean {
  if (expected instanceof FindOperator) {
    const a = comparable(actual) as number;
    const v = expected.value as unknown;
    switch (expected.type) {
      case "between": {
        const [lo, hi] = v as unknown[];
        return a >= (comparable(lo) as number) && a <= (comparable(hi) as number);
      }
      case "moreThanOrEqual":
        return a >= (comparable(v) as number);
      case "lessThanOrEqual":
        return a <= (comparable(v) as number);
      default:
        throw new Error(`InMemoryRepository: unsupported operator ${expected.type}`);
    }
  }
  return comparable(actual) === comparable(expected);
}

function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, expected]) => matchesValue(row[key], expected));
}

function stripUndefined<T>(data: T): T {
  return Object.fromEntries(Object.entries(data as Row).filter(([, v]) => v !== undefined)) as T;
}

interface FindOpts {
  where?: Row;
  order?: Record<string, "ASC" | "DESC">;
  skip?: number;
  take?: number;
}

/**
 * Minimal stand-in for a TypeORM Repository (only the methods the services use).
 * `select` and `relations` are ignored: every column is returned, and `hydrate`
 * can attach relations. This deliberately over-fetches (e.g. passwordHash, keyRef)
 * so tests prove the services' own whitelisting, not just TypeORM's select.
 */
export class InMemoryRepository<T extends { id: number }> {
  rows: T[] = [];
  private nextId = 1;

  /**
   * @param hydrate attaches relations to returned rows
   * @param defaults column defaults applied on insert (what PostgreSQL would fill in)
   */
  constructor(
    private hydrate: (row: T) => T = (row) => row,
    private defaults: () => Partial<T> = () => ({})
  ) {}

  asRepository(): Repository<T> {
    return this as unknown as Repository<T>;
  }

  create(data: Partial<T>): T {
    return { ...data } as T;
  }

  async save(entity: T): Promise<T> {
    if (!entity.id) {
      const row = { ...this.defaults(), ...stripUndefined(entity), id: this.nextId++ } as T;
      this.rows.push(row);
      return { ...row };
    }
    const index = this.rows.findIndex((r) => r.id === entity.id);
    if (index === -1) this.rows.push({ ...entity });
    else this.rows[index] = { ...entity };
    return { ...entity };
  }

  async insert(data: Partial<T>): Promise<{ identifiers: { id: number }[] }> {
    const row = { ...this.defaults(), ...stripUndefined(data), id: this.nextId++ } as T;
    this.rows.push(row);
    return { identifiers: [{ id: row.id }] };
  }

  async findOne(opts: FindOpts): Promise<T | null> {
    const row = this.rows.find((r) => matches(r as unknown as Row, opts.where));
    return row ? this.hydrate({ ...row }) : null;
  }

  async find(opts: FindOpts = {}): Promise<T[]> {
    return this.query(opts).map((row) => this.hydrate({ ...row }));
  }

  async count(opts: FindOpts = {}): Promise<number> {
    return this.rows.filter((r) => matches(r as unknown as Row, opts.where)).length;
  }

  async findAndCount(opts: FindOpts = {}): Promise<[T[], number]> {
    const all = this.query({ ...opts, skip: undefined, take: undefined });
    const skip = opts.skip ?? 0;
    const page = all.slice(skip, opts.take === undefined ? undefined : skip + opts.take);
    return [page.map((row) => this.hydrate({ ...row })), all.length];
  }

  private query(opts: FindOpts): T[] {
    let result = this.rows.filter((r) => matches(r as unknown as Row, opts.where));
    if (opts.order) {
      const order = Object.entries(opts.order);
      result = [...result].sort((a, b) => {
        for (const [key, dir] of order) {
          const x = comparable((a as unknown as Row)[key]) as number;
          const y = comparable((b as unknown as Row)[key]) as number;
          if (x !== y) return (x < y ? -1 : 1) * (dir === "DESC" ? -1 : 1);
        }
        return 0;
      });
    }
    const skip = opts.skip ?? 0;
    return result.slice(skip, opts.take === undefined ? undefined : skip + opts.take);
  }
}
