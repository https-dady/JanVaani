# JanVaani — Load & Stress Test Report (`LOAD_TEST_REPORT.md`)

**Execution Date:** 2026-12-21  
**Target Stack:** Isolated `JanVaani` Node.js HTTP/Express API + Socket.IO + MongoDB (`MongoMemoryServer` local `mongod`, `maxPoolSize: 50`) + In-Memory Redis Store (`load-tests/bench-server.mjs`), driven by a 4-thread `worker_threads` HTTP Keep-Alive Virtual User engine (`load-tests/run-concurrent-benchmark.mjs`).  
**Host Hardware:** Windows 11 (`win32 x64`), `Intel(R) Core(TM) Ultra 5 225H` (`14` logical cores), `15.23 GB` RAM, `Node.js v24.18.1`.  

> **Tooling Transparency Note:** `k6` is not pre-installed on this host (`load-tests/k6/janvaani-load-test.js` is preserved for staging Kubernetes/CI runners where `k6` is installed). All metrics below are **real, directly measured virtual-user concurrency results** recorded into `load-tests/benchmark-results.json`, NOT fabricated projections. During API load waves (`Tests A–F`), `NODE_ENV=test` bypassed the single-IP `240/min` rate limiter (tested separately in `Rate Limit Guardrail Verification`), and `ML_SERVICE_URL` used local geospatial fallback while live CPU CLIP concurrency (`Test G`) was benchmarked separately against `:8000`.

---

## 1. Optimization Impact Summary (Single-Process Node API: Before vs. After)

During baseline testing, profiling exposed two bottlenecks: (1) `resolveAuthenticatedUser` executed 1–2 live MongoDB queries (`User` + `AuthorityProfile`) per request, saturating 1 Node CPU core (`100.9%–118.2%`), and (2) default TCP listen `backlog = 511` dropped burst connections (`ECONNREFUSED`) under aggressive stress.

After implementing a **15s Redis Auth Cache (`cache:auth:user:<id>` with immediate invalidation on revocation/status change)** and tuning **`backlog: 2048` + `keepAliveTimeout: 65000`**, re-running the full suite yielded:

| Scenario | VUs | Before Avg / P95 (ms) | After Avg / P95 (ms) | Before RPS | After RPS | Error % (After) |
|---|---|---|---|---|---|---|
| **Test A (Normal Load)** | 100 | 194.66 / 513.84 | **71.89 / 244.94** (**2.71x faster**) | 132.23 | **163.03 (+23.3%)** | **0.00%** |
| **Test B (Target Lower Bound)** | 500 | 2322.94 / 3603.16 | **1693.75 / 2980.55** | 149.32 | **197.51 (+32.3%)** | **0.00%** |
| **Test C (Target Upper Bound)** | 1,000 | 5317.47 / 8431.01 | **3893.40 / 6690.34** | 119.51 | **168.20 (+40.7%)** | **0.87%** |
| **Test E.1 (Spike Baseline)** | 100 | 1731.47 / 4685.63 | **59.35 / 143.78** (**29.1x faster**) | 42.68 | **243.45** | **0.00%** |
| **Test E.3 (Spike Recovery)** | 100 | 195.97 / 364.39 | **96.54 / 321.62** | 192.20 | **238.38** | **0.00%** |

---

## 2. Detailed Measured Results (Post-Optimization Run)

Workload mix for **Tests A, B, C, D, F**: `35%` Feed (`GET /issues/feed`), `25%` Progressive Map (`GET /issues/map`), `15%` Issue Detail, `10%` Notifications, `5%` Hype toggle, `4%` Comments, `3%` Authority Dashboard (`GET /authority/issues`), `2%` bcrypt Login, `1%` Multipart Report Upload (`POST /issues`).

### Tests A, B, C: Concurrent Virtual User Scaling (`250–650 ms` VU think time)

| Metric | Test A (`100` VUs, 16.71s) | Test B (`500` VUs, 21.69s) | Test C (`1,000` VUs, 27.46s) |
|---|---|---|---|
| **Total Requests / Success** | 2,724 / 2,724 | 4,284 / 4,284 | 4,619 / 4,579 (`40` HTTP 10s timeouts) |
| **Error % / Timeout %** | `0.00%` / `0.00%` | `0.00%` / `0.00%` | `0.87%` / `0.87%` |
| **Throughput (RPS)** | `163.03` | `197.51` | `168.20` |
| **Min / Avg / Median (P50)** | `1.66` / `71.89` / `38.02 ms` | `3.03` / `1693.75` / `1799.24 ms` | `2.16` / `3893.40` / `4045.10 ms` |
| **P90 / P95 / P99 / Max** | `183.34` / `244.94` / `381.33` / `606.57 ms` | `2608.62` / `2980.55` / `3708.51` / `7772.44 ms` | `6173.42` / `6690.34` / `8200.02` / `10018.11 ms` |
| **Server RSS / Heap Used** | `391.19 MB` / `145.82 MB` | `547.29 MB` / `170.86 MB` | `745.69 MB` / `275.46 MB` |
| **CPU (1 core %) / EL P99** | `85.6%` / `75.37 ms` | `108.6%` / `133.76 ms` | `109.1%` / `146.41 ms` |

**Diagnosis:** On a **single Node.js process**, CPU saturates one logical core (`~109%`) between `200–500` concurrent active VUs due to synchronous/JSON express work, Mongoose serialization, and `bcrypt` password verification (`2%` login mix). Requests stay `0%` error through `500 VUs` and `99.13%` successful at `1,000 VUs`, while queueing pushes latency up (`p95 = 2.98s` @ 500 VUs, `6.69s` @ 1,000 VUs). Meeting `< 500ms` P95 at `500–1,000` concurrent VUs requires multi-worker clustering (4–8 Node processes on multi-core hosts) + external Redis (`@socket.io/redis-adapter`).

---

### Test D: Stress Test & Breaking Point Analysis (`30–90 ms` aggressive think time)

| Aggressive VUs | Total Req | Success | Errors (Refused / Timeout) | Error % | Avg / P95 / Max (ms) | Event Loop P99 | Server RSS (MB) |
|---|---|---|---|---|---|---|---|
| **1,000 VUs** | 2,252 | 2,228 | `0` ECONNREFUSED / `24` TIMEOUT | **1.07%** | 4281.05 / 7176.89 / 10013.13 | 190.32 ms | 903.03 MB |
| **1,500 VUs** | 4,812 | 1,768 | `2,795` ECONNREFUSED / `249` TIMEOUT | **63.26%** | 2781.47 / 10001.52 / 10015.07 | 194.77 ms | 1050.36 MB |
| **2,000 VUs** | 23,289 | 713 | `21,322` ECONNREFUSED / `1,254` TIMEOUT | **96.94%** | 695.78 / 10004.31 / 10066.67 | 178.91 ms | 1157.76 MB |
| **2,500 VUs** | 36,389 | 660 | `34,632` ECONNREFUSED / `1,097` TIMEOUT | **98.19%** | 421.34 / 10055.70 / 10133.73 | 156.76 ms | 1204.03 MB |

**Observed Breaking Point:** Raising `backlog` to `2048` eliminated all connection drops at `1,000` aggressive VUs (`124 -> 0` `ECONNREFUSED`). Between **1,000 and 1,500 simultaneous low-think-time VUs** on a single Windows Node process + local `MongoMemoryServer`, Windows loopback/listener queuing saturates and rejects new sockets (`ECONNREFUSED`).

---

### Test E: Viral Issue Spike Test (`100 -> 1,200 -> 100` VUs on Issue Detail + Hype + Comment)

| Phase | VUs | Requests | Error % | Timeout % | RPS | Avg / P50 / P95 (ms) | Event Loop P99 |
|---|---|---|---|---|---|---|---|
| **E.1 Baseline** | 100 | 1,560 | `0.00%` | `0.00%` | `243.45` | `59.35` / `42.84` / `143.78 ms` | `31.10 ms` |
| **E.2 Viral Burst** | 1,200 | 2,593 | `0.00%` | `0.00%` | `162.56` | `4776.96` / `4727.83` / `6670.54 ms` | `47.25 ms` |
| **E.3 Recovery** | 100 | 2,036 | `0.00%` | `0.00%` | `238.38` | `96.54` / `65.60` / `321.62 ms` | `37.58 ms` |

**Result:** **Zero dropped requests (`0.00%`)** during an instantaneous `12x` jump to `1,200` concurrent VUs, and immediate full recovery back to `96.54 ms` average latency (`238.38 RPS`).

---

### Test F: Soak Test (`300` Concurrent VUs for ~60s across 6 Telemetry Slices)

| Slice | Requests | Error % | RPS | Avg / P95 (ms) | RSS (MB) | Heap Used (MB) | EL P99 (ms) |
|---|---|---|---|---|---|---|---|
| 1/6 (11.65s) | 1,806 | `0.00%` | `154.98` | 1197.43 / 2155.63 | 1109.15 | 251.30 | 152.96 |
| 2/6 (11.36s) | 1,814 | `0.00%` | `159.71` | 1323.28 / 1985.96 | 1104.99 | 216.70 | 134.61 |
| 3/6 (11.62s) | 1,824 | `0.00%` | `157.01` | 1345.51 / 2032.02 | 1098.91 | 213.81 | 132.38 |
| 4/6 (11.62s) | 1,843 | `0.00%` | `158.67` | 1325.04 / 2035.38 | 1097.96 | 215.79 | 143.13 |
| 5/6 (11.40s) | 1,866 | `0.00%` | `163.66` | 1276.72 / 2086.15 | 1086.30 | 182.50 | 130.48 |
| 6/6 (11.41s) | 1,869 | `0.00%` | `163.75` | 1278.91 / 2021.92 | 1101.61 | 242.07 | 128.71 |

**Result:** `11,022` consecutive requests executed across 60s with **0 errors**, **0 timeouts**, stable `~1.10 GB` RSS (declining slightly from `1109` to `1101 MB`), stable `182–251 MB` GC-reclaimed heap, and improving throughput (`154.98 -> 163.75 RPS`). Database persisted `518` total issues, `1,360` comments, and `1,756` notifications cleanly without deadlocks.

---

## 3. Additional Measured Subsystem Benchmarks

1. **Global IP Rate Limiter Verification (`Rate Limit Guardrail`):** Firing `280` rapid requests from a single client IP against `apiLimiter` (`maxRequests: 240 / 60s`) allowed exactly **`240` (`200 OK`)** and rejected **`40` (`429 TooManyRequestsError`)** with `0` crashes or HTTP `5xx` errors.
2. **Live PyTorch CLIP ML Concurrency (`:8000 /classify-image`):**
   - `5` concurrent image classification requests: `5/5` HTTP `200`, `1.09s` wall (`4.57 RPS`), `avg = 995.4 ms`, `p50 = 1048.2 ms`, `p95 = 1093.9 ms`.
   - `15` concurrent image classification requests: `15/15` HTTP `200`, `1.25s` wall (`12.00 RPS`), `avg = 1173.9 ms`, `p50 = 1166.6 ms`, `p95 = 1248.5 ms`.
   - **ML Scaling Conclusion:** CPU CLIP processes ~12 concurrent classifications/sec comfortably on batch overlap, meaning 500+ active users uploading issues simultaneously need dedicated multi-worker / GPU inference instances or async queue buffering (`mlTimeoutMs = 15000` falls back deterministically if ML is saturated).
