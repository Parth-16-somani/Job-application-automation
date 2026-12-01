// Setup Report — summary shown in the n8n execution view.
const cfg = $('Load Setup Config').first().json;
const plan = $('Plan Sheet Tabs').first().json;
const resume = $('Check Master Resume').first().json;
const apify = $('Check Apify Token').first().json.data || {};
const llm = $input.first().json;

if (llm.data?.status !== 'ok') throw new Error(`LLM check returned an unexpected answer: ${JSON.stringify(llm.data).slice(0, 200)}`);

return [{
  json: {
    ready: true,
    sheet: `https://docs.google.com/spreadsheets/d/${cfg.sheetId}/edit`,
    tabsCreated: plan.missing,
    masterResume: { title: resume.docTitle, characters: resume.charCount, header: resume.header },
    apify: { username: apify.username || null, plan: apify.plan?.id || null },
    llm: { provider: llm.provider, model: llm.model, latencyMs: llm.latencyMs },
    next: 'Open "01 · Job Pipeline", click "Execute workflow" for a first run, then activate it for the schedule.',
  },
}];
