// Normalize Jobs — maps the actor's dataset items onto one stable job shape.
// Tolerates field-name differences between LinkedIn actors, validates required
// fields, and de-duplicates within the run.
const run = $('Check Run Status').last().json;

const get = (obj, keys) => {
  for (const key of keys) {
    const value = key.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return null;
};

const stripHtml = (html) =>
  String(html)
    .replace(/<(br|\/p|\/li|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"');

const cleanText = (text) =>
  String(text || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 15000);

function toIsoDate(value) {
  if (value === null || value === undefined || value === '') return '';
  const t = typeof value === 'number' ? value : Date.parse(value);
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10);
}

function workplace(raw) {
  const types = get(raw, ['workplaceTypes', 'workType', 'workplaceType']);
  const s = (Array.isArray(types) ? types.join(' ') : String(types || '')).toLowerCase();
  if (s.includes('remote')) return 'Remote';
  if (s.includes('hybrid')) return 'Hybrid';
  if (s.includes('on-site') || s.includes('onsite') || s.includes('on site')) return 'On-site';
  if (raw.workRemoteAllowed === true) return 'Remote';
  return '';
}

function applicants(raw) {
  const v = get(raw, ['applicantsCount', 'applicants', 'numApplicants']);
  if (v === null) return null;
  const n = parseInt(String(v).replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) ? n : null;
}

const jobs = [];
const seen = new Set();
const skipped = { empty: 0, missingFields: 0, duplicate: 0 };

for (const { json: raw } of $input.all()) {
  if (!raw || Object.keys(raw).length === 0) {
    skipped.empty++;
    continue;
  }
  const link = get(raw, ['link', 'jobUrl', 'url', 'job_url']);
  const jobId = String(get(raw, ['id', 'jobId', 'job_id']) ?? (String(link || '').match(/(\d{8,})/)?.[1] || ''));
  const title = cleanText(get(raw, ['title', 'jobTitle', 'position']));
  const company = cleanText(get(raw, ['companyName', 'company', 'company.name']));
  const description = cleanText(get(raw, ['descriptionText', 'description', 'jobDescription']) || stripHtml(get(raw, ['descriptionHtml']) || ''));

  if (!jobId || !link || !title || !company || description.length < 80) {
    skipped.missingFields++;
    continue;
  }
  if (seen.has(jobId)) {
    skipped.duplicate++;
    continue;
  }
  seen.add(jobId);

  const salary = get(raw, ['salaryInfo', 'salary']);
  jobs.push({
    jobId,
    title,
    company,
    location: cleanText(get(raw, ['location', 'jobLocation'])) || '',
    link: String(link).split('?')[0],
    applyUrl: get(raw, ['applyUrl', 'applyMethod.companyApplyUrl', 'apply_url']) || String(link).split('?')[0],
    description,
    postedAt: toIsoDate(get(raw, ['postedAt', 'postedAtTimestamp', 'publishedAt', 'listedAt'])),
    seniority: cleanText(get(raw, ['seniorityLevel', 'seniority', 'experienceLevel'])) || '',
    employmentType: cleanText(get(raw, ['employmentType', 'contractType'])) || '',
    workplace: workplace(raw),
    applicants: applicants(raw),
    salary: Array.isArray(salary) ? salary.join(' - ') : salary ? String(salary) : '',
    industries: cleanText(get(raw, ['industries', 'industry'])) || '',
    source: 'LinkedIn',
    apifyRunId: run.runId,
    scrapedAt: new Date().toISOString(),
  });
}

console.log(`[job-automation] Apify run ${run.runId}: ${jobs.length} valid job(s); skipped ${skipped.missingFields} incomplete, ${skipped.duplicate} duplicate, ${skipped.empty} empty`);
return jobs.map((job) => ({ json: job }));
