// Split Selected Jobs — one item per job, carrying everything the tailoring
// sub-workflow needs (it can't see this workflow's nodes).
const config = $('Load Config').first().json;
const master = $('Extract Master Resume').first().json;

return $input.first().json.selected.map((entry) => ({
  json: {
    action: entry.action,
    job: entry.job,
    scoring: entry.scoring,
    runId: config.runId,
    candidateName: config.candidateName,
    llm: config.llm,
    masterResume: { text: master.text, header: master.header },
  },
}));
