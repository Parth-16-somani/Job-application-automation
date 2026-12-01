import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, IDS, tab } from './helpers.mjs';

test('setup workflow creates tabs, headers, dropdown and verifies every integration', async () => {
  const { sim, mock } = setup({ mock: { createTabs: false } });
  const res = await sim.run(IDS.setup, { trigger: 'Run Setup' });
  const report = res.items[0].json;

  assert.equal(report.ready, true);
  assert.deepEqual(report.tabsCreated, ['Jobs', 'Runs', 'Errors']);
  assert.equal(report.masterResume.header[0], 'Parth Somani');
  assert.ok(report.masterResume.characters > 1000);
  assert.equal(report.apify.username, 'parth-somani');
  assert.equal(report.llm.provider, 'openai');

  assert.equal(tab(mock, 'Jobs').rows[0].length, 23);
  assert.equal(tab(mock, 'Jobs').rows[0][11], 'Status');
  assert.equal(tab(mock, 'Runs').rows[0][0], 'Run ID');
  assert.equal(tab(mock, 'Errors').rows[0][6], 'Error Message');

  const reqs = mock.state.sheet.batchRequests;
  const validation = reqs.find((r) => r.setDataValidation);
  assert.deepEqual(validation.setDataValidation.rule.condition.values.map((v) => v.userEnteredValue).slice(0, 4), ['Resume Ready', 'Shortlisted', 'Resume Failed', 'Applied']);
  assert.equal(validation.setDataValidation.range.startColumnIndex, 11);
  assert.equal(reqs.filter((r) => r.addConditionalFormatRule).length, 1);
});

test('setup is idempotent: a second run adds no tabs and no duplicate rules', async () => {
  const { sim, mock } = setup({ mock: { createTabs: false } });
  await sim.run(IDS.setup, { trigger: 'Run Setup' });
  const tabsBefore = mock.state.sheet.tabs.size;
  const res = await sim.run(IDS.setup, { trigger: 'Run Setup' });
  assert.deepEqual(res.items[0].json.tabsCreated, []);
  assert.equal(mock.state.sheet.tabs.size, tabsBefore);
  assert.equal(mock.state.sheet.batchRequests.filter((r) => r.addSheet).length, 3);
  assert.equal(mock.state.sheet.batchRequests.filter((r) => r.addConditionalFormatRule).length, 1);
});

test('setup reports a missing or empty master resume clearly', async () => {
  const { sim } = setup({ env: { MASTER_RESUME_DOC_ID: '1NoSuChDoCuMeNt0123456789abcdefghijklmnop' } });
  await assert.rejects(sim.run(IDS.setup, { trigger: 'Run Setup' }), /404 .*Requested entity was not found/);
});

test('pipeline fails fast when the master resume cannot be read', async () => {
  const { sim, mock } = setup({ env: { MASTER_RESUME_DOC_ID: '1NoSuChDoCuMeNt0123456789abcdefghijklmnop' } });
  await assert.rejects(sim.run(IDS.main, { trigger: 'Run Manually' }), /404/);
  assert.equal(mock.state.apifyRuns.length, 0, 'Apify is never started without a resume');
  const err = tab(mock, 'Errors').rows[0];
  assert.equal(err[4], 'Get Master Resume');
});

test('error workflow keeps working when the Sheets append itself fails', async () => {
  const { sim } = setup({ env: { GOOGLE_SHEET_ID: '1WrOnGsHeEtId0123456789abcdefghijklmnopqr' } });
  const res = await sim.run(IDS.errors, {
    items: [{ json: { execution: { id: '42', error: { message: 'boom' }, lastNodeExecuted: 'X', mode: 'trigger' }, workflow: { name: 'Test' } } }],
  });
  assert.match(res.items[0].json.error, /404/);
  assert.ok(sim.log.some((l) => l.level === 'error' && /WORKFLOW FAILED: Test/.test(l.message)), 'still logged to the n8n log');
});
