// Load Setup Config — the IDs and LLM settings the setup check needs.
// @include settings
const env = readSettings();
const problems = [];
const id = (key) => {
  const v = String(env[key] || '').trim();
  if (!/^[A-Za-z0-9_-]{20,}$/.test(v)) problems.push(`${key} is missing or not a valid Google file ID`);
  return v;
};
const sheetId = id('GOOGLE_SHEET_ID');
const masterResumeDocId = id('MASTER_RESUME_DOC_ID');
const provider = String(env.LLM_PROVIDER || 'openai').trim();
if (!['openai', 'gemini'].includes(provider)) problems.push('LLM_PROVIDER must be openai or gemini');
const model = provider === 'openai' ? String(env.OPENAI_MODEL || 'gpt-5.6-terra').trim() : String(env.GEMINI_MODEL || 'gemini-3.6-flash').trim();

if (problems.length) throw new Error(`Setup cannot start:\n- ${problems.join('\n- ')}`);
return [{ json: { sheetId, masterResumeDocId, provider, model, reasoningEffort: String(env.OPENAI_REASONING_EFFORT || '').trim() || null } }];
