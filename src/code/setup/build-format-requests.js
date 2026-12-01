// Build Header & Format Requests — header rows, frozen/bold headers, a Status
// dropdown and colour coding on the Jobs tab. Safe to run repeatedly.
// @include sheet-schema
const byTitle = Object.fromEntries(($input.first().json.sheets || []).map((s) => [s.properties.title, s.properties.sheetId]));
for (const tab of Object.values(SHEET_TABS)) {
  if (byTitle[tab] === undefined) throw new Error(`Tab "${tab}" was not found after setup`);
}

const headerData = [
  { range: `${SHEET_TABS.jobs}!A1`, values: [JOB_HEADERS] },
  { range: `${SHEET_TABS.runs}!A1`, values: [RUN_HEADERS] },
  { range: `${SHEET_TABS.errors}!A1`, values: [ERROR_HEADERS] },
];

const jobsId = byTitle[SHEET_TABS.jobs];
const statusCol = JOB_HEADERS.indexOf('Status');
const scoreCol = JOB_HEADERS.indexOf('Match Score');
const requests = [];

for (const [tab, headers] of [[SHEET_TABS.jobs, JOB_HEADERS], [SHEET_TABS.runs, RUN_HEADERS], [SHEET_TABS.errors, ERROR_HEADERS]]) {
  const sheetId = byTitle[tab];
  requests.push({
    updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' },
  });
  requests.push({
    repeatCell: {
      range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: headers.length },
      cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.91, green: 0.93, blue: 0.98 } } },
      fields: 'userEnteredFormat(textFormat,backgroundColor)',
    },
  });
}

// Status dropdown on the Jobs tab (rows 2+).
requests.push({
  setDataValidation: {
    range: { sheetId: jobsId, startRowIndex: 1, startColumnIndex: statusCol, endColumnIndex: statusCol + 1 },
    rule: {
      condition: { type: 'ONE_OF_LIST', values: JOB_STATUSES.map((v) => ({ userEnteredValue: v })) },
      showCustomUi: true,
      strict: false,
    },
  },
});

// Highlight strong matches (score >= 75). Added only when the Jobs tab is new,
// so re-running setup doesn't stack duplicate rules.
const plan = $('Plan Sheet Tabs').first().json;
if (plan.missing.includes(SHEET_TABS.jobs)) requests.push({
  addConditionalFormatRule: {
    index: 0,
    rule: {
      ranges: [{ sheetId: jobsId, startRowIndex: 1, startColumnIndex: scoreCol, endColumnIndex: scoreCol + 1 }],
      booleanRule: {
        condition: { type: 'NUMBER_GREATER_THAN_EQ', values: [{ userEnteredValue: '75' }] },
        format: { backgroundColor: { red: 0.85, green: 0.94, blue: 0.85 } },
      },
    },
  },
});

return [{ json: { headerData, requests } }];
