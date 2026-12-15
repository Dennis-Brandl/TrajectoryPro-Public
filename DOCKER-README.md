# Trajectory Pro Mission Control — Docker Deployment Guide

Run the whole suite — **Mission Designer**, **Mission Commander**, **Mission Engine** (which also serves **Mission Pilot**), **Mission Autopilot** (server + console), **Mission Autopilot Tester** and **Mission Broker** — with two commands, or each app on its own. To run from source without Docker, or to make the apps available on your local network that way, see [`RUN_LOCALLY-README.md`](RUN_LOCALLY-README.md).

## Layout

This guide lives at the repository root, which holds every app as a subdirectory:

```
./                                <- the repository root
  docker-compose.yml              <- the fleet, except Mission Designer
  .dockerignore
  MissionDesigner/                <- has its own docker-compose.yml
  MissionCommander/
  MissionEngine/                  <- its image also builds and serves Mission Pilot
  MissionPilot/
  MissionAutopilot/               <- server + console
  MissionAutopilotTester/
  MissionBroker/                  <- action server for the Distributed Workflow actions
  MissionFormKit/                 <- shared form library, no service of its own
  mission-control-db/             <- shared database package, no service of its own
```

The Autopilot, Commander, Engine and Broker images build with **this directory** as their context so they can reach sibling packages: the Autopilot console needs Mission Designer's `@mission/ui`, Commander, Engine and Broker need `mission-control-db`, and Engine also needs Mission FormKit and Mission Pilot. The Tester builds from its own subdirectory. Mission Designer is not in the root compose file: it runs from `MissionDesigner/docker-compose.yml` with its own Postgres.

## Run everything with Docker

### Prerequisites

- [Docker](https://docs.docker.com/get-docker/) (Engine or Desktop) with Compose

### First run

Generate the secrets the compose files require, once, before the first `docker compose up`. The script writes a `.env` next to each compose file (root, `MissionDesigner/`, `MissionAutopilot/`, `mission-control-db/`), keeps every line already there, adds only what is missing, and prints variable names, never values:

```bash
# from the repository root
sh scripts/setup-secrets.sh
docker compose up --build -d
```

If a database volume from an earlier install already exists, the script keeps that database's old password (`POSTGRES_PASSWORD=mission`) and says so; see **Changing the database password**. If Docker is installed but not running (or this user cannot reach it) it stops and says so. `docker compose` without these secrets fails with `Run scripts/setup-secrets.sh`.

### Quick Start

```bash
docker compose up --build -d                            # the fleet
(cd MissionDesigner && docker compose up --build -d)    # Mission Designer
```

| App                                                    | URL                          |
| ------------------------------------------------------ | ---------------------------- |
| Mission Designer                                       | http://localhost:3000        |
| Mission Autopilot — server (REST)                      | http://localhost:3002        |
| Mission Autopilot — console (UI)                       | http://localhost:3003        |
| Mission Autopilot Tester                               | http://localhost:3004        |
| Mission Commander                                      | http://localhost:3005        |
| Mission Pilot (served by the Mission Engine container) | http://localhost:3006        |
| Mission Engine health check                            | http://localhost:3006/health |
| Mission Broker health check (no UI)                    | http://localhost:3007/health |

Everything is bound to `127.0.0.1` by default. To expose a service, change its port mapping in the compose file from `127.0.0.1:PORT:…` to `0.0.0.0:PORT:…` and set that service's `ALLOWED_ORIGINS` (plus `BASE_URL` behind a TLS-terminating proxy, and the proxy's address in `MISSION_COMMANDER_TRUSTED_PROXIES` / `MISSION_ENGINE_TRUSTED_PROXIES` so sign-in rate limits count each user separately). Mission Commander generates its own sign-in secret on first run; the Engine's comes from `MISSION_ENGINE_AUTH_SECRET` in `.env`.

### Common Commands

```bash
docker compose up --build -d                              # build + start the fleet
docker compose up -d --build --no-deps mission-commander     # rebuild just one service
docker compose down                                       # stop the fleet
docker compose down -v                                    # stop + DELETE the named volumes (Postgres data!)
docker compose logs -f                                    # live logs
docker compose ps                                         # status
```

Compose service names in the root file: `mission-commander`, `mission-engine`, `mission-autopilot-server`, `mission-autopilot-console`, `tester`, `mission-broker`, and the databases `mission-commander-postgres` and `mission-autopilot-postgres`. Mission Designer's service is `mission-designer` in its own file. Docker identifiers — services, volumes, containers, images — still carry pre-rebrand names on purpose, because they name the data volumes; renaming them is a later wave.

After a rebuild, confirm the container moved to the new image: `docker compose up -d --build` sometimes rebuilds the image and leaves the container running the old one. `docker compose up -d --no-deps --force-recreate <service>` fixes that.

### Mission Broker

Mission Broker runs the GLOBAL **Distributed Workflow Action Library**: the actions that let a running workflow create, start, control and wait for other runtime workflows. It shares Mission Commander's Postgres and starts after it. The Mission Engine reaches it over the compose network at `http://mission-broker:3007`. To use it in a work center, add that address to the action-server allowlist in Mission Commander's **Settings**, then bind the work center's *Distributed Workflow Management* environment to it on the **Env Specs** tab. See [`docs/DISTRIBUTED_WORKFLOW_LIBRARY.md`](docs/DISTRIBUTED_WORKFLOW_LIBRARY.md).

Every Mission Broker route except `/health` requires a bearer token (see **Mission Broker token** below); keep its port on `127.0.0.1` (`MISSION_BROKER_BIND`, the default) anyway. Settings: `DATABASE_URL` (required), `BROKER_PORT` (default `3007`) and `BROKER_POLL_MS` (default `5000`, at least `250`): how often a waiting **Wait for Runtime Workflow** action re-checks its target as a backstop.

### Mission Broker token

`scripts/setup-secrets.sh` (see **First run**) writes `MISSION_BROKER_TOKEN` (48 random characters) into the root `.env`.

- The broker refuses to start without a token of at least 32 characters, and the Mission Engine sends the same token to the broker (only to the origin in `MISSION_BROKER_URL`, default `http://mission-broker:3007`).
- After changing it, recreate both: `docker compose up -d --no-deps --force-recreate mission-broker mission-engine`.
- The Action Tester takes the same value in **API key or token**.
- `BROKER_RETENTION_DAYS` defaults to 14: call records are deleted that many days after the calling runtime finished.
- `BROKER_CORS_ORIGINS` is a comma-separated list of extra origins allowed to call the broker from a browser. By default only the Tester at `http://localhost:3004` and `http://127.0.0.1:3004` are allowed.

### Buzz (optional)

Buzz is an add-on to Mission Designer. It reads the text of a PDF procedure and drafts a workflow for an author to check and finish. It is optional: without the steps below, Designer runs exactly as before and shows nothing of Buzz.

Buzz runs on your own machines. A document goes from Designer to Buzz to the model server an administrator chose, and nowhere else. The bundled model server cannot reach the internet at all. Buzz can make connections outside, so that you can use a model server of your own; it makes them only to the address in its settings. Keep that address on your own network.

#### What you need

- Docker with Compose, and a Mission Designer that already runs from `MissionDesigner/docker-compose.yml`.
- About 7 GB of disk space for the model, and about 9 GB for the model server's image.
- 8 GB of memory free for the model.
- A graphics card is optional. On the test machine (a laptop with a 16-thread processor and an NVIDIA RTX 3070 with 8 GB), the two-page sample procedure `MissionBuzz/eval/items/sample-sop/sample-sop.pdf` was ready to review in under 3 minutes with the graphics card and in 9 minutes without it. The first job after a start takes longer, because the model is loaded first. Longer documents take longer in proportion, so a five-page procedure with no graphics card can take half an hour.
- Buzz works on one job at a time. Other jobs wait their turn.

#### Switch it on

```bash
# from the repository root: adds BUZZ_SHARED_SECRET to MissionDesigner/.env (safe to run again)
sh scripts/setup-secrets.sh

cd MissionDesigner
docker compose -f docker-compose.yml -f docker-compose.buzz.yml up --build -d
```

This starts two more containers beside Designer: `mission-buzz` and `buzz-ollama` (the model server, image `ollama/ollama:0.40.22`). Neither publishes a port.

From now on, give both `-f` files to every `docker compose` command you run in `MissionDesigner/`. A command with only the first file starts Designer without Buzz.

#### Download the model (once)

```bash
cd MissionDesigner
docker compose -f docker-compose.yml -f docker-compose.buzz.yml --profile buzz-setup run --rm buzz-model-pull
```

The command shows the download's progress and ends with `success`. This is the only step that uses the internet. The model is kept in the `buzz-models` volume, so it is downloaded once.

Then open Designer. On the **Workflows** tab, each workflow library's menu has a **Draft with Buzz…** entry. Help section 20 in Designer tells authors how to use it.

#### A site with no internet

Do the two steps above on a machine that has internet, then carry three files to the site. Together they are about 16 GB.

On the connected machine, make an empty folder outside the repository, such as `buzz-carry`, and run these commands in it. On Windows, use PowerShell for them: Git Bash rewrites the paths inside the commands (or set `MSYS_NO_PATHCONV=1` first).

```bash
docker save -o images.tar missiondesigner-mission-designer missiondesigner-mission-buzz ollama/ollama:0.40.22 postgres:17-alpine alpine
docker run --rm -v missiondesigner_buzz-models:/m -v "${PWD}:/out" alpine tar -C /m -cf /out/buzz-models.tar .
```

Copy the `buzz-carry` folder to the site machine. The site machine also needs this repository at the same version. A site that already runs Mission Designer keeps its own `.env` files: do not copy them over from the connected machine, because they hold that site's database password. Run `sh scripts/setup-secrets.sh` on the site machine; it adds `BUZZ_SHARED_SECRET` and leaves the rest alone.

On the site machine, in the `buzz-carry` folder:

```bash
docker load -i images.tar
docker volume create missiondesigner_buzz-models
docker run --rm -v missiondesigner_buzz-models:/m -v "${PWD}:/in" alpine tar -C /m -xf /in/buzz-models.tar
```

Then, in `MissionDesigner/`:

```bash
docker compose -f docker-compose.yml -f docker-compose.buzz.yml up -d
```

Leave out `--build` on the site machine: the images were built on the connected one.

#### Use your own model server

Buzz can use a model server your company already runs in place of the bundled one. The server must offer the OpenAI-compatible chat API and accept a JSON schema for the answer (Ollama and vLLM do).

1. In Designer, open **Administration → Buzz**. Enter the server's address ending in `/v1`, the model's name on that server, and the key if it needs one. Press **Test connection**, then **Save**.
2. The bundled model server is then no longer used. To stop it from starting as well, add the third file to every command:

```bash
docker compose -f docker-compose.yml -f docker-compose.buzz.yml -f docker-compose.buzz.external-model.yml up --build -d
```

Documents are then sent to that server, so keep it on your own network. If the bundled model server was running before, remove it with `docker compose -f docker-compose.yml -f docker-compose.buzz.yml rm -sf buzz-ollama`.

If that server is an Ollama, start it with `OLLAMA_CONTEXT_LENGTH=8192`. With a smaller setting Ollama cuts the text short and Buzz misses steps. (The bundled model server has this set already.) A model server on the Docker host itself is reached as `http://host.docker.internal:11434/v1` (on Linux this name works because the compose file maps it to `host-gateway`).

#### Use a graphics card

Add `docker-compose.buzz.gpu.yml` to give the bundled model server an NVIDIA card:

```bash
docker compose -f docker-compose.yml -f docker-compose.buzz.yml -f docker-compose.buzz.gpu.yml up --build -d
```

This needs the NVIDIA Container Toolkit on Linux, or Docker Desktop with GPU support on Windows. Without it, Docker refuses to start the model server.

#### Settings

An administrator changes these in Designer, under **Administration → Buzz**, with no restart. Help section 20 describes the tab. What is saved there is kept in the `buzz-data` volume, the key included, and replaces the values below.

The same settings in `MissionDesigner/.env` are the defaults Buzz starts with, and what **Reset to defaults** goes back to. You do not need to set any of them. If you do, run the `up` command again.

| Setting | Default | Meaning |
| --- | --- | --- |
| `BUZZ_MODEL_URL` | `http://buzz-ollama:11434/v1` | The model server. The default is the bundled one. |
| `BUZZ_MODEL` | `qwen3.5:9b` | The model's name on that server. A new model on the bundled server must be downloaded once: run the download command with `-e MODEL=<name>` before `buzz-model-pull`. |
| `BUZZ_MODEL_API_KEY` | none | Sent as a Bearer key when set. |
| `BUZZ_MODEL_REASONING` | `none` | Sent as `reasoning_effort`. `off` leaves it out, for a server that does not know it. |
| `BUZZ_MODEL_TIMEOUT_MS` | `1800000` (30 minutes) | The longest one answer of the model may take. |
| `BUZZ_MODEL_RETRY_WAIT_MS` | `5000` (5 seconds) | The wait before a second try when the model server could not be used. |
| `BUZZ_CHUNK_WORDS` | `250` | The most words given to the model at once. |
| `BUZZ_JOB_KEEP_DAYS` | `7` | A job and its copy of the document are removed this many days after the job ended. |
| `BUZZ_SHARED_SECRET` | written by `setup-secrets.sh` | What Designer must send with every call to Buzz. At least 32 characters. Only in `.env`. |

Fixed limits: a PDF of at most 25 MB and 100 pages, and one job at a time.

#### Where documents are kept

- The uploaded PDF, the text read from it and the job's results are in the `buzz-data` volume. Nothing of the document is stored in Designer's database; only the draft workflow an author creates is.
- A job is removed 7 days after it ended (or the number of days an administrator set), or at once when its author deletes it.
- Only the author who started a job can open it. An administrator sees the list of jobs: who, when, the file's name and the status.
- `audit.log` in the same volume records who started a job, when, the file's name and size, the model and how long each stage took, and who changed which Buzz settings. It never holds text from a document, the value of a setting or the key.

#### If something goes wrong

| What you see | Cause | What to do |
| --- | --- | --- |
| No **Draft with Buzz…** entry in the library menu | Designer was started without `docker-compose.buzz.yml` | Run the switch-on command again with both files |
| No **Draft with Buzz…** entry, and `docker compose … logs mission-designer` shows `Buzz is off: BUZZ_SHARED_SECRET must be at least 32 characters.` | The secret in `MissionDesigner/.env` is too short; the `mission-buzz` container also keeps restarting | Delete the `BUZZ_SHARED_SECRET` line, run `sh scripts/setup-secrets.sh`, then the switch-on command |
| `required variable BUZZ_SHARED_SECRET is missing a value: Run scripts/setup-secrets.sh` | The secret is not in `MissionDesigner/.env` | Run `sh scripts/setup-secrets.sh` from the repository root |
| "Buzz is not answering. Check that the Buzz service is running, then try again." | The `mission-buzz` container is not running | `docker compose -f docker-compose.yml -f docker-compose.buzz.yml ps`, then `logs mission-buzz` |
| A job stops with "The model server does not have the model "qwen3.5:9b". Ask your administrator to download it." | The model was not downloaded | Run the download command (**Administration → Buzz → Test connection** shows it for the model you chose), then press **Run again** on the job |
| A job stops with "Buzz could not reach the model server. Ask your administrator." | The model server is not running, or its address is wrong | Press **Test connection** under **Administration → Buzz**. For the bundled server: `docker compose -f docker-compose.yml -f docker-compose.buzz.yml ps`, then `logs buzz-ollama` |
| A job stops with "The model server refused the key Buzz sent. Ask your administrator." | Your own model server needs a key, or another one | Enter the key under **Administration → Buzz** |
| "You need the right to create environment and action libraries in this team. Ask an administrator." | The author may not create libraries in that team | An administrator grants the right in Designer |
| A job stays at **Waiting** | Another job is running | Buzz works on one job at a time |

#### Switch it off

```bash
cd MissionDesigner
docker compose -f docker-compose.yml -f docker-compose.buzz.yml rm -sf mission-buzz buzz-ollama
docker compose up -d
```

Designer then runs without Buzz. The documents and the model stay in their volumes. To remove them as well:

```bash
docker volume rm missiondesigner_buzz-data      # the jobs and their documents
docker volume rm missiondesigner_buzz-models    # the model
```

### Changing the database password

The script keeps the password `mission` for a database that already exists, because Postgres only reads `POSTGRES_PASSWORD` when it first creates the data directory. To move such a database to a real password, change it inside Postgres first, then in `.env`, then recreate the services that use it. For the Commander/Engine/Broker database:

```bash
docker compose exec mission-commander-postgres psql -U mission -d mission_control -c "ALTER USER mission PASSWORD 'NEW-PASSWORD'"
# set POSTGRES_PASSWORD=NEW-PASSWORD in .env, then:
docker compose up -d --force-recreate mission-commander mission-engine mission-broker
```

Use the same pattern for the other databases (`mission-autopilot-postgres`, `mission-designer-postgres` from `MissionDesigner/`, and `mission-control-postgres` from `mission-control-db/`). Keep a `pg_dump` first.

Per-app details (config, data, single-app runs) are in [`MissionDesigner/DOCKER-README.md`](MissionDesigner/DOCKER-README.md), [`MissionAutopilot/DOCKER-README.md`](MissionAutopilot/DOCKER-README.md) and [`MissionAutopilotTester/DOCKER-README.md`](MissionAutopilotTester/DOCKER-README.md).

## Run everything locally (without Docker)

See [`RUN_LOCALLY-README.md`](RUN_LOCALLY-README.md) for the Node.js and Postgres setup, including how to make the apps available on your local network.
