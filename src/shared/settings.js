// ---- Shared settings reader (inlined at build time) ----
// Settings come from environment variables ($env). Where $env is blocked
// (n8n Cloud, N8N_BLOCK_ENV_ACCESS_IN_NODE=true) n8n Variables ($vars) are used instead.
function readSettings() {
  let fromEnv = {};
  try { fromEnv = $env || {}; } catch (e) { fromEnv = {}; }
  let fromVars = {};
  try { fromVars = typeof $vars !== 'undefined' && $vars ? $vars : {}; } catch (e) { fromVars = {}; }
  return { ...fromVars, ...fromEnv };
}
// ---- end settings reader ----
