'use strict';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function percentile(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

function stats(values) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return { count: 0 };
  return {
    count: sorted.length,
    min: sorted[0],
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: sorted[sorted.length - 1],
  };
}

// Run `worker` over `items` with at most `limit` in flight.
async function pool(items, limit, worker) {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

// Every load-test message carries this token so the receiver side can match
// it and compute end-to-end latency: LT|<runId>|<user>|<seq>|<sentAtEpochMs>
const TOKEN_RE = /LT\|([A-Za-z0-9_-]+)\|(\d+)\|(\d+)\|(\d{13})/;
const token = (runId, user, seq, sentAt) => `LT|${runId}|${user}|${seq}|${sentAt}`;

module.exports = { sleep, stats, pool, token, TOKEN_RE };
