// Validate Tailored Resume — guardrails between the LLM and the generated document.
// Checks structure, then truthfulness against the master resume:
//   * every employer, institution and project name must exist in the master resume
//   * every metric/number in bullets and summary must exist in the master resume
//   * every listed skill must be evidenced in the master resume
// Problems are sent back to the model once (repair loop); if it still fails,
// the job is marked "Resume Failed" instead of producing a misleading resume.

const ctx = $('When Called by Pipeline').first().json;
const resume = $input.first().json.data;
const attempt = $runIndex + 1;
const maxAttempts = ctx.llm.maxAttempts || 2;

const norm = (s) => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
const compact = (s) => norm(s).replace(/[^a-z0-9+#]/g, '');
const masterNorm = norm(ctx.masterResume.text);
const masterCompact = compact(ctx.masterResume.text);
const inMaster = (s) => {
  const n = norm(s);
  return !n || masterNorm.includes(n) || masterCompact.includes(compact(s));
};
const words = (s) => (String(s).match(/\S+/g) || []).length;

const issues = [];
const warnings = [];

// ---- Structure ----
if (!resume || typeof resume !== 'object') {
  issues.push('Response is not an object');
} else {
  const summaryWords = words(resume.summary || '');
  if (summaryWords < 25 || summaryWords > 110) issues.push(`summary must be 40-80 words (got ${summaryWords})`);
  if (!Array.isArray(resume.skills) || resume.skills.length === 0) issues.push('skills must contain at least one category');
  if (!Array.isArray(resume.experience) && !Array.isArray(resume.projects)) issues.push('experience or projects are required');
  if (!Number.isInteger(resume.atsScore) || resume.atsScore < 0 || resume.atsScore > 100) issues.push('atsScore must be an integer from 0 to 100');

  const sections = [...(resume.experience || []), ...(resume.projects || [])];
  if (sections.length === 0) issues.push('At least one experience or project entry is required');
  for (const entry of sections) {
    const label = entry.company ? `${entry.title} at ${entry.company}` : entry.name;
    if (!Array.isArray(entry.bullets) || entry.bullets.length === 0) issues.push(`"${label}" has no bullets`);
    for (const b of entry.bullets || []) {
      if (words(b) > 40) issues.push(`Bullet in "${label}" is too long (${words(b)} words, max 30): "${b.slice(0, 60)}…"`);
      if (/^[•\-*▪●]/.test(b.trim())) issues.push(`Bullet in "${label}" starts with a bullet symbol; return plain text`);
    }
  }

  // ---- Truthfulness ----
  for (const e of resume.experience || []) {
    if (!inMaster(e.company)) issues.push(`Employer "${e.company}" does not appear in the master resume — do not invent employers`);
  }
  for (const ed of resume.education || []) {
    if (!inMaster(ed.institution)) issues.push(`Institution "${ed.institution}" does not appear in the master resume`);
  }
  for (const p of resume.projects || []) {
    if (!inMaster(p.name)) issues.push(`Project "${p.name}" does not appear in the master resume — keep project names exactly as written`);
  }
  for (const c of resume.certifications || []) {
    if (!inMaster(c)) issues.push(`Certification "${c}" does not appear in the master resume`);
  }

  const masterDigits = masterNorm.replace(/,/g, '');
  const claimText = [resume.summary, ...sections.flatMap((s) => s.bullets || [])].join('\n');
  const numbers = new Set((claimText.match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => n.replace(/,/g, '')));
  for (const n of numbers) {
    if (n.length < 2 && !new RegExp(`${n}\\s*(%|x\\b)`).test(claimText)) continue; // ignore small counts like "3 APIs"
    if (!masterDigits.includes(n)) issues.push(`The number "${n}" is not in the master resume — remove or correct unverified metrics`);
  }

  for (const group of resume.skills || []) {
    for (const skill of group.items || []) {
      const base = skill.replace(/\(.*?\)/g, '').trim();
      if (!inMaster(base) && !inMaster(skill)) issues.push(`Skill "${skill}" is not evidenced in the master resume — move it to missingKeywords`);
    }
  }

  // ---- Keyword stuffing (warning only) ----
  const body = norm(JSON.stringify([resume.summary, resume.experience, resume.projects]));
  for (const kw of resume.matchedKeywords || []) {
    const count = body.split(norm(kw)).length - 1;
    if (kw.length > 2 && count > 5) warnings.push(`"${kw}" appears ${count} times`);
  }
}

const unique = [...new Set(issues)];
if (unique.length === 0) {
  return [{ json: { valid: true, attempt, resume, warnings } }];
}

console.log(`[job-automation] ${ctx.job.company} / ${ctx.job.title}: attempt ${attempt} failed validation (${unique.length} issue(s))`);
if (attempt >= maxAttempts) {
  throw new Error(`Tailored resume failed validation after ${attempt} attempt(s): ${unique.slice(0, 5).join('; ')}`);
}
return [{ json: { valid: false, attempt, issues: unique.slice(0, 20), previous: resume } }];
