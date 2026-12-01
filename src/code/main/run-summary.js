// Run Summary — one monitoring row per pipeline run for the "Runs" tab.
// @include sheet-schema

const config = $('Load Config').first().json;
const { stats } = $('Score & Rank Jobs').first().json;
const counts = $('Build Sheet Rows').isExecuted ? $('Build Sheet Rows').first().json.counts : {};

const created = counts.resume_ready || 0;
const failed = counts.resume_failed || 0;
const finishedAt = new Date().toISOString();
const durationSec = Math.round((Date.parse(finishedAt) - Date.parse(config.startedAt)) / 1000);
const result = stats.qualified === 0 ? 'No new matching jobs' : failed ? `Completed with ${failed} resume failure(s)` : 'Success';

const summary = {
  'Run ID': config.runId,
  'Started At': config.startedAt,
  'Finished At': finishedAt,
  'Duration (s)': durationSec,
  Result: result,
  'Jobs Scraped': stats.scraped,
  'Already Tracked': stats.alreadyTracked,
  Ineligible: stats.ineligible,
  'Below Threshold': stats.belowThreshold,
  Qualified: stats.qualified,
  'Resumes Created': created,
  'Resume Failures': failed,
  Shortlisted: counts.shortlisted || 0,
  'Apify Run ID': stats.apifyRunId || '',
  LLM: `${config.llm.provider}/${config.llm.model}`,
  'n8n Execution ID': config.executionId,
};

console.log(`[job-automation] ${config.runId} finished in ${durationSec}s: ${result}; ${created} resume(s), ${failed} failure(s)`);
return [{ json: { summary, values: [RUN_HEADERS.map((h) => sheetSafe(summary[h]))] } }];
