import { randomUUID } from "node:crypto";

// Fixture generation only. This script has no network or spreadsheet operations.
const runId = randomUUID();
const waves = [1, 2, 5, 10].map(concurrency => ({
  concurrency,
  submissions: Array.from({ length: concurrency }, (_, index) => ({
    submissionId: randomUUID(),
    name: `TEST ONLY ${runId.slice(0, 8)} ${concurrency}-${index}`,
    message: index % 2 ? `Synthetic staging wish ${runId}` : "",
    attendance: index % 4 ? "attending" : "not-attending",
    guestCount: index % 4 ? index % 3 + 1 : 0,
    website: "",
  })),
}));

console.log(JSON.stringify({
  runId,
  execution: "NOT EXECUTED: requires a separately approved test backend and test Sheet",
  expectedNewRows: 18,
  waves,
  retryCases: waves.map(wave => ({ label: `Replay ${wave.concurrency}-guest first submission after a lost acknowledgement`, payload: wave.submissions[0] })),
}, null, 2));
