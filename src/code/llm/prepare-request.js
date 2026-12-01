// Prepare LLM Request — validates the request and builds the provider-specific body.
// Both providers are asked for structured JSON that must match a JSON Schema:
//   OpenAI: Responses API with text.format = json_schema (strict)
//   Gemini: generateContent with responseMimeType=application/json + responseJsonSchema
const req = $input.first().json;

const problems = [];
if (!['openai', 'gemini'].includes(req.provider)) problems.push(`provider must be "openai" or "gemini" (got "${req.provider}")`);
if (!req.model || !/^[\w.:-]+$/.test(req.model)) problems.push('model is missing or invalid');
for (const field of ['task', 'system', 'user', 'schemaName']) {
  if (typeof req[field] !== 'string' || !req[field].trim()) problems.push(`${field} is required`);
}
if (!req.schema || req.schema.type !== 'object') problems.push('schema must be a JSON Schema object');
if (req.user && req.user.length > 200000) problems.push('prompt is too long (over 200,000 characters)');
if (problems.length) throw new Error(`Invalid LLM request: ${problems.join('; ')}`);

const maxOutputTokens = req.maxOutputTokens || 8000;
const out = {
  task: req.task,
  provider: req.provider,
  model: req.model,
  startedAt: Date.now(),
};

if (req.provider === 'openai') {
  out.openaiBody = {
    model: req.model,
    input: [
      { role: 'system', content: req.system },
      { role: 'user', content: req.user },
    ],
    text: { format: { type: 'json_schema', name: req.schemaName, schema: req.schema, strict: true } },
    max_output_tokens: maxOutputTokens,
    store: false,
  };
  if (req.reasoningEffort) out.openaiBody.reasoning = { effort: req.reasoningEffort };
} else {
  out.geminiBody = {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: [{ role: 'user', parts: [{ text: req.user }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: req.schema,
      maxOutputTokens,
      temperature: 0.3,
    },
  };
}

return [{ json: out }];
