# Mission Buzz

Buzz reads a procedure document (a PDF) and drafts Trajectory Pro workflows from it. It is an add-on to
Mission Designer and runs entirely on your own network: the document, and everything worked out from
it, goes only to a model server that you run yourself.

This folder holds the service core: the pipeline and a command line. The Designer screens and the
packaging for installation come later.

## What it makes

For each procedure in the document, Buzz writes one `.WFmasterX` package that Mission Designer imports:

- a **draft workflow**: one step per step of the procedure, in the order written. Each step shows the
  words it came from and the page, so that every step can be checked against the document.
- an **environment** and a **new action library** named `Buzz - <draft name> (<job id>)`, shared by every draft of
  the job. Each new action is an interface only (name, inputs, outputs). Buzz writes no action code and
  no scripts.
- **resources**, when the text states a use rule such as "only one batch at a time may use the filling
  line". They are listed in the environment. Buzz adds no acquire or release steps.

A step that waits for an answer ("transfer if the lab approves the sample") becomes a Yes/No step whose
No path asks again. An optional step ("if desired") becomes a Yes/No step whose No path skips it.
Steps that run during another step are drawn between a PARALLEL and a WAIT ALL.

Everything is a Draft. Buzz marks what it was unsure of in the step description: words it could not
find exactly in the document, values it could not place in an input, text it could not read.

## What it does not read

Buzz reads the text of the PDF. It does not read drawings, scanned pages or photographs; it notes the
pages that have them. A table of numbered steps is read as steps; other tables are set aside. A
procedure that exists only as a diagram gives no draft.

## Requirements

- Node.js 22 or later.
- A model server with an OpenAI-compatible chat endpoint that supports JSON schema answers.
  [Ollama](https://ollama.com) 0.40 or later works. Start it with a context length of at least 8192
  tokens (`OLLAMA_CONTEXT_LENGTH=8192`); its default of 4096 is too small for the action-mapping call.
- A model. Buzz was measured with `qwen3.5:9b` and `gemma4:e4b`. See
  `docs/superpowers/specs/buzz-spike/` for the measurements.

A GPU with 8 GB of memory makes a five-page document a matter of minutes. Without a GPU it still
works, and takes roughly five times as long.

## Use

```sh
npm install
npm run buzz -- draft "Plant Upgrade Memo.pdf" --name "Plant Upgrade"
```

```
buzz draft <file.pdf> [--name <draft name>] [--existing <actions.json>] [--out <folder>]
buzz draft --job <id> [--from <stage>] [--out <folder>]
```

- `--name`: the name of the draft workflow. Default: the file's name.
- `--existing`: a JSON list of actions that already exist, `[{ library, name, description, inputs, outputs }]`.
  Buzz uses these in place of proposing new ones when a step fits.
- `--out`: where the packages and `result.json` are written. Default: `out`.
- `--job` and `--from`: run an earlier job again from one stage (`extract`, `classify`, `steps`,
  `structure`, `actions`, `resources`, `assemble`). Earlier stages are not repeated.

Import each package in Mission Designer with **Import**.

### As a service for Mission Designer

```sh
BUZZ_SHARED_SECRET=<at least 32 characters> npm run serve
```

Mission Designer is the only caller. Set the same `BUZZ_SHARED_SECRET` there, and `BUZZ_URL` to this
service's address; authors then start, review and import drafts inside Designer. The steps are in
[`DOCKER-README.md`](../DOCKER-README.md) under **Buzz (optional)** for a Docker install (Buzz, a model
server and Designer on a private network), and in [`RUN_LOCALLY-README.md`](../RUN_LOCALLY-README.md)
for running from source. The service runs one job
at a time and queues the rest. It has no accounts of its own: Designer says who owns each job and decides
who may see it. It does not start without a shared secret.

## Settings

An administrator can change the model, processing and storage settings in Mission Designer (**Administration → Buzz**)
while the service runs. They are kept in `settings.json` under `BUZZ_DATA_DIR`, the key included, and replace the variables
below until they are reset. The command line uses the variables only.

| Variable | Default | Meaning |
|---|---|---|
| `BUZZ_MODEL_URL` | `http://127.0.0.1:11434/v1` | The model server. Keep it on your own network. |
| `BUZZ_MODEL` | `qwen3.5:9b` | The model's name on that server. |
| `BUZZ_MODEL_API_KEY` | none | Sent as a Bearer key when set. |
| `BUZZ_MODEL_REASONING` | `none` | Sent as `reasoning_effort`. `off` leaves it out. |
| `BUZZ_MODEL_TIMEOUT_MS` | `1800000` (30 minutes) | The longest one model call may take. |
| `BUZZ_MODEL_RETRY_WAIT_MS` | `5000` (5 seconds) | The wait before a second try when the model server could not be used. |
| `BUZZ_CHUNK_WORDS` | `250` | The most words given to the model at once. |
| `BUZZ_DATA_DIR` | `data` | Where jobs are kept. |
| `BUZZ_JOB_KEEP_DAYS` | `7` | A job is removed this many days after it finished. |
| `BUZZ_SHARED_SECRET` | none | Service only. What Mission Designer must send with every call. At least 32 characters. |
| `BUZZ_PORT` | `8787` | Service only. The port it listens on. |
| `BUZZ_HOST` | `127.0.0.1` | Service only. The address it listens on. Set `0.0.0.0` inside a container. |

A larger model on a stronger machine needs only `BUZZ_MODEL_URL` and `BUZZ_MODEL`.

## Privacy

- Buzz makes network calls only to the model server in its settings.
- A job's folder under `BUZZ_DATA_DIR` holds a copy of the PDF and the text read from it. It is removed
  after `BUZZ_JOB_KEEP_DAYS` days. `result.json` in the output folder also holds text of the document.
- Deleting a job in Designer removes its folder. A job that is running is hidden at once and removed when
  the model answers the question it is on.
- The service keeps one log, `audit.log` under `BUZZ_DATA_DIR`: who started a job, when, the file's name
  and size, the model and how long each stage took; and who changed which settings, without the values. It never holds text of a document.
- Buzz does not write document text to its console output. Error messages name the stage and the
  piece, never the words.

## Development

```sh
npm test              # unit tests; no model needed
BUZZ_SLOW_TEST=1 npm test   # also the test that one model call may take over five minutes (takes five minutes)
npm run typecheck
npm run sync-schemas  # copy Mission Designer's JSON schemas into src/schemas
npm run eval          # run the evaluation documents with the real model and write a report
```

Buzz checks every package against Mission Designer's published JSON schemas before it writes it. To run
packages through Designer's own import code as well:

```sh
npx tsx scripts/make-sample-packages.ts out
cd ../MissionDesigner
NODE_PATH=./node_modules npx tsx ../MissionBuzz/scripts/import-check.cts ../MissionBuzz/out
```

### Evaluation documents

`eval/items` holds the documents the pipeline is measured against, each with the result a careful
reader expects (`expected.json`).

- `plant-memo`: three prose recipes from a batch control training exercise written by Lynn W. Craig,
  used with credit.
- `risable-table`, `espial-table`, `espial-with-library`: step tables from the General Recipe
  interactive workshop of BR&L Consulting.
- `sample-sop`: a two-page SOP written for this purpose by `eval/make-sample-sop.mjs`. It is not a real
  procedure.

## Licence

Apache-2.0. Dependencies are MIT or Apache-2.0.
