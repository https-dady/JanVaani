import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { closeRedis, initRedis } from '../src/config/redis.js';
import { env, validateProductionConfig } from '../src/config/env.js';
import { CitizenProfile, Issue } from '../src/models/index.js';
import { runSeed } from '../src/scripts/seed.js';

const VALID_PNG_BUFFER = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

let mongod;
let app;
let seeded;
let tempUploadDir;

beforeAll(async () => {
  tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'janvaani-sec-test-'));
  env.uploadDir = tempUploadDir;

  mongod = await MongoMemoryServer.create();
  await connectDB(mongod.getUri());
  await initRedis();
  seeded = await runSeed();
  app = createApp();
}, 60000);

afterAll(async () => {
  await closeRedis();
  await disconnectDB();
  if (mongod) await mongod.stop();
  if (tempUploadDir) fs.rmSync(tempUploadDir, { recursive: true, force: true });
});

async function loginAs(mobileOrEmail, password) {
  const res = await request(app).post('/api/v1/auth/login').send({
    mobileNumber: mobileOrEmail,
    password
  });
  expect(res.status).toBe(200);
  return res.body.data;
}

describe('Phase 5-9 Security, Edge-Case & Concurrency Regression Suite', () => {
  it('enforces CORS allowlist, prevents ReDoS regex crash, and returns 400 on malformed JSON', async () => {
    const evilCors = await request(app)
      .get('/health')
      .set('Origin', 'https://evil-attacker.example');
    expect(evilCors.headers['access-control-allow-origin']).toBeUndefined();

    const goodCors = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:5173');
    expect(goodCors.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    // Regex injection / ReDoS attempt returns clean 200 instead of MongoServerError 500
    const regexAttack = await request(app).get('/api/v1/issues/feed?search=[unclosed((((.*)*)*))');
    expect(regexAttack.status).toBe(200);

    // Malformed JSON returns 400 INVALID_JSON instead of 500
    const badJson = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{broken_json');
    expect(badJson.status).toBe(400);
    expect(badJson.body.code).toBe('INVALID_JSON');

    // NoSQL object injection rejected by Zod
    const nosqlLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ mobileNumber: { $ne: null }, password: 'anything' });
    expect(nosqlLogin.status).toBe(400);
    expect(nosqlLogin.body.code).toBe('VALIDATION_ERROR');
  });

  it('rejects invalid bounding boxes and spoofed/oversized/malformed file uploads', async () => {
    const badBbox = await request(app).get(
      '/api/v1/issues/map?minLng=80&minLat=18&maxLng=70&maxLat=19'
    );
    expect(badBbox.status).toBe(400);

    const planetBbox = await request(app).get(
      '/api/v1/issues/map?minLng=-180&minLat=-90&maxLng=180&maxLat=90'
    );
    expect(planetBbox.status).toBe(400);

    const citizen = await loginAs('+919876543210', 'Citizen@2026!');

    // HTML/XSS disguised as image/png fails magic byte verification
    const fakePng = Buffer.from('<html><script>alert(1)</script></html>');
    const spoofedRes = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizen.accessToken}`)
      .field('title', 'XSS Spoof Upload Attempt')
      .field('description', 'Attempting to upload HTML script pretending to be a PNG photo.')
      .field('category', 'GARBAGE')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('captureLat', '18.5308')
      .field('captureLng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', fakePng, { filename: 'xss.png', contentType: 'image/png' });
    expect(spoofedRes.status).toBe(400);

    // Oversized > 8MB upload rejected cleanly with 400 UPLOAD_ERROR
    const tooBig = Buffer.alloc(9 * 1024 * 1024, 0xff);
    const bigRes = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizen.accessToken}`)
      .field('title', 'Oversized Upload Attempt')
      .field('description', 'Attempting to upload a 9MB file exceeding the 8MB Multer cap.')
      .field('category', 'GARBAGE')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('captureLat', '18.5308')
      .field('captureLng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', tooBig, { filename: 'huge.jpg', contentType: 'image/jpeg' });
    expect(bigRes.status).toBe(400);
    expect(bigRes.body.code).toBe('UPLOAD_ERROR');
  });

  it('prevents double-counting under concurrent Hype and concurrent Resolution Verification', async () => {
    const citizen = await loginAs('+919876543210', 'Citizen@2026!');
    const wardAuth = await loginAs('+919000000030', 'Authority@2026!');

    // Create fresh issue for concurrency verification
    const created = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizen.accessToken}`)
      .field('title', 'Concurrency verification drain overflow')
      .field('description', 'Testing concurrent hype clicks and verification race lock safety.')
      .field('category', 'DRAINAGE_OVERFLOW')
      .field('severity', 'HIGH')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('captureLat', '18.5308')
      .field('captureLng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', VALID_PNG_BUFFER, { filename: 'drain.png', contentType: 'image/png' });

    expect(created.status).toBe(201);
    const issueId = created.body.data.issue.id;

    // Fire 8 concurrent Hype requests from the same citizen
    const hypeResponses = await Promise.all(
      Array.from({ length: 8 }, () =>
        request(app)
          .post(`/api/v1/issues/${issueId}/hype`)
          .set('Authorization', `Bearer ${citizen.accessToken}`)
      )
    );
    expect(hypeResponses.every((r) => r.status === 200)).toBe(true);
    const afterHype = await Issue.findById(issueId).lean();
    expect(afterHype.hypeCount).toBe(1);

    // Submit resolution
    const resSubmit = await request(app)
      .post(`/api/v1/issues/${issueId}/resolution`)
      .set('Authorization', `Bearer ${wardAuth.accessToken}`)
      .field('description', 'Drain cleared and desilted completely.')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', VALID_PNG_BUFFER, { filename: 'done.png', contentType: 'image/png' });
    expect(resSubmit.status).toBe(201);

    const profileBefore = await CitizenProfile.findOne({ userId: citizen.user.id }).lean();
    const solvedBefore = profileBefore.stats.solvedReports;

    // Fire 5 concurrent ACCEPT verifications — only 1 must succeed!
    const verifyResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app)
          .post(`/api/v1/issues/${issueId}/verify`)
          .set('Authorization', `Bearer ${citizen.accessToken}`)
          .field('decision', 'ACCEPT')
      )
    );
    const successes = verifyResponses.filter((r) => r.status === 200);
    expect(successes.length).toBe(1);

    const profileAfter = await CitizenProfile.findOne({ userId: citizen.user.id }).lean();
    expect(profileAfter.stats.solvedReports).toBe(solvedBefore + 1);
  });

  it('blocks all cross-role, IDOR, and privilege-escalation attempts and enforces production secret checks', async () => {
    const citizen = await loginAs('+919876543210', 'Citizen@2026!');
    const wardAuth = await loginAs('+919000000030', 'Authority@2026!');
    const blockAuth = await loginAs('+919000000020', 'Authority@2026!');
    const ward2Issue = await Issue.findOne({ issueCode: 'JV-2081' }).lean();

    // Citizen cannot hit admin/authority routes
    const cAdmin = await request(app)
      .get('/api/v1/admin/citizens')
      .set('Authorization', `Bearer ${citizen.accessToken}`);
    expect(cAdmin.status).toBe(403);

    const cAuth = await request(app)
      .get('/api/v1/authority/issues')
      .set('Authorization', `Bearer ${citizen.accessToken}`);
    expect(cAuth.status).toBe(403);

    // Ward 1 authority cannot mutate Ward 2 issue
    const wCrossStatus = await request(app)
      .patch(`/api/v1/issues/${String(ward2Issue._id)}/status`)
      .set('Authorization', `Bearer ${wardAuth.accessToken}`)
      .send({ status: 'IN_PROGRESS', publicNote: 'Unauthorized cross ward update' });
    expect(wCrossStatus.status).toBe(403);

    // Block authority cannot create another Block Authority or NP Head
    const blkPrivEsc = await request(app)
      .post('/api/v1/authority/accounts')
      .set('Authorization', `Bearer ${blockAuth.accessToken}`)
      .send({
        fullName: 'Lateral Escalation',
        mobileNumber: '9822001199',
        password: 'Password@123',
        designation: 'Block Officer',
        employeeCode: 'BLK-ESC-1',
        authorityLevel: 'BLOCK_AUTHORITY'
      });
    expect(blkPrivEsc.status).toBe(403);

    // Validate production secret check rejects default dev secrets
    const prevEnv = env.nodeEnv;
    env.nodeEnv = 'production';
    expect(() => validateProductionConfig()).toThrow(/Security configuration error/);
    env.nodeEnv = prevEnv;
  });
});
