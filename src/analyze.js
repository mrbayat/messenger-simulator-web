'use strict';
// End-to-end check from the receiver's side. Feed it the receiving device's
// log (every decrypted message text must be logged with a timestamp) and the
// run's messages.jsonl; it reports delivery latency, lost and duplicate
// messages.
//
//   adb logcat -v epoch > receiver.log          (on the test machine)
//   node src/analyze.js results/<runId>/messages.jsonl receiver.log
//
// Timestamps: a line starting with epoch seconds ("1765612345.123", what
// `adb logcat -v epoch` prints) or with 13-digit epoch milliseconds.
// OFFSET_MS is added to receiver timestamps to correct clock skew between the
// phone and the load generators.
const fs = require('fs');
const readline = require('readline');
const { stats, TOKEN_RE } = require('./util');

function receiveTime(line) {
  let m = line.match(/^\s*(\d{10})\.(\d{3})/);
  if (m) return Number(m[1]) * 1000 + Number(m[2]);
  m = line.match(/^\s*(\d{13})\b/);
  return m ? Number(m[1]) : null;
}

async function main() {
  const [sentFile, receivedFile] = process.argv.slice(2);
  if (!sentFile || !receivedFile) {
    console.error('usage: node src/analyze.js <messages.jsonl> <receiver.log>');
    process.exit(2);
  }
  const offset = Number(process.env.OFFSET_MS || 0);
  const sent = new Map();
  for (const line of fs.readFileSync(sentFile, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    sent.set(`${r.runId}|${r.user}|${r.seq}`, r);
  }
  const runIds = new Set([...sent.values()].map((r) => r.runId));

  const received = new Map();
  let duplicates = 0;
  let unknown = 0;
  let untimed = 0;
  const lines = readline.createInterface({ input: fs.createReadStream(receivedFile) });
  for await (const line of lines) {
    const m = line.match(TOKEN_RE);
    if (!m || !runIds.has(m[1])) continue;
    const key = `${m[1]}|${m[2]}|${m[3]}`;
    if (!sent.has(key)) unknown += 1;
    if (received.has(key)) {
      duplicates += 1;
      continue;
    }
    const at = receiveTime(line);
    if (at === null) untimed += 1;
    received.set(key, at === null ? null : at + offset - Number(m[4]));
  }

  const lost = [...sent.keys()].filter((k) => !received.has(k));
  const lostButSentOk = lost.filter((k) => sent.get(k).ok);
  const latencies = [...received.values()].filter((v) => v !== null);
  const report = {
    sent: sent.size,
    sentOk: [...sent.values()].filter((r) => r.ok).length,
    received: received.size,
    lost: lost.length,
    lostAfterClientReportedSent: lostButSentOk.length,
    duplicates,
    receivedButNotInSentFile: unknown,
    linesWithoutTimestamp: untimed,
    endToEndMs: stats(latencies),
    lostSample: lostButSentOk.slice(0, 20),
  };
  if (latencies.some((v) => v < 0)) report.warning = 'negative latencies: clocks are out of sync, set OFFSET_MS';
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
