// Resume Failed — converts any error in the tailoring chain into a result row,
// so one bad job never stops the rest of the run.
const ctx = $('When Called by Pipeline').first().json;
const e = $input.first().json.error;
const message = (typeof e === 'string' ? e : e?.message || e?.description || (e ? JSON.stringify(e) : 'Unknown error')).slice(0, 500);

const STAGES = [
  ['Write Resume Content', 'writing the Google Doc'],
  ['Create Google Doc', 'creating the Google Doc'],
  ['Validate Tailored Resume', 'validating the AI output'],
  ['LLM: Repair Resume', 'AI repair'],
  ['LLM: Tailor Resume', 'AI tailoring'],
  ['LLM: Analyze Job', 'AI job analysis'],
];
const stage = (STAGES.find(([node]) => $(node).isExecuted) || [null, 'starting'])[1];

// If the document was created but writing failed, point to it so it can be cleaned up.
const partialDoc = $('Create Google Doc').isExecuted ? $('Create Google Doc').first().json.documentId : null;

console.error(`[job-automation] Resume failed for ${ctx.job.company} / ${ctx.job.title} during ${stage}: ${message}`);
return [{
  json: {
    status: 'resume_failed',
    job: ctx.job,
    scoring: ctx.scoring,
    stage,
    error: partialDoc ? `${message} (partial doc: https://docs.google.com/document/d/${partialDoc}/edit)` : message,
  },
}];
