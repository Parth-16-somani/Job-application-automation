/** Unit tests for individual Code nodes, run with the exact code from workflows/. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadWorkflows } from './helpers.mjs';
import { MASTER, masterResumeDoc } from './fixtures/master-resume.mjs';
import { linkedinJobs } from './fixtures/linkedin-jobs.mjs';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const workflows = loadWorkflows();
const codeOf = (wfName, nodeName) => {
  const wf = workflows.find((w) => w.name.startsWith(wfName));
  return wf.nodes.find((n) => n.name === nodeName).parameters.jsCode;
};

/** Execute a Code node with given input items and referenced-node outputs. */
async function runNode(wf, node, { input = [{}], refs = {}, env = {}, runIndex = 0 } = {}) {
  const items = input.map((json) => ({ json }));
  const $ = (name) => {
    if (!(name in refs)) return { isExecuted: false, first: () => { throw new Error(`${name} not executed`); } };
    const arr = (Array.isArray(refs[name]) ? refs[name] : [refs[name]]).map((json) => ({ json }));
    return { isExecuted: true, first: () => arr[0], last: () => arr[arr.length - 1], all: () => arr };
  };
  const scope = {
    $input: { all: () => items, first: () => items[0], last: () => items[items.length - 1] },
    $, $env: env, $runIndex: runIndex, $execution: { id: '7' }, $workflow: {},
    console: { log() {}, error() {}, warn() {} },
  };
  const fn = new AsyncFunction(...Object.keys(scope), codeOf(wf, node));
  return (await fn(...Object.values(scope))).map((i) => i.json);
}

const baseConfig = {
  runId: 'run-test', candidateName: 'Parth Somani',
  search: { keywords: ['AI Automation Engineer'], experienceLevels: ['entry', 'associate'], workTypes: [] },
  filters: { requiredSkills: ['JavaScript', 'C++', 'C#', 'Node.js|nodejs', '.NET'], preferredSkills: [], excludeTitleKeywords: ['senior'], excludeCompanies: [], candidateYears: 2, yearsTolerance: 1, minMatchScore: 0, maxResumesPerRun: 5 },
};
const job = (over) => ({ jobId: String(Math.random()), title: 'AI Automation Engineer', company: 'X', description: '', postedAt: '', seniority: '', workplace: '', applicants: null, ...over });

test('skill matching handles C++, C#, .NET, aliases and word boundaries', async () => {
  const jobs = [
    job({ jobId: 'a', description: 'We use C++ and C# with the .NET platform. Experience with NodeJS.' }),
    job({ jobId: 'b', description: 'Java and Javascripting are not JavaScript skills; plain C and .NETwork are not matches either.' }),
  ];
  const [out] = await runNode('01', 'Score & Rank Jobs', { refs: { 'Load Config': baseConfig, 'Scrape LinkedIn Jobs': jobs, 'Read Tracked Job IDs': {} } });
  const a = out.selected.find((s) => s.job.jobId === 'a').scoring;
  const b = out.selected.find((s) => s.job.jobId === 'b').scoring;
  assert.deepEqual(a.matchedSkills.sort(), ['.NET', 'C#', 'C++', 'Node.js'].sort());
  assert.deepEqual(b.matchedSkills, ['JavaScript'], '"Javascripting" must not match; "JavaScript" does');
  assert.ok(a.score > b.score);
});

test('years-of-experience parsing only counts experience requirements', async () => {
  const jobs = [
    job({ jobId: 'ok', description: 'Company founded 15 years ago. 1-3 years of experience with JavaScript.' }),
    job({ jobId: 'too-senior', description: 'Requires 6+ years of professional experience in backend development.' }),
    job({ jobId: 'range', description: 'Ideal candidate has 3 to 5 years experience.' }),
  ];
  const [out] = await runNode('01', 'Score & Rank Jobs', { refs: { 'Load Config': baseConfig, 'Scrape LinkedIn Jobs': jobs, 'Read Tracked Job IDs': {} } });
  assert.deepEqual(out.selected.map((s) => s.job.jobId).sort(), ['ok', 'range']);
  assert.equal(out.rejected[0].reason, 'Requires 6+ years of experience (you have 2)');
  assert.equal(out.selected.find((s) => s.job.jobId === 'ok').scoring.requiredYears, 1);
});

test('seniority and title exclusions', async () => {
  const jobs = [
    job({ jobId: 'senior-title', title: 'Senior AI Automation Engineer' }),
    job({ jobId: 'director', seniority: 'Director' }),
    job({ jobId: 'unknown-seniority', seniority: 'Not Applicable' }),
  ];
  const [out] = await runNode('01', 'Score & Rank Jobs', { refs: { 'Load Config': baseConfig, 'Scrape LinkedIn Jobs': jobs, 'Read Tracked Job IDs': {} } });
  assert.deepEqual(out.selected.map((s) => s.job.jobId), ['unknown-seniority']);
  assert.deepEqual(out.rejected.map((r) => r.reason), ['Title contains excluded keyword "senior"', 'Seniority "Director" not in EXPERIENCE_LEVELS']);
});

test('normalize maps alternative actor field names and strips HTML', async () => {
  const raw = [{
    jobId: '5550001112', jobUrl: 'https://www.linkedin.com/jobs/view/5550001112/?trk=x', jobTitle: 'Automation Engineer', company: 'Fieldstone',
    descriptionHtml: '<p>Build <b>n8n</b> flows &amp; integrations.</p><ul><li>JavaScript</li><li>REST APIs</li></ul><p>Remote friendly team across India.</p>',
    postedAtTimestamp: Date.UTC(2026, 10, 20), workType: 'Remote', applicantsCount: 'Over 200 applicants',
  }];
  const [j] = await runNode('02', 'Normalize Jobs', { input: raw, refs: { 'Check Run Status': { runId: 'R1' } } });
  assert.equal(j.jobId, '5550001112');
  assert.equal(j.link, 'https://www.linkedin.com/jobs/view/5550001112/');
  assert.equal(j.company, 'Fieldstone');
  assert.match(j.description, /Build n8n flows & integrations\.\n- JavaScript\n- REST APIs/);
  assert.equal(j.postedAt, '2026-11-20');
  assert.equal(j.workplace, 'Remote');
  assert.equal(j.applicants, 200);
  assert.equal(j.apifyRunId, 'R1');
});

test('master resume extraction keeps the header verbatim', async () => {
  const [out] = await runNode('01', 'Extract Master Resume', { input: [masterResumeDoc('doc1')] });
  assert.deepEqual(out.header, MASTER.header);
  assert.match(out.text, /^- Built internal REST APIs/m, 'bullets are marked');
  await assert.rejects(runNode('01', 'Extract Master Resume', { input: [{ title: 'Empty', body: { content: [] } }] }), /only 0 characters/);
});

test('Google Docs requests: every style range points at the right text', async () => {
  const resume = {
    summary: 'Summary text here.',
    skills: [{ category: 'Languages', items: ['JavaScript', 'Python'] }],
    experience: [{ title: 'Software Developer Intern', company: 'Example Labs', location: 'Jaipur, India', dates: 'Jun 2025 – Aug 2025', bullets: ['First bullet — with an en dash and ₹ sign 😀', 'Second bullet'] }],
    projects: [{ name: 'AI-Powered Document Editor', technologies: 'React, Node.js', bullets: ['Built it.'] }],
    education: [{ degree: 'B.Tech', institution: 'Example Institute of Technology', dates: '2022 – 2026', details: '' }],
    certifications: [],
  };
  const ctx = { candidateName: 'Parth Somani', job: { title: 'Engineer', company: 'Acme' }, masterResume: { header: MASTER.header } };
  const [out] = await runNode('03', 'Build Google Doc', { input: [{ resume }], refs: { 'When Called by Pipeline': ctx } });
  const text = out.text;
  const at = (r) => text.slice(r.startIndex - 1, r.endIndex - 1);

  for (const r of out.requests.slice(1)) {
    const range = Object.values(r)[0].range;
    assert.ok(range.startIndex >= 1 && range.endIndex <= text.length + 1 && range.endIndex > range.startIndex, JSON.stringify(range));
  }
  const headings = out.requests.filter((r) => r.updateParagraphStyle?.paragraphStyle?.namedStyleType === 'HEADING_2').map((r) => at(r.updateParagraphStyle.range).trim());
  assert.deepEqual(headings, ['SUMMARY', 'SKILLS', 'EXPERIENCE', 'PROJECTS', 'EDUCATION']);
  const bold = out.requests.filter((r) => r.updateTextStyle?.fields === 'bold').map((r) => at(r.updateTextStyle.range));
  assert.ok(bold.includes('Languages: '));
  assert.ok(bold.includes('Software Developer Intern — Example Labs'));
  assert.ok(bold.includes('AI-Powered Document Editor'));
  assert.ok(bold.includes('B.Tech'));
  const bullets = out.requests.filter((r) => r.createParagraphBullets).map((r) => at(r.createParagraphBullets.range));
  assert.equal(bullets[0], 'First bullet — with an en dash and ₹ sign 😀\nSecond bullet');
  assert.equal(at(out.requests.find((r) => r.updateParagraphStyle?.paragraphStyle?.namedStyleType === 'TITLE').updateParagraphStyle.range), 'Parth Somani\n');
  assert.match(out.title, /^Parth Somani — Engineer — Acme \(\d{4}-\d{2}-\d{2}\)$/);
});

test('LLM response parser surfaces refusals, truncation and bad JSON', async () => {
  const req = { provider: 'openai', model: 'm', task: 't', startedAt: Date.now() };
  const ok = (text) => ({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }], usage: {} });
  const [parsed] = await runNode('04', 'Parse LLM Response', { input: [ok('```json\n{"a":1}\n```')], refs: { 'Prepare LLM Request': req } });
  assert.deepEqual(parsed.data, { a: 1 });
  await assert.rejects(runNode('04', 'Parse LLM Response', { input: [{ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'No.' }] }] }], refs: { 'Prepare LLM Request': req } }), /refused/);
  await assert.rejects(runNode('04', 'Parse LLM Response', { input: [{ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }], refs: { 'Prepare LLM Request': req } }), /Increase LLM_MAX_OUTPUT_TOKENS/);
  await assert.rejects(runNode('04', 'Parse LLM Response', { input: [ok('{"a":')], refs: { 'Prepare LLM Request': req } }), /invalid JSON/);
  const gem = { ...req, provider: 'gemini' };
  await assert.rejects(runNode('04', 'Parse LLM Response', { input: [{ candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] }], refs: { 'Prepare LLM Request': gem } }), /finishReason=SAFETY/);
  await assert.rejects(runNode('04', 'Parse LLM Response', { input: [{ promptFeedback: { blockReason: 'OTHER' } }], refs: { 'Prepare LLM Request': gem } }), /blocked: OTHER/);
});

test('Apify input builds one LinkedIn URL per keyword × location', async () => {
  const cfg = {
    search: { keywords: ['n8n Developer', 'AI Engineer'], locations: ['Jaipur', 'Remote'], datePostedParam: 'r86400', experienceParam: '2', workTypeParam: '', maxJobsPerSearch: 25 },
    apify: { actorId: 'curious_coder~linkedin-jobs-scraper', maxWaitSeconds: 600, inputOverrides: { scrapeCompany: true } },
  };
  const [out] = await runNode('02', 'Build Apify Input', { input: [cfg] });
  assert.equal(out.input.urls.length, 4);
  assert.equal(out.input.urls[1], 'https://www.linkedin.com/jobs/search/?keywords=n8n+Developer&location=Remote&f_TPR=r86400&f_E=2&sortBy=DD');
  assert.equal(out.input.scrapeCompany, true, 'APIFY_INPUT_OVERRIDES win');
  assert.equal(out.maxPolls, 10);
});

test('fixture sanity: the realistic dataset parses', () => {
  assert.equal(linkedinJobs().length, 10);
});
