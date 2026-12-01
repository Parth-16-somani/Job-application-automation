/**
 * Deterministic stand-in for the LLM used by tests. It reads the same prompt a
 * real model would receive and answers with schema-conforming JSON derived from
 * the job posting and the master resume. Options let tests make it hallucinate
 * (invented employer + unverified metric) to exercise the validation/repair loop.
 */
import { MASTER } from '../fixtures/master-resume.mjs';

const VOCAB = [
  'n8n', 'LLM APIs', 'OpenAI', 'Gemini', 'Prompt Engineering', 'Apify', 'REST APIs', 'Google Sheets API', 'Google Docs API',
  'JavaScript', 'TypeScript', 'Node.js', 'React', 'Express', 'PostgreSQL', 'SQLite', 'SQL', 'Docker', 'Git', 'Python',
  'LangChain', 'RAG', 'Zapier', 'Make', 'PyTorch', 'Kubernetes', 'Django', 'Vector databases',
];

const has = (text, term) => new RegExp(`(?<![a-z0-9])${term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ apis?$/, ' apis?')}(?![a-z0-9])`, 'i').test(text);

function between(text, open, close) {
  const a = text.indexOf(open);
  const b = text.indexOf(close, a);
  return a === -1 || b === -1 ? '' : text.slice(a + open.length, b);
}

export function createFakeLlm({ hallucinateFor = [], alwaysHallucinateFor = [] } = {}) {
  const calls = [];

  function analysis(user) {
    const posting = between(user, '<job_posting>', '</job_posting>');
    const title = (posting.match(/Title: (.*)/) || [])[1] || '';
    const required = VOCAB.filter((t) => has(posting, t));
    const years = Number((posting.match(/(\d+)\+? years/) || [])[1] || 0);
    return {
      roleTitle: title,
      seniority: /senior|staff|lead/i.test(title) ? 'mid-senior' : 'entry',
      yearsExperienceRequired: years,
      domain: 'Software',
      roleSummary: `Role focused on ${required.slice(0, 3).join(', ')}.`,
      requiredSkills: required.slice(0, 6),
      preferredSkills: required.slice(6),
      keyResponsibilities: posting.split('\n').filter((l) => l.startsWith('- ')).slice(0, 5).map((l) => l.slice(2)),
      atsKeywords: required,
    };
  }

  function tailored(user, { hallucinate }) {
    const posting = between(user, '<job_posting>', '</job_posting>');
    const title = (posting.match(/Title: (.*)/) || [])[1] || '';
    const company = (posting.match(/Company: (.*)/) || [])[1] || '';
    const jdTerms = VOCAB.filter((t) => has(posting, t));
    const masterSkills = MASTER.skills.flatMap((s) => s.items);
    const matched = masterSkills.filter((s) => jdTerms.some((t) => t.toLowerCase() === s.toLowerCase()));
    const missing = jdTerms.filter((t) => !masterSkills.some((s) => s.toLowerCase() === t.toLowerCase()));

    // Relevant skills first, grouped like the master resume.
    const skills = MASTER.skills
      .map((g) => ({ category: g.category, items: [...g.items].sort((a, b) => matched.includes(b) - matched.includes(a)) }))
      .sort((a, b) => b.items.filter((i) => matched.includes(i)).length - a.items.filter((i) => matched.includes(i)).length);

    const experience = MASTER.experience.map((e) => ({ ...e, bullets: [...e.bullets] }));
    const projects = MASTER.projects.map((p) => ({ ...p, bullets: [...p.bullets] }));
    if (hallucinate) {
      experience.push({ title: 'Machine Learning Engineer', company: 'Google DeepMind', location: 'London', dates: '2023 – 2024', bullets: ['Improved model accuracy by 47% across 12 production systems.'] });
      skills[0].items.push('Kubernetes');
    }

    return {
      summary: `Software developer with hands-on experience in ${matched.slice(0, 4).join(', ') || 'full-stack development'}, applying it to build reliable automation and web applications. Strong fit for the ${title} role at ${company}, with shipped projects covering workflow automation, LLM integration and full-stack development.`,
      skills,
      experience,
      projects,
      education: MASTER.education,
      certifications: [],
      matchedKeywords: matched,
      missingKeywords: missing,
      atsScore: Math.round(100 * (matched.length / Math.max(1, jdTerms.length))),
      tailoringNotes: ['Moved the most relevant skills first', 'Kept all facts from the master resume'],
      coverNote: `I build n8n and LLM-powered automations and full-stack apps with React and Node.js, which maps closely to the ${title} role. I'd welcome the chance to bring that experience to ${company}.`,
    };
  }

  function respond({ schemaName, user }) {
    calls.push({ schemaName, user });
    if (schemaName === 'job_posting_analysis') return analysis(user);
    if (schemaName === 'setup_check') return { status: 'ok', keywords: ['JavaScript', 'REST APIs', 'Git'] };
    if (schemaName === 'tailored_resume') {
      const posting = between(user, '<job_posting>', '</job_posting>');
      const title = (posting.match(/Title: (.*)/) || [])[1] || '';
      const isRepair = user.includes('Your previous answer failed automated checks');
      const hallucinate = alwaysHallucinateFor.includes(title) || (hallucinateFor.includes(title) && !isRepair);
      return tailored(user, { hallucinate });
    }
    throw new Error(`Fake LLM has no behaviour for schema ${schemaName}`);
  }

  return { respond, calls };
}
