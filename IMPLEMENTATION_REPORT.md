# Implementation report: Remote Command Execution Engine

This report covers the changes that bring the code in line with the theoretical model: an execution result `o = (stdout, stderr, exitCode)`, the response rules, and invariants I1–I5. Paths are relative to the repo root; server code is in `Server/src`.

There is one commit per numbered section of the spec. All are on `main`, on top of `f0f8338`:

| Section | Commit |
|---|---|
| 1 Authentication | `17038c7` feat(auth): verify JWTs, add login, bcrypt password hashes |
| 2 Roles (RBAC) | `ec2d649` feat(rbac): roles, requireRole middleware, operator allow-list |
| 3 Server registry | `111afdf` feat(servers): server registry with admin CRUD; execute takes serverId |
| 4 Log table | `49c644e` feat(log): CommandExecutionLog schema with user/server FKs, UTC startedAt |
| 5 CommandService refactor | `ee9df40` refactor(command): ExecutionResult, ISshExecutor/Ssh2Executor, new responses |
| 6 Reliability | `761dacc` feat(reliability): fail-closed audit log, timeout, output cap, always end() |
| 7 History endpoint | `9743c39` feat(history): newest-first pagination, filters, joined user/server |
| 8 Security hygiene | `aa131e8` chore(security): env-based DB credentials, rate limits, auth rejection logs |
| 9 Docker logs (UC6) | `0881fba` feat(docker): GET /api/docker/containers/:id/logs?tail=100 (UC6) |
| 10 Tests | `bcca0ee` test: Jest + ts-jest + supertest suite named after the model |
| 11 Report | this file |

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
| User management (matrix row "manage … users") | `modules/User/user.controller.ts`, `user.route.ts`, `user.service.ts` | Admin only: `GET/POST /api/users`, `PATCH /api/users/:id` (role, password, email). There is no delete, because log rows reference users. |
| **Server registry** | `Entity/Server.ts`, `Interfaces/IServerService.ts`, `modules/Servers/*` | New `Server` entity with admin-only CRUD. DELETE is a soft delete (`isActive = false`). `keyRef` is `select: false` and is never part of `PublicServer`. |
| Execute on a target | `modules/Command/command.controller.ts`, `command.service.ts` | The body is now `{ serverId, command }`. An unknown or inactive server returns 404. The ssh2 config is built from the Server row, and the key file is read on every request. |
| `.env` target only for seeding | `config/SSHConfig.ts`, `scripts/seedServer.ts`, `package.json` (`seed:server`) | The hard-coded target and the `console.log` of the key path are gone. `SSHConfig.ts` now only maps `SSH_*` and `SEED_SERVER_NAME` to a first Server row. |
| **Log table** | `Entity/CommandExecutionLog.ts`, `Entity/User.ts`, `config/data-source.ts`, `types/types.ts` | Schema exactly as specified (§3): `user`/`server` many-to-one with NOT NULL `userId`/`serverId`, `exitCode` nullable, `startedAt timestamptz`, `durationMs`, `truncated`, and indexes on `startedAt`, `userId`, `serverId`. `User` and `Server` are registered in the data source. `ExecutionRecord` was updated to match. |
| **UTC** | `modules/History/history.service.ts` | The manual `+ 4 * 60 * 60 * 1000` shift is deleted. `startedAt` is stored as-is in a `timestamptz` column and returned as ISO-8601 UTC (`...Z`). |
| **I2 append-only** | `history.service.ts` | `saveHistory` uses `repo.insert` only. No code path or endpoint updates or deletes log rows. Tested in `I2`. |
| **o = (stdout, stderr, exitCode)** | `types/types.ts`, `Interfaces/ICommandService.ts` | `ExecutionResult = { stdout, stderr, exitCode: number \| null, durationMs, truncated, error? }`, where `success ⇔ exitCode === 0`. The new interface is `executeRemoteCommand(user, serverId, command)`. |
| ssh2 behind an interface | `Interfaces/ISshExecutor.ts`, `modules/Command/ssh2.executor.ts`, `container.ts` | `ISshExecutor.run(target, command, opts)` has one real implementation, `Ssh2Executor`, which is injected in `container.ts`. Tests inject a fake executor or a fake ssh2 `Client`. |
| Response rules | `command.controller.ts` | Success: 200 `{ success: true, stdout, exitCode, durationMs }`. Failure: 500 `{ success: false, stderr \| error, exitCode, durationMs }`. |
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
| Tests | `Server/jest.config.js`, `Server/tests/**` | 92 tests in 8 suites, named after the model (§4). |

---

## 2. Final API

Every route except `POST /api/auth/login` requires `Authorization: Bearer <JWT>`. A missing or malformed header returns **400**; an invalid or expired token returns **401**; a role that is not permitted returns **403**.

| Method | Path | Roles | Request body / query | Response codes |
|---|---|---|---|---|
| POST | `/api/auth/login` | public (10 req/min/IP) | `{ username, password }` | 200 `{ token }` · 400 missing fields · 401 bad credentials · 429 · 500 |
| GET | `/api/users` | admin | – | 200 `{ users: [{ id, username, email, role }] }` · 400 · 401 · 403 · 500 |
| POST | `/api/users` | admin | `{ username, password, role?, email? }` | 201 `{ user }` · 400 · 401 · 403 · 409 username taken · 500 |
| PATCH | `/api/users/:id` | admin | `{ role?, password?, email? }` | 200 `{ user }` · 400 · 401 · 403 · 404 · 500 |
| GET | `/api/servers` | admin | – | 200 `{ servers: [{ id, name, host, port, sshUser, isActive }] }` · 400 · 401 · 403 · 500 |
| POST | `/api/servers` | admin | `{ name, host, port?=22, sshUser, keyRef }` | 201 `{ server }` (no keyRef) · 400 · 401 · 403 · 409 name taken · 500 |
| PATCH | `/api/servers/:id` | admin | `{ name?, host?, port?, sshUser?, keyRef?, isActive? }` | 200 `{ server }` · 400 · 401 · 403 · 404 · 409 · 500 |
| DELETE | `/api/servers/:id` | admin | – | 200 `{ server }` with `isActive: false` (soft delete) · 400 · 401 · 403 · 404 · 500 |
| POST | `/api/ssh/execute-command` | operator (allow-list), admin (any command); 30 req/min/user | `{ serverId, command }` | 200 `{ success: true, stdout, exitCode, durationMs }` · 400 empty command / invalid serverId · 401 · 403 role or command not permitted · 404 unknown or inactive server · 429 · 500 `{ success: false, stderr, exitCode, durationMs }` (non-zero exit) · 500 `{ success: false, error, exitCode: null, durationMs }` (connection error, timeout, unreadable key) · 500 `{ error: "Audit log write failed" }` · 500 `{ success: false, error: "Command execution failed" }` (unexpected error before the run, e.g. DB down while looking up the server) |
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

---

## 4. `npm test` output

`npm test` runs `jest --coverage`. It needs no SSH server and no database: it uses fakes for `ISshExecutor`, the ssh2 `Client` and `IHistoryService`, plus an in-memory repository stub. Full output, verbatim:

```
> server@1.0.0 test
> jest --coverage

PASS tests/schema.test.ts
  schema: Command_Execution_LOGS
    √ schema: columns and types match the model (7 ms)
    √ schema: user and server are NOT NULL many-to-one FKs on userId / serverId
    √ schema: indexes on startedAt, userId, serverId (1 ms)
  schema: User and Server
    √ schema: User.passwordHash is hidden by default, role enum defaults to viewer
    √ schema: Server has unique name, port default 22, hidden keyRef, isActive default true

PASS tests/docker-logs.test.ts
  UC6: container logs
    √ UC6: demultiplexes stdout + stderr frames in order (6 ms)
    √ UC6: DockerService asks dockerode for the last N lines of stdout+stderr with timestamps (1 ms)
    √ UC6: TTY containers are returned as raw lines (1 ms)
    √ UC6: GET /api/docker/containers/:id/logs?tail=N (50 ms)

PASS tests/history.test.ts
  history: GET /api/getCommandHistory
    √ history: default page 1, limit 20, newest first, with total (39 ms)
    √ history: page 2 continues where page 1 ended (6 ms)
    √ history: limit is capped at 100 (6 ms)
    √ history: filters by userId, serverId, success and time range (17 ms)
    √ history: rows carry user {id, username} and server {id, name, host} only (5 ms)
    √ history: startedAt is stored and returned in UTC without any shift (4 ms)
    √ history: invalid query values -> 400 (16 ms)
    √ history: service failure -> 500 (4 ms)
    √ history: parseHistoryQuery ignores repeated (array) params
  I2: log rows are append-only
    √ I2: the only write is INSERT; no update/delete route exists for history (21 ms)

PASS tests/auth.test.ts
  auth: verify(token)
    √ auth: no token -> 400 (42 ms)
    √ auth: malformed Authorization header -> 400 (11 ms)
    √ auth: token signed with another secret -> 401 (6 ms)
    √ auth: expired token -> 401 (4 ms)
    √ auth: garbage token and the raw JWT_SECRET used as a token -> 401 (6 ms)
    √ auth: unsigned (alg none) or other-algorithm token -> 401 (5 ms)
    √ auth: valid token with an unknown role in the payload -> 401 (3 ms)
    √ auth: valid token -> passes (5 ms)
    √ auth: every non-login route requires a token (21 ms)
    √ auth: rejected attempts are logged with ip, route and reason, never with the token (16 ms)
    √ auth: expired token is logged with reason 'token expired' (4 ms)
  auth: POST /api/auth/login
    √ auth: correct credentials -> 200 { token } (HS256, 1h, with role) (7 ms)
    √ auth: wrong password or unknown user -> 401 (48 ms)
    √ auth: missing username or password -> 400 (9 ms)
    √ auth: login is rate limited to 10 requests per minute per IP (18 ms)
  auth: startup
    √ auth: fails fast when JWT_SECRET is missing (5 ms)

PASS tests/ssh2.executor.test.ts
  Ssh2Executor: result o = (stdout, stderr, exitCode)
    √ collects stdout/stderr, takes the exit code, ends the connection (12 ms)
    √ reports a non-zero exit code (from the close event as fallback) (1 ms)
    √ connection error -> SshConnectionError and end() (1 ms)
    √ exec error -> SshConnectionError and end()
    √ connection closed before the command finished -> SshConnectionError
    √ late events after settling are ignored (no double settle, no throw)
  timeout (COMMAND_TIMEOUT_MS)
    √ timeout: a command that never finishes is cut off; channel and connection are closed (60 ms)
    √ timeout: also applies while connecting (host never answers) (34 ms)
    √ timeout: end-to-end -> 500, row logged with success=false, exitCode=null, output='timeout after Xms' (129 ms)
    √ timeout: COMMAND_TIMEOUT_MS / MAX_OUTPUT_BYTES env with defaults 30000 / 1 MB
  truncation (MAX_OUTPUT_BYTES)
    √ truncation: stops appending at the limit per stream, sets truncated, keeps running until close (14 ms)
    √ truncation: stderr over the limit also sets truncated
    √ truncation: output exactly at the limit is not truncated
    √ truncation: end-to-end -> truncated=true stored in the log row (25 ms)

PASS tests/servers-users.test.ts
  Server registry (admin)
    √ servers: create -> 201 with defaults, no keyRef; duplicate name -> 409 (57 ms)
    √ servers: validation -> 400 (19 ms)
    √ servers: list and patch (11 ms)
    √ servers: DELETE is a soft delete; executing on an inactive server -> 404, no log row (32 ms)
    √ servers: unknown serverId -> 404; missing / invalid serverId -> 400 (8 ms)
    √ servers: the ssh2 target is built from the Server row and the key file is read per request (25 ms)
    √ servers: unexpected service failure -> 500 without details (6 ms)
  User management (admin)
    √ users: create, list, update role/password; never returns passwordHash (234 ms)
    √ users: validation, conflicts and not found (15 ms)
    √ users: default role is viewer (46 ms)

PASS tests/invariants.test.ts
  I1: exactly one log row per authorised request, written before the response
    √ I1: success (exit 0) -> saveHistory called exactly once, before the response (77 ms)
    √ I1: non-zero exit -> saveHistory called exactly once, before the response (26 ms)
    √ I1: connection error -> saveHistory called exactly once, before the response (24 ms)
    √ I1: timeout -> saveHistory called exactly once, before the response (23 ms)
    √ I1: a request rejected before permission (403) writes no log row (5 ms)
    √ I1: unreadable key file is logged as a failure (one row, before the response) (24 ms)
  I1-fail-closed: a failed log write never returns command output
    √ I1-fail-closed: saveHistory throws -> 500 'Audit log write failed', no stdout, no hang (24 ms)
    √ I1-fail-closed: saveHistory throws after a failed command -> still 500 and settles (24 ms)
    √ I1-fail-closed: with the real Ssh2Executor the request settles when saveHistory throws inside the close path (23 ms)
  I3: stored output is stdout on success, stderr / error text on failure
    √ I3: success -> output = stdout (and response carries stdout) (24 ms)
    √ I3: non-zero exit -> output = stderr (24 ms)
    √ I3: non-zero exit with empty stderr -> output = error text (24 ms)
    √ I3: connection error -> output = error text, exitCode null (23 ms)
  I4: history is returned newest first
    √ I4: rows inserted out of order come back ordered by startedAt DESC (5 ms)
    √ I4: rows written by real executions come back newest first (35 ms)
  I5: keyRef, key content and JWT_SECRET never leak
    √ I5: responses, log rows and console output never contain keyRef, key content or JWT_SECRET (19 ms)

PASS tests/rbac.test.ts
  RBAC: permit(role, command)
    √ RBAC: viewer -> 403 on execute (even an allow-listed command) (54 ms)
    √ RBAC: operator -> 403 on a command outside the allow-list (24 ms)
    √ RBAC: operator -> allowed on 'df -h' (26 ms)
    √ RBAC: admin -> any command is allowed (61 ms)
    √ RBAC: empty command -> 400 (checked before the role) (14 ms)
    √ RBAC: allow-list table (1 ms)
  RBAC: permission matrix
    √ RBAC: GET history (10 ms)
    √ RBAC: GET git repos (9 ms)
    √ RBAC: GET docker containers (8 ms)
    √ RBAC: GET docker container by id (9 ms)
    √ RBAC: GET docker container logs (7 ms)
    √ RBAC: POST start docker container (9 ms)
    √ RBAC: GET servers (9 ms)
    √ RBAC: POST servers (11 ms)
    √ RBAC: GET users (10 ms)
    √ RBAC: POST users (58 ms)
    √ RBAC: execute is rate limited to 30 requests per minute per user (678 ms)

--------------------------|---------|----------|---------|---------|-------------------
File                      | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s 
--------------------------|---------|----------|---------|---------|-------------------
All files                 |   84.32 |    83.14 |   81.81 |   84.78 |                   
 src                      |   43.18 |      100 |      50 |   43.18 |                   
  app.ts                  |     100 |      100 |     100 |     100 |                   
  container.ts            |       0 |      100 |       0 |       0 | 1-32              
 src/Entity               |   89.13 |      100 |       0 |    92.1 |                   
  CommandExecutionLog.ts  |   85.71 |      100 |       0 |   88.88 | 14,22             
  Server.ts               |     100 |      100 |     100 |     100 |                   
  User.ts                 |   85.71 |      100 |       0 |    90.9 | 23                
 src/config               |   57.57 |    35.71 |   83.33 |   58.06 |                   
  SSHConfig.ts            |       0 |        0 |       0 |       0 | 1-13              
  allowedCommands.ts      |     100 |      100 |     100 |     100 |                   
  data-source.ts          |       0 |      100 |     100 |       0 | 1-10              
  env.ts                  |   94.73 |    83.33 |     100 |     100 | 22                
 src/middlewares          |   98.59 |    80.64 |     100 |     100 |                   
  auth.middleware.ts      |   96.66 |    92.85 |     100 |     100 | 9                 
  rateLimit.middleware.ts |     100 |       25 |     100 |     100 | 26                
  role.middleware.ts      |     100 |    84.61 |     100 |     100 | 12,35             
  token.middleware.ts     |     100 |      100 |     100 |     100 |                   
 src/modules/Auth         |      92 |       80 |     100 |      92 |                   
  auth.controller.ts      |   89.47 |       80 |     100 |   89.47 | 27-28             
  auth.route.ts           |     100 |      100 |     100 |     100 |                   
 src/modules/Command      |   92.96 |       75 |   96.42 |   92.85 |                   
  command.controller.ts   |    86.2 |       80 |     100 |    86.2 | 12-13,20-21       
  command.route.ts        |     100 |      100 |     100 |     100 |                   
  command.service.ts      |   97.22 |    77.77 |     100 |   96.87 | 16                
  ssh2.executor.ts        |   92.72 |    66.66 |   94.44 |   93.02 | 43-44,84          
 src/modules/History      |     100 |      100 |     100 |     100 |                   
  history.controller.ts   |     100 |      100 |     100 |     100 |                   
  history.query.ts        |     100 |      100 |     100 |     100 |                   
  history.route.ts        |     100 |      100 |     100 |     100 |                   
  history.service.ts      |     100 |      100 |     100 |     100 |                   
 src/modules/Servers      |   98.21 |       94 |     100 |   98.05 |                   
  server.controller.ts    |   96.87 |    91.66 |     100 |   96.82 | 99,109            
  server.route.ts         |     100 |      100 |     100 |     100 |                   
  server.service.ts       |     100 |      100 |     100 |     100 |                   
 src/modules/User         |   94.94 |    91.83 |   92.85 |   94.73 |                   
  user.controller.ts      |   94.73 |    93.54 |     100 |   94.73 | 23,50,92          
  user.route.ts           |     100 |      100 |     100 |     100 |                   
  user.service.ts         |   93.75 |    88.88 |   85.71 |   92.85 | 32-33             
 src/modules/docker       |   74.02 |    84.61 |   66.66 |   77.02 |                   
  docker.controller.ts    |   85.36 |      100 |     100 |   85.36 | 25-26,35-36,73-74 
  docker.route.ts         |     100 |      100 |     100 |     100 |                   
  docker.service.ts       |   41.66 |       50 |   33.33 |   47.61 | 17-52             
 src/modules/git          |   43.58 |       25 |    37.5 |   45.94 |                   
  git.controller.ts       |   45.45 |    33.33 |      40 |      50 | 14,28-58          
  git.route.ts            |     100 |      100 |     100 |     100 |                   
  git.service.ts          |       0 |        0 |       0 |       0 | 2-29              
 src/types                |     100 |      100 |     100 |     100 |                   
  auth.ts                 |     100 |      100 |     100 |     100 |                   
 src/utils                |   71.84 |    70.83 |   66.66 |   73.62 |                   
  axiosHelper.ts          |       0 |      100 |     100 |       0 | 1-4               
  boundedBuffer.ts        |     100 |      100 |     100 |     100 |                   
  commandPolicy.ts        |     100 |      100 |     100 |     100 |                   
  dockerImageChecker.ts   |    5.88 |        0 |       0 |    7.14 | 4-24              
  dockerLogs.ts           |     100 |      100 |     100 |     100 |                   
  errors.ts               |     100 |      100 |     100 |     100 |                   
  logger.ts               |   54.54 |       40 |      40 |   55.55 | 14,18-20          
  normilizePorts.ts       |      25 |        0 |       0 |   16.66 | 2-10              
--------------------------|---------|----------|---------|---------|-------------------

=============================== Coverage summary ===============================
Statements   : 84.32% ( 721/855 )
Branches     : 83.14% ( 222/267 )
Functions    : 81.81% ( 117/143 )
Lines        : 84.78% ( 663/782 )
================================================================================
Test Suites: 8 passed, 8 total
Tests:       92 passed, 92 total
Snapshots:   0 total
Time:        6.536 s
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
- Response shape: `{success, stdout, exitCode, durationMs}`.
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
2. **User management endpoints were added** (`GET/POST /api/users`, `PATCH /api/users/:id`, admin only). The matrix row "manage servers and users" requires them, but only the server endpoints were specified. They have no delete, because of the FK from log rows.
3. **Allow-list hardening.** The spec's regexes alone would let an operator run `ls /; rm -rf /` (it matches `^ls( .*)?$`) or `cat /var/log/../../etc/shadow`. Operators are therefore also refused shell metacharacters (`; & | \` $ < > \`, newline) and `..` path segments. Admins are not affected.
4. **Check order on execute.** An empty command returns 400 *before* the role check, following the order of the response rules. As a result, a viewer who sends an empty command gets 400, not 403.
5. **Extra validation.** A missing or non-integer `serverId` returns 400. Server port must be 1–65535. Docker `tail` must be 1–10000, which caps memory use. Name conflicts on servers and users return 409.
6. **Interface extensions.** `ExecutionResult` has an optional `error` field so the controller can tell `stderr` (the command ran) from `error` (it could not run or finish). `ISshExecutor.run` also returns `truncated`, takes `opts = { timeoutMs, maxOutputBytes }`, and rejects with `SshConnectionError` / `SshTimeoutError`.
7. **`truncated` is not in the HTTP response.** It is only in the log row, as the spec's response shape has no such field. The client receives the shortened stdout.
8. **Output is stored untrimmed.** The old code called `.trim()`; I3 says "output = stdout", so it is now stored exactly as received.
9. **What `durationMs` and `startedAt` measure.** Both start just before `connect` (after the key file has been read). If the key file cannot be read, a row is still written: `exitCode null`, `durationMs 0`, output `SSH key could not be loaded`.
10. **Timeout scope.** `COMMAND_TIMEOUT_MS` covers connection setup plus execution; ssh2's `readyTimeout` is set to the same value.
11. **History.** `limit > 100` is clamped to 100 rather than rejected. Other invalid query values return 400. The response shape changed from `{ history }` to `{ history, page, limit, total }`.
12. **App wiring.** Route modules now export `createXRouter(controller)` factories instead of default routers. `app.ts` exports `createApp(controllers)`. `server.ts` builds the container after the DB is initialised and now exits with code 1 if initialisation fails.
13. **Tooling.** `typescript` is pinned to `~5.9`; `npm install typescript` now pulls TS 7, which ts-jest and ts-node do not support. `ts-node` and `ts-node-dev`, which the scripts already used, are now devDependencies. New scripts: `test`, `typecheck`, `seed:admin`, `seed:server`. New env var: `SEED_SERVER_NAME`.

### Interpretation of I1
- I1 covers every request that passes auth, permission **and** resolves to an existing, active server. A request for an unknown or inactive server returns 404 **without** a row, because `serverId` is a NOT NULL FK and there is nothing valid to reference.
- If the database fails while the server is being *looked up* (before execution), the response is 500 without a row. The command was never run, and there is nowhere to write the row.
- I2 (append-only) is enforced in code: INSERT only, and no update or delete endpoint. There is no DB-level enforcement such as `REVOKE UPDATE, DELETE` or a trigger. Add that if the model needs a database-level guarantee.

### Known remaining issues
- **Role changes are not immediate.** The role is embedded in the JWT, so a demoted user keeps the old role until the token expires (up to 1h). There is no token revocation or refresh.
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
