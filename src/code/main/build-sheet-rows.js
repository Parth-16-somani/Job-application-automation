// Build Sheet Rows — one row per processed job, in JOB_HEADERS order.
// @include sheet-schema

const config = $('Load Config').first().json;
const today = new Date().toISOString().slice(0, 10);
const STATUS = { resume_ready: 'Resume Ready', shortlisted: 'Shortlisted', resume_failed: 'Resume Failed' };

/** Merge skill lists, dropping near-duplicates ("REST API" vs "REST APIs", case). */
function mergeSkills(...lists) {
  const seen = new Map();
  for (const skill of lists.flat()) {
    const key = String(skill).toLowerCase().replace(/[^a-z0-9+#]/g, '').replace(/s$/, '');
    if (key && !seen.has(key)) seen.set(key, skill);
  }
  return [...seen.values()].join(', ');
}

const rows = $input.all().map(({ json: r }) => {
  const job = r.job || {};
  const scoring = r.scoring || {};
  const resume = r.resume || {};
  const notes = r.status === 'resume_failed'
    ? `Resume generation failed at ${r.stage || 'unknown step'}: ${r.error}`
    : [(scoring.reasons || []).join('; '), resume.coverNote ? `Cover note: ${resume.coverNote}` : ''].filter(Boolean).join(' | ');

  const byHeader = {
    'Job ID': job.jobId,
    'Date Found': today,
    Title: job.title,
    Company: job.company,
    Location: job.location,
    Workplace: job.workplace,
    Seniority: job.seniority,
    'Employment Type': job.employmentType,
    'Posted On': job.postedAt,
    Applicants: job.applicants ?? '',
    'Match Score': scoring.score ?? '',
    Status: STATUS[r.status] || 'Resume Failed',
    'Resume URL': resume.docUrl || '',
    'ATS Score': resume.atsScore ?? '',
    'Matched Skills': mergeSkills(scoring.matchedSkills || [], resume.matchedKeywords || []),
    // Requirements of the job you don't have (from the AI job analysis; empty until a resume is tailored).
    'Missing Skills': mergeSkills(resume.missingKeywords || []),
    'Job URL': job.link,
    'Apply URL': job.applyUrl,
    Salary: job.salary,
    Notes: notes,
    'Run ID': config.runId,
    'Applied On': '',
    'Follow-up Date': '',
  };
  return JOB_HEADERS.map((h) => sheetSafe(byHeader[h]));
});

const counts = $input.all().reduce((acc, { json }) => ({ ...acc, [json.status]: (acc[json.status] || 0) + 1 }), {});
return [{ json: { values: rows, counts } }];
