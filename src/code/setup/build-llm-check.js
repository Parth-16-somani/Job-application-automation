// Build LLM Check — a tiny structured-output request that proves the API key,
// model name and JSON-schema mode all work before the first real run.
const cfg = $('Load Setup Config').first().json;
return [{
  json: {
    task: 'setup_check',
    provider: cfg.provider,
    model: cfg.model,
    reasoningEffort: cfg.reasoningEffort,
    maxOutputTokens: 1000,
    schemaName: 'setup_check',
    schema: { type: 'object', additionalProperties: false, required: ['status', 'keywords'], properties: { status: { type: 'string' }, keywords: { type: 'array', items: { type: 'string' } } } },
    system: 'You return JSON only.',
    user: 'Return status "ok" and three ATS keywords for a "Software Engineer" job.',
  },
}];
