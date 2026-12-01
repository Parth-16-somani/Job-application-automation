import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, IDS, tab, calls } from './helpers.mjs';

const JOB_COLUMNS = 23;
const col = (name) =>
  ['Job ID', 'Date Found', 'Title', 'Company', 'Location', 'Workplace', 'Seniority', 'Employment Type', 'Posted On', 'Applicants', 'Match Score', 'Status', 'Resume URL', 'ATS Score', 'Matched Skills', 'Missing Skills', 'Job URL', 'Apply URL', 'Salary', 'Notes', 'Run ID', 'Applied On', 'Follow-up Date'].indexOf(name);

test('end-to-end run: scrape → filter → tailor → Google Docs → Google Sheets', async () => {
  const { sim, mock, llm } = setup();
  await sim.run(IDS.main, { trigger: 'Run Manually' });

  // ---- Apify: one run with one search URL per keyword × location, long-polled until done
  assert.equal(mock.state.apifyRuns.length, 1);
  const input = mock.state.apifyRuns[0].input;
  assert.equal(input.urls.length, 3);
  const url = new URL(input.urls[0]);
  assert.equal(url.searchParams.get('keywords'), 'AI Automation Engineer');
  assert.equal(url.searchParams.get('location'), 'India');
  assert.equal(url.searchParams.get('f_TPR'), 'r604800');
  assert.equal(url.searchParams.get('f_E'), '1,2,3');
  assert.equal(url.searchParams.get('f_WT'), '2,3,1');
  assert.equal(input.limitPerSource, 50);
  assert.equal(mock.state.polls, 2, 'polled until SUCCEEDED (first poll RUNNING)');

  // ---- Sheets: existing job not re-added; qualified jobs appended with full rows
  const rows = tab(mock, 'Jobs').rows.slice(2); // header + one pre-tracked job
  const byId = Object.fromEntries(rows.map((r) => [r[0], r]));
  assert.ok(!byId['4087412207'], 'already tracked job skipped');
  for (const excluded of ['4087412204', '4087412205', '4087412206', '4087412208', '4087412210']) {
    assert.ok(!byId[excluded], `job ${excluded} should be filtered out`);
  }
  assert.deepEqual(Object.keys(byId).sort(), ['4087412201', '4087412202', '4087412203']);
  for (const r of rows) assert.equal(r.length, JOB_COLUMNS);

  const statuses = rows.map((r) => r[col('Status')]);
  assert.deepEqual(statuses.filter((s) => s === 'Resume Ready').length, 2, 'MAX_RESUMES_PER_RUN=2 resumes');
  assert.deepEqual(statuses.filter((s) => s === 'Shortlisted').length, 1);

  // Ranked best-first; resumes go to the two best matches
  const scores = rows.map((r) => r[col('Match Score')]);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  const top = byId['4087412201'];
  assert.equal(top[col('Title')], 'AI Automation Engineer (n8n & LLM Workflows)');
  assert.equal(top[col('Workplace')], 'Hybrid');
  assert.equal(top[col('Applicants')], 37);
  assert.equal(top[col('Salary')], '₹8,00,000/yr - ₹14,00,000/yr');
  assert.equal(top[col('Job URL')], 'https://in.linkedin.com/jobs/view/ai-automation-engineer-n8n-llm-workflows-at-northwind-analytics-4087412201');
  assert.match(top[col('Resume URL')], /^https:\/\/docs\.google\.com\/document\/d\/1DoC\d{4}\w+\/edit$/);
  assert.ok(top[col('Match Score')] >= 80, `strong match expected, got ${top[col('Match Score')]}`);
  assert.ok(Number.isInteger(top[col('ATS Score')]));
  assert.match(top[col('Matched Skills')], /n8n/);
  assert.match(top[col('Notes')], /Cover note:/);

  // ---- Google Docs: one doc per tailored job, ATS-friendly content from the master resume
  assert.equal(mock.state.docs.size, 2);
  const doc = [...mock.state.docs.values()].find((d) => d.title.includes('Northwind Analytics'));
  assert.match(doc.title, /^Parth Somani — AI Automation Engineer \(n8n & LLM Workflows\) — Northwind Analytics \(\d{4}-\d{2}-\d{2}\)$/);
  const lines = doc.text.split('\n');
  assert.equal(lines[0], 'Parth Somani');
  assert.match(lines[1], /parth\.somani@example\.com/);
  for (const heading of ['SUMMARY', 'SKILLS', 'EXPERIENCE', 'PROJECTS', 'EDUCATION']) assert.ok(lines.includes(heading), `missing ${heading}`);
  assert.ok(doc.text.includes('AI-Powered Job Application Automation System'));
  assert.ok(!doc.text.includes('•'), 'bullets come from Docs list formatting, not characters');
  assert.ok(doc.requests.some((r) => r.createParagraphBullets));
  assert.ok(doc.requests.some((r) => r.updateParagraphStyle?.paragraphStyle?.namedStyleType === 'HEADING_2'));

  // ---- LLM: two-step agent (analysis + tailoring) per tailored job, strict JSON schema
  assert.equal(llm.calls.length, 4);
  assert.deepEqual(llm.calls.map((c) => c.schemaName), ['job_posting_analysis', 'tailored_resume', 'job_posting_analysis', 'tailored_resume']);
  assert.match(llm.calls[1].user, /<master_resume>[\s\S]*Example Labs[\s\S]*<\/master_resume>/);

  // ---- Monitoring: one run summary row
  const runs = tab(mock, 'Runs').rows;
  assert.equal(runs.length, 1);
  const [runId, , , , result, scraped, alreadyTracked, ineligible, below, qualified, created, failed, shortlisted, apifyRun, llmName] = runs[0];
  assert.match(runId, /^run-\d{8}T\d{6}-\d+$/);
  assert.equal(result, 'Success');
  assert.equal(scraped, 8, '10 dataset items: 1 incomplete and 1 duplicate dropped');
  assert.equal(alreadyTracked, 1);
  assert.equal(ineligible, 3);
  assert.equal(below, 1);
  assert.equal(qualified, 3);
  assert.equal(created, 2);
  assert.equal(failed, 0);
  assert.equal(shortlisted, 1);
  assert.equal(apifyRun, mock.state.apifyRuns[0].id);
  assert.equal(llmName, 'openai/gpt-5.6-terra');
  assert.equal(tab(mock, 'Errors').rows.length, 0);
});

test('running again the same day does not duplicate jobs (dedupe via the sheet)', async () => {
  const { sim, mock } = setup();
  await sim.run(IDS.main, { trigger: 'Run Manually' });
  const before = tab(mock, 'Jobs').rows.length;
  await sim.run(IDS.main, { trigger: 'Every Weekday 09:00' });
  assert.equal(tab(mock, 'Jobs').rows.length, before, 'no new rows on the second run');
  const runs = tab(mock, 'Runs').rows;
  assert.equal(runs.length, 2);
  assert.equal(runs[1][4], 'No new matching jobs');
  assert.equal(runs[1][6], 4, 'all four previously tracked jobs recognised');
});

test('AI hallucination is caught and repaired automatically', async () => {
  const { sim, mock, llm } = setup({ llm: { hallucinateFor: ['AI Automation Engineer (n8n & LLM Workflows)'] } });
  await sim.run(IDS.main, { trigger: 'Run Manually' });

  const tailorCalls = llm.calls.filter((c) => c.schemaName === 'tailored_resume');
  assert.equal(tailorCalls.length, 3, 'one extra repair call');
  const repair = tailorCalls.find((c) => c.user.includes('failed automated checks'));
  assert.match(repair.user, /Employer "Google DeepMind" does not appear in the master resume/);
  assert.match(repair.user, /The number "47" is not in the master resume/);
  assert.match(repair.user, /Skill "Kubernetes" is not evidenced/);

  const doc = [...mock.state.docs.values()].find((d) => d.title.includes('Northwind'));
  assert.ok(!doc.text.includes('DeepMind'), 'invented employer never reaches the document');
  assert.ok(!doc.text.includes('47%'));
  const row = tab(mock, 'Jobs').rows.find((r) => r[0] === '4087412201');
  assert.equal(row[col('Status')], 'Resume Ready');
});

test('a job whose resume keeps failing validation is marked "Resume Failed" and the run continues', async () => {
  const { sim, mock } = setup({ llm: { alwaysHallucinateFor: ['AI Automation Engineer (n8n & LLM Workflows)'] } });
  await sim.run(IDS.main, { trigger: 'Run Manually' });

  const rows = tab(mock, 'Jobs').rows;
  const failed = rows.find((r) => r[0] === '4087412201');
  assert.equal(failed[col('Status')], 'Resume Failed');
  assert.equal(failed[col('Resume URL')], '');
  assert.match(failed[col('Notes')], /failed at validating the AI output: Tailored resume failed validation after 2 attempt\(s\)/);
  const ok = rows.find((r) => r[0] === '4087412202');
  assert.equal(ok[col('Status')], 'Resume Ready', 'other jobs still processed');
  assert.equal(mock.state.docs.size, 1);
  const run = tab(mock, 'Runs').rows[0];
  assert.equal(run[4], 'Completed with 1 resume failure(s)');
  assert.equal(run[11], 1);
});

test('transient OpenAI 429s are retried transparently', async () => {
  const { sim, mock } = setup({ mock: { openaiTransientFailures: 2 } });
  await sim.run(IDS.main, { trigger: 'Run Manually' });
  const llmCalls = calls(sim, /api\.openai\.com/);
  assert.equal(llmCalls.filter((c) => c.attempt > 1).length, 2, 'two retried attempts');
  assert.equal(tab(mock, 'Jobs').rows.filter((r) => r[col('Status')] === 'Resume Ready').length, 2);
});

test('an Apify run failure stops the pipeline and is logged by the error workflow', async () => {
  const { sim, mock, llm } = setup({ mock: { apify: { pollsUntilDone: 1, finalStatus: 'FAILED' } } });
  await assert.rejects(sim.run(IDS.main, { trigger: 'Run Manually' }), /Apify run \w+ ended with status FAILED \(The Actor process was killed: out of memory\)/);
  assert.equal(llm.calls.length, 0, 'no LLM spend after a failed scrape');
  assert.equal(tab(mock, 'Jobs').rows.length, 2, 'no rows added');
  const errors = tab(mock, 'Errors').rows;
  assert.equal(errors.length, 1);
  const [timestamp, workflow, executionId, executionUrl, failedNode, mode, message] = errors[0];
  assert.match(timestamp, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(workflow, '01 · Job Pipeline (Scheduler)');
  assert.ok(executionId);
  assert.match(executionUrl, /executions/);
  assert.equal(failedNode, 'Scrape LinkedIn Jobs');
  assert.equal(mode, 'trigger');
  assert.match(message, /FAILED/);
});

test('an Apify run that never finishes times out with a clear message', async () => {
  const { sim } = setup({ env: { APIFY_MAX_WAIT_SECONDS: '120' }, mock: { apify: { pollsUntilDone: 99, finalStatus: 'SUCCEEDED' } } });
  await assert.rejects(sim.run(IDS.main, { trigger: 'Run Manually' }), /still RUNNING after 2 minute\(s\)/);
});

test('an empty scrape result is handled gracefully', async () => {
  const { sim, mock, llm } = setup({ mock: { jobs: [] } });
  await sim.run(IDS.main, { trigger: 'Run Manually' });
  assert.equal(llm.calls.length, 0);
  assert.equal(tab(mock, 'Jobs').rows.length, 2);
  const run = tab(mock, 'Runs').rows[0];
  assert.equal(run[4], 'No new matching jobs');
  assert.equal(run[5], 0);
});

test('Gemini provider uses generateContent with a JSON schema', async () => {
  const { sim, mock } = setup({ env: { LLM_PROVIDER: 'gemini', GEMINI_MODEL: 'gemini-3.6-flash', GEMINI_API_KEY: 'g-test' } });
  await sim.run(IDS.main, { trigger: 'Run Manually' });
  assert.equal(mock.state.openaiCalls, 0);
  assert.equal(mock.state.geminiCalls, 4);
  const call = calls(sim, /generativelanguage/)[0];
  assert.equal(call.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent');
  assert.equal(call.credential, 'Gemini API Key');
  assert.equal(tab(mock, 'Runs').rows[0][14], 'gemini/gemini-3.6-flash');
});

test('invalid configuration fails fast before any API spend', async () => {
  const { sim, mock } = setup({ env: { JOB_KEYWORDS: '', GOOGLE_SHEET_ID: 'not-an-id', LLM_PROVIDER: 'claude', MIN_MATCH_SCORE: '150' } });
  await assert.rejects(sim.run(IDS.main, { trigger: 'Run Manually' }), (err) => {
    assert.match(err.message, /JOB_KEYWORDS is required/);
    assert.match(err.message, /GOOGLE_SHEET_ID does not look like a Google file ID/);
    assert.match(err.message, /LLM_PROVIDER must be one of: openai, gemini/);
    assert.match(err.message, /MIN_MATCH_SCORE must be a whole number between 0 and 100/);
    return true;
  });
  assert.equal(mock.state.apifyRuns.length, 0);
  // The only HTTP traffic is the error workflow trying to log to the (invalid) sheet.
  assert.ok(sim.httpCalls.every((c) => c.node === 'Append to Errors Tab'));
});

test('scraped text that looks like a spreadsheet formula is neutralised', async () => {
  const { linkedinJobs } = await import('./fixtures/linkedin-jobs.mjs');
  const jobs = linkedinJobs();
  jobs[1].companyName = '=HYPERLINK("http://evil.example","Brightpath Labs")';
  const { sim, mock } = setup({ mock: { jobs } });
  await sim.run(IDS.main, { trigger: 'Run Manually' });
  const row = tab(mock, 'Jobs').rows.find((r) => r[0] === '4087412202');
  assert.ok(row[col('Company')].startsWith("'="));
});
