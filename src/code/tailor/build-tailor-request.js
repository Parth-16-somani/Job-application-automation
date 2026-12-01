// Build Tailoring Request — step 2: rewrite the master resume for this job,
// guided by the structured job analysis from step 1.
// @include resume-prompts

const ctx = $('When Called by Pipeline').first().json;
const analysis = $input.first().json.data;

const user = [
  `Candidate: ${ctx.candidateName}`,
  '',
  'Structured analysis of the job (produced in the previous step):',
  JSON.stringify(analysis, null, 2),
  '',
  `Pre-screening found these of the candidate's skills in the posting: ${(ctx.scoring.matchedSkills || []).join(', ') || 'none'}.`,
  '',
  jobBlock(ctx.job),
  '',
  '<master_resume>',
  ctx.masterResume.text,
  '</master_resume>',
  '',
  'Produce the tailored resume content now. Follow every truthfulness rule.',
].join('\n');

return [{
  json: {
    task: 'resume_tailoring',
    provider: ctx.llm.provider,
    model: ctx.llm.model,
    reasoningEffort: ctx.llm.reasoningEffort,
    maxOutputTokens: ctx.llm.maxOutputTokens,
    schemaName: 'tailored_resume',
    schema: TAILORED_RESUME_SCHEMA,
    system: TAILOR_SYSTEM,
    user,
  },
}];
