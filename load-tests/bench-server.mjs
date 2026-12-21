import fs from 'fs/promises';
import http from 'http';
import { createRequire } from 'module';
import os from 'os';
import path from 'path';
import { monitorEventLoopDelay } from 'perf_hooks';

const require = createRequire(new URL('../backend/package.json', import.meta.url));
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');

const tempUploadDir = path.join(os.tmpdir(), `janvaani-bench-uploads-${process.pid}`);
process.env.NODE_ENV = 'test';
process.env.ML_SERVICE_URL = 'http://127.0.0.1:59999';
process.env.UPLOAD_DIR = tempUploadDir;
delete process.env.ENABLE_TEST_RATE_LIMIT;

const { createApp } = await import('../backend/src/app.js');
const { connectDB, disconnectDB } = await import('../backend/src/config/db.js');
const { closeRedis, initRedis } = await import('../backend/src/config/redis.js');
const { ISSUE_CATEGORIES, ISSUE_STATUS, PUBLIC_REPORTER_NAME, ROLES, SEVERITY } = await import(
  '../backend/src/config/constants.js'
);
const { CitizenProfile, Comment, Department, Issue, Notification, PrivateIdentity, User } = await import(
  '../backend/src/models/index.js'
);
const { signAccessToken } = await import('../backend/src/services/tokenService.js');
const { runSeed } = await import('../backend/src/scripts/seed.js');

async function seedLoadFixture(base) {
  const depts = await Department.find().lean();
  const sharedHash = await bcrypt.hash('Citizen@2026!', 10);

  const userDocs = [];
  for (let i = 1; i <= 200; i++) {
    userDocs.push({
      mobileNumber: `+9199000${String(i).padStart(5, '0')}`,
      passwordHash: sharedHash,
      role: ROLES.CITIZEN,
      isVerified: true,
      status: 'ACTIVE'
    });
  }
  const insertedUsers = await User.insertMany(userDocs);

  await PrivateIdentity.insertMany(
    insertedUsers.map((u, idx) => ({
      userId: u._id,
      fullName: `Load Citizen ${idx + 1}`,
      mobileNumber: u.mobileNumber,
      verifiedChannel: 'SMS',
      verifiedAt: new Date()
    }))
  );

  await CitizenProfile.insertMany(
    insertedUsers.map((u) => ({
      userId: u._id,
      publicDisplayName: PUBLIC_REPORTER_NAME,
      defaultNagarPalikaId: base.np._id,
      defaultBlockId: base.blockA._id,
      defaultWardId: base.ward1._id
    }))
  );

  const citizenTokens = insertedUsers.map((u) => signAccessToken(u));

  const statuses = [ISSUE_STATUS.REPORTED, ISSUE_STATUS.IN_PROGRESS, ISSUE_STATUS.ESCALATED, ISSUE_STATUS.SOLVED];
  const severities = [SEVERITY.LOW, SEVERITY.MEDIUM, SEVERITY.HIGH, SEVERITY.CRITICAL];
  const issueDocs = [];
  const now = Date.now();

  for (let i = 1; i <= 120; i++) {
    const cat = ISSUE_CATEGORIES[i % ISSUE_CATEGORIES.length];
    const sev = severities[i % severities.length];
    const st = statuses[i % statuses.length];
    const ward = i % 3 === 0 ? base.ward2 : base.ward1;
    const dept = depts[i % depts.length];
    const latOffset = ((i % 15) - 7) * 0.0022;
    const lngOffset = (Math.floor(i / 15) - 4) * 0.0028;

    issueDocs.push({
      issueCode: `JV-LOAD-${String(i).padStart(4, '0')}`,
      reporterUserId: insertedUsers[i % insertedUsers.length]._id,
      publicReporterName: PUBLIC_REPORTER_NAME,
      title: `Bench Civic Issue #${i} (${cat})`,
      description: `Automated concurrency benchmark record #${i} created across Ward geometry for geospatial and feed pagination stress testing.`,
      category: cat,
      severity: sev,
      status: st,
      location: {
        type: 'Point',
        coordinates: [73.848 + lngOffset, 18.531 + latOffset]
      },
      addressText: `Bench Sector ${i}, Shivajinagar, Pune`,
      nagarPalikaId: base.np._id,
      blockId: base.blockA._id,
      wardId: ward._id,
      departmentId: dept?._id,
      assignedAuthorityId: base.wardAuth.profile._id,
      routingMethod: 'POLYGON_INTERSECT',
      hypeCount: (i * 7) % 90,
      commentCount: i % 5,
      escalationLevel: st === ISSUE_STATUS.ESCALATED ? 2 : 0,
      slaDueAt: new Date(now + 48 * 3600 * 1000),
      nextEscalationAt: st === ISSUE_STATUS.SOLVED ? null : new Date(now + 24 * 3600 * 1000),
      resolvedAt: st === ISSUE_STATUS.SOLVED ? new Date(now - 3600 * 1000) : null,
      latestPublicUpdate: 'Benchmark fixture active.'
    });
  }

  const insertedIssues = await Issue.insertMany(issueDocs);
  const issueIds = insertedIssues.map((d) => String(d._id));

  return {
    citizenTokens,
    citizenCredentials: insertedUsers.slice(0, 20).map((u) => u.mobileNumber),
    authorityToken: signAccessToken(base.wardAuth.user),
    superAdminToken: signAccessToken(base.superAdmin),
    issueIds
  };
}

async function main() {
  await fs.mkdir(tempUploadDir, { recursive: true });
  const mongod = await MongoMemoryServer.create();
  await connectDB(mongod.getUri());
  await initRedis();

  const base = await runSeed();
  const fixture = await seedLoadFixture(base);

  const app = createApp();
  const elHist = monitorEventLoopDelay({ resolution: 10 });
  elHist.enable();

  const wrapperServer = http.createServer((req, res) => {
    if (req.url?.startsWith('/__bench/stats')) {
      const mem = process.memoryUsage();
      const cpu = process.cpuUsage();
      const payload = {
        rssMB: +(mem.rss / 1048576).toFixed(2),
        heapUsedMB: +(mem.heapUsed / 1048576).toFixed(2),
        heapTotalMB: +(mem.heapTotal / 1048576).toFixed(2),
        externalMB: +(mem.external / 1048576).toFixed(2),
        cpuUserMs: +(cpu.user / 1000).toFixed(2),
        cpuSystemMs: +(cpu.system / 1000).toFixed(2),
        elMeanMs: +(elHist.mean / 1e6).toFixed(2),
        elP99Ms: +(elHist.percentile(99) / 1e6).toFixed(2),
        elMaxMs: +(elHist.max / 1e6).toFixed(2),
        rateLimitEnabled: process.env.ENABLE_TEST_RATE_LIMIT === 'true'
      };
      if (req.url.includes('reset=1')) {
        elHist.reset();
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
      return;
    }

    if (req.url === '/__bench/enable-rl' && req.method === 'POST') {
      process.env.ENABLE_TEST_RATE_LIMIT = 'true';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ enabled: true }));
      return;
    }

    if (req.url === '/__bench/counts') {
      Promise.all([
        Issue.countDocuments(),
        Comment.countDocuments(),
        Notification.countDocuments()
      ]).then(([issues, comments, notifications]) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ issues, comments, notifications }));
      });
      return;
    }

    if (req.url === '/__bench/shutdown' && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ shuttingDown: true }));
      setTimeout(() => shutdown(), 50);
      return;
    }

    app(req, res);
  });

  wrapperServer.keepAliveTimeout = 65000;
  wrapperServer.headersTimeout = 66000;

  await new Promise((resolve) => wrapperServer.listen({ port: 0, host: '127.0.0.1', backlog: 2048 }, resolve));
  const { port } = wrapperServer.address();

  process.stdout.write(
    `BENCH_READY=${JSON.stringify({
      port,
      citizenTokens: fixture.citizenTokens,
      citizenCredentials: fixture.citizenCredentials,
      authorityToken: fixture.authorityToken,
      superAdminToken: fixture.superAdminToken,
      issueIds: fixture.issueIds
    })}\n`
  );

  const shutdown = async () => {
    elHist.disable();
    wrapperServer.close(async () => {
      await closeRedis();
      await disconnectDB();
      await mongod.stop();
      await fs.rm(tempUploadDir, { recursive: true, force: true }).catch(() => {});
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('BENCH_SERVER_FATAL:', err);
  process.exit(1);
});
