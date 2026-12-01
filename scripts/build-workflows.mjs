#!/usr/bin/env node
/**
 * Builds the importable n8n workflow JSON files in workflows/ from the Code-node
 * sources in src/code. Keeping the JavaScript in real files makes it reviewable
 * and testable; this script inlines shared snippets (`// @include name`) and
 * wires nodes, credentials, retries, error outputs and workflow settings.
 *
 *   node scripts/build-workflows.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'workflows');

export const IDS = {
  setup: 'jaSetupSheet0001',
  main: 'jaMainPipeline01',
  scrape: 'jaScrapeJobs0001',
  tailor: 'jaTailorResume01',
  llm: 'jaLlmGateway0001',
  errors: 'jaErrorHandler01',
};

export const CREDENTIALS = {
  apify: { type: 'httpHeaderAuth', id: 'jaCredApify00001', name: 'Apify API Token' },
  openai: { type: 'httpHeaderAuth', id: 'jaCredOpenAI0001', name: 'OpenAI API Key' },
  gemini: { type: 'httpHeaderAuth', id: 'jaCredGemini0001', name: 'Gemini API Key' },
  sheets: { type: 'googleSheetsOAuth2Api', id: 'jaCredGSheets001', name: 'Google Sheets account' },
  docs: { type: 'googleDocsOAuth2Api', id: 'jaCredGDocs00001', name: 'Google Docs account' },
};

// ---------------------------------------------------------------- helpers
function loadCode(file) {
  let src = fs.readFileSync(path.join(ROOT, 'src', 'code', file), 'utf8');
  src = src.replace(/^\/\/ @include ([\w-]+)\s*$/gm, (_, name) => fs.readFileSync(path.join(ROOT, 'src', 'shared', `${name}.js`), 'utf8').trim());
  return src.trim() + '\n';
}

const nodeId = (wf, name) => {
  const h = crypto.createHash('sha1').update(`${wf}:${name}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const RETRY = { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 };

function code(name, file, position, extra = {}) {
  return { name, type: 'n8n-nodes-base.code', typeVersion: 2, position, parameters: { jsCode: loadCode(file) }, ...extra };
}

function inlineCode(name, js, position, extra = {}) {
  return { name, type: 'n8n-nodes-base.code', typeVersion: 2, position, parameters: { jsCode: js.trim() + '\n' }, ...extra };
}

function http(name, { method = 'GET', url, cred, query, body, timeout = 60000 }, position, extra = {}) {
  const c = CREDENTIALS[cred];
  const parameters = { method, url };
  if (c.type === 'httpHeaderAuth') {
    parameters.authentication = 'genericCredentialType';
    parameters.genericAuthType = 'httpHeaderAuth';
  } else {
    parameters.authentication = 'predefinedCredentialType';
    parameters.nodeCredentialType = c.type;
  }
  if (query) {
    parameters.sendQuery = true;
    parameters.queryParameters = { parameters: Object.entries(query).map(([n, v]) => ({ name: n, value: v })) };
  }
  if (body) {
    parameters.sendBody = true;
    parameters.specifyBody = 'json';
    parameters.jsonBody = body;
  }
  parameters.options = { timeout };
  return {
    name,
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2,
    position,
    parameters,
    credentials: { [c.type]: { id: c.id, name: c.name } },
    ...RETRY,
    ...extra,
  };
}

function executeWorkflow(name, workflowId, mode, position, extra = {}) {
  return {
    name,
    type: 'n8n-nodes-base.executeWorkflow',
    typeVersion: 1.2,
    position,
    parameters: {
      source: 'database',
      workflowId: { __rl: true, value: workflowId, mode: 'id' },
      mode,
      options: { waitForSubWorkflow: true },
    },
    ...extra,
  };
}

function ifNode(name, leftValue, operator, rightValue, position) {
  return {
    name,
    type: 'n8n-nodes-base.if',
    typeVersion: 2,
    position,
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
        conditions: [{ id: nodeId('if', name), leftValue, rightValue, operator }],
        combinator: 'and',
      },
      options: {},
    },
  };
}

const IS_TRUE = { type: 'boolean', operation: 'true', singleValue: true };

const subTrigger = (name, position) => ({
  name,
  type: 'n8n-nodes-base.executeWorkflowTrigger',
  typeVersion: 1.1,
  position,
  parameters: { inputSource: 'passthrough' },
});

/** connections: [from, to, fromOutput=0] */
function workflow(key, name, description, nodes, links, settings = {}) {
  const connections = {};
  for (const [from, to, output = 0] of links) {
    if (!nodes.find((n) => n.name === from)) throw new Error(`${name}: unknown node "${from}"`);
    if (!nodes.find((n) => n.name === to)) throw new Error(`${name}: unknown node "${to}"`);
    connections[from] ??= { main: [] };
    while (connections[from].main.length <= output) connections[from].main.push([]);
    connections[from].main[output].push({ node: to, type: 'main', index: 0 });
  }
  return {
    id: IDS[key],
    name,
    active: false,
    nodes: nodes.map((n) => ({ id: nodeId(key, n.name), ...n })),
    connections,
    settings: {
      executionOrder: 'v1',
      saveManualExecutions: true,
      saveDataErrorExecution: 'all',
      saveDataSuccessExecution: 'all',
      saveExecutionProgress: true,
      callerPolicy: 'workflowsFromSameOwner',
      ...settings,
    },
    pinData: {},
    meta: { templateCredsSetupCompleted: false, description, author: 'Parth Somani' },
    tags: [],
  };
}

const sheetsUrl = (sheetExpr, suffix) => `={{ 'https://sheets.googleapis.com/v4/spreadsheets/' + ${sheetExpr} + '${suffix}' }}`;

// ---------------------------------------------------------------- 01 · Job Pipeline
const CFG = "$('Load Config').first().json";
const main = workflow(
  'main',
  '01 · Job Pipeline (Scheduler)',
  'Scrapes LinkedIn jobs via Apify, filters and ranks them, tailors resumes with an LLM into Google Docs, and tracks everything in Google Sheets.',
  [
    { name: 'Every Weekday 09:00', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [0, 0], parameters: { rule: { interval: [{ field: 'cronExpression', expression: '0 9 * * 1-5' }] } } },
    { name: 'Run Manually', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 200], parameters: {} },
    code('Load Config', 'main/load-config.js', [240, 100]),
    http('Get Master Resume', { url: `={{ 'https://docs.googleapis.com/v1/documents/' + $json.google.masterResumeDocId }}`, cred: 'docs' }, [480, 100]),
    code('Extract Master Resume', 'main/extract-master-resume.js', [720, 100]),
    inlineCode('Prepare Scrape Input', '// Hand the validated config to the scraping sub-workflow.\nreturn [{ json: $(\'Load Config\').first().json }];', [960, 100]),
    executeWorkflow('Scrape LinkedIn Jobs', IDS.scrape, 'once', [1200, 100], { alwaysOutputData: true }),
    http('Read Tracked Job IDs', { url: sheetsUrl(`${CFG}.google.sheetId`, "/values/' + encodeURIComponent('Jobs!A2:A') + '"), cred: 'sheets' }, [1440, 100], { executeOnce: true }),
    code('Score & Rank Jobs', 'main/score-jobs.js', [1680, 100]),
    ifNode('Any Qualified Jobs?', '={{ $json.stats.qualified }}', { type: 'number', operation: 'gt' }, 0, [1920, 100]),
    code('Split Selected Jobs', 'main/split-selected.js', [2160, 0]),
    executeWorkflow('Tailor Resume per Job', IDS.tailor, 'each', [2400, 0]),
    code('Build Sheet Rows', 'main/build-sheet-rows.js', [2640, 0]),
    http('Append Jobs to Sheet', {
      method: 'POST',
      url: sheetsUrl(`${CFG}.google.sheetId`, "/values/' + encodeURIComponent('Jobs!A1') + ':append"),
      cred: 'sheets',
      query: { valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS' },
      body: '={{ JSON.stringify({ values: $json.values }) }}',
    }, [2880, 0]),
    code('Run Summary', 'main/run-summary.js', [3120, 120]),
    http('Log Run to Sheet', {
      method: 'POST',
      url: sheetsUrl(`${CFG}.google.sheetId`, "/values/' + encodeURIComponent('Runs!A1') + ':append"),
      cred: 'sheets',
      query: { valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS' },
      body: '={{ JSON.stringify({ values: $json.values }) }}',
    }, [3360, 120]),
  ],
  [
    ['Every Weekday 09:00', 'Load Config'],
    ['Run Manually', 'Load Config'],
    ['Load Config', 'Get Master Resume'],
    ['Get Master Resume', 'Extract Master Resume'],
    ['Extract Master Resume', 'Prepare Scrape Input'],
    ['Prepare Scrape Input', 'Scrape LinkedIn Jobs'],
    ['Scrape LinkedIn Jobs', 'Read Tracked Job IDs'],
    ['Read Tracked Job IDs', 'Score & Rank Jobs'],
    ['Score & Rank Jobs', 'Any Qualified Jobs?'],
    ['Any Qualified Jobs?', 'Split Selected Jobs', 0],
    ['Any Qualified Jobs?', 'Run Summary', 1],
    ['Split Selected Jobs', 'Tailor Resume per Job'],
    ['Tailor Resume per Job', 'Build Sheet Rows'],
    ['Build Sheet Rows', 'Append Jobs to Sheet'],
    ['Append Jobs to Sheet', 'Run Summary'],
    ['Run Summary', 'Log Run to Sheet'],
  ],
  { errorWorkflow: IDS.errors, timezone: 'DEFAULT', executionTimeout: 7200 },
);

// ---------------------------------------------------------------- 02 · Scrape
const scrape = workflow(
  'scrape',
  '02 · Scrape LinkedIn Jobs (Apify)',
  'Starts the Apify LinkedIn jobs actor, long-polls the run until it finishes, downloads the dataset and normalizes the jobs.',
  [
    subTrigger('When Called by Pipeline', [0, 100]),
    code('Build Apify Input', 'scrape/build-apify-input.js', [240, 100]),
    http('Start Apify Run', {
      method: 'POST',
      url: `={{ 'https://api.apify.com/v2/acts/' + $json.actorId + '/runs' }}`,
      cred: 'apify',
      body: '={{ JSON.stringify($json.input) }}',
      timeout: 60000,
    }, [480, 100]),
    http('Wait for Run (long poll)', {
      url: `={{ 'https://api.apify.com/v2/actor-runs/' + ($json.runId || $json.data.id) }}`,
      cred: 'apify',
      query: { waitForFinish: '60' },
      timeout: 90000,
    }, [720, 100]),
    code('Check Run Status', 'scrape/check-run-status.js', [960, 100]),
    ifNode('Run Finished?', '={{ $json.done }}', IS_TRUE, '', [1200, 100]),
    http('Download Dataset Items', {
      url: `={{ 'https://api.apify.com/v2/datasets/' + $json.datasetId + '/items' }}`,
      cred: 'apify',
      query: { clean: 'true', format: 'json', limit: '5000' },
      timeout: 120000,
    }, [1440, 0], { alwaysOutputData: true }),
    code('Normalize Jobs', 'scrape/normalize-jobs.js', [1680, 0]),
  ],
  [
    ['When Called by Pipeline', 'Build Apify Input'],
    ['Build Apify Input', 'Start Apify Run'],
    ['Start Apify Run', 'Wait for Run (long poll)'],
    ['Wait for Run (long poll)', 'Check Run Status'],
    ['Check Run Status', 'Run Finished?'],
    ['Run Finished?', 'Download Dataset Items', 0],
    ['Run Finished?', 'Wait for Run (long poll)', 1],
    ['Download Dataset Items', 'Normalize Jobs'],
  ],
  { errorWorkflow: IDS.errors },
);

// ---------------------------------------------------------------- 03 · Tailor Resume
const ERR = { onError: 'continueErrorOutput' };
const tailor = workflow(
  'tailor',
  '03 · Tailor Resume (AI Agent → Google Docs)',
  'Two-step AI agent: analyze the job posting, tailor the master resume, validate it against the master resume (with one self-repair round), then write an ATS-friendly Google Doc.',
  [
    subTrigger('When Called by Pipeline', [0, 200]),
    ifNode('Needs Resume?', '={{ $json.action }}', { type: 'string', operation: 'equals' }, 'tailor', [220, 200]),
    code('Shortlist Result', 'tailor/shortlist-result.js', [460, 420]),
    code('Build JD Analysis Request', 'tailor/build-analysis-request.js', [460, 100]),
    executeWorkflow('LLM: Analyze Job', IDS.llm, 'once', [700, 100], { ...ERR, retryOnFail: true, maxTries: 2, waitBetweenTries: 5000 }),
    code('Build Tailoring Request', 'tailor/build-tailor-request.js', [940, 0]),
    executeWorkflow('LLM: Tailor Resume', IDS.llm, 'once', [1180, 0], { ...ERR, retryOnFail: true, maxTries: 2, waitBetweenTries: 5000 }),
    code('Validate Tailored Resume', 'tailor/validate-resume.js', [1420, 0], ERR),
    ifNode('Resume Valid?', '={{ $json.valid }}', IS_TRUE, '', [1660, 0]),
    code('Build Repair Request', 'tailor/build-repair-request.js', [1900, 180]),
    executeWorkflow('LLM: Repair Resume', IDS.llm, 'once', [2140, 180], { ...ERR, retryOnFail: true, maxTries: 2, waitBetweenTries: 5000 }),
    code('Build Google Doc', 'tailor/build-doc-requests.js', [1900, -120]),
    http('Create Google Doc', {
      method: 'POST',
      url: 'https://docs.googleapis.com/v1/documents',
      cred: 'docs',
      body: '={{ JSON.stringify({ title: $json.title }) }}',
    }, [2140, -120], ERR),
    http('Write Resume Content', {
      method: 'POST',
      url: `={{ 'https://docs.googleapis.com/v1/documents/' + $json.documentId + ':batchUpdate' }}`,
      cred: 'docs',
      body: `={{ JSON.stringify({ requests: $('Build Google Doc').first().json.requests }) }}`,
    }, [2380, -120], ERR),
    code('Resume Ready', 'tailor/resume-ready-result.js', [2620, -120]),
    code('Resume Failed', 'tailor/failure-result.js', [2620, 300]),
  ],
  [
    ['When Called by Pipeline', 'Needs Resume?'],
    ['Needs Resume?', 'Build JD Analysis Request', 0],
    ['Needs Resume?', 'Shortlist Result', 1],
    ['Build JD Analysis Request', 'LLM: Analyze Job'],
    ['LLM: Analyze Job', 'Build Tailoring Request', 0],
    ['LLM: Analyze Job', 'Resume Failed', 1],
    ['Build Tailoring Request', 'LLM: Tailor Resume'],
    ['LLM: Tailor Resume', 'Validate Tailored Resume', 0],
    ['LLM: Tailor Resume', 'Resume Failed', 1],
    ['Validate Tailored Resume', 'Resume Valid?', 0],
    ['Validate Tailored Resume', 'Resume Failed', 1],
    ['Resume Valid?', 'Build Google Doc', 0],
    ['Resume Valid?', 'Build Repair Request', 1],
    ['Build Repair Request', 'LLM: Repair Resume'],
    ['LLM: Repair Resume', 'Validate Tailored Resume', 0],
    ['LLM: Repair Resume', 'Resume Failed', 1],
    ['Build Google Doc', 'Create Google Doc'],
    ['Create Google Doc', 'Write Resume Content', 0],
    ['Create Google Doc', 'Resume Failed', 1],
    ['Write Resume Content', 'Resume Ready', 0],
    ['Write Resume Content', 'Resume Failed', 1],
  ],
);

// ---------------------------------------------------------------- 04 · LLM Gateway
const llm = workflow(
  'llm',
  '04 · LLM Gateway (OpenAI / Gemini)',
  'Provider-agnostic structured-output call: OpenAI Responses API or Gemini generateContent, with retries and JSON validation.',
  [
    subTrigger('When Called by Pipeline', [0, 100]),
    code('Prepare LLM Request', 'llm/prepare-request.js', [240, 100]),
    ifNode('Use OpenAI?', '={{ $json.provider }}', { type: 'string', operation: 'equals' }, 'openai', [480, 100]),
    http('OpenAI Responses API', {
      method: 'POST',
      url: 'https://api.openai.com/v1/responses',
      cred: 'openai',
      body: '={{ JSON.stringify($json.openaiBody) }}',
      timeout: 240000,
    }, [720, 0]),
    http('Gemini generateContent', {
      method: 'POST',
      url: `={{ 'https://generativelanguage.googleapis.com/v1beta/models/' + $json.model + ':generateContent' }}`,
      cred: 'gemini',
      body: '={{ JSON.stringify($json.geminiBody) }}',
      timeout: 240000,
    }, [720, 200]),
    code('Parse LLM Response', 'llm/parse-response.js', [960, 100]),
  ],
  [
    ['When Called by Pipeline', 'Prepare LLM Request'],
    ['Prepare LLM Request', 'Use OpenAI?'],
    ['Use OpenAI?', 'OpenAI Responses API', 0],
    ['Use OpenAI?', 'Gemini generateContent', 1],
    ['OpenAI Responses API', 'Parse LLM Response'],
    ['Gemini generateContent', 'Parse LLM Response'],
  ],
);

// ---------------------------------------------------------------- 00 · Setup & Health Check
const SETUP = "$('Load Setup Config').first().json";
const setup = workflow(
  'setup',
  '00 · Setup & Health Check',
  'Run once after import: creates the Jobs/Runs/Errors tabs with headers, dropdowns and formatting, and verifies Google Docs, Apify and LLM access.',
  [
    { name: 'Run Setup', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 100], parameters: {} },
    code('Load Setup Config', 'setup/load-setup-config.js', [220, 100]),
    http('Get Spreadsheet', { url: sheetsUrl('$json.sheetId', ''), cred: 'sheets', query: { fields: 'sheets.properties' } }, [440, 100]),
    code('Plan Sheet Tabs', 'setup/plan-tabs.js', [660, 100]),
    ifNode('Tabs Missing?', '={{ $json.needsTabs }}', IS_TRUE, '', [880, 100]),
    http('Create Missing Tabs', {
      method: 'POST',
      url: sheetsUrl(`${SETUP}.sheetId`, ':batchUpdate'),
      cred: 'sheets',
      body: '={{ JSON.stringify({ requests: $json.requests }) }}',
    }, [1100, 0]),
    http('Refresh Spreadsheet', { url: sheetsUrl(`${SETUP}.sheetId`, ''), cred: 'sheets', query: { fields: 'sheets.properties' } }, [1320, 100], { executeOnce: true }),
    code('Build Header & Format Requests', 'setup/build-format-requests.js', [1540, 100]),
    http('Write Headers', {
      method: 'POST',
      url: sheetsUrl(`${SETUP}.sheetId`, '/values:batchUpdate'),
      cred: 'sheets',
      body: "={{ JSON.stringify({ valueInputOption: 'RAW', data: $json.headerData }) }}",
    }, [1760, 100]),
    http('Apply Formatting', {
      method: 'POST',
      url: sheetsUrl(`${SETUP}.sheetId`, ':batchUpdate'),
      cred: 'sheets',
      body: "={{ JSON.stringify({ requests: $('Build Header & Format Requests').first().json.requests }) }}",
    }, [1980, 100]),
    http('Get Master Resume Doc', { url: `={{ 'https://docs.googleapis.com/v1/documents/' + ${SETUP}.masterResumeDocId }}`, cred: 'docs' }, [2200, 100]),
    code('Check Master Resume', 'main/extract-master-resume.js', [2420, 100]),
    http('Check Apify Token', { url: 'https://api.apify.com/v2/users/me', cred: 'apify' }, [2640, 100]),
    code('Build LLM Check', 'setup/build-llm-check.js', [2860, 100]),
    executeWorkflow('LLM Check', IDS.llm, 'once', [3080, 100]),
    code('Setup Report', 'setup/setup-report.js', [3300, 100]),
  ],
  [
    ['Run Setup', 'Load Setup Config'],
    ['Load Setup Config', 'Get Spreadsheet'],
    ['Get Spreadsheet', 'Plan Sheet Tabs'],
    ['Plan Sheet Tabs', 'Tabs Missing?'],
    ['Tabs Missing?', 'Create Missing Tabs', 0],
    ['Tabs Missing?', 'Refresh Spreadsheet', 1],
    ['Create Missing Tabs', 'Refresh Spreadsheet'],
    ['Refresh Spreadsheet', 'Build Header & Format Requests'],
    ['Build Header & Format Requests', 'Write Headers'],
    ['Write Headers', 'Apply Formatting'],
    ['Apply Formatting', 'Get Master Resume Doc'],
    ['Get Master Resume Doc', 'Check Master Resume'],
    ['Check Master Resume', 'Check Apify Token'],
    ['Check Apify Token', 'Build LLM Check'],
    ['Build LLM Check', 'LLM Check'],
    ['LLM Check', 'Setup Report'],
  ],
  { errorWorkflow: IDS.errors },
);

// ---------------------------------------------------------------- 05 · Error Handler
const errors = workflow(
  'errors',
  '05 · Error Handler (Monitoring)',
  'Error workflow for the pipeline: logs every failed execution to the Errors tab of the tracking sheet and to the n8n logs.',
  [
    { name: 'On Workflow Error', type: 'n8n-nodes-base.errorTrigger', typeVersion: 1, position: [0, 100], parameters: {} },
    code('Format Error Report', 'errors/format-error.js', [240, 100]),
    http('Append to Errors Tab', {
      method: 'POST',
      url: `={{ 'https://sheets.googleapis.com/v4/spreadsheets/' + $json.sheetId + '/values/' + encodeURIComponent('Errors!A1') + ':append' }}`,
      cred: 'sheets',
      query: { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' },
      body: '={{ JSON.stringify({ values: $json.values }) }}',
    }, [480, 100], { onError: 'continueRegularOutput' }),
  ],
  [
    ['On Workflow Error', 'Format Error Report'],
    ['Format Error Report', 'Append to Errors Tab'],
  ],
);

export const WORKFLOWS = [
  ['00-setup-health-check.json', setup],
  ['01-job-pipeline.json', main],
  ['02-scrape-linkedin-jobs.json', scrape],
  ['03-tailor-resume.json', tailor],
  ['04-llm-gateway.json', llm],
  ['05-error-handler.json', errors],
];

// ---------------------------------------------------------------- credentials (no secrets)
export const CREDENTIALS_FILE = [
  { ...CREDENTIALS.apify, data: { name: 'Authorization', value: '={{ "Bearer " + $env.APIFY_TOKEN }}' } },
  { ...CREDENTIALS.openai, data: { name: 'Authorization', value: '={{ "Bearer " + $env.OPENAI_API_KEY }}' } },
  { ...CREDENTIALS.gemini, data: { name: 'x-goog-api-key', value: '={{ $env.GEMINI_API_KEY }}' } },
  { ...CREDENTIALS.sheets, data: {} },
  { ...CREDENTIALS.docs, data: {} },
].map(({ id, name, type, data }) => ({ id, name, type, data }));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [file, wf] of WORKFLOWS) {
    fs.writeFileSync(path.join(OUT, file), JSON.stringify(wf, null, 2) + '\n');
    console.log(`workflows/${file}  (${wf.nodes.length} nodes)`);
  }
  fs.writeFileSync(path.join(ROOT, 'n8n', 'credentials.json'), JSON.stringify(CREDENTIALS_FILE, null, 2) + '\n');
  console.log('n8n/credentials.json (references environment variables only — no secrets)');
}
