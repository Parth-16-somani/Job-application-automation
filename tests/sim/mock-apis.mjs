/**
 * In-memory mocks of the external APIs, enforcing the request contracts the
 * workflows depend on:
 *   Apify      POST /v2/acts/:actor/runs, GET /v2/actor-runs/:id, GET /v2/datasets/:id/items, GET /v2/users/me
 *   OpenAI     POST /v1/responses (strict json_schema)
 *   Gemini     POST /v1beta/models/:model:generateContent (responseJsonSchema)
 *   Google Docs  GET/POST /v1/documents, POST /v1/documents/:id:batchUpdate
 *   Google Sheets  spreadsheet metadata, values get/append/batchUpdate, :batchUpdate
 */
import { masterResumeDoc } from '../fixtures/master-resume.mjs';
import { assertStrictSchema, validate } from './schema.mjs';

const json = (status, body) => ({ status, body });

export function createMockApis({
  sheetId = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdEF',
  masterDocId = '1MaStErReSuMeDoC0123456789abcdefghijklmnOP',
  jobs = [],
  trackedJobIds = [],
  createTabs = true,
  apify = { pollsUntilDone: 2, finalStatus: 'SUCCEEDED' },
  llm,
  openaiTransientFailures = 0,
} = {}) {
  const state = {
    apifyRuns: [],
    polls: 0,
    docs: new Map(),
    sheet: { tabs: new Map(), batchRequests: [] },
    openaiCalls: 0,
    geminiCalls: 0,
    openaiFailuresLeft: openaiTransientFailures,
  };

  let nextSheetId = 100;
  const addTab = (title) => state.sheet.tabs.set(title, { sheetId: nextSheetId++, rows: [] });
  addTab('Sheet1');
  if (createTabs) {
    for (const t of ['Jobs', 'Runs', 'Errors']) addTab(t);
    state.sheet.tabs.get('Jobs').rows.push(['Job ID', '…headers…']);
    for (const id of trackedJobIds) state.sheet.tabs.get('Jobs').rows.push([id]);
  }

  function requireCred(req, name) {
    if (req.credential !== name) throw new Error(`Expected credential "${name}" for ${req.url}, got "${req.credential}"`);
  }

  // ---------------------------------------------------------------- Apify
  function apifyApi(req, url) {
    requireCred(req, 'Apify API Token');
    let m;
    if (req.method === 'POST' && (m = url.pathname.match(/^\/v2\/acts\/([^/]+)\/runs$/))) {
      if (!/^[\w.-]+~[\w.-]+$/.test(decodeURIComponent(m[1]))) return json(404, { error: { type: 'record-not-found', message: 'Actor was not found' } });
      if (!Array.isArray(req.body?.urls) || req.body.urls.length === 0) return json(400, { error: { type: 'invalid-input', message: 'Input is not valid: urls is required' } });
      const run = { id: `RUN${state.apifyRuns.length + 1}aBcDeFgHiJkL`, actId: m[1], status: 'READY', defaultDatasetId: `DS${state.apifyRuns.length + 1}xYzAbCdEfGhIj`, input: req.body };
      state.apifyRuns.push(run);
      return json(201, { data: { ...run, startedAt: new Date().toISOString() } });
    }
    if (req.method === 'GET' && (m = url.pathname.match(/^\/v2\/actor-runs\/([^/]+)$/))) {
      const run = state.apifyRuns.find((r) => r.id === m[1]);
      if (!run) return json(404, { error: { type: 'record-not-found', message: 'Actor run was not found' } });
      if (req.query.waitForFinish !== '60') throw new Error('Expected waitForFinish=60 long polling');
      state.polls++;
      run.status = state.polls >= apify.pollsUntilDone ? apify.finalStatus : 'RUNNING';
      return json(200, { data: { ...run, statusMessage: run.status === 'FAILED' ? 'The Actor process was killed: out of memory' : null, usageTotalUsd: 0.042 } });
    }
    if (req.method === 'GET' && (m = url.pathname.match(/^\/v2\/datasets\/([^/]+)\/items$/))) {
      if (!state.apifyRuns.some((r) => r.defaultDatasetId === m[1])) return json(404, { error: { message: 'Dataset was not found' } });
      if (req.query.clean !== 'true' || req.query.format !== 'json') throw new Error('Expected clean=true&format=json');
      return json(200, jobs);
    }
    if (req.method === 'GET' && url.pathname === '/v2/users/me') {
      return json(200, { data: { id: 'usr123', username: 'parth-somani', plan: { id: 'FREE' } } });
    }
    return json(404, { error: { message: `No Apify mock for ${req.method} ${url.pathname}` } });
  }

  // ---------------------------------------------------------------- LLMs
  function openaiApi(req) {
    requireCred(req, 'OpenAI API Key');
    state.openaiCalls++;
    if (state.openaiFailuresLeft > 0) {
      state.openaiFailuresLeft--;
      return json(429, { error: { message: 'Rate limit reached for requests', type: 'requests', code: 'rate_limit_exceeded' } });
    }
    const b = req.body;
    if (!b?.model || !Array.isArray(b.input) || b.input[0].role !== 'system' || b.input[1].role !== 'user') throw new Error('Malformed Responses API body');
    const fmt = b.text?.format;
    if (fmt?.type !== 'json_schema' || fmt.strict !== true || !fmt.name) throw new Error('Expected text.format json_schema strict');
    assertStrictSchema(fmt.schema);
    const data = llm.respond({ schemaName: fmt.name, system: b.input[0].content, user: b.input[1].content });
    const problems = validate(fmt.schema, data);
    if (problems.length) throw new Error(`Fake LLM produced output violating the schema: ${problems.join('; ')}`);
    return json(200, {
      id: `resp_${state.openaiCalls}`,
      object: 'response',
      status: 'completed',
      model: `${b.model}-2026-08-05`,
      output: [
        { type: 'reasoning', id: 'rs_1', summary: [] },
        { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: JSON.stringify(data), annotations: [] }] },
      ],
      usage: { input_tokens: Math.round(b.input[1].content.length / 4), output_tokens: Math.round(JSON.stringify(data).length / 4), total_tokens: 0 },
    });
  }

  function geminiApi(req, url) {
    requireCred(req, 'Gemini API Key');
    state.geminiCalls++;
    const m = url.pathname.match(/^\/v1beta\/models\/([\w.-]+):generateContent$/);
    if (!m) return json(404, { error: { code: 404, message: 'Not found', status: 'NOT_FOUND' } });
    const b = req.body;
    const gc = b?.generationConfig;
    if (gc?.responseMimeType !== 'application/json' || !gc.responseJsonSchema) throw new Error('Expected JSON response config');
    const system = b.systemInstruction?.parts?.[0]?.text;
    const user = b.contents?.[0]?.parts?.[0]?.text;
    if (!system || !user) throw new Error('Malformed Gemini body');
    const schemaName = gc.responseJsonSchema.properties.summary ? 'tailored_resume' : gc.responseJsonSchema.properties.atsKeywords ? 'job_posting_analysis' : 'setup_check';
    const data = llm.respond({ schemaName, system, user });
    const problems = validate(gc.responseJsonSchema, data);
    if (problems.length) throw new Error(`Fake LLM produced invalid output: ${problems.join('; ')}`);
    return json(200, {
      candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(data) }] }, finishReason: 'STOP', index: 0 }],
      usageMetadata: { promptTokenCount: Math.round(user.length / 4), candidatesTokenCount: 500, totalTokenCount: 0 },
      modelVersion: m[1],
    });
  }

  // ---------------------------------------------------------------- Google Docs
  function docsApi(req, url) {
    requireCred(req, 'Google Docs account');
    let m;
    if (req.method === 'GET' && (m = url.pathname.match(/^\/v1\/documents\/([\w-]+)$/))) {
      if (m[1] === masterDocId) return json(200, masterResumeDoc(masterDocId));
      if (state.docs.has(m[1])) return json(200, state.docs.get(m[1]));
      return json(404, { error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' } });
    }
    if (req.method === 'POST' && url.pathname === '/v1/documents') {
      if (!req.body?.title) return json(400, { error: { message: 'title required' } });
      const documentId = `1DoC${String(state.docs.size + 1).padStart(4, '0')}aBcDeFgHiJkLmNoPqRsTuVwXyZ01234`;
      state.docs.set(documentId, { documentId, title: req.body.title, text: '', requests: [] });
      return json(200, { documentId, title: req.body.title });
    }
    if (req.method === 'POST' && (m = url.pathname.match(/^\/v1\/documents\/([\w-]+):batchUpdate$/))) {
      const doc = state.docs.get(m[1]);
      if (!doc) return json(404, { error: { message: 'Document not found' } });
      const requests = req.body?.requests;
      if (!Array.isArray(requests) || !requests.length) return json(400, { error: { message: 'requests required' } });
      const insert = requests[0].insertText;
      if (!insert || insert.location.index !== 1) return json(400, { error: { message: 'first request must insert text at index 1' } });
      const end = 1 + insert.text.length;
      for (const r of requests.slice(1)) {
        const range = (r.updateTextStyle || r.updateParagraphStyle || r.createParagraphBullets)?.range;
        if (!range) return json(400, { error: { message: `Unsupported request ${Object.keys(r)[0]}` } });
        if (!(range.startIndex >= 1 && range.endIndex <= end && range.endIndex > range.startIndex)) {
          return json(400, { error: { message: `Invalid range ${JSON.stringify(range)} (document end ${end})` } });
        }
        const fields = (r.updateTextStyle || r.updateParagraphStyle)?.fields;
        if ((r.updateTextStyle || r.updateParagraphStyle) && !fields) return json(400, { error: { message: 'fields is required' } });
      }
      doc.text = insert.text;
      doc.requests = requests;
      return json(200, { documentId: doc.documentId, replies: requests.map(() => ({})), writeControl: {} });
    }
    return json(404, { error: { message: `No Docs mock for ${req.method} ${url.pathname}` } });
  }

  // ---------------------------------------------------------------- Google Sheets
  function sheetsApi(req, url) {
    requireCred(req, 'Google Sheets account');
    const m = url.pathname.match(/^\/v4\/spreadsheets\/([\w-]+)(.*)$/);
    if (!m || m[1] !== sheetId) return json(404, { error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' } });
    const rest = decodeURIComponent(m[2]);
    const tabOf = (range) => {
      const title = range.split('!')[0];
      const tab = state.sheet.tabs.get(title);
      if (!tab) throw Object.assign(new Error(`Unable to parse range: ${range}`), { status: 400 });
      return tab;
    };
    try {
      if (req.method === 'GET' && rest === '') {
        return json(200, { sheets: [...state.sheet.tabs].map(([title, t]) => ({ properties: { sheetId: t.sheetId, title, index: 0, sheetType: 'GRID' } })) });
      }
      let v;
      if (req.method === 'GET' && (v = rest.match(/^\/values\/(.+)$/))) {
        const range = v[1];
        const tab = tabOf(range);
        if (range.endsWith('!A2:A')) {
          const values = tab.rows.slice(1).map((r) => [r[0]]).filter((r) => r[0] !== undefined && r[0] !== '');
          return json(200, { range, majorDimension: 'ROWS', ...(values.length ? { values } : {}) });
        }
        return json(200, { range, majorDimension: 'ROWS', values: tab.rows });
      }
      if (req.method === 'POST' && (v = rest.match(/^\/values\/(.+):append$/))) {
        const tab = tabOf(v[1]);
        if (!['RAW', 'USER_ENTERED'].includes(req.query.valueInputOption)) return json(400, { error: { message: 'valueInputOption required' } });
        const values = req.body?.values;
        if (!Array.isArray(values) || !values.every(Array.isArray)) return json(400, { error: { message: 'values must be a 2D array' } });
        tab.rows.push(...values);
        return json(200, { spreadsheetId: sheetId, updates: { updatedRows: values.length } });
      }
      if (req.method === 'POST' && rest === '/values:batchUpdate') {
        for (const d of req.body.data) {
          const tab = tabOf(d.range);
          tab.rows[0] = d.values[0];
        }
        return json(200, { spreadsheetId: sheetId, totalUpdatedRows: req.body.data.length });
      }
      if (req.method === 'POST' && rest === ':batchUpdate') {
        const replies = [];
        const knownIds = () => new Set([...state.sheet.tabs.values()].map((t) => t.sheetId));
        for (const r of req.body.requests) {
          state.sheet.batchRequests.push(r);
          if (r.addSheet) {
            const title = r.addSheet.properties.title;
            if (state.sheet.tabs.has(title)) return json(400, { error: { message: `A sheet with the name "${title}" already exists.` } });
            addTab(title);
            replies.push({ addSheet: { properties: { sheetId: state.sheet.tabs.get(title).sheetId, title } } });
            continue;
          }
          const body = Object.values(r)[0];
          const id = body.range?.sheetId ?? body.properties?.sheetId ?? body.rule?.ranges?.[0]?.sheetId;
          if (!knownIds().has(id)) return json(400, { error: { message: `No grid with id: ${id}` } });
          replies.push({});
        }
        return json(200, { spreadsheetId: sheetId, replies });
      }
    } catch (e) {
      return json(e.status || 500, { error: { message: e.message } });
    }
    return json(404, { error: { message: `No Sheets mock for ${req.method} ${rest}` } });
  }

  async function http(req) {
    const url = new URL(req.url);
    if (url.host === 'api.apify.com') return apifyApi(req, url);
    if (url.host === 'api.openai.com' && url.pathname === '/v1/responses') return openaiApi(req);
    if (url.host === 'generativelanguage.googleapis.com') return geminiApi(req, url);
    if (url.host === 'docs.googleapis.com') return docsApi(req, url);
    if (url.host === 'sheets.googleapis.com') return sheetsApi(req, url);
    throw new Error(`Unexpected request to ${req.url}`);
  }

  return { http, state, sheetId, masterDocId };
}
