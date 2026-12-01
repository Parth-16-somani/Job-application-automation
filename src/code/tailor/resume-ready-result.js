// Resume Ready — the sub-workflow's success result, returned to the pipeline.
const ctx = $('When Called by Pipeline').first().json;
const created = $('Create Google Doc').first().json;
const validated = $('Validate Tailored Resume').last().json;
const doc = $('Build Google Doc').first().json;
const analysis = $('LLM: Analyze Job').first().json;

const llmNodes = ['LLM: Analyze Job', 'LLM: Tailor Resume', 'LLM: Repair Resume'];
let inputTokens = 0;
let outputTokens = 0;
for (const name of llmNodes) {
  if (!$(name).isExecuted) continue;
  for (const item of $(name).all()) {
    inputTokens += item.json.usage?.inputTokens || 0;
    outputTokens += item.json.usage?.outputTokens || 0;
  }
}

return [{
  json: {
    status: 'resume_ready',
    job: ctx.job,
    scoring: ctx.scoring,
    resume: {
      docId: created.documentId,
      docUrl: `https://docs.google.com/document/d/${created.documentId}/edit`,
      title: doc.title,
      wordCount: doc.wordCount,
      atsScore: validated.resume.atsScore,
      matchedKeywords: validated.resume.matchedKeywords,
      missingKeywords: validated.resume.missingKeywords,
      coverNote: validated.resume.coverNote,
      attempts: validated.attempt,
      warnings: validated.warnings,
    },
    analysis: analysis.data,
    llm: { provider: analysis.provider, model: analysis.model, inputTokens, outputTokens },
  },
}];
