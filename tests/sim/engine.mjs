/**
 * Minimal n8n execution simulator used by the test suite.
 *
 * It runs the exact workflow JSON files from workflows/ — node graph, Code-node
 * JavaScript, {{ expressions }}, retries, error outputs, executeOnce,
 * alwaysOutputData, sub-workflows and the error workflow — against mocked HTTP
 * APIs. It follows n8n's "v1" execution order (depth-first, one branch at a time).
 * It is a test harness, not a replacement for n8n.
 */
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

export class NodeError extends Error {
  constructor(node, cause) {
    super(cause?.message || String(cause));
    this.node = node;
    this.cause = cause;
  }
}

export class Simulator {
  constructor({ workflows, env = {}, http, maxNodeRuns = 2000 }) {
    this.workflows = new Map(workflows.map((wf) => [wf.id, wf]));
    this.env = env;
    this.http = http;
    this.maxNodeRuns = maxNodeRuns;
    this.executionCounter = 1000;
    this.log = [];
    this.httpCalls = [];
  }

  /** Run a workflow from a trigger node. Returns { items, runData, error }. */
  async run(workflowId, { trigger, items = [{ json: {} }], depth = 0 } = {}) {
    const wf = this.workflows.get(workflowId);
    if (!wf) throw new Error(`Unknown workflow ${workflowId}`);
    if (depth > 5) throw new Error('Sub-workflow nesting too deep');
    const executionId = String(++this.executionCounter);
    const nodes = new Map(wf.nodes.map((n) => [n.name, n]));
    const start = trigger ? nodes.get(trigger) : wf.nodes.find((n) => /Trigger$|trigger$/.test(n.type));
    if (!start) throw new Error(`Trigger "${trigger}" not found in ${wf.name}`);

    const runData = new Map(); // name -> [{ outputs, error }]
    const ctx = { wf, executionId, nodes, runData, depth };
    const stack = [{ node: start, items, from: null }];
    let lastOutput = [];
    let runs = 0;

    try {
      while (stack.length) {
        const { node, items: input, from } = stack.pop();
        if (++runs > this.maxNodeRuns) throw new Error('Too many node executions (infinite loop?)');
        const outputs = await this.executeNode(ctx, node, input, from);
        const flat = outputs.find((o) => o && o.length) || [];
        lastOutput = outputs[0]?.length ? outputs[0] : flat;
        const conns = wf.connections[node.name]?.main || [];
        // Push children in reverse so the first output/first connection runs first.
        const next = [];
        conns.forEach((targets, outputIndex) => {
          const data = outputs[outputIndex];
          if (!data || data.length === 0) return;
          for (const t of targets || []) next.push({ node: nodes.get(t.node), items: data, from: node.name });
        });
        for (let i = next.length - 1; i >= 0; i--) stack.push(next[i]);
      }
      return { items: lastOutput, runData, executionId };
    } catch (err) {
      if (depth === 0 && wf.settings?.errorWorkflow && this.workflows.has(wf.settings.errorWorkflow)) {
        await this.run(wf.settings.errorWorkflow, {
          items: [{
            json: {
              execution: {
                id: executionId,
                url: `http://localhost:5678/workflow/${wf.id}/executions/${executionId}`,
                error: { message: err.message, stack: err.cause?.stack || err.stack },
                lastNodeExecuted: err.node,
                mode: 'trigger',
              },
              workflow: { id: wf.id, name: wf.name },
            },
          }],
          depth: 0,
        });
      }
      err.runData = runData;
      throw err;
    }
  }

  record(ctx, name, entry) {
    if (!ctx.runData.has(name)) ctx.runData.set(name, []);
    ctx.runData.get(name).push(entry);
  }

  async executeNode(ctx, node, inputItems, from) {
    const runIndex = ctx.runData.get(node.name)?.length || 0;
    let input = inputItems.map((i) => ({ json: i.json }));
    if (node.executeOnce) input = input.slice(0, 1);
    let outputs;
    try {
      outputs = await this.runHandler(ctx, node, input, runIndex, from);
    } catch (err) {
      this.log.push({ node: node.name, error: err.message });
      if (node.onError === 'continueErrorOutput') {
        const errItems = input.map((i) => ({ json: { ...i.json, error: { message: err.message } } }));
        const count = this.outputCount(node);
        outputs = Array.from({ length: count }, () => []);
        outputs[count - 1] = errItems;
        this.record(ctx, node.name, { outputs, error: err.message });
        return outputs;
      }
      if (node.onError === 'continueRegularOutput') {
        outputs = [[{ json: { error: err.message } }]];
        this.record(ctx, node.name, { outputs, error: err.message });
        return outputs;
      }
      this.record(ctx, node.name, { outputs: [], error: err.message });
      // Like n8n, errors from sub-workflows are reported on the calling node.
      throw new NodeError(node.name, err instanceof NodeError ? err.cause || err : err);
    }
    if (node.alwaysOutputData && outputs.every((o) => !o || o.length === 0)) outputs[0] = [{ json: {} }];
    this.record(ctx, node.name, { outputs });
    return outputs;
  }

  outputCount(node) {
    const base = node.type === 'n8n-nodes-base.if' ? 2 : 1;
    return node.onError === 'continueErrorOutput' ? base + 1 : base;
  }

  async runHandler(ctx, node, input, runIndex, from) {
    const t = node.type.replace('n8n-nodes-base.', '');
    switch (t) {
      case 'manualTrigger':
      case 'scheduleTrigger':
      case 'executeWorkflowTrigger':
      case 'errorTrigger':
        return [input];
      case 'code':
        return [await this.runCode(ctx, node, input, runIndex, from)];
      case 'httpRequest':
        return [await this.runHttp(ctx, node, input, runIndex)];
      case 'if':
        return this.runIf(ctx, node, input, runIndex);
      case 'executeWorkflow':
        return [await this.runExecuteWorkflow(ctx, node, input)];
      default:
        throw new Error(`Simulator does not support node type ${node.type}`);
    }
  }

  // ---------------------------------------------------------------- context helpers
  nodeAccessor(ctx, name) {
    const runs = ctx.runData.get(name);
    if (!ctx.nodes.has(name)) throw new Error(`Referenced node "${name}" does not exist`);
    const lastRun = runs?.[runs.length - 1];
    const items = () => {
      if (!lastRun) throw new Error(`Referenced node "${name}" has not been executed`);
      return lastRun.outputs.find((o) => o && o.length) || [];
    };
    return {
      get isExecuted() {
        return !!runs?.length;
      },
      all: () => items(),
      first: () => items()[0],
      last: () => items()[items().length - 1],
      get item() {
        return items()[0];
      },
    };
  }

  baseContext(ctx, input, runIndex, from) {
    return {
      $env: this.env,
      $: (name) => this.nodeAccessor(ctx, name),
      $runIndex: runIndex,
      $execution: { id: ctx.executionId, mode: 'trigger' },
      $workflow: { id: ctx.wf.id, name: ctx.wf.name },
      $prevNode: { name: from },
      $input: { all: () => input, first: () => input[0], last: () => input[input.length - 1], item: input[0] },
    };
  }

  async runCode(ctx, node, input, runIndex, from) {
    const base = this.baseContext(ctx, input, runIndex, from);
    const scope = { ...base, console: quietConsole(this.log, node.name) };
    const fn = new AsyncFunction(...Object.keys(scope), `"use strict";\n${node.parameters.jsCode}`);
    const result = await fn(...Object.values(scope));
    if (!Array.isArray(result)) throw new Error(`Code node "${node.name}" must return an array of items`);
    for (const item of result) {
      if (!item || typeof item !== 'object' || typeof item.json !== 'object' || item.json === null) {
        throw new Error(`Code node "${node.name}" returned an item without a json object`);
      }
    }
    // Simulate n8n serialising item data between nodes.
    return result.map((i) => ({ json: JSON.parse(JSON.stringify(i.json)) }));
  }

  evaluate(ctx, value, item, input, runIndex) {
    if (typeof value === 'string' && value.startsWith('=')) {
      const expr = value.slice(1);
      const scope = { ...this.baseContext(ctx, input, runIndex, null), $json: item?.json ?? {} };
      const evalOne = (code) => new Function(...Object.keys(scope), `"use strict"; return (${code});`)(...Object.values(scope));
      const whole = expr.match(/^\{\{([\s\S]*)\}\}$/);
      if (whole && !whole[1].includes('}}')) return evalOne(whole[1]);
      return expr.replace(/\{\{([\s\S]*?)\}\}/g, (_, code) => String(evalOne(code)));
    }
    if (Array.isArray(value)) return value.map((v) => this.evaluate(ctx, v, item, input, runIndex));
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, this.evaluate(ctx, v, item, input, runIndex)]));
    }
    return value;
  }

  // ---------------------------------------------------------------- HTTP Request
  async runHttp(ctx, node, input, runIndex) {
    const out = [];
    for (const item of input) {
      const p = this.evaluate(ctx, node.parameters, item, input, runIndex);
      const credType = p.authentication === 'genericCredentialType' ? p.genericAuthType : p.nodeCredentialType;
      const cred = node.credentials?.[credType];
      if (!cred) throw new Error(`Node "${node.name}" has no credential of type ${credType}`);
      const query = Object.fromEntries((p.queryParameters?.parameters || []).map((q) => [q.name, String(q.value)]));
      let body;
      if (p.sendBody) body = typeof p.jsonBody === 'string' ? JSON.parse(p.jsonBody) : p.jsonBody;
      const request = { node: node.name, method: p.method || 'GET', url: p.url, query, body, credential: cred.name, credentialType: credType };

      const tries = node.retryOnFail ? node.maxTries || 3 : 1;
      let response;
      let lastErr;
      for (let attempt = 1; attempt <= tries; attempt++) {
        this.httpCalls.push({ ...request, attempt });
        try {
          response = await this.http(request);
          if (response.status >= 400) {
            throw new Error(`${response.status} - ${JSON.stringify(response.body).slice(0, 300)}`);
          }
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
        }
      }
      if (lastErr) throw lastErr;
      const data = response.body;
      if (Array.isArray(data)) out.push(...data.map((d) => ({ json: d })));
      else out.push({ json: data ?? {} });
    }
    return out;
  }

  // ---------------------------------------------------------------- If (v2)
  runIf(ctx, node, input, runIndex) {
    const yes = [];
    const no = [];
    for (const item of input) {
      const { conditions, combinator } = node.parameters.conditions;
      const results = conditions.map((c) => {
        const left = this.evaluate(ctx, c.leftValue, item, input, runIndex);
        const right = this.evaluate(ctx, c.rightValue, item, input, runIndex);
        const { type, operation } = c.operator;
        if (type === 'boolean') return operation === 'true' ? left === true || left === 'true' : left === false || left === 'false';
        if (type === 'number') {
          const l = Number(left);
          const r = Number(right);
          return { gt: l > r, gte: l >= r, lt: l < r, lte: l <= r, equals: l === r }[operation];
        }
        if (type === 'string') return operation === 'equals' ? String(left) === String(right) : String(left) !== String(right);
        throw new Error(`Unsupported If operator ${type}.${operation}`);
      });
      const pass = combinator === 'or' ? results.some(Boolean) : results.every(Boolean);
      (pass ? yes : no).push(item);
    }
    return [yes, no];
  }

  // ---------------------------------------------------------------- Execute Workflow
  async runExecuteWorkflow(ctx, node, input) {
    const id = node.parameters.workflowId.value;
    const tries = node.retryOnFail ? node.maxTries || 3 : 1;
    const once = async (items) => {
      let lastErr;
      for (let attempt = 1; attempt <= tries; attempt++) {
        try {
          const res = await this.run(id, { items, depth: ctx.depth + 1 });
          return res.items;
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr;
    };
    if (node.parameters.mode === 'each') {
      const out = [];
      for (const item of input) out.push(...(await once([item])));
      return out;
    }
    return once(input);
  }
}

function quietConsole(log, node) {
  const push = (level) => (...args) => log.push({ node, level, message: args.join(' ') });
  return { log: push('log'), info: push('info'), warn: push('warn'), error: push('error') };
}
