// Format Error Report — turns n8n's Error Trigger payload into an "Errors" tab row
// and a log line. Runs whenever a workflow that uses this error workflow fails.
// @include sheet-schema
const { execution = {}, workflow = {}, trigger } = $input.first().json;
const err = execution.error || trigger?.error || {};
const message = String(err.message || 'Unknown error').slice(0, 2000);
const details = String(err.description || err.stack || '').split('\n').slice(0, 6).join(' | ').slice(0, 2000);

const row = {
  Timestamp: new Date().toISOString(),
  Workflow: workflow.name || workflow.id || 'unknown',
  'Execution ID': execution.id || '',
  'Execution URL': execution.url || '',
  'Failed Node': execution.lastNodeExecuted || trigger?.error?.node?.name || '',
  Mode: execution.mode || trigger?.mode || '',
  'Error Message': message,
  Details: details,
};

console.error(`[job-automation] WORKFLOW FAILED: ${row.Workflow} (execution ${row['Execution ID']}) at "${row['Failed Node']}": ${message}`);

// @include settings
const sheetId = String(readSettings().GOOGLE_SHEET_ID || '').trim();
return [{ json: { sheetId, report: row, values: [ERROR_HEADERS.map((h) => sheetSafe(row[h]))] } }];
