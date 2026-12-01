// Shortlisted — qualified job beyond MAX_RESUMES_PER_RUN: tracked, no resume yet.
const ctx = $input.first().json;
return [{ json: { status: 'shortlisted', job: ctx.job, scoring: ctx.scoring } }];
