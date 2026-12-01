// Plan Sheet Tabs — which of the Jobs / Runs / Errors tabs still need to be created.
// @include sheet-schema
const existing = new Set(($input.first().json.sheets || []).map((s) => s.properties.title));
const missing = Object.values(SHEET_TABS).filter((t) => !existing.has(t));
const requests = missing.map((title) => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } }));
return [{ json: { missing, needsTabs: missing.length > 0, requests } }];
