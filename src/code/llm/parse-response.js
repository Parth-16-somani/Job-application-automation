// Parse LLM Response — extracts and parses the JSON answer from either provider,
// turning refusals, truncation and safety blocks into clear errors.
const req = $('Prepare LLM Request').first().json;
const res = $input.first().json;
let text = '';
let usage = { inputTokens: null, outputTokens: null };
let model = req.model;

if (req.provider === 'openai') {
  if (res.error) throw new Error(`OpenAI error: ${res.error.message || JSON.stringify(res.error)}`);
  if (res.status && res.status !== 'completed') {
    const why = res.incomplete_details?.reason || res.status;
    throw new Error(`OpenAI response was ${res.status} (${why}). ${why === 'max_output_tokens' ? 'Increase LLM_MAX_OUTPUT_TOKENS.' : ''}`.trim());
  }
  for (const item of res.output || []) {
    if (item.type !== 'message') continue;
    for (const part of item.content || []) {
      if (part.type === 'refusal') throw new Error(`OpenAI refused the request: ${part.refusal}`);
      if (part.type === 'output_text') text += part.text;
    }
  }
  usage = { inputTokens: res.usage?.input_tokens ?? null, outputTokens: res.usage?.output_tokens ?? null };
  model = res.model || model;
} else {
  if (res.error) throw new Error(`Gemini error: ${res.error.message || JSON.stringify(res.error)}`);
  const candidate = res.candidates?.[0];
  if (!candidate) {
    throw new Error(`Gemini returned no candidates${res.promptFeedback?.blockReason ? ` (blocked: ${res.promptFeedback.blockReason})` : ''}`);
  }
  if (candidate.finishReason && candidate.finishReason !== 'STOP') {
    throw new Error(`Gemini stopped early (finishReason=${candidate.finishReason}). ${candidate.finishReason === 'MAX_TOKENS' ? 'Increase LLM_MAX_OUTPUT_TOKENS.' : ''}`.trim());
  }
  text = (candidate.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  usage = { inputTokens: res.usageMetadata?.promptTokenCount ?? null, outputTokens: res.usageMetadata?.candidatesTokenCount ?? null };
  model = res.modelVersion || model;
}

text = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
if (!text) throw new Error(`${req.provider} returned an empty answer for task "${req.task}"`);

let data;
try {
  data = JSON.parse(text);
} catch (e) {
  throw new Error(`${req.provider} returned invalid JSON for task "${req.task}": ${e.message}. Start of answer: ${text.slice(0, 200)}`);
}

const latencyMs = Date.now() - req.startedAt;
console.log(`[job-automation] LLM ${req.task} via ${req.provider}/${model}: ${latencyMs} ms, ${usage.inputTokens ?? '?'} in / ${usage.outputTokens ?? '?'} out tokens`);
return [{ json: { ok: true, task: req.task, provider: req.provider, model, data, usage, latencyMs } }];
