/** Structural checks on the importable workflow JSON. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadWorkflows, WORKFLOW_DIR } from './helpers.mjs';

const workflows = loadWorkflows();
const credentials = JSON.parse(fs.readFileSync(path.join(WORKFLOW_DIR, '..', 'n8n', 'credentials.json'), 'utf8'));
const SUPPORTED = {
  'n8n-nodes-base.code': [2],
  'n8n-nodes-base.httpRequest': [4.2],
  'n8n-nodes-base.if': [2],
  'n8n-nodes-base.executeWorkflow': [1.2],
  'n8n-nodes-base.executeWorkflowTrigger': [1.1],
  'n8n-nodes-base.scheduleTrigger': [1.2],
  'n8n-nodes-base.manualTrigger': [1],
  'n8n-nodes-base.errorTrigger': [1],
};

test('workflows/ is up to date with src/ (run: npm run build)', () => {
  const before = Object.fromEntries(fs.readdirSync(WORKFLOW_DIR).map((f) => [f, fs.readFileSync(path.join(WORKFLOW_DIR, f), 'utf8')]));
  execFileSync(process.execPath, [path.join(WORKFLOW_DIR, '..', 'scripts', 'build-workflows.mjs')]);
  for (const [f, content] of Object.entries(before)) assert.equal(fs.readFileSync(path.join(WORKFLOW_DIR, f), 'utf8'), content, `${f} was stale`);
});

test('every workflow has the fields n8n needs to import it', () => {
  assert.equal(workflows.length, 6);
  const ids = new Set();
  for (const wf of workflows) {
    assert.match(wf.id, /^[A-Za-z0-9]{16}$/);
    assert.ok(!ids.has(wf.id));
    ids.add(wf.id);
    assert.ok(wf.name && Array.isArray(wf.nodes) && wf.connections && wf.settings);
    assert.equal(wf.settings.executionOrder, 'v1');
    assert.equal(wf.active, false);
  }
});

test('nodes use supported types/versions, unique names, valid connections', () => {
  for (const wf of workflows) {
    const names = new Set();
    for (const n of wf.nodes) {
      assert.ok(SUPPORTED[n.type]?.includes(n.typeVersion), `${wf.name}: ${n.type} v${n.typeVersion}`);
      assert.ok(!names.has(n.name), `${wf.name}: duplicate node ${n.name}`);
      names.add(n.name);
      assert.match(n.id, /^[0-9a-f-]{36}$/);
      assert.equal(n.position.length, 2);
    }
    for (const [from, { main }] of Object.entries(wf.connections)) {
      assert.ok(names.has(from), `${wf.name}: connection from unknown ${from}`);
      for (const out of main) for (const c of out) assert.ok(names.has(c.node), `${wf.name}: connection to unknown ${c.node}`);
    }
    // Every non-trigger node is reachable.
    const targets = new Set(Object.values(wf.connections).flatMap(({ main }) => main.flat().map((c) => c.node)));
    for (const n of wf.nodes) if (!/Trigger$/i.test(n.type)) assert.ok(targets.has(n.name), `${wf.name}: ${n.name} is not connected`);
  }
});

test('cross-workflow references and credentials resolve', () => {
  const ids = new Set(workflows.map((w) => w.id));
  const creds = new Map(credentials.map((c) => [c.id, c]));
  for (const wf of workflows) {
    if (wf.settings.errorWorkflow) assert.ok(ids.has(wf.settings.errorWorkflow));
    for (const n of wf.nodes) {
      if (n.type === 'n8n-nodes-base.executeWorkflow') assert.ok(ids.has(n.parameters.workflowId.value), `${n.name} → missing workflow`);
      for (const [type, ref] of Object.entries(n.credentials || {})) {
        const c = creds.get(ref.id);
        assert.ok(c, `${wf.name}/${n.name}: credential ${ref.id} missing`);
        assert.equal(c.type, type);
        assert.equal(c.name, ref.name);
      }
    }
  }
});

test('all external HTTP calls retry and Code nodes never read $json in all-items mode', () => {
  for (const wf of workflows) {
    for (const n of wf.nodes) {
      if (n.type === 'n8n-nodes-base.httpRequest') {
        assert.equal(n.retryOnFail, true, `${n.name} should retry`);
        assert.ok(n.waitBetweenTries <= 5000, 'n8n caps waitBetweenTries at 5000 ms');
        assert.ok(n.parameters.options.timeout > 0);
      }
      if (n.type === 'n8n-nodes-base.code') assert.ok(!/\$json\b/.test(n.parameters.jsCode), `${n.name} uses $json`);
    }
  }
});

test('no secrets are committed; credentials only reference environment variables', () => {
  const blob = JSON.stringify(workflows) + JSON.stringify(credentials);
  assert.ok(!/sk-[A-Za-z0-9]{20,}|apify_api_[A-Za-z0-9]{10,}|AIza[0-9A-Za-z_-]{30,}/.test(blob));
  for (const c of credentials.filter((c) => c.type === 'httpHeaderAuth')) assert.match(c.data.value, /^=\{\{.*\$env\.\w+.*\}\}$/);
});
