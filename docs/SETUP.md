# Setup guide

Setup takes about 30–45 minutes the first time. You need:

- Docker Desktop (or Docker Engine with the Compose plugin)
- A Google account
- An Apify account
- An OpenAI **or** Gemini API key

## 1. Get the code and create `.env`

```bash
git clone https://github.com/<your-username>/ai-job-application-automation.git
cd ai-job-application-automation
cp .env.example .env
openssl rand -hex 32        # paste the output into N8N_ENCRYPTION_KEY
```

## 2. Create the Google files

1. **Master resume.** Create a Google Doc containing your complete, up-to-date resume.
   - Put your name on the first line and your contact details on the next line or two.
   - Then add sections with standard headings: Summary, Skills, Experience, Projects, Education, Certifications.
   - Include *everything* you might want to show: every role, project, skill and metric. The AI can select and rephrase, but it is **not allowed to add anything that isn't in this document**.
   - Copy the ID from the URL `https://docs.google.com/document/d/<THIS_PART>/edit` into `MASTER_RESUME_DOC_ID`.
2. **Tracker.** Create an empty Google Sheet and copy its ID from `https://docs.google.com/spreadsheets/d/<THIS_PART>/edit` into `GOOGLE_SHEET_ID`. The setup workflow creates the tabs.

## 3. Create the Google OAuth client

1. Open <https://console.cloud.google.com/> and create a project, for example "Job Automation".
2. Go to **APIs & Services → Library** and enable the **Google Sheets API**, **Google Docs API** and **Google Drive API**.
3. Configure **APIs & Services → OAuth consent screen**:
   - User type: **External**.
   - Fill in the app name and your email.
   - Under **Test users**, add your own Google account. Keeping the app in *Testing* mode is fine for personal use.
4. Create the client in **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Authorized redirect URI: `http://localhost:5678/rest/oauth2-credential/callback`. Use your domain instead if n8n is hosted.
5. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

## 4. Apify and LLM keys

- **Apify.** Copy the token from <https://console.apify.com/settings/integrations> into `APIFY_TOKEN`.
  - The default actor is [`curious_coder/linkedin-jobs-scraper`](https://apify.com/curious_coder/linkedin-jobs-scraper).
  - Open it once in the Apify console and check its current pricing.
- **OpenAI.** Create a key at <https://platform.openai.com/api-keys>, then set `LLM_PROVIDER=openai`, `OPENAI_API_KEY` and `OPENAI_MODEL`.
- **Gemini.** Create a key at <https://aistudio.google.com/apikey>, then set `LLM_PROVIDER=gemini`, `GEMINI_API_KEY` and `GEMINI_MODEL`.

Any current model that supports structured JSON output works. Model names change over time, so check your provider's model list if the health check reports "model not found".

## 5. Search preferences

Edit the *Job search*, *Filtering & ranking* and *AI resume generation* sections of `.env`. Every variable is described in the README's configuration reference. Good starting points:

- Keep `MAX_RESUMES_PER_RUN` small (3–5) while you review the first results.
- Set `REQUIRED_SKILLS` to skills you really have; they drive the match score.
- Use `DATE_POSTED=past24h` with a daily schedule, so each run sees only new jobs.

## 6. Start n8n and import

```bash
docker compose up -d
```

Open <http://localhost:5678> and create the n8n owner account. Then run:

```bash
./scripts/import-to-n8n.sh
```

This imports:
- 5 credentials, which contain only `{{ $env.… }}` references
- 6 workflows, keeping their IDs so the workflows can call each other

**Manual alternative.** If the CLI import is unavailable, for example on n8n Cloud:
1. In n8n choose **Workflows → Import from file** for each file in `workflows/`, importing `05` and `04` first.
2. Create the credentials by hand (table below).
3. In `01` and `03`, re-select the sub-workflow in each **Execute Workflow** node, because UI imports get new IDs.
4. In each workflow's **Settings**, set the Error workflow to *05 · Error Handler*.

| Credential name | Type | Fields |
|---|---|---|
| Apify API Token | Header Auth | Name `Authorization`, Value `{{ "Bearer " + $env.APIFY_TOKEN }}` |
| OpenAI API Key | Header Auth | Name `Authorization`, Value `{{ "Bearer " + $env.OPENAI_API_KEY }}` |
| Gemini API Key | Header Auth | Name `x-goog-api-key`, Value `{{ $env.GEMINI_API_KEY }}` |
| Google Sheets account | Google Sheets OAuth2 API | Sign in with Google |
| Google Docs account | Google Docs OAuth2 API | Sign in with Google |

If your n8n blocks `$env` in credentials (n8n Cloud, or `N8N_BLOCK_ENV_ACCESS_IN_NODE=true`), paste the key itself into the Value field instead. n8n stores it encrypted.

## 7. Connect Google

In n8n, open **Credentials → Google Sheets account → Sign in with Google**, approve access, and do the same for **Google Docs account**. The OAuth client from step 3 is injected automatically through `CREDENTIALS_OVERWRITE_DATA` in `docker-compose.yml`.

## 8. Run the health check

Open **00 · Setup & Health Check** and click **Execute workflow**. It:

1. creates the **Jobs**, **Runs** and **Errors** tabs with headers, frozen bold header rows, a Status dropdown and score highlighting
2. reads your master resume and checks that it has real content
3. calls Apify `GET /v2/users/me` to check the token
4. sends a tiny structured-output request to your LLM

The last node, **Setup Report**, should show `"ready": true`. If any step fails, the node shows the API's error message.

## 9. First run and schedule

1. Open **01 · Job Pipeline (Scheduler)** and click **Execute workflow**. A run with the defaults takes about 3–10 minutes, most of it the Apify scrape.
2. Check the **Jobs** tab: the new rows have scores, statuses and **Resume URL** links. Open a resume and review it.
3. Check the **Runs** tab for the run summary.
4. Activate (publish) the workflow. The **Every Weekday 09:00** trigger then runs it automatically. Open that node to change the cron expression.

When n8n asks, publish the sub-workflows too: newer n8n versions run the published version of a sub-workflow.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Configuration error — …` | The message lists every invalid variable. Fix `.env`, then `docker compose up -d` to reload. |
| `access to env vars denied` | Make sure `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` is set (it is in `docker-compose.yml`), or use n8n Variables and paste keys into credentials. |
| `401`/`403` from Google | Reconnect the Google credential, and check that your account is a test user on the consent screen and that the APIs are enabled. |
| `The model "…" is not installed` / `404 model not found` | Use a model name your API key can access. |
| `Apify run … still RUNNING after N minute(s)` | Raise `APIFY_MAX_WAIT_SECONDS` or lower `MAX_JOBS_PER_SEARCH`. |
| Many jobs "below threshold" | Lower `MIN_MATCH_SCORE` or broaden `REQUIRED_SKILLS`; the Notes column and the scoring output explain each score. |
| "Resume Failed: … not in the master resume" | The AI tried to claim something your master resume doesn't support. Add the fact to the master resume if it's true. |

Logs: `docker compose logs -f n8n | grep job-automation`
