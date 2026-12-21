import { spawn } from 'child_process';
import fs from 'fs/promises';
import http from 'http';
import os from 'os';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';
import { Worker } from 'worker_threads';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.join(__dirname, 'benchmark-results.json');
const WORKER_FILE = path.join(__dirname, 'vu-worker.mjs');
const SERVER_FILE = path.join(__dirname, 'bench-server.mjs');
const NUM_WORKERS = Math.min(4, Math.max(2, os.cpus().length));

function fetchJson(port, urlPath, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, json: JSON.parse(data || '{}') });
        } catch {
          resolve({ status: res.statusCode, raw: data });
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

function summarizeLatencies(allLatencies) {
  if (!allLatencies.length) return {};
  allLatencies.sort((a, b) => a - b);
  const sum = allLatencies.reduce((acc, v) => acc + v, 0);
  const pct = (p) => allLatencies[Math.min(allLatencies.length - 1, Math.floor((p / 100) * allLatencies.length))];
  return {
    avgMs: +(sum / allLatencies.length).toFixed(2),
    minMs: +allLatencies[0].toFixed(2),
    p50Ms: +pct(50).toFixed(2),
    p90Ms: +pct(90).toFixed(2),
    p95Ms: +pct(95).toFixed(2),
    p99Ms: +pct(99).toFixed(2),
    maxMs: +allLatencies[allLatencies.length - 1].toFixed(2)
  };
}

async function runWave({
  name,
  port,
  totalVUs,
  rampMs,
  holdMs,
  thinkMinMs = 250,
  thinkMaxMs = 650,
  mode = 'mixed',
  fixture
}) {
  const beforeStats = (await fetchJson(port, '/__bench/stats?reset=1')).json;
  const started = Date.now();

  const perWorkerBase = Math.floor(totalVUs / NUM_WORKERS);
  const remainder = totalVUs % NUM_WORKERS;

  const workerResults = await Promise.all(
    Array.from({ length: NUM_WORKERS }, (_, wIdx) => {
      const wVUs = perWorkerBase + (wIdx < remainder ? 1 : 0);
      if (wVUs === 0) return Promise.resolve({ total: 0, success: 0, failed: 0, timeouts: 0, statuses: {}, errTypes: {}, byOp: {}, latencies: [] });
      return new Promise((resolve, reject) => {
        const w = new Worker(WORKER_FILE, {
          workerData: {
            port,
            vuCount: wVUs,
            rampMs,
            holdMs,
            thinkMinMs,
            thinkMaxMs,
            mode,
            viralIssueId: fixture.issueIds[0],
            citizenTokens: fixture.citizenTokens,
            citizenCredentials: fixture.citizenCredentials,
            authorityToken: fixture.authorityToken,
            issueIds: fixture.issueIds
          }
        });
        w.once('message', resolve);
        w.once('error', reject);
        w.once('exit', (code) => {
          if (code !== 0) reject(new Error(`Worker exited ${code}`));
        });
      });
    })
  );

  const wallSec = (Date.now() - started) / 1000;
  const afterStats = (await fetchJson(port, '/__bench/stats')).json;

  let total = 0;
  let success = 0;
  let failed = 0;
  let timeouts = 0;
  const statuses = {};
  const errTypes = {};
  const byOp = {};
  const latencies = [];

  for (const r of workerResults) {
    total += r.total;
    success += r.success;
    failed += r.failed;
    timeouts += r.timeouts;
    for (const [k, v] of Object.entries(r.statuses)) statuses[k] = (statuses[k] || 0) + v;
    for (const [k, v] of Object.entries(r.errTypes)) errTypes[k] = (errTypes[k] || 0) + v;
    for (const [k, v] of Object.entries(r.byOp)) byOp[k] = (byOp[k] || 0) + v;
    for (const l of r.latencies) latencies.push(l);
  }

  const cpuDeltaMs =
    afterStats.cpuUserMs - beforeStats.cpuUserMs + (afterStats.cpuSystemMs - beforeStats.cpuSystemMs);
  const approxCpuPct = +((cpuDeltaMs / (wallSec * 1000)) * 100).toFixed(1);

  const summary = {
    scenario: name,
    virtualUsers: totalVUs,
    durationSec: +wallSec.toFixed(2),
    totalRequests: total,
    successfulRequests: success,
    failedRequests: failed,
    timeouts,
    errorPct: total ? +((failed / total) * 100).toFixed(2) : 0,
    timeoutPct: total ? +((timeouts / total) * 100).toFixed(2) : 0,
    rps: +(total / wallSec).toFixed(2),
    latency: summarizeLatencies(latencies),
    statuses,
    errTypes,
    byOp,
    serverResources: {
      rssMB: afterStats.rssMB,
      heapUsedMB: afterStats.heapUsedMB,
      cpuCoreUtilPct: approxCpuPct,
      eventLoopMeanMs: afterStats.elMeanMs,
      eventLoopP99Ms: afterStats.elP99Ms,
      eventLoopMaxMs: afterStats.elMaxMs
    }
  };
  console.log(JSON.stringify(summary));
  return summary;
}

async function runSoak({ port, fixture }) {
  console.log('Starting Test F: Soak Test (300 VUs x 60s across 6 telemetry slices)...');
  const slices = [];
  for (let i = 1; i <= 6; i++) {
    const res = await runWave({
      name: `Test F Soak Slice ${i}/6 (300 VUs, 10s)`,
      port,
      totalVUs: 300,
      rampMs: i === 1 ? 2000 : 0,
      holdMs: i === 1 ? 8000 : 10000,
      thinkMinMs: 250,
      thinkMaxMs: 650,
      fixture
    });
    slices.push(res);
  }
  return slices;
}

async function runSpike({ port, fixture }) {
  console.log('Starting Test E: Spike Test (100 -> 1,200 viral VUs -> 100 recovery)...');
  const baseline = await runWave({
    name: 'Test E.1 Spike Baseline (100 VUs)',
    port,
    totalVUs: 100,
    rampMs: 1000,
    holdMs: 5000,
    thinkMinMs: 200,
    thinkMaxMs: 400,
    mode: 'spike_viral',
    fixture
  });
  const burst = await runWave({
    name: 'Test E.2 Spike Viral Burst (1,200 VUs)',
    port,
    totalVUs: 1200,
    rampMs: 0,
    holdMs: 12000,
    thinkMinMs: 50,
    thinkMaxMs: 150,
    mode: 'spike_viral',
    fixture
  });
  const recovery = await runWave({
    name: 'Test E.3 Spike Recovery (100 VUs)',
    port,
    totalVUs: 100,
    rampMs: 0,
    holdMs: 8000,
    thinkMinMs: 200,
    thinkMaxMs: 400,
    mode: 'spike_viral',
    fixture
  });
  return { baseline, burst, recovery };
}

async function runRateLimitVerification(port) {
  await fetchJson(port, '/__bench/enable-rl', 'POST');
  let okCount = 0;
  let limitedCount = 0;
  const results = await Promise.all(
    Array.from({ length: 280 }, () => fetchJson(port, '/api/v1/issues/feed?limit=5'))
  );
  for (const r of results) {
    if (r.status === 200) okCount += 1;
    else if (r.status === 429) limitedCount += 1;
  }
  return { sent: 280, allowed200: okCount, rateLimited429: limitedCount };
}

async function main() {
  const child = spawn(process.execPath, [SERVER_FILE], {
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const fixture = await new Promise((resolve, reject) => {
    const rl = readline.createInterface({ input: child.stdout });
    const timer = setTimeout(() => reject(new Error('Bench server startup timeout')), 45000);
    rl.on('line', (line) => {
      if (line.startsWith('BENCH_READY=')) {
        clearTimeout(timer);
        resolve(JSON.parse(line.slice('BENCH_READY='.length)));
      }
    });
    child.stderr.on('data', (d) => process.stderr.write(d));
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Bench server exited prematurely with ${code}`));
    });
  });

  const port = fixture.port;
  const results = {
    startedAt: new Date().toISOString(),
    host: {
      platform: os.platform(),
      arch: os.arch(),
      cpuModel: os.cpus()[0]?.model,
      logicalCores: os.cpus().length,
      totalMemGB: +(os.totalmem() / 1024 ** 3).toFixed(2),
      nodeVersion: process.version
    },
    tests: {}
  };

  try {
    // Test A: 100 VUs
    results.tests.testA_100vu = await runWave({
      name: 'Test A: 100 Concurrent VUs',
      port,
      totalVUs: 100,
      rampMs: 4000,
      holdMs: 12000,
      thinkMinMs: 250,
      thinkMaxMs: 650,
      fixture
    });

    // Test B: 500 VUs
    results.tests.testB_500vu = await runWave({
      name: 'Test B: 500 Concurrent VUs',
      port,
      totalVUs: 500,
      rampMs: 5000,
      holdMs: 15000,
      thinkMinMs: 250,
      thinkMaxMs: 650,
      fixture
    });

    // Test C: 1,000 VUs
    results.tests.testC_1000vu = await runWave({
      name: 'Test C: 1,000 Concurrent VUs',
      port,
      totalVUs: 1000,
      rampMs: 6000,
      holdMs: 18000,
      thinkMinMs: 250,
      thinkMaxMs: 650,
      fixture
    });

    // Test D: Stress Test (push beyond 1,000 VUs with aggressive 30-90ms think time)
    results.tests.testD_stress = [];
    for (const vus of [1000, 1500, 2000, 2500]) {
      const step = await runWave({
        name: `Test D Stress (${vus} aggressive VUs)`,
        port,
        totalVUs: vus,
        rampMs: 2000,
        holdMs: 10000,
        thinkMinMs: 30,
        thinkMaxMs: 90,
        fixture
      });
      results.tests.testD_stress.push(step);
    }

    // Test E: Spike Test
    results.tests.testE_spike = await runSpike({ port, fixture });

    // Test F: Soak Test (60s)
    results.tests.testF_soak = await runSoak({ port, fixture });

    // Test G: Rate limiter verification
    results.tests.rateLimitGuardrail = await runRateLimitVerification(port);
    console.log('RATE_LIMIT_CHECK:', JSON.stringify(results.tests.rateLimitGuardrail));

    results.finalDbCounts = (await fetchJson(port, '/__bench/counts')).json;
    results.completedAt = new Date().toISOString();

    await fs.writeFile(OUT_PATH, JSON.stringify(results, null, 2));
    console.log(`BENCHMARK_COMPLETE -> ${OUT_PATH}`);
  } finally {
    await fetchJson(port, '/__bench/shutdown', 'POST').catch(() => {});
    setTimeout(() => {
      if (!child.killed) child.kill();
    }, 2000);
  }
}

main().catch((err) => {
  console.error('BENCHMARK_FAILED:', err);
  process.exit(1);
});
