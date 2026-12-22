# Remote Command Execution Engine

The Remote Command Execution Engine runs shell commands on registered servers over SSH, with role-based access and an append-only audit log. It also lists Docker containers and shows their logs, and lists GitHub repositories and commits.

| Folder | What it is |
|---|---|
| `Server/` | REST API: Node.js, TypeScript, Express 5, ssh2, TypeORM/PostgreSQL, dockerode |
| `Client/` | Web panel: React, TypeScript, Vite |
| `Docker/PostgresDB/` | docker-compose file for the PostgreSQL database |

The design, the invariants (I1–I5), the full API and DB schema, and the test results are in [IMPLEMENTATION_REPORT.md](IMPLEMENTATION_REPORT.md).

## Prerequisites

- Node.js 20.19+ or 22.12+ (developed on Node 24)
- Docker, with Docker Compose. The database runs in it, and the Docker page of the panel talks to the local Docker daemon.
- An SSH server you can reach with a private key file, to run commands on

## 1. Start the database

```bash
cd Docker/PostgresDB
cp .env.example .env          # set POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB
docker compose up -d
```

## 2. Start the API (`Server/`)

```bash
cd Server
cp .env.example .env
npm install
```

Edit `Server/.env`. Each variable is explained in `.env.example`:

- `DB_*` must match the values in `Docker/PostgresDB/.env`, with `DB_HOST=localhost` and `DB_PORT` set to `POSTGRES_PORT`.
- `JWT_SECRET` is required, and the server refuses to start without it. A long random string works, for example from `openssl rand -hex 32`.
- `CLIENT_ORIGIN` is the web panel's origin: `http://localhost:5173` in development. In production (`NODE_ENV=production`) it is required and cannot be `*`.
- `ADMIN_USERNAME` / `ADMIN_PASSWORD` create the first admin.
- `SSH_HOST`, `SSH_PORT`, `SSH_USER`, `SSH_PRIVATE_KEY` and `SEED_SERVER_NAME` are optional. They register a first SSH target; you can add targets later in the panel instead.

Then:

```bash
npm run seed:admin            # creates the admin user (idempotent)
npm run seed:server           # optional: registers the .env SSH target (idempotent)
npm run dev                   # API on http://localhost:3000 (PORT)
```

The tables are created automatically on first start (TypeORM `synchronize`). If you are upgrading an older dev database, read the migration note in section 3 of IMPLEMENTATION_REPORT.md first.

## 3. Start the web panel (`Client/`)

```bash
cd Client
cp .env.example .env          # VITE_API_URL=http://localhost:3000
npm install
npm run dev                   # panel on http://localhost:5173
```

Open http://localhost:5173 and sign in with the admin account.

## Running everything together

Use three terminals:

| Terminal | Command | URL |
|---|---|---|
| 1 | `cd Docker/PostgresDB && docker compose up -d` | PostgreSQL on `POSTGRES_PORT` |
| 2 | `cd Server && npm run dev` | http://localhost:3000 |
| 3 | `cd Client && npm run dev` | http://localhost:5173 |

`VITE_API_URL` (Client) must point at the API. `CLIENT_ORIGIN` (Server) must contain the panel's origin, otherwise the browser blocks the requests (CORS).

## Roles

| | viewer | operator | admin |
|---|---|---|---|
| History, Docker containers, git repos | ✓ | ✓ | ✓ |
| Run commands | – | allow-listed only (`Server/src/config/allowedCommands.ts`) | any |
| Docker container logs, start a container | – | ✓ | ✓ |
| Manage servers and users | – | – | ✓ |

The panel hides what a role cannot use. The API enforces every rule itself and answers 403 otherwise.

## Managing users

`npm run seed:admin` creates the first admin. After that, the admin manages accounts on the panel's **Users** page:

- **List:** a table with username, email, role, status and created date, filtered by role and status, with pagination.
- **New user:** username, optional email, password (at least 8 characters) and role.
- **Per row:**
  - change the role with the dropdown;
  - deactivate or reactivate the account (with a confirmation);
  - "Reset password", which sets a new password for the user.

Users are never deleted, so their command history stays attributable. A deactivated user cannot log in, and any token they already hold stops working on the next request. Role changes also apply on the next request; no new login is needed. An admin cannot demote or deactivate their own account, and the last active admin cannot be demoted or deactivated.

Every user, whatever their role, can change their own password from the menu under their name in the top bar ("Change password").

The same operations are available through the API (`/api/users`, `/api/auth/change-password`); see IMPLEMENTATION_REPORT.md, section 2.

## Tests and builds

```bash
cd Server && npm test         # Jest + supertest; no SSH server or database needed; prints coverage
cd Server && npm run typecheck
cd Client && npm run build    # type-check + production bundle in Client/dist
```

`npm run build` / `npm start` in `Server/` do not produce a runnable build yet, because `tsconfig.json` has no `outDir`. Use `npm run dev` (see IMPLEMENTATION_REPORT.md, known issues).
