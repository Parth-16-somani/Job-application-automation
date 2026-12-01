# Testing

## Running the tests

```bash
npm test
```

You need Node 20 or newer; there are no dependencies to install. The command rebuilds `workflows/` from `src/` and then runs every test with Node's built-in test runner.

**Result: 31 tests, 31 passing.**

## Strategy

Most of the logic in this project lives in n8n Code nodes and in the wiring between nodes. To test that wiring without a running n8n instance, `tests/sim/engine.mjs` runs the actual exported `workflows/*.json` files. It implements the n8n behaviour these workflows rely on:

- n8n's v1 execution order (depth-first, one branch at a time), including loops (the Apify polling loop and the AI repair loop)
- Code nodes in "run once for all items" mode, with `$input`, `$('Node')`, `.first()/.last()/.all()/.isExecuted`, `$env`, `$runIndex` and `$execution`
- `={{ … }}` expressions in node parameters
- HTTP Request nodes with credentials, query and body parameters, plus `retryOnFail`/`maxTries`
- `onError: continueErrorOutput` / `continueRegularOutput`, `executeOnce` and `alwaysOutputData`
- Execute Workflow (`once` and `each`) and the workflow-level `errorWorkflow`

`tests/sim/mock-apis.mjs` stands in for the external services. **Each mock enforces the request contract the workflows depend on**, so a malformed request fails the test:

| Mock | Checks |
|---|---|
| Apify | Actor ID format; `urls` input present; long polling with `waitForFinish=60`; READY → RUNNING → SUCCEEDED/FAILED status changes; dataset `clean=true&format=json` |
| OpenAI | Responses API body shape; `text.format.type=json_schema`, `strict: true`; **schema must satisfy strict-mode rules** (all properties required, `additionalProperties:false`); simulated 429 rate limits |
| Gemini | `generateContent` URL, `x-goog-api-key` credential, `responseMimeType` + `responseJsonSchema` |
| Google Docs | `documents.get` returns a real document structure; `documents.create`; `batchUpdate` checks that `insertText` happens first at index 1 and that every style range lies inside the document |
| Google Sheets | Spreadsheet metadata, `values.get`, `values.append` (2-D arrays, `valueInputOption`), `values.batchUpdate`, and `batchUpdate` with `addSheet`, duplicate-tab and unknown `sheetId` errors |

`tests/sim/fake-llm.mjs` is a deterministic test model. It reads the same prompts a real model receives and answers with schema-valid JSON built from the job posting and the master resume. Tests can make it **hallucinate** (an invented employer, an unverified "47%" metric, a skill you don't have) to exercise the validator and the repair loop.

The fixtures are realistic but fictional:
- `tests/fixtures/linkedin-jobs.mjs` uses the actor's real output format. It contains ten listings, including a duplicate, an incomplete listing, an excluded company, a senior role and a role that asks for too many years.
- `tests/fixtures/master-resume.mjs` is a test master resume. The real pipeline reads Parth Somani's actual resume from Google Docs.

## What is covered

**End-to-end pipeline** (`tests/pipeline.test.mjs`):

- **Full run:**
  - 10 scraped items become 8 valid jobs.
  - 1 job is already tracked, 3 are ineligible (title, company, years) and 1 scores below the threshold.
  - That leaves 3 qualified jobs: 2 get tailored resumes and 1 is shortlisted.
  - The test checks the exact Apify URLs and filters, the polling, the Doc content and headings, the 23-column sheet rows and the Runs summary.
- **Second run:** creates no duplicate rows.
- **Hallucinated resume:** detected and repaired. The invented employer and metric never reach the document.
- **Persistent validation failure:** that job is marked *Resume Failed* with the reason, the other jobs still complete, and the Runs result reflects the failure.
- **OpenAI 429 errors:** retried transparently.
- **Apify FAILED run:** the pipeline stops before any LLM spend, and the Error Handler writes an Errors row naming the failed node.
- **Apify run that never finishes:** a clear timeout error.
- **Empty scrape:** handled gracefully.
- **Gemini provider path.**
- **Invalid configuration:** every problem is reported at once, before any API call.
- **Spreadsheet formula injection:** neutralised.

**Setup and monitoring** (`tests/setup-and-errors.test.mjs`):

- Setup creates the tabs, headers, Status dropdown and conditional format, and verifies the Docs, Apify and LLM connections.
- Setup is idempotent: no duplicate tabs or rules.
- A missing master resume makes setup fail clearly and stops the pipeline before Apify starts.
- The error workflow still logs to the n8n log when Sheets itself is unavailable.

**Code-node units** (`tests/code-nodes.test.mjs`):

- **Skill matching:** handles `C++`, `C#` and `.NET`, aliases, and no "Java" ⊂ "JavaScript" false positives.
- **Years-of-experience parsing:** ignores "founded 15 years ago" and handles ranges.
- **Eligibility rules:** seniority and title exclusions.
- **Normalization:** maps alternative actor field names and converts HTML to text.
- **Master resume extraction:** the header is kept verbatim.
- **Google Docs index maths:** every bold, heading and bullet range points at exactly the intended text, including Unicode (`—`, `₹`, emoji).
- **LLM response parsing:** refusals, truncation (`max_output_tokens` / `MAX_TOKENS`), safety blocks and invalid JSON.

**Workflow lint** (`tests/workflow-lint.test.mjs`):

- `workflows/` matches the output of `npm run build`.
- Workflow and node IDs, node types and versions, and connection targets are valid, and there are no orphan nodes.
- Every Execute Workflow target, error workflow and credential reference resolves.
- Every HTTP node retries, with `waitBetweenTries` ≤ 5000 ms (n8n's limit).
- No Code node uses `$json` in all-items mode.
- No secrets are committed, and the header-auth credentials only reference `$env`.

## What the simulator does not prove

The simulator models n8n's behaviour; it is not n8n. It cannot confirm, for example:

- that a node's parameter shape is accepted by your n8n version's editor
- how n8n's UI renders the workflows
- the live behaviour of the real APIs: actual model output quality, Apify actor changes, Google quota errors

Run the live checklist below once on your own instance.

## Live end-to-end checklist

Do this once after setup, with real credentials. It takes about 15 minutes.

- [ ] `docker compose up -d`, then open <http://localhost:5678> and create the owner account.
- [ ] Run `./scripts/import-to-n8n.sh`: you should see 6 workflows and 5 credentials.
- [ ] Sign in with Google on both Google credentials.
- [ ] Run **00 · Setup & Health Check**: the Setup Report shows `ready: true`, your Apify username and the model.
- [ ] Check the sheet: Jobs/Runs/Errors tabs with headers, and a Status dropdown in column L.
- [ ] Set `MAX_RESUMES_PER_RUN=2`, restart, and run **01 · Job Pipeline** manually.
- [ ] Apify console: one run of the LinkedIn actor that SUCCEEDED.
- [ ] Jobs tab: new rows with scores, two **Resume Ready** rows with working **Resume URL** links.
- [ ] Open a resume: your header verbatim, standard headings, bullet lists, and no facts that aren't in your master resume.
- [ ] Runs tab: one row with counts, the Apify run ID and the model.
- [ ] Run the pipeline again: no duplicate job rows, and the Runs result reads "No new matching jobs" or shows only new ones.
- [ ] Set `APIFY_TOKEN=invalid`, restart and run: the execution fails and the **Errors** tab gets a row. Restore the token afterwards.
- [ ] Activate/publish workflow 01 and confirm the next scheduled execution in **Executions**.
