// Load Config — reads settings from environment variables and validates them.
// Fails fast with a readable list of problems so a misconfigured run never
// spends Apify or LLM credits. Secrets (API keys) are NOT read here; they live
// in n8n credentials that reference $env, so they never appear in execution data.

// @include settings
const env = readSettings();
const problems = [];

const str = (key, fallback = '') => String(env[key] ?? fallback).trim();
const list = (key, sep = ',') => str(key).split(sep).map((s) => s.trim()).filter(Boolean);

function int(key, fallback, min, max) {
  const raw = str(key);
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    problems.push(`${key} must be a whole number between ${min} and ${max} (got "${raw}")`);
    return fallback;
  }
  return n;
}

function num(key, fallback, min, max) {
  const raw = str(key);
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) {
    problems.push(`${key} must be a number between ${min} and ${max} (got "${raw}")`);
    return fallback;
  }
  return n;
}

function oneOf(key, fallback, allowed) {
  const raw = str(key, fallback);
  if (!allowed.includes(raw)) {
    problems.push(`${key} must be one of: ${allowed.join(', ')} (got "${raw}")`);
    return fallback;
  }
  return raw;
}

function mapped(key, table) {
  const values = list(key).map((v) => v.toLowerCase());
  const unknown = values.filter((v) => !(v in table));
  if (unknown.length) problems.push(`${key} has unknown value(s): ${unknown.join(', ')}. Allowed: ${Object.keys(table).join(', ')}`);
  return values.filter((v) => v in table);
}

function googleId(key) {
  const v = str(key);
  if (!v) problems.push(`${key} is required`);
  else if (!/^[A-Za-z0-9_-]{20,}$/.test(v)) problems.push(`${key} does not look like a Google file ID (copy it from the URL: /d/<ID>/edit)`);
  return v;
}

const EXPERIENCE_LEVELS = { internship: '1', entry: '2', associate: '3', 'mid-senior': '4', director: '5', executive: '6' };
const WORK_TYPES = { onsite: '1', remote: '2', hybrid: '3' };
const DATE_POSTED = { past24h: 'r86400', pastWeek: 'r604800', pastMonth: 'r2592000', any: '' };

const keywords = list('JOB_KEYWORDS', ';');
const locations = list('JOB_LOCATIONS', ';');
if (!keywords.length) problems.push('JOB_KEYWORDS is required (separate several searches with ";")');
if (!locations.length) problems.push('JOB_LOCATIONS is required (separate several locations with ";")');
if (keywords.length * Math.max(1, locations.length) > 20) problems.push('JOB_KEYWORDS × JOB_LOCATIONS creates more than 20 searches; narrow it down');

const requiredSkills = list('REQUIRED_SKILLS');
if (!requiredSkills.length) problems.push('REQUIRED_SKILLS is required (comma-separated skills you have, used for matching)');

let inputOverrides = {};
const overridesRaw = str('APIFY_INPUT_OVERRIDES');
if (overridesRaw) {
  try {
    inputOverrides = JSON.parse(overridesRaw);
    if (!inputOverrides || typeof inputOverrides !== 'object' || Array.isArray(inputOverrides)) throw new Error('not an object');
  } catch (e) {
    problems.push(`APIFY_INPUT_OVERRIDES must be a JSON object (${e.message})`);
    inputOverrides = {};
  }
}

const actorId = str('APIFY_ACTOR_ID', 'curious_coder~linkedin-jobs-scraper').replace('/', '~');
if (!/^[\w.-]+~[\w.-]+$/.test(actorId) && !/^[A-Za-z0-9]{17}$/.test(actorId)) {
  problems.push('APIFY_ACTOR_ID must look like "username~actor-name" or an actor ID');
}

const provider = oneOf('LLM_PROVIDER', 'openai', ['openai', 'gemini']);
const model = provider === 'openai' ? str('OPENAI_MODEL', 'gpt-5.6-terra') : str('GEMINI_MODEL', 'gemini-3.6-flash');
if (!/^[\w.:-]+$/.test(model)) problems.push(`Invalid model name "${model}"`);
const reasoningEffort = str('OPENAI_REASONING_EFFORT');
if (reasoningEffort && !['none', 'minimal', 'low', 'medium', 'high'].includes(reasoningEffort)) {
  problems.push('OPENAI_REASONING_EFFORT must be one of none, minimal, low, medium, high (or empty)');
}

const datePosted = oneOf('DATE_POSTED', 'pastWeek', Object.keys(DATE_POSTED));
const experienceLevels = mapped('EXPERIENCE_LEVELS', EXPERIENCE_LEVELS);
const workTypes = mapped('WORK_TYPES', WORK_TYPES);

const yearsRaw = str('CANDIDATE_YEARS_EXPERIENCE');
const candidateYears = yearsRaw === '' ? null : num('CANDIDATE_YEARS_EXPERIENCE', null, 0, 60);

const config = {
  runId: `run-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-${$execution.id}`,
  startedAt: new Date().toISOString(),
  executionId: String($execution.id),
  candidateName: str('CANDIDATE_NAME', 'Parth Somani'),
  search: {
    keywords,
    locations,
    datePosted,
    datePostedParam: DATE_POSTED[datePosted],
    experienceLevels,
    experienceParam: experienceLevels.map((l) => EXPERIENCE_LEVELS[l]).join(','),
    workTypes,
    workTypeParam: workTypes.map((w) => WORK_TYPES[w]).join(','),
    maxJobsPerSearch: int('MAX_JOBS_PER_SEARCH', 50, 1, 1000),
  },
  apify: {
    actorId,
    maxWaitSeconds: int('APIFY_MAX_WAIT_SECONDS', 900, 60, 3600),
    inputOverrides,
  },
  filters: {
    requiredSkills,
    preferredSkills: list('PREFERRED_SKILLS'),
    excludeTitleKeywords: list('EXCLUDE_TITLE_KEYWORDS'),
    excludeCompanies: list('EXCLUDE_COMPANIES'),
    candidateYears,
    yearsTolerance: num('YEARS_TOLERANCE', 1, 0, 10),
    minMatchScore: int('MIN_MATCH_SCORE', 55, 0, 100),
    maxResumesPerRun: int('MAX_RESUMES_PER_RUN', 5, 0, 50),
  },
  llm: {
    provider,
    model,
    reasoningEffort: reasoningEffort || null,
    maxOutputTokens: int('LLM_MAX_OUTPUT_TOKENS', 8000, 1000, 64000),
    maxAttempts: int('RESUME_MAX_ATTEMPTS', 2, 1, 4),
  },
  google: {
    sheetId: googleId('GOOGLE_SHEET_ID'),
    masterResumeDocId: googleId('MASTER_RESUME_DOC_ID'),
  },
};

if (problems.length) {
  throw new Error(`Configuration error — fix these environment variables and restart n8n:\n- ${problems.join('\n- ')}`);
}

console.log(`[job-automation] ${config.runId}: ${keywords.length} keyword(s) × ${locations.length} location(s), provider=${provider}/${model}`);
return [{ json: config }];
