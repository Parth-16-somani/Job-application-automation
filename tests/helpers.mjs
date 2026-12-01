import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Simulator } from './sim/engine.mjs';
import { createMockApis } from './sim/mock-apis.mjs';
import { createFakeLlm } from './sim/fake-llm.mjs';
import { linkedinJobs } from './fixtures/linkedin-jobs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WORKFLOW_DIR = path.join(ROOT, 'workflows');

export function loadWorkflows() {
  return fs
    .readdirSync(WORKFLOW_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(WORKFLOW_DIR, f), 'utf8')));
}

export const IDS = {
  setup: 'jaSetupSheet0001',
  main: 'jaMainPipeline01',
  scrape: 'jaScrapeJobs0001',
  tailor: 'jaTailorResume01',
  llm: 'jaLlmGateway0001',
  errors: 'jaErrorHandler01',
};

/** Environment used by the tests — mirrors .env.example with test IDs. */
export function testEnv(mock, overrides = {}) {
  return {
    GOOGLE_SHEET_ID: mock.sheetId,
    MASTER_RESUME_DOC_ID: mock.masterDocId,
    CANDIDATE_NAME: 'Parth Somani',
    JOB_KEYWORDS: 'AI Automation Engineer;Full Stack Developer;Generative AI Engineer',
    JOB_LOCATIONS: 'India',
    DATE_POSTED: 'pastWeek',
    EXPERIENCE_LEVELS: 'internship,entry,associate',
    WORK_TYPES: 'remote,hybrid,onsite',
    MAX_JOBS_PER_SEARCH: '50',
    REQUIRED_SKILLS: 'JavaScript,Node.js,React,n8n,LLM,REST API,Google Sheets API',
    PREFERRED_SKILLS: 'Apify,OpenAI,Gemini,Prompt Engineering,Express,SQLite',
    EXCLUDE_TITLE_KEYWORDS: 'senior,staff,principal,lead',
    EXCLUDE_COMPANIES: 'Acme Staffing',
    CANDIDATE_YEARS_EXPERIENCE: '1',
    MIN_MATCH_SCORE: '50',
    MAX_RESUMES_PER_RUN: '2',
    LLM_PROVIDER: 'openai',
    OPENAI_MODEL: 'gpt-5.6-terra',
    APIFY_TOKEN: 'apify_api_test',
    OPENAI_API_KEY: 'sk-test',
    ...overrides,
  };
}

/** Build a simulator wired to mocks. */
export function setup({ env = {}, mock: mockOptions = {}, llm: llmOptions = {} } = {}) {
  const llm = createFakeLlm(llmOptions);
  const mock = createMockApis({ jobs: linkedinJobs(), trackedJobIds: ['4087412207'], llm, ...mockOptions });
  const sim = new Simulator({ workflows: loadWorkflows(), env: testEnv(mock, env), http: mock.http });
  return { sim, mock, llm };
}

export const tab = (mock, name) => mock.state.sheet.tabs.get(name);
export const calls = (sim, pattern) => sim.httpCalls.filter((c) => pattern.test(`${c.method} ${c.url}`));
