// ---- Shared Google Sheets schema (inlined into Code nodes at build time) ----
const SHEET_TABS = { jobs: 'Jobs', runs: 'Runs', errors: 'Errors' };

const JOB_HEADERS = [
  'Job ID', 'Date Found', 'Title', 'Company', 'Location', 'Workplace', 'Seniority',
  'Employment Type', 'Posted On', 'Applicants', 'Match Score', 'Status', 'Resume URL',
  'ATS Score', 'Matched Skills', 'Missing Skills', 'Job URL', 'Apply URL', 'Salary',
  'Notes', 'Run ID', 'Applied On', 'Follow-up Date',
];

const RUN_HEADERS = [
  'Run ID', 'Started At', 'Finished At', 'Duration (s)', 'Result', 'Jobs Scraped',
  'Already Tracked', 'Ineligible', 'Below Threshold', 'Qualified', 'Resumes Created',
  'Resume Failures', 'Shortlisted', 'Apify Run ID', 'LLM', 'n8n Execution ID',
];

const ERROR_HEADERS = [
  'Timestamp', 'Workflow', 'Execution ID', 'Execution URL', 'Failed Node', 'Mode', 'Error Message', 'Details',
];

// Values offered in the Status dropdown (the pipeline writes the first three).
const JOB_STATUSES = [
  'Resume Ready', 'Shortlisted', 'Resume Failed', 'Applied', 'Interviewing',
  'Offer', 'Rejected', 'Not Interested',
];

/** Prevent formula injection: scraped text starting with = + - @ is stored as plain text. */
function sheetSafe(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const s = String(value).replace(/\s+/g, ' ').trim().slice(0, 45000);
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}
// ---- end shared sheet schema ----
