// Build JD Analysis Request — step 1 of the tailoring agent: understand the job.
// @include resume-prompts

const ctx = $input.first().json;
if (!ctx.job || !ctx.job.description) throw new Error('Tailoring input is missing the job description');
if (!ctx.masterResume || !ctx.masterResume.text) throw new Error('Tailoring input is missing the master resume text');

return [{
  json: {
    task: 'jd_analysis',
    provider: ctx.llm.provider,
    model: ctx.llm.model,
    reasoningEffort: ctx.llm.reasoningEffort,
    maxOutputTokens: Math.min(ctx.llm.maxOutputTokens, 4000),
    schemaName: 'job_posting_analysis',
    schema: JD_ANALYSIS_SCHEMA,
    system: JD_ANALYSIS_SYSTEM,
    user: `Analyze this job posting.\n\n${jobBlock(ctx.job)}`,
  },
}];
