# AI-Powered Job Application Automation System

An end-to-end job-search pipeline built on **n8n**. It does four things on a schedule:

1. Scrapes fresh LinkedIn job listings with the **Apify API**.
2. Filters and ranks the listings against your skills and preferences.
3. Has an **LLM (OpenAI or Gemini)** tailor an ATS-friendly resume for each top match and saves it as a **Google Doc**.
4. Tracks every job, its status, links and resume URL in **Google Sheets**, with run monitoring and error logging.

**Stack:** n8n · Apify API · LLM APIs (OpenAI / Gemini) · Google Docs API · Google Sheets API

> Author: **Parth Somani** · MIT License

---

## Contents

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [The workflows](#the-workflows)
- [How the AI resume tailoring works](#how-the-ai-resume-tailoring-works)
- [Job filtering and ranking](#job-filtering-and-ranking)
- [Google Sheets tracker](#google-sheets-tracker)
- [Reliability: retries, error handling and monitoring](#reliability-retries-error-handling-and-monitoring)
- [Security](#security)
- [Project structure](#project-structure)
- [Setup](#setup)
- [Configuration reference](#configuration-reference)
- [Testing](#testing)
- [Deployment](#deployment)
- [Costs](#costs)
- [Limitations and responsible use](#limitations-and-responsible-use)

## What it does

| Step | Technology | What happens |
|---|---|---|
| **Scrape** | Apify API | Builds LinkedIn job-search URLs for every keyword × location pair. The filters are date posted, experience level, workplace type, and newest first. It then starts the actor and long-polls the run until it finishes. |
| **Normalize** | n8n Code | Maps the dataset into one clean job shape and validates required fields. It also strips HTML and removes duplicates within the run. |
| **Deduplicate** | Google Sheets API | Skips any job already in the tracker, so nothing is processed twice across runs. |
| **Filter and rank** | n8n Code | Applies eligibility rules (companies, title keywords, seniority, required years). Each job gets an explainable 0–100 score from title match, skills, recency and competition. |
| **Tailor resume** | OpenAI / Gemini | A two-step AI agent analyzes the job posting, then rewrites your master resume for it. A validator checks every claim against the master resume and sends problems back to the model once to fix. |
| **Generate Doc** | Google Docs API | Creates a clean single-column resume, the layout ATS parsers read best: real headings and bullet lists, no tables. |
| **Track** | Google Sheets API | Appends each job with its score, status, resume link, ATS score, matched and missing skills, and a cover note. It also writes one monitoring row per run. |
| **Monitor** | n8n Error workflow | Every failed execution is logged to an Errors tab and the n8n logs. |

## Architecture

```mermaid
flowchart LR
  subgraph n8n
    S[01 · Job Pipeline<br/>Schedule / Manual] --> C[Load & validate config]
    C --> R[Read master resume<br/>Google Docs]
    R --> SC[02 · Scrape<br/>Apify sub-workflow]
    SC --> D[Dedupe vs. Sheet] --> F[Score & rank]
    F -->|top N jobs| T[03 · Tailor Resume<br/>AI agent sub-workflow]
    T --> G[04 · LLM Gateway<br/>OpenAI / Gemini]
    T --> DOC[Create Google Doc]
    F --> W[Append rows · Jobs tab]
    T --> W
    W --> M[Run summary · Runs tab]
    E[05 · Error Handler] -.-> ER[Errors tab]
  end
  SC <--> A[(Apify<br/>LinkedIn actor)]
  G <--> L[(OpenAI Responses API<br/>Gemini generateContent)]
  DOC <--> GD[(Google Docs)]
  W <--> GS[(Google Sheets)]
```

Each concern is a separate, reusable sub-workflow. The pipeline calls them with **Execute Workflow**, and every workflow (except the error handler itself) reports failures to the **Error Handler**.

## The workflows

| File | Workflow | Nodes | Purpose |
|---|---|---|---|
| `workflows/00-setup-health-check.json` | 00 · Setup & Health Check | 16 | Run once: creates the Jobs/Runs/Errors tabs with headers, a Status dropdown and formatting. It also checks Google Docs, Apify and the LLM end to end. |
| `workflows/01-job-pipeline.json` | 01 · Job Pipeline (Scheduler) | 16 | The orchestrator. Runs weekdays at 09:00 (editable) or manually. |
| `workflows/02-scrape-linkedin-jobs.json` | 02 · Scrape LinkedIn Jobs (Apify) | 8 | Starts the actor run, long-polls it (`waitForFinish=60`), downloads the dataset and normalizes it. |
| `workflows/03-tailor-resume.json` | 03 · Tailor Resume (AI Agent → Google Docs) | 16 | JD analysis → tailoring → validation → repair loop → Google Doc. It never throws: any failure becomes a "Resume Failed" result, so one bad job can't stop the run. |
| `workflows/04-llm-gateway.json` | 04 · LLM Gateway (OpenAI / Gemini) | 6 | Provider-agnostic structured-output call: OpenAI Responses API with strict `json_schema`, or Gemini `generateContent` with `responseJsonSchema`. |
| `workflows/05-error-handler.json` | 05 · Error Handler (Monitoring) | 3 | Error Trigger → formatted report → Errors tab and n8n logs. |

## How the AI resume tailoring works

Resume tailoring is a small **agent loop** with guardrails:

```
job posting ──► [LLM] JD analysis ──► [LLM] tailor master resume ──► validator ──► Google Doc
                (structured JSON)      (structured JSON)               │   ▲
                                                                       ▼   │
                                                       issues found → [LLM] repair (once)
```

1. **Job analysis.** The model extracts the role's required and preferred skills, responsibilities, minimum years, seniority, and 10–25 exact ATS keywords.
2. **Tailoring.** The model rewrites the master resume for the job, guided by that analysis.
   - It reorders and rephrases bullets, mirrors the posting's terminology where you truly have the skill, and keeps the resume to one page.
   - It also returns `matchedKeywords`, `missingKeywords`, an honest `atsScore`, `tailoringNotes` and a short `coverNote`.
3. **Validation.** Plain code, no AI. The validator rejects:
   - employers, institutions, projects or certifications that are not in your master resume
   - any number or metric that is not in your master resume
   - skills you never listed
   - structural problems: summary length, bullet length, bullet symbols, score range
4. **Self-repair.** The validator's findings go back to the model with instructions to remove unsupported claims rather than reword them. If the result still fails (`RESUME_MAX_ATTEMPTS`), the job is marked **Resume Failed** with the reason, and the run continues.

**Prompt-engineering techniques used:**
- A role-specific system prompt with explicit truthfulness rules.
- Delimited untrusted input (`<job_posting>`, `<master_resume>`) plus an instruction to ignore instructions inside it, which defends against prompt injection in job posts.
- Chained prompts, where the step-1 analysis feeds step 2.
- **Strict JSON-schema structured outputs** on both providers.
- Validator feedback for self-correction.

Your **master resume is a Google Doc**, the single source of truth. The resume header (name and contact line) is copied from it verbatim and is never generated.

## Job filtering and ranking

`Score & Rank Jobs` is deterministic and explains every decision.

**Eligibility rules (job is skipped):**
- The company matches `EXCLUDE_COMPANIES`.
- The title contains an `EXCLUDE_TITLE_KEYWORDS` word (word-boundary match).
- LinkedIn's seniority label is outside `EXPERIENCE_LEVELS`.
- The posting asks for more years of *experience* than `CANDIDATE_YEARS_EXPERIENCE + YEARS_TOLERANCE`. "Founded 15 years ago" is ignored, and only experience requirements count.

**Score (0–100), normalized over the components that apply:**

| Component | Weight | How it is measured |
|---|---|---|
| Title relevance | 30 | Your search keyword appears in the title, or the share of its words that do |
| Required skills | 35 | `REQUIRED_SKILLS` found in the description; matching 60% earns full marks |
| Preferred skills | 15 | `PREFERRED_SKILLS` found in the description |
| Recency | 10 | ≤1 day: 10 · ≤3 days: 8 · ≤7 days: 6 · ≤14 days: 3 |
| Competition | 5 | Fewer applicants scores higher |
| Workplace | 5 | Matches `WORK_TYPES` (only when set) |

**Skill matching details:**
- Matching is boundary-aware and handles `C++`, `C#` and `.NET`. "Java" never matches "JavaScript".
- Common aliases are built in (`k8s` → Kubernetes, `nodejs` → Node.js, `GenAI`, `LLMs`, …).
- You can add your own aliases: `Node.js|node|nodejs`.

Jobs scoring at least `MIN_MATCH_SCORE` qualify. The best `MAX_RESUMES_PER_RUN` get a tailored resume, and the rest are tracked as **Shortlisted**.

## Google Sheets tracker

`00 · Setup & Health Check` creates three tabs.

**Jobs** has one row per job:

> Job ID · Date Found · Title · Company · Location · Workplace · Seniority · Employment Type · Posted On · Applicants · **Match Score** · **Status** · **Resume URL** · ATS Score · Matched Skills · Missing Skills · Job URL · Apply URL · Salary · Notes (reasons / cover note / failure cause) · Run ID · Applied On · Follow-up Date

- **Status** is a dropdown: Resume Ready, Shortlisted, Resume Failed, Applied, Interviewing, Offer, Rejected, Not Interested. The pipeline writes the first three. You update the rest as you apply, so the sheet doubles as your application tracker.
- Scores of 75 and above are highlighted.

**Runs** has one monitoring row per execution:
- Started/finished time, duration, result, and how many jobs were scraped, already tracked, ineligible, below threshold or qualified.
- How many resumes were created or failed, and how many jobs were shortlisted.
- The Apify run ID, the model used, and the n8n execution ID.

**Errors** has one row per failed execution:
- Workflow, execution ID and link, the failed node, the message, and details.

## Reliability: retries, error handling and monitoring

- **Retries:**
  - Every HTTP call (Apify, OpenAI, Gemini, Docs, Sheets) retries 3 times, 5 s apart.
  - Each LLM sub-workflow call retries once more.
  - This covers rate limits (429), timeouts and transient 5xx errors.
- **Timeouts:**
  - Apify runs are long-polled for up to `APIFY_MAX_WAIT_SECONDS`.
  - FAILED, ABORTED and TIMED-OUT runs fail fast, with a link to the run in the Apify console.
  - LLM calls have a 4-minute timeout.
- **Failure isolation:** the tailoring sub-workflow routes every node's error output to a "Resume Failed" result.
  - A single bad job is recorded with the failing stage and reason, and the other jobs continue.
  - If a Doc was created but writing to it failed, its link is noted.
- **Fail fast:**
  - Configuration is validated before any paid API call.
  - An empty or unreadable master resume stops the run before Apify starts.
- **Monitoring:**
  - **Runs** tab: one row per run.
  - **Errors** tab, written by the Error Handler workflow.
  - Structured `[job-automation]` log lines in the n8n container logs (`CODE_ENABLE_STDOUT=true`).
  - n8n's execution history is kept for 14 days.
- **Idempotency:**
  - Jobs are deduplicated against the sheet.
  - Setup can be re-run safely.

## Security

- **API keys live only in `.env`.**
  - The n8n credentials contain expressions such as `{{ $env.APIFY_TOKEN }}`, never the keys themselves.
  - Keys are therefore not stored in n8n's database and never appear in execution data or workflow JSON.
  - `n8n/credentials.json` is safe to commit, and a test checks that no key-shaped strings are present.
- **Google OAuth.** The client ID and secret are injected through n8n's credential overwrites. You only click "Sign in with Google".
- **Spreadsheet formula injection.** Scraped text starting with `=`, `+`, `-` or `@` is stored as plain text.
- **Prompt injection.** Job postings are wrapped and treated as untrusted data.
- **Least privilege.** Docs, Sheets and Apify each use their own credential.

## Project structure

```
ai-job-application-automation/
├── workflows/                      # ← import these into n8n (generated, committed)
│   ├── 00-setup-health-check.json
│   ├── 01-job-pipeline.json
│   ├── 02-scrape-linkedin-jobs.json
│   ├── 03-tailor-resume.json
│   ├── 04-llm-gateway.json
│   └── 05-error-handler.json
├── n8n/
│   └── credentials.json            # credential stubs that reference $env (no secrets)
├── src/                            # source of every Code node (readable, testable)
│   ├── code/
│   │   ├── main/                   # config, master resume, scoring, sheet rows, run summary
│   │   ├── scrape/                 # Apify input, run polling, normalization
│   │   ├── tailor/                 # prompts, validator, repair, Google Docs builder, results
│   │   ├── llm/                    # provider request/response handling
│   │   ├── setup/                  # sheet setup and health checks
│   │   └── errors/                 # error report formatting
│   └── shared/                     # sheet schema, prompts & JSON schemas, settings reader
├── scripts/
│   ├── build-workflows.mjs         # src/ → workflows/*.json
│   └── import-to-n8n.sh            # imports credentials + workflows into Docker n8n
├── tests/                          # workflow simulator, API mocks, fixtures, tests
├── docs/
│   ├── SETUP.md                    # step-by-step setup incl. Google Cloud OAuth
│   ├── TESTING.md                  # test strategy, results, live test checklist
│   └── SAMPLE-RUN.md               # sheet rows + generated resume from a simulated run
├── docker-compose.yml
├── .env.example
├── package.json                    # dev scripts only (build + test), no dependencies
└── LICENSE
```

The workflow JSON in `workflows/` is what you import. The Code-node JavaScript is kept in `src/` so it can be reviewed and tested, and `npm run build` regenerates the workflow files. A test fails if they are out of date.

## Setup

The step-by-step walkthrough, including Google Cloud OAuth, is in **[docs/SETUP.md](docs/SETUP.md)**. The short version:

```bash
git clone https://github.com/<your-username>/ai-job-application-automation.git
cd ai-job-application-automation
cp .env.example .env          # fill in keys, IDs and search preferences
docker compose up -d          # n8n at http://localhost:5678 → create the owner account
./scripts/import-to-n8n.sh    # imports credentials + 6 workflows
```

Then in n8n:
1. Open **Credentials** → *Google Sheets account* and *Google Docs account*, and click **Sign in with Google**.
2. Run **00 · Setup & Health Check**. The final node shows a report, with `"ready": true` when everything works.
3. Run **01 · Job Pipeline (Scheduler)** once manually, then activate (publish) it for the weekday schedule.

**What you need:**
- Docker
- An Apify account (free tier works)
- An OpenAI or Gemini API key
- A Google Cloud OAuth client
- A Google Sheet
- Your master resume as a Google Doc

## Configuration reference

All settings are environment variables in `.env`. `Load Config` validates them, and every problem is listed in one error before anything runs.

| Variable | Default | Description |
|---|---|---|
| `APIFY_TOKEN` | – | Apify API token (secret) |
| `LLM_PROVIDER` | `openai` | `openai` or `gemini` |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | – / `gpt-5.6-terra` | OpenAI key and model (Responses API, structured outputs) |
| `OPENAI_REASONING_EFFORT` | empty | Optional for reasoning models: `none`/`minimal`/`low`/`medium`/`high` |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | – / `gemini-3.6-flash` | Gemini key and model |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | – | OAuth client for Google Sheets and Docs |
| `GOOGLE_SHEET_ID` | – | Tracking spreadsheet ID |
| `MASTER_RESUME_DOC_ID` | – | Master resume Google Doc ID |
| `CANDIDATE_NAME` | `Parth Somani` | Used in resume document titles |
| `JOB_KEYWORDS` | – | Searches, separated by `;` |
| `JOB_LOCATIONS` | – | Locations, separated by `;` (keywords × locations ≤ 20) |
| `DATE_POSTED` | `pastWeek` | `past24h`, `pastWeek`, `pastMonth`, `any` |
| `EXPERIENCE_LEVELS` | empty | `internship,entry,associate,mid-senior,director,executive` |
| `WORK_TYPES` | empty | `onsite,remote,hybrid` |
| `MAX_JOBS_PER_SEARCH` | `50` | Results per search URL |
| `APIFY_ACTOR_ID` | `curious_coder~linkedin-jobs-scraper` | LinkedIn jobs actor |
| `APIFY_MAX_WAIT_SECONDS` | `900` | Maximum time to wait for the scrape |
| `APIFY_INPUT_OVERRIDES` | empty | JSON merged into the actor input |
| `REQUIRED_SKILLS` | – | Your core skills (comma-separated; `Skill\|alias` supported) |
| `PREFERRED_SKILLS` | empty | Bonus skills |
| `EXCLUDE_TITLE_KEYWORDS` / `EXCLUDE_COMPANIES` | empty | Hard exclusions |
| `CANDIDATE_YEARS_EXPERIENCE` / `YEARS_TOLERANCE` | empty / `1` | Years-of-experience eligibility |
| `MIN_MATCH_SCORE` | `55` | Minimum score to track a job |
| `MAX_RESUMES_PER_RUN` | `5` | Tailored resumes per run (cost control) |
| `LLM_MAX_OUTPUT_TOKENS` | `8000` | Output token budget per LLM call |
| `RESUME_MAX_ATTEMPTS` | `2` | Tailoring attempts including the repair round |

The schedule (`0 9 * * 1-5`, weekdays 09:00 in `GENERIC_TIMEZONE`) is set on the **Every Weekday 09:00** node.

## Testing

```bash
npm test     # rebuilds workflows/ and runs the suite (Node 20+, no dependencies)
```

**31 automated tests pass.** n8n can't run inside the CI sandbox this was built in, so `tests/sim/` contains a small **n8n execution simulator**. It runs the actual `workflows/*.json`, including:
- Code-node JavaScript, expressions, If branches and loops
- retries, error outputs, `executeOnce` and `alwaysOutputData`
- sub-workflows and the error workflow

The simulator runs against **contract-checking mocks** of Apify, OpenAI, Gemini, Google Docs and Google Sheets. For example, the OpenAI mock rejects non-strict JSON schemas, and the Docs mock rejects out-of-range edits. A deterministic test LLM can be told to hallucinate.

Scenarios covered:
- the full happy path
- dedupe across runs
- hallucination caught and repaired
- permanent validation failure isolated to one job
- 429 retries
- Apify FAILED runs and timeouts
- an empty scrape
- the Gemini path
- invalid configuration
- formula injection
- setup idempotency
- error-workflow logging

Unit tests cover skill matching, years parsing, normalization, Docs index maths with Unicode, and LLM response parsing. Lint tests check imports, references, credentials, retries and the absence of secrets.

Details and a **live end-to-end checklist** are in [docs/TESTING.md](docs/TESTING.md). [docs/SAMPLE-RUN.md](docs/SAMPLE-RUN.md) shows the sheet rows, run summary and generated resume from a simulated run.

## Deployment

The project is designed for **self-hosted n8n**: `docker compose` on any machine that stays on.

- **Cloud VM** (recommended for an always-on schedule):
  1. Run the same `docker compose up -d` on a small VM with 1 vCPU and 1–2 GB RAM.
  2. Put HTTPS in front with Caddy or nginx.
  3. Set `N8N_HOST`, `N8N_PROTOCOL=https` and `WEBHOOK_URL`, and remove `N8N_SECURE_COOKIE=false`.
  4. Add `https://<your-domain>/rest/oauth2-credential/callback` to the Google OAuth client.
- **Your laptop.** Works the same way. The schedule runs only while Docker is running.
- **n8n Cloud.** Import the workflow files and create the credentials in the UI.
  - Paste the API keys into the three header-auth credentials, since n8n Cloud doesn't expose `$env`.
  - Create the non-secret settings as n8n **Variables**; the config loader falls back to `$vars`.
- **Free PaaS tiers that sleep** (for example Render's free plan) are not suitable: the scheduler can't fire while the instance sleeps.

## Costs

Rough per-run figures with defaults (3 searches × 50 jobs, 5 resumes):

- **Apify**: the `curious_coder/linkedin-jobs-scraper` actor is priced per result, from about $1 per 1,000 jobs, so roughly $0.15 per run. The free plan's monthly credit covers light daily use.
- **LLM**: 2 calls per resume (3 if a repair is needed), about 6–12k input tokens each. On small or fast models that is typically a few cents per run. Check your provider's current pricing.
- **Google APIs and self-hosted n8n**: free.

## Limitations and responsible use

- **It prepares applications; it does not submit them.** You review each tailored resume and apply yourself. Auto-submitting to LinkedIn would violate its terms and produce low-quality applications.
- **Scraping.** Scraping is performed by a third-party Apify actor on public listings. Respect LinkedIn's terms and local law, and keep volumes modest.
- **Actor output format.** Actor output formats can change. `Normalize Jobs` accepts several common field names; if you switch actors, check one run's dataset first.
- **Document layout.** The tailored resume is generated in a fixed ATS-friendly layout rather than copying your master document's design.
- **Proofread.** The validator blocks invented employers, numbers and skills, but you should still proofread every resume before sending it.

---

© 2026 Parth Somani · [MIT License](LICENSE)
