// Check Run Status — evaluates the Apify run after each long-poll (waitForFinish=60).
// Loops until SUCCEEDED, fails fast on FAILED/ABORTED/TIMED-OUT, and gives up
// after APIFY_MAX_WAIT_SECONDS.
const run = $input.first().json.data;
if (!run || !run.id) {
  throw new Error(`Unexpected response from the Apify API (no run data): ${JSON.stringify($input.first().json).slice(0, 300)}`);
}

const { maxPolls } = $('Build Apify Input').first().json;
const poll = $runIndex + 1;
const consoleUrl = `https://console.apify.com/view/runs/${run.id}`;

if (['FAILED', 'ABORTED', 'ABORTING', 'TIMED-OUT', 'TIMING-OUT'].includes(run.status)) {
  throw new Error(`Apify run ${run.id} ended with status ${run.status}${run.statusMessage ? ` (${run.statusMessage})` : ''}. Details: ${consoleUrl}`);
}

if (run.status === 'SUCCEEDED') {
  console.log(`[job-automation] Apify run ${run.id} succeeded after ${poll} poll(s)`);
  return [{
    json: {
      done: true,
      runId: run.id,
      datasetId: run.defaultDatasetId,
      polls: poll,
      usageTotalUsd: run.usageTotalUsd ?? null,
    },
  }];
}

if (poll >= maxPolls) {
  throw new Error(`Apify run ${run.id} is still ${run.status} after ${poll} minute(s). Increase APIFY_MAX_WAIT_SECONDS or lower MAX_JOBS_PER_SEARCH. Details: ${consoleUrl}`);
}

return [{ json: { done: false, runId: run.id, status: run.status, polls: poll } }];
