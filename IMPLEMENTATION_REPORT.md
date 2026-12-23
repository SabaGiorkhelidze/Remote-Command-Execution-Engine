# Implementation report: Remote Command Execution Engine

This report covers the changes that bring the code in line with the theoretical model: an execution result `o = (stdout, stderr, exitCode)`, the response rules, and invariants I1–I5. Paths are relative to the repo root; server code is in `Server/src`.

There is one commit per numbered section of the spec. All are on `main`, on top of `f0f8338`:

| Section | Commit |
|---|---|
| 1 Authentication | `0f4ca1c` feat(auth): verify JWTs, add login, bcrypt password hashes |
| 2 Roles (RBAC) | `3ed3f4a` feat(rbac): roles, requireRole middleware, operator allow-list |
| 3 Server registry | `8272b3f` feat(servers): server registry with admin CRUD; execute takes serverId |
| 4 Log table | `0986e67` feat(log): CommandExecutionLog schema with user/server FKs, UTC startedAt |
| 5 CommandService refactor | `f2c4b0a` refactor(command): ExecutionResult, ISshExecutor/Ssh2Executor, new responses |
| 6 Reliability | `cb6e8dc` feat(reliability): fail-closed audit log, timeout, output cap, always end() |
| 7 History endpoint | `8cea7c0` feat(history): newest-first pagination, filters, joined user/server |
| 8 Security hygiene | `f810b4f` chore(security): env-based DB credentials, rate limits, auth rejection logs |
| 9 Docker logs (UC6) | `efc83e5` feat(docker): GET /api/docker/containers/:id/logs?tail=100 (UC6) |
| 10 Tests | `69ad9bf` test: Jest + ts-jest + supertest suite named after the model |
| 11 Report | `4947c89` docs: implementation report |
| 12 Web panel | `621480f` feat(api): CORS and read-only lookups for the web panel · `61bfa3f` feat(client): React + Vite web panel · `631868c` docs: README, frontend section and screenshots |
| 13 User management | `d0d248a` feat(users): admin user management, deactivation and DB-backed auth · `19eab49` feat(client): Users page and change-password menu · `02f87b7` docs: user management in README and report, Users page screenshots |
| Panel redesign | `6eaa3df` feat(client): Signal redesign of the web panel · `57194fa` docs: redesigned panel in the report, new screenshots |

---

## 1. Changes, by model element

| Model element | Files changed | Description |
|---|---|---|
| **verify(token)** | `middlewares/auth.middleware.ts`, `types/express.ts`, `types/auth.ts`, `config/env.ts` | `jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] })` replaces the old comparison of the token with the secret. The payload must contain `userId` (number), `username` (string) and a valid `role`; otherwise the request gets 401. `req.user: AuthUser = { userId, username, role }` comes from augmenting Express's `Request` type, so there is no `as any`. A missing or malformed `Authorization` header returns 400. An invalid, expired, or non-HS256 token (including `alg: none`) returns 401. |
| Login / token issue | `modules/Auth/auth.controller.ts`, `modules/Auth/auth.route.ts`, `middlewares/token.middleware.ts` | `POST /api/auth/login` returns `{ token }`. `generateToken(userId, username, role)` uses HS256 with a 1h expiry. An unknown user still costs one bcrypt compare (dummy hash), so the response time does not reveal which usernames exist. |
| Password storage | `Entity/User.ts`, `modules/User/user.service.ts`, `Interfaces/IUserService.ts` | `password` is renamed to `passwordHash` and stored as a bcrypt hash via `bcryptjs` (10 rounds). The column is `select: false`, and responses are built by whitelisting fields (`toPublicUser`). |
| Admin seed | `scripts/seedAdmin.ts`, `package.json` (`seed:admin`) | Creates an admin from `ADMIN_USERNAME` / `ADMIN_PASSWORD` if it does not exist yet. Idempotent (verified against real Postgres). |
| Secret hygiene, fail fast (I5) | `auth.middleware.ts`, `token.middleware.ts`, `server.ts`, `config/env.ts` | Every `console.log` that printed `JWT_SECRET` is gone. `assertRequiredEnv()` makes `server.ts` exit with code 1 if `JWT_SECRET` is unset. The error message names the variable, never a value. |
| **Roles** | `Entity/User.ts`, `types/auth.ts` | `role` is an enum `viewer \| operator \| admin` with default `viewer`. |
| requireRole | `middlewares/role.middleware.ts` | `requireRole(...roles)` returns 403 when `req.user.role` is not in the list. |
| **permit(role, command)** | `config/allowedCommands.ts`, `utils/commandPolicy.ts`, `middlewares/role.middleware.ts` | The allow-list holds the 7 regexes from the spec. `canExecuteCommand(role, command)`: admin may run anything, operator only allow-listed commands, viewer nothing. **Hardening (deviation, see §6):** an operator's command is also rejected if it contains shell metacharacters (`; & \| \` $ < > \ newline`) or a `..` path segment. |
| Permission matrix | every `*.route.ts` | `authMiddleware` is on every route except login, including history, git and docker. The roles follow the matrix in §2. |
| User management (matrix row "manage … users"; section 13) | `Entity/User.ts`, `modules/User/*`, `Interfaces/IUserService.ts`, `utils/errors.ts` (`BadRequestError`) | Admin only: `GET /api/users` (pagination, `role` / `isActive` filters), `POST /api/users`, `PATCH /api/users/:id` (email, role, isActive; `password` kept for compatibility), `POST /api/users/:id/reset-password`. Users are deactivated (`isActive = false`), never deleted, because log rows reference them (I2). Safety rules in `UserService.updateUser`: an admin cannot demote or deactivate themselves (400), and the last active admin cannot be demoted or deactivated (409). |
| Password policy (section 13) | `modules/User/user.service.ts` (`assertPasswordPolicy`) | At least 8 characters and at most 72 bytes (bcrypt's input limit), for create, admin reset, self-service change and `seed:admin`. Violations return 400 with the reason. |
| Self-service password change (section 13) | `modules/Auth/auth.controller.ts`, `auth.route.ts`, `middlewares/rateLimit.middleware.ts` | `POST /api/auth/change-password` for every role; needs the correct current password; limited to 5 attempts/min per user. `GET /api/auth/me` returns the identity the API currently sees. |
| DB-backed auth (section 13) | `middlewares/auth.middleware.ts` (`createAuthMiddleware`), `app.ts`, all `*.route.ts`, `container.ts` | After verifying the JWT, the middleware loads the user by `userId`. A missing or inactive user gets 401 (logged as "user inactive or missing"), so a deactivated user's existing tokens stop working at once. `req.user` carries the role **from the database**, not from the token, so a role change applies on the next request. Login also returns 401 for inactive users. The route factories now receive the middleware, instead of importing a module-level one. |
| Admin action log (section 13) | `modules/User/user.controller.ts`, `utils/logger.ts` | JSON log lines `admin.user_created`, `admin.user_role_changed` (`from`, `to`), `admin.user_deactivated`, `admin.user_activated`, `admin.user_password_reset`, each with `adminId` and `targetUserId`; `auth.password_changed` with `userId`. Passwords and hashes are never logged. |
| **Server registry** | `Entity/Server.ts`, `Interfaces/IServerService.ts`, `modules/Servers/*` | New `Server` entity with admin-only CRUD. DELETE is a soft delete (`isActive = false`). `keyRef` is `select: false` and is never part of `PublicServer`. |
| Execute on a target | `modules/Command/command.controller.ts`, `command.service.ts` | The body is now `{ serverId, command }`. An unknown or inactive server returns 404. The ssh2 config is built from the Server row, and the key file is read on every request. |
| `.env` target only for seeding | `config/SSHConfig.ts`, `scripts/seedServer.ts`, `package.json` (`seed:server`) | The hard-coded target and the `console.log` of the key path are gone. `SSHConfig.ts` now only maps `SSH_*` and `SEED_SERVER_NAME` to a first Server row. |
| **Log table** | `Entity/CommandExecutionLog.ts`, `Entity/User.ts`, `config/data-source.ts`, `types/types.ts` | Schema exactly as specified (§3): `user`/`server` many-to-one with NOT NULL `userId`/`serverId`, `exitCode` nullable, `startedAt timestamptz`, `durationMs`, `truncated`, and indexes on `startedAt`, `userId`, `serverId`. `User` and `Server` are registered in the data source. `ExecutionRecord` was updated to match. |
| **UTC** | `modules/History/history.service.ts` | The manual `+ 4 * 60 * 60 * 1000` shift is deleted. `startedAt` is stored as-is in a `timestamptz` column and returned as ISO-8601 UTC (`...Z`). |
| **I2 append-only** | `history.service.ts` | `saveHistory` uses `repo.insert` only. No code path or endpoint updates or deletes log rows. Tested in `I2`. |
| **o = (stdout, stderr, exitCode)** | `types/types.ts`, `Interfaces/ICommandService.ts` | `ExecutionResult = { stdout, stderr, exitCode: number \| null, durationMs, truncated, error? }`, where `success ⇔ exitCode === 0`. The new interface is `executeRemoteCommand(user, serverId, command)`. |
| ssh2 behind an interface | `Interfaces/ISshExecutor.ts`, `modules/Command/ssh2.executor.ts`, `container.ts` | `ISshExecutor.run(target, command, opts)` has one real implementation, `Ssh2Executor`, which is injected in `container.ts`. Tests inject a fake executor or a fake ssh2 `Client`. |
| Response rules | `command.controller.ts` | Success: 200 `{ success: true, stdout, exitCode, durationMs, truncated }`. Failure: 500 `{ success: false, stderr \| error, exitCode, durationMs, truncated }`. (`truncated` was added for the web panel in section 12.) |
| **I1 one row, before the response** | `command.service.ts` | The log row is written after the run, outside the ssh2 callbacks, and awaited before the controller responds. That holds for every outcome: exit 0, non-zero exit, connection error, timeout, unreadable key. |
| **I1 fail-closed** | `command.service.ts`, `command.controller.ts`, `utils/errors.ts` | If `saveHistory` throws, the service raises `AuditLogError` and the response is 500 `{ error: "Audit log write failed" }`, without the output. `Ssh2Executor` settles exactly once on every path, so the old hang (a throw inside the stream `close` handler) can no longer happen. |
| **I3** | `command.service.ts` | `output` is stdout on success. On failure it is stderr, or the error text: `Command failed with exit code N`, `SSH connection error: …`, `timeout after Xms`, `SSH key could not be loaded`. |
| **Timeout** | `ssh2.executor.ts`, `config/env.ts`, `utils/errors.ts` | `COMMAND_TIMEOUT_MS` (default 30000) covers connect plus execute. On expiry the channel and the connection are closed, and the row is logged with `success=false`, `exitCode=null` and `output="timeout after Xms"`. The response is 500. |
| **Output limit** | `utils/boundedBuffer.ts`, `ssh2.executor.ts` | `MAX_OUTPUT_BYTES` (default 1 MB) applies to each stream separately. Appending stops at the limit and `truncated` is set to true, but the stream is still consumed until `close`, so the command finishes. |
| Always `end()` | `ssh2.executor.ts` | `connection.end()` runs inside the single `finish()` path, which covers success, error and timeout. Late events are swallowed. |
| **I4 newest first** | `history.service.ts`, `history.query.ts`, `history.controller.ts`, `Interfaces/IHistoryService.ts` | Ordered by `startedAt DESC, id DESC`. Pagination via `page`/`limit` (limit capped at 100). Filters: `userId`, `serverId`, `success`, `from`, `to`. Each row includes `user {id, username}` and `server {id, name, host}`. |
| **I5 no secrets out** | `server.service.ts` (`toPublicServer`), `user.service.ts` (`toPublicUser`), `history.service.ts` (`toHistoryItem` and an explicit relation `select`), `command.service.ts` (key errors never include the path), `utils/logger.ts` | Responses are built by whitelisting fields, so `keyRef`, `passwordHash`, key content and `JWT_SECRET` never reach a response, a log row, or the console. |
| DB credentials | `Docker/PostgresDB/docker-compose.yml`, `Docker/PostgresDB/.env.example`, `Server/.env.example`, `.gitignore` | The compose file reads `POSTGRES_*` from `.env` and refuses to start if they are unset. Every env var the code uses is listed in the two `.env.example` files. `.gitignore` keeps `*.env.example` tracked. |
| Rate limits | `middlewares/rateLimit.middleware.ts`, `auth.route.ts`, `command.route.ts` | `express-rate-limit`: 10 req/min per IP on login, 30 req/min per user on execute. Over the limit the response is 429. |
| Auth rejection log | `utils/logger.ts`, `auth.middleware.ts`, `role.middleware.ts`, `auth.controller.ts` | Each rejection (400, 401 or 403) writes a JSON line with `status`, `reason`, `ip`, `method` and `route` (without the query string), plus `userId` when known. The token is never logged. |
| **UC6 container logs** | `modules/docker/docker.service.ts`, `docker.controller.ts`, `docker.route.ts`, `Interfaces/IDockerService.ts`, `utils/dockerLogs.ts` | `GET /api/docker/containers/:id/logs?tail=100` calls dockerode `container.logs({ stdout, stderr, timestamps: true, tail, follow: false })`. Output from non-TTY containers is demultiplexed. Roles: operator and admin. |
| Testability (DI) | `app.ts`, `container.ts`, all `*.route.ts`, `server.ts` | `createApp(controllers)`, `createXRouter(controller)` and `buildContainer(dataSource)`. The app is built after `AppDataSource.initialize()`. |
| Tests | `Server/jest.config.js`, `Server/tests/**` | 122 tests in 10 suites, named after the model (§4). Section 13 added `tests/users.test.ts`. |
| CORS (section 12) | `config/cors.ts`, `app.ts`, `server.ts`, `.env.example` | `cors` middleware, origins from `CLIENT_ORIGIN` (comma-separated). The dev default is `http://localhost:5173`. With `NODE_ENV=production`, the server refuses to start if `CLIENT_ORIGIN` is missing or `*`. |
| Lookups for the panel (section 12) | `modules/Servers/*`, `modules/User/*`, `modules/Command/*`, `Interfaces/IServerService.ts`, `Interfaces/IUserService.ts` | `GET /api/servers/active` and `GET /api/users/options` (all roles) and `GET /api/ssh/allowed-commands` (operator, admin). See §7 for why. |
| Web panel (section 12) | `Client/**` | React + TypeScript + Vite panel (§7). |

---

## 2. Final API

CORS: only the origins in `CLIENT_ORIGIN` receive CORS headers (see §1).

Every route except `POST /api/auth/login` requires `Authorization: Bearer <JWT>`. A missing or malformed header returns **400**; an invalid or expired token, or a token whose user is missing or deactivated, returns **401**; a role that is not permitted returns **403**. The role checked is the one in the database at the time of the request, not the one in the token. If the user lookup itself fails, the response is 500 `{ error: "Authentication failed" }`.

No response contains `passwordHash`. A user object is always `{ id, username, email, role, isActive, createdAt }`.

| Method | Path | Roles | Request body / query | Response codes |
|---|---|---|---|---|
| POST | `/api/auth/login` | public (10 req/min/IP) | `{ username, password }` | 200 `{ token }` · 400 missing fields · 401 bad credentials or deactivated user · 429 · 500 |
| GET | `/api/auth/me` | viewer, operator, admin | – | 200 `{ user: { id, username, role } }` (role from the DB) · 400 · 401 |
| POST | `/api/auth/change-password` | viewer, operator, admin; 5 req/min/user | `{ currentPassword, newPassword }` | 200 `{ ok: true }` · 400 missing fields, wrong current password, or new password violates the policy · 401 · 429 · 500 |
| GET | `/api/users/options` | viewer, operator, admin | – | 200 `{ users: [{ id, username }] }` (incl. inactive users, who still appear in history) · 400 · 401 · 500 |
| GET | `/api/users` | admin | `?page=1&limit=20` (max 100), `?role=viewer\|operator\|admin`, `?isActive=true\|false` | 200 `{ users: [{ id, username, email, role, isActive, createdAt }], page, limit, total }` (ordered by id) · 400 invalid query · 401 · 403 · 500 |
| POST | `/api/users` | admin | `{ username, password, role?=viewer, email? }` | 201 `{ user }` · 400 missing fields, bad role, password < 8 chars or > 72 bytes · 401 · 403 · 409 username taken · 500 |
| PATCH | `/api/users/:id` | admin | `{ email?, role?, isActive?, password? }` (`password` kept for compatibility; prefer reset-password) | 200 `{ user }` · 400 invalid input, password policy, **own account demoted or deactivated** · 401 · 403 · 404 · 409 **last active admin demoted or deactivated** · 500 |
| POST | `/api/users/:id/reset-password` | admin | `{ newPassword }` | 200 `{ user }` · 400 missing field or password policy · 401 · 403 · 404 · 500 |
| GET | `/api/servers/active` | viewer, operator, admin | – | 200 `{ servers: [{ id, name, host }] }` (active only, never keyRef) · 400 · 401 · 500 |
| GET | `/api/servers` | admin | – | 200 `{ servers: [{ id, name, host, port, sshUser, isActive }] }` · 400 · 401 · 403 · 500 |
| POST | `/api/servers` | admin | `{ name, host, port?=22, sshUser, keyRef }` | 201 `{ server }` (no keyRef) · 400 · 401 · 403 · 409 name taken · 500 |
| PATCH | `/api/servers/:id` | admin | `{ name?, host?, port?, sshUser?, keyRef?, isActive? }` | 200 `{ server }` · 400 · 401 · 403 · 404 · 409 · 500 |
| DELETE | `/api/servers/:id` | admin | – | 200 `{ server }` with `isActive: false` (soft delete) · 400 · 401 · 403 · 404 · 500 |
| POST | `/api/ssh/execute-command` | operator (allow-list), admin (any command); 30 req/min/user | `{ serverId, command }` | 200 `{ success: true, stdout, exitCode, durationMs, truncated }` · 400 empty command / invalid serverId · 401 · 403 role or command not permitted · 404 unknown or inactive server · 429 · 500 `{ success: false, stderr, exitCode, durationMs, truncated }` (non-zero exit) · 500 `{ success: false, error, exitCode: null, durationMs, truncated }` (connection error, timeout, unreadable key) · 500 `{ error: "Audit log write failed" }` · 500 `{ success: false, error: "Command execution failed" }` (unexpected error before the run, e.g. DB down while looking up the server) |
| GET | `/api/ssh/allowed-commands` | operator, admin | – | 200 `{ patterns: string[] }` (regex sources of the allow-list) · 400 · 401 · 403 |
| GET | `/api/getCommandHistory` | viewer, operator, admin | `?page=1&limit=20` (max 100), `?userId=`, `?serverId=`, `?success=true\|false`, `?from=`, `?to=` (ISO dates) | 200 `{ history: [{ id, command, output, exitCode, success, startedAt, durationMs, truncated, user: { id, username }, server: { id, name, host } }], page, limit, total }` · 400 invalid query · 401 · 500 |
| GET | `/api/git/gitRepos?user=&repo=` | viewer, operator, admin | query | 200 · 400 missing `user` · 401 · 404 repo not found · 500 |
| GET | `/api/docker/get-containers` | viewer, operator, admin | – | 200 `{ success, listOfContainers }` · 400 · 401 · 500 |
| GET | `/api/docker/get-container/:id` | viewer, operator, admin | – | 200 `{ success, containerInfo }` · 400 · 401 · 500 |
| POST | `/api/docker/start-container` | operator, admin | `{ container, image, cmd?, ports? }` | 200 `{ message, id }` · 400 · 401 · 403 · 500 |
| GET | `/api/docker/containers/:id/logs?tail=100` | operator, admin | `tail` 1..10000 (default 100) | 200 `{ success, id, tail, logs: string[] }` · 400 bad tail · 401 · 403 · 404 unknown container · 500 |

The middleware order on execute is: verify → rate limit → non-empty command (400) → role (403) → permit(role, command) (403) → serverId validation (400) → server lookup (404) → run and log.

---

## 3. Final DB schema (PostgreSQL)

This is the output of `\d` on the schema that TypeORM `synchronize: true` produced against a real PostgreSQL 16 (see §5 for how it was run).

### `User`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | integer | not null | serial | PK |
| `username` | varchar | not null | | UNIQUE |
| `passwordHash` | varchar | not null | | bcrypt; `select: false` |
| `email` | varchar | null | | |
| `role` | enum `User_role_enum` {viewer, operator, admin} | not null | `'viewer'` | |
| `isActive` | boolean | not null | `true` | section 13: deactivate, never delete |
| `createdAt` | timestamptz | not null | `now()` | section 13: shown as "Created" on the Users page |

### `Server`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | integer | not null | serial | PK |
| `name` | varchar | not null | | UNIQUE |
| `host` | varchar | not null | | |
| `port` | integer | not null | `22` | |
| `sshUser` | varchar | not null | | |
| `keyRef` | varchar | not null | | path to the private key on the API host; `select: false`, never returned |
| `isActive` | boolean | not null | `true` | soft delete |

### `Command_Execution_LOGS` (append-only)
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | integer | not null | serial | PK |
| `userId` | integer | not null | | FK → `User(id)` ON DELETE RESTRICT; index |
| `serverId` | integer | not null | | FK → `Server(id)` ON DELETE RESTRICT; index |
| `command` | text | not null | | |
| `output` | text | not null | | I3 |
| `exitCode` | integer | null | | null = no exit code (connection error, timeout, unreadable key) |
| `success` | boolean | not null | | `exitCode === 0` |
| `startedAt` | timestamp with time zone | not null | | UTC; index |
| `durationMs` | integer | not null | | just before connecting → result known |
| `truncated` | boolean | not null | `false` | |

Indexes: `PK(id)`, `IDX(serverId)`, `IDX(startedAt)`, `IDX(userId)`.
Foreign keys: `userId → User(id)`, `serverId → Server(id)`, both `ON DELETE RESTRICT`. That restriction is why users are never deleted and servers are only soft-deleted.

**Migration note:** the project still uses `synchronize: true`; no TypeORM migration was added. Against an existing dev database, TypeORM will alter `Command_Execution_LOGS`: it drops the old `host`, `timestamp` and `userID` columns together with their data, and adds the new ones. If the old table already contains rows, adding the NOT NULL `userId`/`serverId` columns **fails**. In dev, run `DROP TABLE "Command_Execution_LOGS";` (or truncate it) before starting. The same applies to an old `User` table that has a `password` column and existing rows. In production, use migrations instead of `synchronize`.

**Section 13 upgrade (verified).** Adding `isActive` and `createdAt` is safe on an existing `User` table with rows: both columns have defaults. This was checked against a real PostgreSQL 16. The previous commit (`631868c`) created the schema and four users, then the new code started on the same database. `synchronize` added both columns; existing rows got `isActive = true` and `createdAt` = the time of the upgrade (their real creation time is unknown). A token issued by the old version kept working.

---

## 4. `npm test` output

`npm test` runs `jest --coverage`. It needs no SSH server and no database: it uses fakes for `ISshExecutor`, the ssh2 `Client` and `IHistoryService`, plus an in-memory repository stub. Full output, verbatim:

```

> server@1.0.0 test
> jest --coverage

PASS tests/schema.test.ts
  schema: Command_Execution_LOGS
    √ schema: columns and types match the model (11 ms)
    √ schema: user and server are NOT NULL many-to-one FKs on userId / serverId (1 ms)
    √ schema: indexes on startedAt, userId, serverId (1 ms)
  schema: User and Server
    √ schema: User.passwordHash is hidden by default, role enum defaults to viewer
    √ schema: User.isActive defaults to true (deactivate, never delete); createdAt is a timestamptz create date (1 ms)
    √ schema: Server has unique name, port default 22, hidden keyRef, isActive default true

PASS tests/docker-logs.test.ts
  UC6: container logs
    √ UC6: demultiplexes stdout + stderr frames in order (6 ms)
    √ UC6: DockerService asks dockerode for the last N lines of stdout+stderr with timestamps (1 ms)
    √ UC6: TTY containers are returned as raw lines
    √ UC6: GET /api/docker/containers/:id/logs?tail=N (57 ms)

PASS tests/web-panel-api.test.ts
  web panel: lookup endpoints
    √ GET /api/servers/active -> active servers as { id, name, host } only (45 ms)
    √ GET /api/users/options -> { id, username } only (8 ms)
    √ GET /api/ssh/allowed-commands -> the allow-list regex sources (6 ms)
    √ lookup endpoints fail with 500 on service errors (11 ms)
  web panel: CORS (CLIENT_ORIGIN)
    √ CORS: dev default is the Vite dev server
    √ CORS: CLIENT_ORIGIN accepts a comma-separated list
    √ CORS: production requires CLIENT_ORIGIN and refuses the wildcard (6 ms)
    √ CORS: the allowed origin gets CORS headers (incl. preflight with Authorization), others do not (7 ms)
    √ CORS: a wildcard (dev only) reflects the request origin (3 ms)

PASS tests/history.test.ts
  history: GET /api/getCommandHistory
    √ history: default page 1, limit 20, newest first, with total (50 ms)
    √ history: page 2 continues where page 1 ended (6 ms)
    √ history: limit is capped at 100 (6 ms)
    √ history: filters by userId, serverId, success and time range (19 ms)
    √ history: rows carry user {id, username} and server {id, name, host} only (4 ms)
    √ history: startedAt is stored and returned in UTC without any shift (5 ms)
    √ history: invalid query values -> 400 (16 ms)
    √ history: service failure -> 500 (3 ms)
    √ history: parseHistoryQuery ignores repeated (array) params (1 ms)
  I2: log rows are append-only
    √ I2: the only write is INSERT; no update/delete route exists for history (22 ms)

PASS tests/auth.test.ts
  auth: verify(token)
    √ auth: no token -> 400 (44 ms)
    √ auth: malformed Authorization header -> 400 (12 ms)
    √ auth: token signed with another secret -> 401 (7 ms)
    √ auth: expired token -> 401 (5 ms)
    √ auth: garbage token and the raw JWT_SECRET used as a token -> 401 (8 ms)
    √ auth: unsigned (alg none) or other-algorithm token -> 401 (7 ms)
    √ auth: valid token with an unknown role in the payload -> 401 (4 ms)
    √ auth: valid token -> passes (4 ms)
    √ auth: every non-login route requires a token (27 ms)
    √ auth: rejected attempts are logged with ip, route and reason, never with the token (18 ms)
    √ auth: expired token is logged with reason 'token expired' (4 ms)
  auth: POST /api/auth/login
    √ auth: correct credentials -> 200 { token } (HS256, 1h, with role) (6 ms)
    √ auth: wrong password or unknown user -> 401 (49 ms)
    √ auth: missing username or password -> 400 (9 ms)
    √ auth: login is rate limited to 10 requests per minute per IP (19 ms)
  auth: startup
    √ auth: fails fast when JWT_SECRET is missing (5 ms)

PASS tests/ssh2.executor.test.ts
  Ssh2Executor: result o = (stdout, stderr, exitCode)
    √ collects stdout/stderr, takes the exit code, ends the connection (14 ms)
    √ reports a non-zero exit code (from the close event as fallback) (1 ms)
    √ connection error -> SshConnectionError and end() (1 ms)
    √ exec error -> SshConnectionError and end()
    √ connection closed before the command finished -> SshConnectionError
    √ late events after settling are ignored (no double settle, no throw) (1 ms)
  timeout (COMMAND_TIMEOUT_MS)
    √ timeout: a command that never finishes is cut off; channel and connection are closed (54 ms)
    √ timeout: also applies while connecting (host never answers) (33 ms)
    √ timeout: end-to-end -> 500, row logged with success=false, exitCode=null, output='timeout after Xms' (137 ms)
    √ timeout: COMMAND_TIMEOUT_MS / MAX_OUTPUT_BYTES env with defaults 30000 / 1 MB (1 ms)
  truncation (MAX_OUTPUT_BYTES)
    √ truncation: stops appending at the limit per stream, sets truncated, keeps running until close (14 ms)
    √ truncation: stderr over the limit also sets truncated (1 ms)
    √ truncation: output exactly at the limit is not truncated
    √ truncation: end-to-end -> truncated=true stored in the log row (29 ms)

PASS tests/invariants.test.ts
  I1: exactly one log row per authorised request, written before the response
    √ I1: success (exit 0) -> saveHistory called exactly once, before the response (70 ms)
    √ I1: non-zero exit -> saveHistory called exactly once, before the response (26 ms)
    √ I1: connection error -> saveHistory called exactly once, before the response (28 ms)
    √ I1: timeout -> saveHistory called exactly once, before the response (23 ms)
    √ I1: a request rejected before permission (403) writes no log row (5 ms)
    √ I1: unreadable key file is logged as a failure (one row, before the response) (23 ms)
  I1-fail-closed: a failed log write never returns command output
    √ I1-fail-closed: saveHistory throws -> 500 'Audit log write failed', no stdout, no hang (24 ms)
    √ I1-fail-closed: saveHistory throws after a failed command -> still 500 and settles (23 ms)
    √ I1-fail-closed: with the real Ssh2Executor the request settles when saveHistory throws inside the close path (25 ms)
  I3: stored output is stdout on success, stderr / error text on failure
    √ I3: success -> output = stdout (and response carries stdout) (24 ms)
    √ I3: non-zero exit -> output = stderr (23 ms)
    √ I3: non-zero exit with empty stderr -> output = error text (33 ms)
    √ I3: connection error -> output = error text, exitCode null (24 ms)
  I4: history is returned newest first
    √ I4: rows inserted out of order come back ordered by startedAt DESC (4 ms)
    √ I4: rows written by real executions come back newest first (49 ms)
  I5: keyRef, key content and JWT_SECRET never leak
    √ I5: responses, log rows and console output never contain keyRef, key content or JWT_SECRET (21 ms)

PASS tests/servers-users.test.ts
  Server registry (admin)
    √ servers: create -> 201 with defaults, no keyRef; duplicate name -> 409 (63 ms)
    √ servers: validation -> 400 (24 ms)
    √ servers: list and patch (9 ms)
    √ servers: DELETE is a soft delete; executing on an inactive server -> 404, no log row (28 ms)
    √ servers: unknown serverId -> 404; missing / invalid serverId -> 400 (9 ms)
    √ servers: the ssh2 target is built from the Server row and the key file is read per request (20 ms)
    √ servers: unexpected service failure -> 500 without details (5 ms)
  User management (admin)
    √ users: create, list, update role/password; never returns passwordHash (228 ms)
    √ users: validation, conflicts and not found (20 ms)
    √ users: default role is viewer (47 ms)

PASS tests/rbac.test.ts (5.313 s)
  RBAC: permit(role, command)
    √ RBAC: viewer -> 403 on execute (even an allow-listed command) (58 ms)
    √ RBAC: operator -> 403 on a command outside the allow-list (22 ms)
    √ RBAC: operator -> allowed on 'df -h' (24 ms)
    √ RBAC: admin -> any command is allowed (61 ms)
    √ RBAC: empty command -> 400 (checked before the role) (11 ms)
    √ RBAC: allow-list table (1 ms)
  RBAC: permission matrix
    √ RBAC: GET history (10 ms)
    √ RBAC: GET git repos (13 ms)
    √ RBAC: GET docker containers (10 ms)
    √ RBAC: GET docker container by id (9 ms)
    √ RBAC: GET docker container logs (10 ms)
    √ RBAC: POST start docker container (9 ms)
    √ RBAC: GET servers (14 ms)
    √ RBAC: POST servers (8 ms)
    √ RBAC: GET users (9 ms)
    √ RBAC: GET active servers (picker) (9 ms)
    √ RBAC: GET user options (picker) (9 ms)
    √ RBAC: GET allowed commands (8 ms)
    √ RBAC: POST users (51 ms)
    √ RBAC: PATCH users/:id (10 ms)
    √ RBAC: POST users/:id/reset-password (54 ms)
    √ RBAC: GET auth/me (9 ms)
    √ RBAC: POST auth/change-password (140 ms)
    √ RBAC: execute is rate limited to 30 requests per minute per user (651 ms)

PASS tests/users.test.ts (5.517 s)
  User management: access
    √ users: non-admins get 403 on every /api/users management route (87 ms)
  User management: create and list
    √ users: duplicate username -> 409; password shorter than 8 -> 400 (101 ms)
    √ users: list is paginated and filtered by role and isActive (246 ms)
    √ users: passwordHash never appears in any response (327 ms)
  User management: safety rules
    √ users: an admin cannot demote or deactivate themselves (400) (9 ms)
    √ users: the last active admin cannot be demoted or deactivated (409) (55 ms)
  User management: deactivation and role changes apply immediately
    √ users: a deactivated user's existing token -> 401, login -> 401; reactivation restores access (65 ms)
    √ users: a token whose user no longer exists -> 401; identity lookup failure -> 500 (5 ms)
    √ users: a role change applies on the next request with the same token (51 ms)
  Passwords
    √ auth: change password requires the correct current password (144 ms)
    √ auth: change password is rate limited to 5 attempts per minute per user (16 ms)
    √ users: admin reset-password sets a new password (policy enforced, 404 for unknown user) (139 ms)
  Admin action log
    √ users: create, role change, deactivate and password reset are logged with admin and target ids, never passwords (188 ms)

--------------------------|---------|----------|---------|---------|-------------------
File                      | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s 
--------------------------|---------|----------|---------|---------|-------------------
All files                 |   87.17 |    84.98 |   86.39 |   87.63 |                   
 src                      |   47.91 |      100 |      50 |   47.91 |                   
  app.ts                  |     100 |      100 |     100 |     100 |                   
  container.ts            |       0 |      100 |       0 |       0 | 1-32              
 src/Entity               |   89.58 |      100 |       0 |    92.5 |                   
  CommandExecutionLog.ts  |   85.71 |      100 |       0 |   88.88 | 14,22             
  Server.ts               |     100 |      100 |     100 |     100 |                   
  User.ts                 |    87.5 |      100 |       0 |    92.3 | 30                
 src/config               |   69.56 |    62.96 |   88.88 |   70.45 |                   
  SSHConfig.ts            |       0 |        0 |       0 |       0 | 1-13              
  allowedCommands.ts      |     100 |      100 |     100 |     100 |                   
  cors.ts                 |     100 |     92.3 |     100 |     100 | 11                
  data-source.ts          |       0 |      100 |     100 |       0 | 1-10              
  env.ts                  |   94.73 |    83.33 |     100 |     100 | 22                
 src/middlewares          |   98.79 |    73.68 |     100 |     100 |                   
  auth.middleware.ts      |   97.43 |    88.23 |     100 |     100 | 10,57             
  rateLimit.middleware.ts |     100 |       25 |     100 |     100 | 26-39             
  role.middleware.ts      |     100 |    84.61 |     100 |     100 | 12,35             
  token.middleware.ts     |     100 |      100 |     100 |     100 |                   
 src/modules/Auth         |   86.79 |    71.42 |     100 |   86.79 |                   
  auth.controller.ts      |   83.72 |    71.42 |     100 |   83.72 | 30-31,63-68       
  auth.route.ts           |     100 |      100 |     100 |     100 |                   
 src/modules/Command      |   93.18 |       75 |   96.66 |   93.04 |                   
  command.controller.ts   |   87.87 |       80 |     100 |    87.5 | 18-19,26-27       
  command.route.ts        |     100 |      100 |     100 |     100 |                   
  command.service.ts      |   97.22 |    77.77 |     100 |   96.87 | 16                
  ssh2.executor.ts        |   92.72 |    66.66 |   94.44 |   93.02 | 43-44,84          
 src/modules/History      |     100 |      100 |     100 |     100 |                   
  history.controller.ts   |     100 |      100 |     100 |     100 |                   
  history.query.ts        |     100 |      100 |     100 |     100 |                   
  history.route.ts        |     100 |      100 |     100 |     100 |                   
  history.service.ts      |     100 |      100 |     100 |     100 |                   
 src/modules/Servers      |   98.31 |       94 |     100 |   98.16 |                   
  server.controller.ts    |   97.05 |    91.66 |     100 |   97.01 | 107,117           
  server.route.ts         |     100 |      100 |     100 |     100 |                   
  server.service.ts       |     100 |      100 |     100 |     100 |                   
 src/modules/User         |    98.1 |    93.27 |   96.15 |   98.48 |                   
  user.controller.ts      |   99.18 |    93.33 |     100 |   99.15 | 81                
  user.route.ts           |     100 |      100 |     100 |     100 |                   
  user.service.ts         |   96.15 |    93.18 |   92.85 |   97.05 | 68-69             
 src/modules/docker       |   73.68 |    84.61 |   66.66 |   76.71 |                   
  docker.controller.ts    |   85.36 |      100 |     100 |   85.36 | 25-26,35-36,73-74 
  docker.route.ts         |     100 |      100 |     100 |     100 |                   
  docker.service.ts       |   41.66 |       50 |   33.33 |   47.61 | 17-52             
 src/modules/git          |    42.1 |       25 |    37.5 |   44.44 |                   
  git.controller.ts       |   45.45 |    33.33 |      40 |      50 | 14,28-58          
  git.route.ts            |     100 |      100 |     100 |     100 |                   
  git.service.ts          |       0 |        0 |       0 |       0 | 2-29              
 src/types                |     100 |      100 |     100 |     100 |                   
  auth.ts                 |     100 |      100 |     100 |     100 |                   
 src/utils                |   77.35 |    80.76 |      80 |   78.72 |                   
  axiosHelper.ts          |       0 |      100 |     100 |       0 | 1-4               
  boundedBuffer.ts        |     100 |      100 |     100 |     100 |                   
  commandPolicy.ts        |     100 |      100 |     100 |     100 |                   
  dockerImageChecker.ts   |    5.88 |        0 |       0 |    7.14 | 4-24              
  dockerLogs.ts           |     100 |      100 |     100 |     100 |                   
  errors.ts               |     100 |      100 |     100 |     100 |                   
  logger.ts               |     100 |    85.71 |     100 |     100 | 10                
  normilizePorts.ts       |      25 |        0 |       0 |   16.66 | 2-10              
--------------------------|---------|----------|---------|---------|-------------------

=============================== Coverage summary ===============================
Statements   : 87.17% ( 904/1037 )
Branches     : 84.98% ( 317/373 )
Functions    : 86.39% ( 146/169 )
Lines        : 87.63% ( 836/954 )
================================================================================
Test Suites: 10 passed, 10 total
Tests:       122 passed, 122 total
Snapshots:   0 total
Time:        9.684 s
Ran all test suites.
```

**Notes on the numbers.** Coverage includes every file under `src/` except `src/scripts/`, including files no unit test loads. Those files are `container.ts`, `data-source.ts`, `SSHConfig.ts`, `git.service.ts` and `axiosHelper.ts`; they need a real DB or network, and the end-to-end run in §5 exercised the DB-backed ones. The low numbers in `docker.service.ts`, `dockerImageChecker.ts` and `normilizePorts.ts` are pre-existing container-start code.

**Do the tests detect bugs?** As a sanity check, 10 faults were injected one at a time, the matching tests were run, and the code was restored. Every fault made at least one test fail:

| Injected fault | Failing tests |
|---|---|
| `saveHistory` not awaited (response sent before the row) | 8 (I1) |
| `AuditLogError` swallowed | 3 (I1-fail-closed) |
| stdout stored on failure | 3 (I3) |
| history ordered ascending | 2 (I4) |
| `keyRef` added to server responses | 1 (I5) |
| full user row returned in history | 1 (I5) |
| HS512 accepted by verify | 1 (auth) |
| no metacharacter guard on the allow-list | 2 (RBAC) |
| timeout never rejects | 3 (timeout) |
| `truncated` not set on overflow | 2 (truncation) |

Section 13 added 7 more faults, checked the same way against `users.test.ts`, `servers-users.test.ts` and `rbac.test.ts`:

| Injected fault | Failing tests |
|---|---|
| auth middleware uses the token's role instead of the DB role | 1 |
| auth middleware accepts inactive users | 1 |
| login accepts inactive users | 1 |
| self-demotion / self-deactivation rule removed | 2 |
| last-admin check off by one (`< 1` instead of `<= 1`) | 1 |
| change-password skips the current-password check | 2 |
| no password policy on create | 2 |

Writing these tests also caught a real bug before commit: the last-admin check first applied to every deactivation, so with a single admin no operator or viewer could be deactivated (409).

---

## 5. durationMs measurements

**No production or user-provided SSH target was available.** The numbers below come from a **local throwaway Docker container** (`linuxserver/openssh-server`, OpenSSH, ed25519 key generated for the run), reached over loopback (`127.0.0.1:52222`) from the API running on the same Windows 11 machine. The database was `postgres:16-alpine`, also local. The full code path was real: HTTP → JWT → RBAC → TypeORM/Postgres → ssh2 → OpenSSH. Each command was run 5 times as an `operator`.

These timings show the overhead of the engine itself: a fresh TCP connection, SSH handshake and auth, exec, and the log write. **They do not include real network latency.** Rerun against the real target before using them as field numbers.

| Command | Runs (ms) | min | avg | max |
|---|---|---|---|---|
| `df -h` | 36, 30, 30, 28, 29 | 28 | 30.6 | 36 |
| `uptime` | 28, 28, 28, 28, 28 | 28 | 28.0 | 28 |
| `ls /` | 28, 28, 29, 28, 28 | 28 | 28.2 | 29 |

The same run also checked these points end to end. All passed:

- Response rules: 400, 401, 403, 404, 200 and 500 cases.
- Response shape: `{success, stdout, exitCode, durationMs}` (as of that run; section 12 later added `truncated`).
- Non-zero exit: `ls /does-not-exist` returned exit code 2 with stderr.
- Timeout: `sleep 20` with `COMMAND_TIMEOUT_MS=3000` returned 500 `timeout after 3000ms` with `exitCode: null` and `durationMs 3002`.
- Truncation: `seq 1 5000` with `MAX_OUTPUT_BYTES=2048` returned 2048 bytes and a row with `truncated = t`.
- Connection error: a server on a closed port returned `SSH connection error: connect ECONNREFUSED`.
- Missing key file: `SSH key could not be loaded`, without the path.
- A soft-deleted server returned 404.
- History came back newest first, with the expected row shape and working filters.
- Docker logs: `tail=4` worked; viewer got 403; an unknown container got 404.
- The seed scripts are idempotent.
- The log rows matched I3 and stored `startedAt` as `+00`.
- Neither the console nor the log rows contained `JWT_SECRET`, the key file content, or any key path.

---

## 6. Deviations, open items and known issues

### Deviations from the spec (deliberate)
1. **Commit boundaries.** The `role` column was added in the section-1 commit because the login token needs it. `User` is registered in `data-source.ts` in section 1 (login needs it) and `Server` in section 3. Section 4 then completes the log entity and the relations.
2. **User management endpoints were added** (`GET/POST /api/users`, `PATCH /api/users/:id`, admin only). The matrix row "manage servers and users" requires them, but only the server endpoints were specified. They have no delete, because of the FK from log rows. Section 13 extended these existing routes (pagination, filters, `isActive`, safety rules) instead of adding new ones, and added only `POST /api/users/:id/reset-password` and `POST /api/auth/change-password`.
3. **Allow-list hardening.** The spec's regexes alone would let an operator run `ls /; rm -rf /` (it matches `^ls( .*)?$`) or `cat /var/log/../../etc/shadow`. Operators are therefore also refused shell metacharacters (`; & | \` $ < > \`, newline) and `..` path segments. Admins are not affected.
4. **Check order on execute.** An empty command returns 400 *before* the role check, following the order of the response rules. As a result, a viewer who sends an empty command gets 400, not 403.
5. **Extra validation.** A missing or non-integer `serverId` returns 400. Server port must be 1–65535. Docker `tail` must be 1–10000, which caps memory use. Name conflicts on servers and users return 409.
6. **Interface extensions.** `ExecutionResult` has an optional `error` field so the controller can tell `stderr` (the command ran) from `error` (it could not run or finish). `ISshExecutor.run` also returns `truncated`, takes `opts = { timeoutMs, maxOutputBytes }`, and rejects with `SshConnectionError` / `SshTimeoutError`.
7. **`truncated` in the HTTP response.** Until section 12 it was only stored in the log row, because the spec's response shape had no such field. The web panel's "truncated" badge needs it, so section 12 added it to every execute response.
8. **Output is stored untrimmed.** The old code called `.trim()`; I3 says "output = stdout", so it is now stored exactly as received.
9. **What `durationMs` and `startedAt` measure.** Both start just before `connect` (after the key file has been read). If the key file cannot be read, a row is still written: `exitCode null`, `durationMs 0`, output `SSH key could not be loaded`.
10. **Timeout scope.** `COMMAND_TIMEOUT_MS` covers connection setup plus execution; ssh2's `readyTimeout` is set to the same value.
11. **History.** `limit > 100` is clamped to 100 rather than rejected. Other invalid query values return 400. The response shape changed from `{ history }` to `{ history, page, limit, total }`.
12. **App wiring.** Route modules now export `createXRouter(controller)` factories instead of default routers. `app.ts` exports `createApp(controllers)`. `server.ts` builds the container after the DB is initialised and now exits with code 1 if initialisation fails.
13. **Tooling.** `typescript` is pinned to `~5.9`; `npm install typescript` now pulls TS 7, which ts-jest and ts-node do not support. `ts-node` and `ts-node-dev`, which the scripts already used, are now devDependencies. New scripts: `test`, `typecheck`, `seed:admin`, `seed:server`. New env var: `SEED_SERVER_NAME`.

14. **Lookup endpoints (section 12).** The panel spec asks for a server dropdown from `GET /api/servers` and a user filter. Both lists are admin-only under the section-2 matrix, so operators and viewers would get 403. Instead of opening the admin routes, three read-only endpoints were added: `GET /api/servers/active` (`{ id, name, host }` of active servers) and `GET /api/users/options` (`{ id, username }`), both for all roles, plus `GET /api/ssh/allowed-commands` (operator, admin) for the allow-list hint, so the client does not hard-code it. They expose nothing a viewer could not already see in history rows (user `{ id, username }`, server `{ id, name, host }`), but they do let a viewer list servers and users that do not yet appear in history. Remove them, or restrict them to operator and admin, if that is not acceptable.

15. **Section 13 additions beyond the spec:**
    - `GET /api/auth/me` lets the panel learn a role change without a new login. Nothing else in the API exposes the current DB role to a non-admin.
    - `createdAt` column: the spec asks for a "created date" column on the Users page, but `User` had no such field.
    - Password maximum of 72 bytes: bcrypt ignores everything after 72 bytes, so longer passwords are refused instead of silently truncated.
    - `POST /api/auth/change-password` has a rate limit of 5/min per user, so a stolen token cannot be used to guess the current password quickly.
    - A wrong current password returns **400**, not 401. The session itself is valid, and the panel logs the user out on any 401.
    - `PATCH /api/users/:id` still accepts `password` (the pre-section-13 behaviour). It now follows the policy and is logged as `admin.user_password_reset`.
    - `GET /api/users` keeps the `users` key, so the old response shape is a subset of the new one.
16. **Safety-rule status codes.** Self-demotion or self-deactivation returns 400; the last-active-admin rule returns 409. The spec allows either.
17. **The last-admin rule is not reachable through one API request.** The acting admin is always an active admin, so if the target is a different active admin there are at least two. The rule (in `UserService`) only matters for concurrent requests and other callers of the service, so the test calls the service directly for that case.

### Interpretation of I1
- I1 covers every request that passes auth, permission **and** resolves to an existing, active server. A request for an unknown or inactive server returns 404 **without** a row, because `serverId` is a NOT NULL FK and there is nothing valid to reference.
- If the database fails while the server is being *looked up* (before execution), the response is 500 without a row. The command was never run, and there is nowhere to write the row.
- I2 (append-only) is enforced in code: INSERT only, and no update or delete endpoint. There is no DB-level enforcement such as `REVOKE UPDATE, DELETE` or a trigger. Add that if the model needs a database-level guarantee.

### Known remaining issues
- **One DB read per authenticated request.** Section 13 made role changes and deactivation take effect immediately by loading the user on every request (a primary-key lookup). There is no cache.
- **Last-admin race.** The last-admin check is a count followed by a save, with no transaction or row lock. Two admins demoting each other at the same moment could both succeed and leave no active admin. Recovery: `npm run seed:admin` with a new username, or a direct SQL update. Fixing it needs a transaction with `SELECT … FOR UPDATE` on the admin rows.
- **Existing passwords are not re-checked.** The 8-character policy applies to new passwords only. Users created before section 13 with shorter passwords can still log in (seen in the upgrade run, §3) until their password is changed or reset.
- **Password change does not end other sessions.** Tokens issued before a password change or reset stay valid until they expire (up to 1h). Deactivating the user ends them at once.
- **Schema changes use `synchronize: true`**, not migrations. See the §3 note: it drops old columns and their data, and fails on an old log table that has rows.
- **Rate limits live in process memory.** They reset on restart and are not shared between instances. `trust proxy` is not configured, so behind a reverse proxy every client shares the proxy's IP for the login limiter.
- **Old credentials in git history.** The DB credentials previously hard-coded in `docker-compose.yml` (`myuser` / `mypassword`) remain in earlier commits. Rotate them if they were used anywhere real.
- **Docker log ordering.** Docker returns stdout and stderr lines in its own storage order. Lines written within microseconds of each other can appear slightly out of timestamp order, which was observed in the E2E run. The endpoint does not re-sort them.
- **Pre-existing issues, left unchanged (out of scope):**
  - `tsconfig.json` has no `outDir`, so `npm run build` writes `.js` files next to the sources and `npm start` (`node dist/server.js`) cannot work.
  - `DockerService.startContainer` does not await `container.start()`.
  - `GET /api/docker/get-container/:id` returns 500, not 404, for an unknown id.
  - `src/config/entry.ts` is an empty file.
- **Untested without infrastructure.** No unit test covers `container.ts`, `data-source.ts`, the seed scripts or `git.service.ts`. The DB-backed parts were exercised only in the manual end-to-end run in §5.

---

## 7. Frontend (web panel, `Client/`)

React 19 + TypeScript + Vite 8, react-router 7, plain CSS and `fetch` (no UI library). The API base URL comes from `VITE_API_URL`. The look is the "Signal" layout with a dark "Graphite" palette and an amber accent. The fonts (Space Grotesk, JetBrains Mono) are bundled with `@fontsource`, so the panel makes no third-party requests. How to run it is in the root [README](README.md).

### Auth and cross-cutting behaviour
- **Login** calls `POST /api/auth/login`. The token is kept in memory (`api/client.ts`) and mirrored in **sessionStorage** (never localStorage), so it is gone when the tab closes. It is sent as `Authorization: Bearer <token>` on every call.
- **Any 401** from the API logs the user out and returns to the login page with a "session expired" notice. A timer also logs out at the token's `exp`.
- **Navigation** is an icon rail on the left; each icon shows its label on hover and keyboard focus. The rail ends with an **account button** (the user's initial). It opens a menu with the username and role, "Change password" (a modal, for every role) and "Log out". Username and role are first read from the JWT payload, for display only. The panel then asks `GET /api/auth/me` on sign-in and whenever the tab regains focus, so the navigation follows a role change made by an admin, and a deactivated user (401) is sent back to the login page. The API verifies every request.
- **The rail** is filtered by role (`nav.ts`), and role-only routes redirect. This is only a convenience: the API's 403 is the real enforcement.
- **Errors** for 400, 403, 404, 409, 429 and 500, and network failures, are turned into readable messages (`describeError`). Errors stay on the page; successful actions show a short toast. Deactivations and promotion to admin ask for confirmation in a dialog.

### Pages and the API endpoints they use

| Page | Roles | Endpoints |
|---|---|---|
| Login | public | `POST /api/auth/login` |
| Run command | operator, admin | `GET /api/servers/active` (operator) or `GET /api/servers` (admin, so inactive servers are shown, disabled), `GET /api/ssh/allowed-commands` (operator hint), `POST /api/ssh/execute-command`, `GET /api/getCommandHistory` (recent runs, and the last run of each server with `serverId`, `limit=1`) |
| History | all | `GET /api/getCommandHistory` (`page`, `limit`, `serverId`, `userId`, `success`, `from`, `to`), `GET /api/users/options`, `GET /api/servers/active` (operator/viewer) or `GET /api/servers` (admin, so inactive servers are included) |
| Docker | all (logs and start form: operator, admin) | `GET /api/docker/get-containers`, `GET /api/docker/get-container/:id`, `GET /api/docker/containers/:id/logs?tail=N`, `POST /api/docker/start-container` |
| Servers | admin | `GET /api/servers`, `POST /api/servers`, `PATCH /api/servers/:id` (edit, reactivate), `DELETE /api/servers/:id` (deactivate) |
| Users | admin | `GET /api/users` (`page`, `limit`, `role`, `isActive`), `POST /api/users`, `PATCH /api/users/:id` (role, isActive), `POST /api/users/:id/reset-password` |
| Change password (account menu) | all | `POST /api/auth/change-password`; `GET /api/auth/me` on sign-in and tab focus |

What each page shows:
- **Run command:** a terminal-style prompt (`user@server $`) with a server switcher. The result shows exit code, `durationMs`, time, and a "truncated" mark; stderr is shown in red under stdout. A 500 that carries a result (non-zero exit, timeout, connection error) is shown as a failed result. A refused request (403, 400…) is shown as "not run" with the API's message. "Quick" chips fill the prompt without running. Arrow up/down recall the commands run in this tab (kept in memory only). Next to it: the 7 most recent runs (a click fills the prompt again) and a card per server with its last run. Operators can open the allow-list patterns.
- **History:** a filter bar (server, user, result, from/to) and a table; the selected run's full output, server, user, local and UTC start time and duration are shown in a side panel. Rows can be selected with the mouse or the arrow keys. Times are converted from UTC to the browser's time zone, which is named in the subtitle. The `datetime-local` filters are interpreted as local time and sent as ISO UTC.
- **Docker:** the container list scrolls after about six rows, so the log viewer stays near the top. Long image digests are shortened (full value in the tooltip). The log viewer uses 14 px monospace text; Docker's timestamps are shown as local time with milliseconds. Tools: filter with highlight and a match count, line count (50 to 10 000), wrap, follow, full screen (Esc to leave), and "Load earlier lines". Follow re-requests the logs every 3 s while the tab is visible; the endpoint returns a snapshot, not a stream. Viewers see the container list and details but not the logs, as the API enforces.
- **Users:** role and status filters, and a table with username, email, role, status, created date (local time) and actions, with pagination. "New user" opens a side panel (username, email, password, role cards). A duplicate username (409) is shown under the username field. Each row has a role dropdown that saves on change (promotion to admin asks first), a Deactivate/Reactivate button with a confirmation dialog, and "Reset password", which opens a modal with a repeat field. On the admin's own row, the role dropdown and the Deactivate button are disabled.
- **Servers:** a card per server and a side panel to add or edit one. `keyRef` is write-only. It is required when adding a server; when editing, the field starts empty ("unchanged") and is only sent if a new path is typed. It is never shown, and the API never returns it.

### Screenshots

The screenshots are in `docs/screenshots/` and were taken with headless Microsoft Edge (Playwright) against the real stack described in §5: a local throwaway Postgres container and an OpenSSH container. The demo data (users `nino.operator` / `giorgi.viewer`, servers `lab-ssh-01/02`, an inactive `legacy-box`) was created through the API. The passwords typed into the forms are placeholders.

| | |
|---|---|
| ![Sign in](docs/screenshots/login.png) | ![Run command (operator)](docs/screenshots/run-command.png) |
| **Sign in** | **Run command** as an operator: `df -h` result with exit code and duration, the allow-list opened, recent runs and server cards. Operators do not see the SSH user and port. |
| ![History, failed filter, account menu](docs/screenshots/history.png) | ![Servers, edit panel](docs/screenshots/servers.png) |
| **History** as admin, filtered to failed runs, with stderr in the side panel and the account menu open | **Servers** (admin) with the edit panel open: the key path field is empty ("unchanged"); one inactive server |
| ![Users page](docs/screenshots/users.png) | ![Change password modal](docs/screenshots/change-password.png) |
| **Users**, "New user" with a duplicate username: the API's 409 message is shown under the field. The admin's own row has its role dropdown and Deactivate button disabled. Users 1–4 were created before the section-13 upgrade, so their "Created" time is the upgrade time. | **Change password** from the account menu, after a wrong current password (400, still signed in) |

![Docker log viewer](docs/screenshots/docker-logs.png)

**Docker** log viewer, filtered to "ssh". Only the log panel is shown, because the container list on the demo machine also lists unrelated containers.

### Browser verification

These checks ran in the same headless Edge session against the real API, plus a Postgres and an SSH container. **All 28 passed:**
- An unauthenticated visit redirects to /login; a bad password shows "Invalid username or password".
- **Viewer:** lands on History; the navigation shows History and Docker only; /run and /servers redirect away; the header shows username and role.
- **Token storage:** the token is in sessionStorage and localStorage is empty; logout clears it.
- **Operator:**
  - lands on Run command, with navigation Run command, History, Docker;
  - the allow-list hint shows 7 patterns;
  - `rm -rf /tmp/x` gives a "Not allowed" (403) message;
  - `df -h` shows a success result with exit code and duration;
  - `ls /does-not-exist` shows stderr and exit code 2.
- **401:** a tampered token in sessionStorage leads to an API 401, and the panel returns to login with the expiry notice.
- **Admin:**
  - sees all four pages;
  - `seq 1 100000` shows the truncated badge;
  - History shows rows in the local time zone, matching the API's UTC value converted in the browser;
  - the `success=false` filter, row expansion and the server filter (which includes the inactive server) work.
- **Docker:** details and logs render; the start-container form is shown to admin.
- **Servers:** the edit form never pre-fills `keyRef`; the page HTML never contains the key path; an edit saves.

The CORS setup was exercised by the same run: the panel on `:5173` called the API on another port with an `Authorization` header. The browser run found two bugs, now fixed:
- **Docker page crash:** a real Docker daemon returned `ports: null` for one container, which crashed the page. The panel now handles a null `names` or `ports`.
- **Layout:** long log lines widened the grid column.

### Section 13 verification

This was run against the real API and a throwaway PostgreSQL 16 container, after the upgrade described in §3.

**API, 24/24 checks passed:**
- A token from the old version still works.
- Pagination and filters work; duplicate usernames give 409 and short passwords 400.
- Self-demotion and self-deactivation give 400.
- Viewers and operators get 403.
- A deactivated user's old token gets 401 and their login gets 401; reactivation restores access.
- A role change applies on the next request.
- Change password works only with the correct current password; admin reset works.
- No response contains `passwordHash`, a bcrypt hash, or a password.

The API's console log had the expected `admin.*` lines with `adminId` and `targetUserId`. It contained none of the passwords used, no bcrypt hash, no token, no JWT secret and no key path.

**Browser, 26/26 checks passed (headless Edge):**
- **Admin view:** the admin sees "Users" in the navigation. The table lists every user with a created date. Controls on the admin's own row are disabled.
- **Filters:** the role and status filters and the pager work.
- **Creating users:** a duplicate shows the API's 409 message; a valid user is created.
- **Role dropdown:** a change saves.
- **Live effect in a second browser:**
  - a viewer promoted to operator gets the "Run command" item on tab focus, without logging in again;
  - after deactivation, the same session goes back to the login page.
- **Modals:** Reset password rejects mismatched entries, then succeeds. The user menu shows "Change password" and "Log out". A wrong current password shows the API message and keeps the user signed in. Escape closes the modal.
- **Viewer:** no Users item, and /users redirects. Changing their own password works, and the new password logs in.

### Redesign verification

After the redesign, a scripted headless-Edge run against the same API, Postgres and SSH containers checked behaviour, not only looks. **All 40 checks passed:**
- **Operator:**
  - lands on Run command; the rail shows Run command, History, Docker; the allow-list is offered; the server cards do not show the SSH user;
  - a quick chip fills the prompt; `uptime` runs (exit 0); `rm -rf /tmp/x` is shown as not run with the API's "Not allowed" message;
  - arrow up recalls the last two commands.
- **Docker log tools (operator):** the filter narrows the lines, highlights matches and shows a match count; wrap toggles; follow is on for a running container and polls the logs endpoint (at least 2 requests in 6.5 s), and turning it off stops the requests; full screen opens and Esc closes it; "Last 50" shows at most 50 lines.
- **Viewer:** lands on History; /run redirects; Docker shows the "operators and admins" note and no Start button; the Failed filter shows only failures; "Clear filters" appears; arrow down selects the next run.
- **Admin:**
  - Deactivate asks first, and Cancel keeps the user active;
  - a duplicate username shows the 409 message on the field;
  - promoting to admin asks first, and Cancel keeps the old role;
  - Reset password with two different entries cannot be submitted; Esc closes the modal;
  - a wrong current password is shown on the field;
  - deactivating a server asks first; "Add server" requires the key path.
- **Console:** no errors in any of the three sessions (the expected 400/403/409 responses excluded).

The first run had 39 passes and 1 failure: the test pressed the arrow key while the table was still reloading after "Clear filters". The check passed when run alone, and the full run passed 40/40 after the test waited for the reload. While taking the screenshots, the same script confirmed that "Log out" leaves sessionStorage and localStorage empty.

### Frontend limitations
- The JWT is readable by any script on the page, as with any token stored in browser storage. An httpOnly-cookie session would need changes to the API's auth design.
- Log "follow" polls every 3 s (a new request each time) because the logs endpoint returns a snapshot; a streaming endpoint would be needed for live tailing.
- No frontend unit tests. The panel was verified by the browser run above, which is a one-off script and not part of `npm test`.
