// Score & Rank Jobs — deterministic, explainable filtering and ranking.
//  1. Drops jobs already in the tracking sheet (dedupe across runs).
//  2. Eligibility checks: excluded companies / title keywords, seniority,
//     required years of experience vs. your experience.
//  3. Weighted relevance score (0-100) from title match, required and preferred
//     skills found in the description, recency, and competition.
//  4. Keeps jobs >= MIN_MATCH_SCORE; the best MAX_RESUMES_PER_RUN get a tailored resume.

const config = $('Load Config').first().json;
const { filters, search } = config;

const scraped = $('Scrape LinkedIn Jobs').all().map((i) => i.json).filter((j) => j && j.jobId);
const sheetValues = $('Read Tracked Job IDs').first().json.values || [];
const tracked = new Set(sheetValues.map((row) => String(row[0] || '').trim()).filter(Boolean));

const ALIASES = {
  javascript: ['javascript', 'js', 'ecmascript'],
  typescript: ['typescript', 'ts'],
  'node.js': ['node.js', 'nodejs', 'node js'],
  react: ['react', 'react.js', 'reactjs'],
  postgresql: ['postgresql', 'postgres'],
  kubernetes: ['kubernetes', 'k8s'],
  'machine learning': ['machine learning', 'ml'],
  'large language models': ['large language models', 'llm', 'llms'],
  llm: ['llm', 'llms', 'large language model', 'large language models'],
  genai: ['genai', 'generative ai', 'gen ai'],
  'generative ai': ['generative ai', 'genai', 'gen ai'],
  'google cloud': ['google cloud', 'gcp'],
  aws: ['aws', 'amazon web services'],
  'rest api': ['rest api', 'rest apis', 'restful api', 'restful apis', 'restful'],
  'ci/cd': ['ci/cd', 'ci cd', 'continuous integration'],
};

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Parse "Node.js|node|nodejs" (custom aliases) or fall back to the built-in alias table. */
function skillSpec(entry) {
  const parts = entry.split('|').map((p) => p.trim()).filter(Boolean);
  const label = parts[0];
  const variants = new Set([label.toLowerCase(), ...parts.slice(1).map((p) => p.toLowerCase())]);
  for (const alias of ALIASES[label.toLowerCase()] || []) variants.add(alias);
  return {
    label,
    patterns: [...variants].map((v) => new RegExp(`(?<![a-z0-9+#])${escapeRe(v).replace(/\\ /g, '[\\s-]+')}(?![a-z0-9+#])`, 'i')),
  };
}

const requiredSpecs = filters.requiredSkills.map(skillSpec);
const preferredSpecs = filters.preferredSkills.map(skillSpec);
const hasSkill = (text, spec) => spec.patterns.some((re) => re.test(text));

const STOPWORDS = new Set(['and', 'or', 'the', 'a', 'an', 'of', 'for', 'in', 'to', 'with', '-', '/', '&']);
const tokens = (s) => s.toLowerCase().split(/[^a-z0-9+#.]+/).filter((t) => t && !STOPWORDS.has(t));

function titleRelevance(title) {
  const lower = title.toLowerCase();
  let best = 0;
  for (const kw of search.keywords) {
    if (lower.includes(kw.toLowerCase())) return 1;
    const kwTokens = tokens(kw);
    if (!kwTokens.length) continue;
    const titleTokens = new Set(tokens(title));
    const hit = kwTokens.filter((t) => titleTokens.has(t)).length / kwTokens.length;
    best = Math.max(best, hit);
  }
  return best;
}

/** Highest "N+ years" requirement that is explicitly about experience. */
function requiredYears(description) {
  const re = /(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*(\d{1,2})\s*)?\+?\s*(?:years?|yrs?)\b([^.\n]{0,60})/gi;
  let max = null;
  let m;
  while ((m = re.exec(description))) {
    const tail = m[3].toLowerCase();
    const before = description.slice(Math.max(0, m.index - 40), m.index).toLowerCase();
    if (!/experience|exp\b|working|professional|industry/.test(tail + ' ' + before)) continue;
    const years = Number(m[1]);
    if (years > 0 && years <= 30) max = max === null ? years : Math.max(max, years);
  }
  return max;
}

const SENIORITY = {
  internship: 'internship',
  'entry level': 'entry',
  associate: 'associate',
  'mid-senior level': 'mid-senior',
  director: 'director',
  executive: 'executive',
};

function daysAgo(dateStr) {
  if (!dateStr) return null;
  const t = Date.parse(dateStr);
  if (Number.isNaN(t)) return null;
  return Math.max(0, (Date.now() - t) / 86400000);
}

const stats = {
  scraped: scraped.length,
  duplicatesInBatch: 0,
  alreadyTracked: 0,
  ineligible: 0,
  belowThreshold: 0,
  qualified: 0,
  selectedForResume: 0,
  shortlisted: 0,
  apifyRunId: scraped[0]?.apifyRunId || null,
};
const rejected = [];
const qualified = [];
const seen = new Set();

for (const job of scraped) {
  if (seen.has(job.jobId)) {
    stats.duplicatesInBatch++;
    continue;
  }
  seen.add(job.jobId);
  if (tracked.has(job.jobId)) {
    stats.alreadyTracked++;
    continue;
  }

  const text = `${job.title}\n${job.description}`;
  const reasons = [];
  let ineligibleReason = null;

  const company = job.company.toLowerCase();
  const excludedCompany = filters.excludeCompanies.find((c) => company.includes(c.toLowerCase()));
  if (excludedCompany) ineligibleReason = `Excluded company (${excludedCompany})`;

  const excludedWord = filters.excludeTitleKeywords.find((w) => new RegExp(`(?<![a-z0-9])${escapeRe(w.toLowerCase())}(?![a-z0-9])`, 'i').test(job.title));
  if (!ineligibleReason && excludedWord) ineligibleReason = `Title contains excluded keyword "${excludedWord}"`;

  const level = SENIORITY[(job.seniority || '').toLowerCase()];
  if (!ineligibleReason && level && search.experienceLevels.length && !search.experienceLevels.includes(level)) {
    ineligibleReason = `Seniority "${job.seniority}" not in EXPERIENCE_LEVELS`;
  }

  const minYears = requiredYears(job.description);
  if (!ineligibleReason && minYears !== null && filters.candidateYears !== null && minYears > filters.candidateYears + filters.yearsTolerance) {
    ineligibleReason = `Requires ${minYears}+ years of experience (you have ${filters.candidateYears})`;
  }

  if (ineligibleReason) {
    stats.ineligible++;
    rejected.push({ jobId: job.jobId, title: job.title, company: job.company, reason: ineligibleReason });
    continue;
  }

  // ---- Weighted score ----
  const components = [];
  const titleScore = titleRelevance(job.title);
  components.push({ name: 'title', max: 30, value: 30 * titleScore });

  const matchedRequired = requiredSpecs.filter((s) => hasSkill(text, s)).map((s) => s.label);
  const missingRequired = requiredSpecs.filter((s) => !hasSkill(text, s)).map((s) => s.label);
  // Jobs rarely list every skill you have; 60% coverage of your core skills earns full marks.
  components.push({ name: 'requiredSkills', max: 35, value: 35 * Math.min(1, matchedRequired.length / Math.max(1, Math.ceil(requiredSpecs.length * 0.6))) });

  const matchedPreferred = preferredSpecs.filter((s) => hasSkill(text, s)).map((s) => s.label);
  if (preferredSpecs.length) {
    components.push({ name: 'preferredSkills', max: 15, value: 15 * Math.min(1, matchedPreferred.length / Math.max(1, Math.ceil(preferredSpecs.length * 0.5))) });
  }

  const age = daysAgo(job.postedAt);
  const recency = age === null ? 5 : age <= 1 ? 10 : age <= 3 ? 8 : age <= 7 ? 6 : age <= 14 ? 3 : 1;
  components.push({ name: 'recency', max: 10, value: recency });

  const applicants = job.applicants;
  const competition = applicants === null ? 3 : applicants < 25 ? 5 : applicants < 100 ? 4 : applicants < 200 ? 2 : 1;
  components.push({ name: 'competition', max: 5, value: competition });

  if (search.workTypes.length && job.workplace) {
    components.push({ name: 'workplace', max: 5, value: search.workTypes.includes(job.workplace.toLowerCase().replace('on-site', 'onsite')) ? 5 : 0 });
  }

  const max = components.reduce((s, c) => s + c.max, 0);
  const score = Math.round((components.reduce((s, c) => s + c.value, 0) / max) * 100);

  if (titleScore === 1) reasons.push('Title matches your search');
  if (matchedRequired.length) reasons.push(`Core skills: ${matchedRequired.join(', ')}`);
  if (matchedPreferred.length) reasons.push(`Bonus skills: ${matchedPreferred.join(', ')}`);
  if (minYears !== null) reasons.push(`Asks for ${minYears}+ yrs`);
  if (age !== null && age <= 3) reasons.push('Posted recently');
  if (job.description.length < 400) reasons.push('Short job description');

  const scoring = {
    score,
    breakdown: Object.fromEntries(components.map((c) => [c.name, Math.round(c.value * 10) / 10])),
    matchedSkills: [...matchedRequired, ...matchedPreferred],
    missingSkills: missingRequired,
    requiredYears: minYears,
    reasons,
  };

  if (score < filters.minMatchScore) {
    stats.belowThreshold++;
    rejected.push({ jobId: job.jobId, title: job.title, company: job.company, reason: `Score ${score} < ${filters.minMatchScore}` });
    continue;
  }
  qualified.push({ job, scoring });
}

qualified.sort((a, b) => b.scoring.score - a.scoring.score || (Date.parse(b.job.postedAt || 0) || 0) - (Date.parse(a.job.postedAt || 0) || 0));
const selected = qualified.map((q, i) => ({ ...q, action: i < filters.maxResumesPerRun ? 'tailor' : 'shortlist' }));

stats.qualified = qualified.length;
stats.selectedForResume = selected.filter((s) => s.action === 'tailor').length;
stats.shortlisted = selected.length - stats.selectedForResume;

console.log(`[job-automation] ${config.runId}: scored ${stats.scraped} jobs → ${stats.qualified} qualified (${stats.selectedForResume} for resumes); ${stats.alreadyTracked} already tracked, ${stats.ineligible} ineligible, ${stats.belowThreshold} below threshold`);

return [{ json: { stats, selected, rejected: rejected.slice(0, 100) } }];
