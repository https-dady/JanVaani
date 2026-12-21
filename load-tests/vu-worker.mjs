import http from 'http';
import { performance } from 'perf_hooks';
import { parentPort, workerData } from 'worker_threads';

const {
  port,
  vuCount,
  rampMs,
  holdMs,
  thinkMinMs,
  thinkMaxMs,
  mode,
  viralIssueId,
  citizenTokens,
  citizenCredentials,
  authorityToken,
  issueIds
} = workerData;

// Valid JPEG SOI + APP0 header + minimal frame (>= 32 bytes for validateMagicBytes)
const TINY_JPEG = Buffer.from(
  'ffd8ffe000104a46494600010101004800480000ffe10008457869660000ffdb0043000302020302020303030304030304050805050404050a070706080c0a0c0c0b0a0b0b0d0e12100d0e110e0b0b1016101113141515150c0f171816141812141514ffc0000b080001000101011100ffc4001400010000000000000000000000000000000affda0008010100003f00d2cf20ffd9',
  'hex'
);

const BOUNDARY = '----JanVaaniLoadBoundary7f3a';
const agent = new http.Agent({
  keepAlive: true,
  maxSockets: Math.max(128, vuCount + 32),
  maxFreeSockets: Math.min(256, vuCount + 16)
});

function buildMultipartReport(seedNum) {
  const lat = (18.515 + (seedNum % 35) * 0.001).toFixed(6);
  const lng = (73.825 + (seedNum % 45) * 0.001).toFixed(6);
  const capturedAt = new Date().toISOString();
  const fields = {
    title: `Load Benchmark Pothole Report ${seedNum}`,
    description: `Load test live submission ${seedNum} testing upload persistence and ward routing under concurrency.`,
    category: 'ROAD_POTHOLE',
    severity: 'HIGH',
    lat,
    lng,
    captureLat: lat,
    captureLng: lng,
    capturedAt,
    accuracyMeters: '8',
    addressText: `Load Test Junction ${seedNum}, Pune`,
    reportAnonymously: 'true',
    confirmedNotDuplicate: 'true'
  };

  const parts = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
        'utf8'
      )
    );
  }
  parts.push(
    Buffer.from(
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="photo"; filename="cap.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`,
      'utf8'
    )
  );
  parts.push(TINY_JPEG);
  parts.push(Buffer.from(`\r\n--${BOUNDARY}--\r\n`, 'utf8'));
  return Buffer.concat(parts);
}

function sendHttp({ method, path, headers = {}, body = null }) {
  return new Promise((resolve) => {
    const start = performance.now();
    let settled = false;
    const done = (ok, status, timeout = false, errType = null) => {
      if (settled) return;
      settled = true;
      resolve({ latencyMs: performance.now() - start, ok, status, timeout, errType });
    };

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        agent,
        headers: body
          ? { ...headers, 'Content-Length': body.length }
          : headers
      },
      (res) => {
        res.resume();
        res.on('end', () => {
          const ok = res.statusCode >= 200 && res.statusCode < 400;
          done(ok, res.statusCode, false, ok ? null : `HTTP_${res.statusCode}`);
        });
      }
    );

    req.setTimeout(10000, () => {
      req.destroy(new Error('REQUEST_TIMEOUT'));
      done(false, 0, true, 'TIMEOUT');
    });

    req.on('error', (err) => {
      done(false, 0, false, err.code || err.message || 'SOCKET_ERR');
    });

    if (body) req.write(body);
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pickOperation(vuIdx, iter) {
  const token = citizenTokens[vuIdx % citizenTokens.length];
  if (mode === 'spike_viral') {
    const r = iter % 10;
    if (r < 4) {
      return {
        op: 'detail',
        method: 'GET',
        path: `/api/v1/issues/${viralIssueId}`,
        headers: { Authorization: `Bearer ${token}` }
      };
    }
    if (r < 6) {
      return {
        op: 'hype',
        method: 'POST',
        path: `/api/v1/issues/${viralIssueId}/hype`,
        headers: { Authorization: `Bearer ${token}` }
      };
    }
    if (r < 8) {
      return {
        op: 'feed',
        method: 'GET',
        path: `/api/v1/issues/feed?sort=trending&limit=20`,
        headers: { Authorization: `Bearer ${token}` }
      };
    }
    const body = Buffer.from(JSON.stringify({ body: `Spike support comment iter ${iter}` }));
    return {
      op: 'comment',
      method: 'POST',
      path: `/api/v1/issues/${viralIssueId}/comments`,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body
    };
  }

  const r = (iter * 17 + vuIdx * 31) % 100;
  const issueId = issueIds[(vuIdx + iter) % issueIds.length];

  if (r < 35) {
    const page = (iter % 3) + 1;
    return {
      op: 'feed',
      method: 'GET',
      path: `/api/v1/issues/feed?sort=trending&limit=20&page=${page}`,
      headers: { Authorization: `Bearer ${token}` }
    };
  }
  if (r < 60) {
    const jitter = ((vuIdx + iter) % 5) * 0.002;
    return {
      op: 'map',
      method: 'GET',
      path: `/api/v1/issues/map?minLng=${(73.82 + jitter).toFixed(4)}&minLat=${(18.51 + jitter).toFixed(4)}&maxLng=${(73.88 + jitter).toFixed(4)}&maxLat=${(18.55 + jitter).toFixed(4)}&zoom=14`,
      headers: { Authorization: `Bearer ${token}` }
    };
  }
  if (r < 75) {
    return {
      op: 'detail',
      method: 'GET',
      path: `/api/v1/issues/${issueId}`,
      headers: { Authorization: `Bearer ${token}` }
    };
  }
  if (r < 85) {
    return {
      op: 'notifications',
      method: 'GET',
      path: `/api/v1/notifications?limit=20`,
      headers: { Authorization: `Bearer ${token}` }
    };
  }
  if (r < 90) {
    return {
      op: 'hype',
      method: iter % 2 === 0 ? 'POST' : 'DELETE',
      path: `/api/v1/issues/${issueId}/hype`,
      headers: { Authorization: `Bearer ${token}` }
    };
  }
  if (r < 94) {
    const body = Buffer.from(JSON.stringify({ body: `Concurrent citizen follow-up ${vuIdx}-${iter}` }));
    return {
      op: 'comment',
      method: 'POST',
      path: `/api/v1/issues/${issueId}/comments`,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body
    };
  }
  if (r < 97) {
    return {
      op: 'authority_dash',
      method: 'GET',
      path: `/api/v1/authority/issues?limit=25`,
      headers: { Authorization: `Bearer ${authorityToken}` }
    };
  }
  if (r < 99) {
    const mob = citizenCredentials[vuIdx % citizenCredentials.length];
    return {
      op: 'login',
      method: 'POST',
      path: `/api/v1/auth/login`,
      headers: { 'Content-Type': 'application/json' },
      body: Buffer.from(JSON.stringify({ mobileNumber: mob, password: 'Citizen@2026!' }))
    };
  }
  const reportBody = buildMultipartReport(vuIdx * 1000 + iter);
  return {
    op: 'report_create',
    method: 'POST',
    path: `/api/v1/issues`,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/form-data; boundary=${BOUNDARY}`
    },
    body: reportBody
  };
}

async function run() {
  const latencies = [];
  const statuses = {};
  const errTypes = {};
  const byOp = {};
  let total = 0;
  let success = 0;
  let failed = 0;
  let timeouts = 0;

  const startAt = Date.now();
  const stopAt = startAt + rampMs + holdMs;

  const tasks = [];
  for (let i = 0; i < vuCount; i++) {
    const delay = rampMs > 0 ? Math.floor((i / vuCount) * rampMs) : 0;
    tasks.push(
      (async () => {
        if (delay > 0) await sleep(delay);
        let iter = 0;
        while (Date.now() < stopAt) {
          const spec = pickOperation(i, iter++);
          const res = await sendHttp(spec);
          if (Date.now() <= stopAt + 1500) {
            total += 1;
            latencies.push(res.latencyMs);
            const codeKey = String(res.status || 'ERR');
            statuses[codeKey] = (statuses[codeKey] || 0) + 1;
            byOp[spec.op] = (byOp[spec.op] || 0) + 1;
            if (res.ok) {
              success += 1;
            } else {
              failed += 1;
              if (res.timeout) timeouts += 1;
              if (res.errType) errTypes[res.errType] = (errTypes[res.errType] || 0) + 1;
            }
          }
          if (thinkMaxMs > 0) {
            const wait =
              thinkMinMs + Math.floor(Math.random() * Math.max(1, thinkMaxMs - thinkMinMs));
            if (wait > 0) await sleep(wait);
          }
        }
      })()
    );
  }

  await Promise.all(tasks);
  agent.destroy();

  parentPort.postMessage({
    total,
    success,
    failed,
    timeouts,
    statuses,
    errTypes,
    byOp,
    latencies
  });
}

run();
