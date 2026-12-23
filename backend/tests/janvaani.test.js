import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { closeRedis, initRedis } from '../src/config/redis.js';
import { env } from '../src/config/env.js';
import {
  AuditLog,
  Issue,
  SocialMediaIntegration
} from '../src/models/index.js';
import { runEscalationSweep, runVerificationExpirySweep } from '../src/services/escalationService.js';
import { runSeed } from '../src/scripts/seed.js';

// Minimal valid 1x1 PNG buffer (with PNG magic bytes)
const VALID_PNG_BUFFER = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

// Distinct valid 1x1 PNG buffer (generated programmatically so SHA-256 differs cleanly from VALID_PNG_BUFFER)
function buildSolidPng(r, g, b) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const chunk = (type, data) => {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([typeBuf, data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 0);
    return Buffer.concat([lenBuf, body, crcBuf]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const idat = zlib.deflateSync(Buffer.from([0, r, g, b]));
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}
const VALID_PNG_BUFFER_ALT = buildSolidPng(210, 95, 40);

let mongod;
let app;
let seeded;
let tempUploadDir;

beforeAll(async () => {
  tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'janvaani-uploads-'));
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

describe('JanVaani End-to-End Platform Verification', () => {
  let citizenToken;
  let citizenRefresh;
  let citizenId;
  let createdIssueId;

  it('registers a citizen via mobile OTP, enforces token rotation + reuse detection, and resets password', async () => {
    const reqOtp = await request(app).post('/api/v1/auth/citizen/signup/request-otp').send({
      fullName: 'Aarav Sharma',
      mobileNumber: '9822112233',
      password: 'StrongPassword@123',
      confirmPassword: 'StrongPassword@123'
    });
    expect(reqOtp.status).toBe(200);
    expect(reqOtp.body.data.devPreviewOtp).toMatch(/^\d{6}$/);

    // Wrong OTP rejected
    const badVerify = await request(app).post('/api/v1/auth/citizen/signup/verify-otp').send({
      mobileNumber: '9822112233',
      otp: '000000'
    });
    expect(badVerify.status).toBe(400);

    // Valid OTP verifies account & issues JWTs
    const verifyRes = await request(app).post('/api/v1/auth/citizen/signup/verify-otp').send({
      mobileNumber: '9822112233',
      otp: reqOtp.body.data.devPreviewOtp
    });
    expect(verifyRes.status).toBe(201);
    citizenToken = verifyRes.body.data.accessToken;
    citizenRefresh = verifyRes.body.data.refreshToken;
    citizenId = verifyRes.body.data.user.id;

    // Refresh rotation
    const refresh1 = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: citizenRefresh });
    expect(refresh1.status).toBe(200);
    const nextRefresh = refresh1.body.data.refreshToken;
    expect(nextRefresh).not.toBe(citizenRefresh);

    // Reusing rotated token triggers reuse detection & revokes family
    const reuseAttempt = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: citizenRefresh });
    expect(reuseAttempt.status).toBe(401);

    // Re-login cleanly
    const relogin = await loginAs('+919822112233', 'StrongPassword@123');
    citizenToken = relogin.accessToken;
    citizenRefresh = relogin.refreshToken;
  });

  it('rejects mock-location evidence and creates a live-camera geo-routed issue while masking citizen PII', async () => {
    const mockAttempt = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('title', 'Fake GPS pothole attempt')
      .field('description', 'Testing rejection of spoofed mock location signals on device.')
      .field('category', 'ROAD_POTHOLE')
      .field('severity', 'HIGH')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('captureLat', '18.5308')
      .field('captureLng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .field('deviceIntegrity', JSON.stringify({ isMockLocation: true, platform: 'android' }))
      .attach('photo', VALID_PNG_BUFFER, { filename: 'pothole.png', contentType: 'image/png' });

    expect(mockAttempt.status).toBe(400);

    // Valid live camera capture inside Ward 1 polygon (18.5308, 73.8475)
    const createRes = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('title', 'Severe pothole outside North Campus Gate')
      .field('description', 'Deep road crater blocking two-wheelers and buses near the North Campus entrance.')
      .field('category', 'ROAD_POTHOLE')
      .field('severity', 'HIGH')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('captureLat', '18.53085')
      .field('captureLng', '73.84755')
      .field('capturedAt', new Date().toISOString())
      .field('accuracyMeters', '12')
      .field('addressText', 'North Campus Gate, Pune')
      .field('deviceIntegrity', JSON.stringify({ isMockLocation: false, platform: 'android' }))
      .attach('photo', VALID_PNG_BUFFER, { filename: 'pothole.png', contentType: 'image/png' });

    expect(createRes.status).toBe(201);
    const created = createRes.body.data.issue;
    createdIssueId = created.id;
    expect(created.reporter.displayName).toBe('JanVaani User');
    expect(created.reporter.fullName).toBeUndefined();
    expect(created.reporter.mobileNumber).toBeUndefined();
    expect(created.ward.code).toBe('WARD-01-CAMPUS');

    // Progressive map bbox query finds it within bounds
    const mapRes = await request(app).get(
      '/api/v1/issues/map?minLng=73.82&minLat=18.51&maxLng=73.89&maxLat=18.55&zoom=15'
    );
    expect(mapRes.status).toBe(200);
    expect(mapRes.body.data.items.some((m) => m.id === createdIssueId)).toBe(true);
  });

  it('supports social Hype (1 per citizen) and threaded comments with ownership checks', async () => {
    const h1 = await request(app)
      .post(`/api/v1/issues/${createdIssueId}/hype`)
      .set('Authorization', `Bearer ${citizenToken}`);
    expect(h1.status).toBe(200);
    expect(h1.body.data.hypeCount).toBe(1);

    // Idempotent duplicate hype does not double count
    const h2 = await request(app)
      .post(`/api/v1/issues/${createdIssueId}/hype`)
      .set('Authorization', `Bearer ${citizenToken}`);
    expect(h2.body.data.hypeCount).toBe(1);

    const c1 = await request(app)
      .post(`/api/v1/issues/${createdIssueId}/comments`)
      .set('Authorization', `Bearer ${citizenToken}`)
      .send({ body: 'Needs urgent patching before evening traffic.' });
    expect(c1.status).toBe(201);
    expect(c1.body.data.authorDisplayName).toBe('JanVaani User');

    const editRes = await request(app)
      .patch(`/api/v1/issues/comments/${c1.body.data.id}`)
      .set('Authorization', `Bearer ${citizenToken}`)
      .send({ body: 'Needs urgent patching today.' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.isEdited).toBe(true);
  });

  it('enforces authority hierarchy, jurisdiction isolation, and Super Admin audited PII reveal', async () => {
    const wardAuthLogin = await loginAs('+919000000030', 'Authority@2026!');
    const npHeadLogin = await loginAs('+919000000010', 'Authority@2026!');
    const superAdminLogin = await loginAs('+919000000001', 'SuperAdmin@JanVaani2026!');

    // Ward Authority cannot create Block Authority
    const illegalCreate = await request(app)
      .post('/api/v1/authority/accounts')
      .set('Authorization', `Bearer ${wardAuthLogin.accessToken}`)
      .send({
        fullName: 'Fake Officer',
        mobileNumber: '9888888881',
        password: 'Password@123',
        designation: 'Block Officer',
        employeeCode: 'BLK-FAKE-1',
        authorityLevel: 'BLOCK_AUTHORITY'
      });
    expect(illegalCreate.status).toBe(403);

    // Ward Authority 1 cannot inspect Ward 2 issue (JV-2081 in Ward 2)
    const ward2Issue = await Issue.findOne({ issueCode: 'JV-2081' }).lean();
    const crossWardRes = await request(app)
      .get(`/api/v1/issues/${String(ward2Issue._id)}`)
      .set('Authorization', `Bearer ${wardAuthLogin.accessToken}`);
    expect(crossWardRes.status).toBe(403);

    // Ward Authority 1 CAN view Ward 1 issue, and reporter PII is completely hidden
    const ownWardRes = await request(app)
      .get(`/api/v1/issues/${createdIssueId}`)
      .set('Authorization', `Bearer ${wardAuthLogin.accessToken}`);
    expect(ownWardRes.status).toBe(200);
    expect(ownWardRes.body.data.issue.reporter.displayName).toBe('JanVaani User');
    expect(JSON.stringify(ownWardRes.body.data.issue)).not.toContain('Aarav Sharma');
    expect(JSON.stringify(ownWardRes.body.data.issue)).not.toContain('9822112233');

    // Authority CANNOT access citizen private identity endpoint
    const authPiiAttempt = await request(app)
      .get(`/api/v1/admin/citizens/${citizenId}/identity?reason=checking`)
      .set('Authorization', `Bearer ${npHeadLogin.accessToken}`);
    expect(authPiiAttempt.status).toBe(403);

    // Super Admin CAN access citizen identity with mandatory reason & creates AuditLog
    const saPiiRes = await request(app)
      .get(`/api/v1/admin/citizens/${citizenId}/identity?reason=Fraud+verification+check`)
      .set('Authorization', `Bearer ${superAdminLogin.accessToken}`);
    expect(saPiiRes.status).toBe(200);
    expect(saPiiRes.body.data.fullName).toBe('Aarav Sharma');

    const auditEntry = await AuditLog.findOne({
      action: 'ACCESS_PRIVATE_IDENTITY',
      targetUserId: citizenId
    }).lean();
    expect(auditEntry).toBeTruthy();
    expect(auditEntry.reason).toBe('Fraud verification check');
  });

  it('runs resolution submission -> citizen rejection with evidence -> re-resolution -> citizen acceptance', async () => {
    const wardAuthLogin = await loginAs('+919000000030', 'Authority@2026!');

    // Authority marks SEEN_BY_AUTHORITY then IN_PROGRESS
    const seenRes = await request(app)
      .patch(`/api/v1/issues/${createdIssueId}/status`)
      .set('Authorization', `Bearer ${wardAuthLogin.accessToken}`)
      .send({ status: 'IN_PROGRESS', publicNote: 'Asphalt crew deployed on site.' });
    expect(seenRes.status).toBe(200);

    // Authority submits live resolution photo
    const resSubmit = await request(app)
      .post(`/api/v1/issues/${createdIssueId}/resolution`)
      .set('Authorization', `Bearer ${wardAuthLogin.accessToken}`)
      .field('description', 'Pothole filled and compacted with hot mix asphalt.')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', VALID_PNG_BUFFER, { filename: 'fixed.png', contentType: 'image/png' });

    expect(resSubmit.status).toBe(201);
    expect(resSubmit.body.data.issue.status).toBe('PENDING_CITIZEN_VERIFICATION');

    // Citizen rejects without photo -> 400
    const rejectNoPhoto = await request(app)
      .post(`/api/v1/issues/${createdIssueId}/verify`)
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('decision', 'REJECT')
      .field('rejectionReason', 'Patch already collapsed.');
    expect(rejectNoPhoto.status).toBe(400);

    // Citizen rejects WITH fresh live photo -> REJECTED_REOPENED
    const rejectRes = await request(app)
      .post(`/api/v1/issues/${createdIssueId}/verify`)
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('decision', 'REJECT')
      .field('rejectionReason', 'Road surface still broken after partial fill.')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', VALID_PNG_BUFFER, { filename: 'still-broken.png', contentType: 'image/png' });

    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.status).toBe('REJECTED_REOPENED');
    expect(rejectRes.body.data.isDisputed).toBe(true);

    // Authority re-submits resolution, Citizen accepts -> SOLVED
    const resSubmit2 = await request(app)
      .post(`/api/v1/issues/${createdIssueId}/resolution`)
      .set('Authorization', `Bearer ${wardAuthLogin.accessToken}`)
      .field('description', 'Full resurfacing completed and cured.')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', VALID_PNG_BUFFER, { filename: 'fixed2.png', contentType: 'image/png' });
    expect(resSubmit2.status).toBe(201);

    const acceptRes = await request(app)
      .post(`/api/v1/issues/${createdIssueId}/verify`)
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('decision', 'ACCEPT');
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.status).toBe('SOLVED');
  });

  it('executes Day 3->5->7->9 escalation sweep + social awareness draft & 3-day verification expiry', async () => {
    const baseCreatedAt = new Date(Date.now() - 10 * 24 * 3600 * 1000);
    await Issue.collection.updateOne(
      { issueCode: 'JV-2081' },
      {
        $set: {
          createdAt: baseCreatedAt,
          nextEscalationAt: new Date(baseCreatedAt.getTime() + 72 * 3600 * 1000)
        }
      }
    );

    // Day 3 -> Level 1 (Block Authority)
    await runEscalationSweep(new Date(baseCreatedAt.getTime() + 73 * 3600 * 1000));
    let updated = await Issue.findOne({ issueCode: 'JV-2081' }).lean();
    expect(updated.escalationLevel).toBe(1);
    expect(updated.status).toBe('ESCALATED');

    // Day 5 -> Level 2 (Nagar Palika Head)
    await runEscalationSweep(new Date(baseCreatedAt.getTime() + 121 * 3600 * 1000));
    updated = await Issue.findOne({ issueCode: 'JV-2081' }).lean();
    expect(updated.escalationLevel).toBe(2);

    // Day 7 -> Level 3 (Nagar Palika + Super Admin Monitoring Alert)
    await runEscalationSweep(new Date(baseCreatedAt.getTime() + 169 * 3600 * 1000));
    updated = await Issue.findOne({ issueCode: 'JV-2081' }).lean();
    expect(updated.escalationLevel).toBe(3);

    // Day 9 -> Level 4 (Super Admin + Public Social Awareness)
    const escalated = await runEscalationSweep(new Date(baseCreatedAt.getTime() + 217 * 3600 * 1000));
    expect(escalated).toBeGreaterThanOrEqual(1);

    updated = await Issue.findOne({ issueCode: 'JV-2081' }).lean();
    expect(updated.escalationLevel).toBe(4);
    expect(updated.isHighlyEscalated).toBe(true);
    expect(updated.status).toBe('ESCALATED');

    const socialDrafts = await SocialMediaIntegration.find({ issueId: updated._id }).lean();
    expect(socialDrafts.length).toBe(4);
    for (const post of socialDrafts) {
      expect(post.caption).toContain('JanVaani User');
      expect(post.caption).not.toContain('Maya Rao');
      expect(post.status).toBe('PENDING_APPROVAL');
    }

    // Check 3-day verification timeout never auto-marks SOLVED
    const wardAuthLogin = await loginAs('+919000000030', 'Authority@2026!');
    const jv2048 = await Issue.findOne({ issueCode: 'JV-2048' });
    await request(app)
      .post(`/api/v1/issues/${String(jv2048._id)}/resolution`)
      .set('Authorization', `Bearer ${wardAuthLogin.accessToken}`)
      .field('description', 'Completed repair on Library Gate pothole.')
      .field('lat', '18.5311')
      .field('lng', '73.8476')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', VALID_PNG_BUFFER, { filename: 'fix.png', contentType: 'image/png' });

    await Issue.updateOne(
      { _id: jv2048._id },
      { verificationDeadline: new Date(Date.now() - 1000) }
    );

    const expired = await runVerificationExpirySweep(new Date());
    expect(expired).toBeGreaterThanOrEqual(1);
    const afterExp = await Issue.findById(jv2048._id).lean();
    expect(afterExp.status).toBe('VERIFICATION_EXPIRED');

    // Analytics endpoints succeed for Super Admin
    const superAdminLogin = await loginAs('+919000000001', 'SuperAdmin@JanVaani2026!');
    const [czRes, perfRes] = await Promise.all([
      request(app)
        .get('/api/v1/analytics/critical-zones')
        .set('Authorization', `Bearer ${superAdminLogin.accessToken}`),
      request(app)
        .get('/api/v1/analytics/authority-performance')
        .set('Authorization', `Bearer ${superAdminLogin.accessToken}`)
    ]);
    expect(czRes.status).toBe(200);
    expect(czRes.body.data.criticalZones.length).toBeGreaterThanOrEqual(1);
    expect(perfRes.status).toBe(200);
    expect(perfRes.body.data.length).toBeGreaterThanOrEqual(3);
  });

  it('supports multi-photo mediaUrls, social feed sorting/pagination, and anonymous share metadata', async () => {
    const citizenLogin = await loginAs('+919876543210', 'Citizen@2026!');

    const multiRes = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizenLogin.accessToken}`)
      .field('title', 'Multi photo broken footpath near Gate 2')
      .field('description', 'Uploading two live camera photos to verify multi-image social feed carousels and anonymized sharing.')
      .field('category', 'INFRASTRUCTURE')
      .field('severity', 'HIGH')
      .field('lat', '18.5315')
      .field('lng', '73.8485')
      .field('captureLat', '18.5315')
      .field('captureLng', '73.8485')
      .field('capturedAt', new Date().toISOString())
      .field('addressText', 'Gate 2 Footpath, Shivajinagar')
      .field('confirmedNotDuplicate', 'true')
      .attach('photo', VALID_PNG_BUFFER_ALT, { filename: 'footpath-1.png', contentType: 'image/png' })
      .attach('photos', VALID_PNG_BUFFER_ALT, { filename: 'footpath-2.png', contentType: 'image/png' });

    expect(multiRes.status).toBe(201);
    const created = multiRes.body.data.issue;
    expect(created.mediaUrls.length).toBe(2);
    expect(created.reporter.displayName).toBe('JanVaani User');
    expect(created.reporter.avatarInitials).toBe('JV');

    const [latestPage1, relevantPage1, detailRes, shareRes] = await Promise.all([
      request(app)
        .get('/api/v1/issues/feed?sort=latest&page=1&limit=2')
        .set('Authorization', `Bearer ${citizenLogin.accessToken}`),
      request(app)
        .get('/api/v1/issues/feed?sort=relevant&category=INFRASTRUCTURE&page=1&limit=5')
        .set('Authorization', `Bearer ${citizenLogin.accessToken}`),
      request(app)
        .get(`/api/v1/issues/${created.id}`)
        .set('Authorization', `Bearer ${citizenLogin.accessToken}`),
      request(app)
        .post(`/api/v1/issues/${created.id}/share`)
        .set('Authorization', `Bearer ${citizenLogin.accessToken}`)
    ]);

    expect(latestPage1.status).toBe(200);
    expect(latestPage1.body.data.items.length).toBe(2);
    expect(latestPage1.body.data.pagination.hasMore).toBe(true);
    expect(latestPage1.body.data.items[0].id).toBe(created.id);
    expect(latestPage1.body.data.items[0].mediaUrls.length).toBe(2);

    expect(relevantPage1.status).toBe(200);
    expect(relevantPage1.body.data.items.some((i) => i.id === created.id)).toBe(true);

    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.issue.mediaUrls.length).toBe(2);

    expect(shareRes.status).toBe(200);
    expect(shareRes.body.data.shareCount).toBe(1);
    expect(shareRes.body.data.shareText).not.toContain('Maya Rao');
    expect(shareRes.body.data.shareText).not.toContain('9876543210');
  });
});
