import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import axios from 'axios';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { AUTHORITY_LEVELS, ISSUE_STATUS, NOTIFICATION_TYPES, ROLES } from '../src/config/constants.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { closeRedis, initRedis } from '../src/config/redis.js';
import { invalidateAuthCache } from '../src/middleware/auth.js';
import {
  AuthorityProfile,
  CitizenProfile,
  Department,
  EscalationHistory,
  Issue,
  ModerationCase,
  Notification,
  PrivateIdentity,
  StrikeRecord,
  User,
  Ward
} from '../src/models/index.js';
import { runSeed } from '../src/scripts/seed.js';
import { runEscalationSweep } from '../src/services/escalationService.js';

function makePng(r, g, b) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 0);
    return Buffer.concat([lenBuf, body, crcBuf]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = [0, r, g, b, r, g, b];
  const idat = zlib.deflateSync(Buffer.from([...row, ...row]));
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function makeBoxPolygon(lng, lat, halfSpan = 0.015) {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [lng - halfSpan, lat - halfSpan],
        [lng + halfSpan, lat - halfSpan],
        [lng + halfSpan, lat + halfSpan],
        [lng - halfSpan, lat + halfSpan],
        [lng - halfSpan, lat - halfSpan]
      ]
    ]
  };
}

let mongod;
let app;
let seeded;
let tempUploadDir;
let superAdminLogin;
let citizen1Login;
let citizen2Login;
let ward1RoadsLogin;
let ward2SanitationLogin;
let ward2;
let deptSanitation;
let deptRoads;

async function createCitizenUser(mobileNumber, fullName) {
  const user = await User.create({
    mobileNumber,
    passwordHash: await bcrypt.hash('TestPass@2026!', 12),
    role: ROLES.CITIZEN,
    isVerified: true,
    status: 'ACTIVE'
  });
  await PrivateIdentity.create({
    userId: user._id,
    fullName,
    mobileNumber,
    verifiedChannel: 'SMS',
    verifiedAt: new Date()
  });
  await CitizenProfile.create({ userId: user._id });
  return user;
}

async function createAuthorityUser({
  mobileNumber,
  fullName,
  designation,
  employeeCode,
  authorityLevel,
  nagarPalikaId,
  blockId = null,
  wardId = null,
  departmentId = null,
  createdBy
}) {
  const user = await User.create({
    mobileNumber,
    passwordHash: await bcrypt.hash('AuthPass@2026!', 12),
    role: ROLES.AUTHORITY,
    isVerified: true,
    status: 'ACTIVE'
  });
  const profile = await AuthorityProfile.create({
    userId: user._id,
    fullName,
    designation,
    employeeCode,
    authorityLevel,
    nagarPalikaId,
    blockId,
    wardId,
    departmentId,
    createdBy,
    isActive: true
  });
  return { user, profile };
}

async function login(mobileNumber, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ mobileNumber, password });
  expect(res.status).toBe(200);
  return res.body.data;
}

beforeAll(async () => {
  tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'janvaani-crit-'));
  env.uploadDir = tempUploadDir;

  mongod = await MongoMemoryServer.create();
  await connectDB(mongod.getUri());
  await initRedis();
  seeded = await runSeed();
  app = createApp();

  deptSanitation = await Department.findOne({ code: 'DEPT-SANITATION' }).lean();
  deptRoads = await Department.findOne({ code: 'DEPT-ROADS' }).lean();
  ward2 = await Ward.findOne({ code: 'WARD-02-ANNEX' }).lean();

  // Create Ward 2 Sanitation officer strictly isolated to Ward 2 + Sanitation department
  await createAuthorityUser({
    mobileNumber: '+919000000040',
    fullName: 'Zone B Sanitation Officer',
    designation: 'Sanitation Inspector — Ward 2',
    employeeCode: 'WRD2-SAN-001',
    authorityLevel: AUTHORITY_LEVELS.WARD_AUTHORITY,
    nagarPalikaId: ward2.nagarPalikaId,
    blockId: ward2.blockId,
    wardId: ward2._id,
    departmentId: deptSanitation._id,
    createdBy: seeded.superAdmin._id
  });

  // Create second citizen for cross-account reuse and strike tests
  await createCitizenUser('+919811112222', 'Rohan Verma');

  superAdminLogin = await login('+919000000001', 'SuperAdmin@JanVaani2026!');
  ward1RoadsLogin = await login('+919000000030', 'Authority@2026!');
  ward2SanitationLogin = await login('+919000000040', 'AuthPass@2026!');
  citizen1Login = await login('+919876543210', 'Citizen@2026!');
  citizen2Login = await login('+919811112222', 'TestPass@2026!');
}, 60000);

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await closeRedis();
  await disconnectDB();
  if (mongod) await mongod.stop();
  if (tempUploadDir) fs.rmSync(tempUploadDir, { recursive: true, force: true });
});

describe('1. Location & Department Routing Isolation + Edge Cases', () => {
  it('routes Zone A Roads to Ward 1 officer and Zone B Garbage strictly to Ward 2 Sanitation officer without cross-leakage', async () => {
    const zoneARes = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizen1Login.accessToken}`)
      .field('title', 'Zone A Pothole near Library Corner')
      .field('description', 'Deep asphalt pothole reported inside Zone A Ward 1 boundaries.')
      .field('category', 'ROAD_POTHOLE')
      .field('severity', 'HIGH')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('captureLat', '18.5308')
      .field('captureLng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', makePng(10, 20, 30), { filename: 'zoneA.png', contentType: 'image/png' });
    expect(zoneARes.status).toBe(201);
    const zoneAIssue = zoneARes.body.data.issue;
    expect(zoneAIssue.ward.code).toBe('WARD-01-CAMPUS');
    expect(zoneAIssue.department.code).toBe('DEPT-ROADS');

    const zoneBRes = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizen1Login.accessToken}`)
      .field('title', 'Zone B Garbage Overflow East Walk')
      .field('description', 'Uncollected garbage dump near Ward 2 East Walk entrance.')
      .field('category', 'GARBAGE')
      .field('severity', 'MEDIUM')
      .field('lat', '18.5308')
      .field('lng', '73.875')
      .field('captureLat', '18.5308')
      .field('captureLng', '73.875')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', makePng(40, 50, 60), { filename: 'zoneB.png', contentType: 'image/png' });
    expect(zoneBRes.status).toBe(201);
    const zoneBIssue = zoneBRes.body.data.issue;
    expect(zoneBIssue.ward.code).toBe('WARD-02-ANNEX');
    expect(zoneBIssue.department.code).toBe('DEPT-SANITATION');

    // Zone A officer NEVER receives notification for Zone B issue and cannot view it
    const [ward1Notifs, ward2Notifs, ward1List, ward2List] = await Promise.all([
      Notification.find({ recipientUserId: ward1RoadsLogin.user.id, issueId: zoneBIssue.id }).lean(),
      Notification.find({ recipientUserId: ward2SanitationLogin.user.id, issueId: zoneBIssue.id }).lean(),
      request(app).get('/api/v1/authority/issues').set('Authorization', `Bearer ${ward1RoadsLogin.accessToken}`),
      request(app).get('/api/v1/authority/issues').set('Authorization', `Bearer ${ward2SanitationLogin.accessToken}`)
    ]);

    expect(ward1Notifs.length).toBe(0);
    expect(ward2Notifs.length).toBe(1);
    expect(ward1List.body.data.items.some((i) => i.id === zoneAIssue.id)).toBe(true);
    expect(ward1List.body.data.items.some((i) => i.id === zoneBIssue.id)).toBe(false);
    expect(ward2List.body.data.items.some((i) => i.id === zoneBIssue.id)).toBe(true);
    expect(ward2List.body.data.items.some((i) => i.id === zoneAIssue.id)).toBe(false);

    // Wrong department / wrong zone direct IDOR rejected with 403
    const crossDeptAttempt = await request(app)
      .get(`/api/v1/issues/${zoneAIssue.id}`)
      .set('Authorization', `Bearer ${ward2SanitationLogin.accessToken}`);
    expect(crossDeptAttempt.status).toBe(403);
  });

  it('disambiguates overlapping boundary polygons and sends unassigned/missing GPS issues to Admin Review Queue', async () => {
    // Create an overlapping inner micro-ward (areaSqKm 0.8 < Ward 1 3.8) to test boundary overlap resolution
    const microWard = await Ward.create({
      nagarPalikaId: ward2.nagarPalikaId,
      blockId: ward2.blockId,
      wardNumber: 9,
      name: 'Micro Boundary Sector',
      code: 'WARD-09-OVERLAP',
      boundary: makeBoxPolygon(73.8475, 18.5308, 0.005),
      centroid: { type: 'Point', coordinates: [73.8475, 18.5308] },
      population: 5000,
      areaSqKm: 0.8,
      isActive: true
    });

    const overlapRes = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizen1Login.accessToken}`)
      .field('title', 'Overlapping Boundary Streetlight Failure')
      .field('description', 'Streetlight pole dead along shared border between sectors.')
      .field('category', 'STREETLIGHT')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('captureLat', '18.5308')
      .field('captureLng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', makePng(70, 80, 90), { filename: 'overlap.png', contentType: 'image/png' });
    expect(overlapRes.status).toBe(201);
    expect(overlapRes.body.data.issue.ward.code).toBe('WARD-09-OVERLAP');
    expect(overlapRes.body.data.routing.routingStatus).toBe('BOUNDARY_DISAMBIGUATED');

    await Ward.deleteOne({ _id: microWard._id });

    // Missing GPS with GALLERY evidence -> queued for Super Admin Jurisdiction Review (never randomly assigned)
    const missingGpsRes = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizen1Login.accessToken}`)
      .field('title', 'Gallery report without GPS outside zones')
      .field('description', 'Photo uploaded from gallery after phone lost GPS signal indoors.')
      .field('category', 'ROAD_POTHOLE')
      .field('evidenceSource', 'GALLERY')
      .attach('photo', makePng(91, 92, 93), { filename: 'nogps.png', contentType: 'image/png' });

    expect(missingGpsRes.status).toBe(201);
    expect(missingGpsRes.body.data.routing.requiresAdminReview).toBe(true);
    expect(missingGpsRes.body.data.routing.routingStatus).toBe('NEEDS_ADMIN_REVIEW');
    const unroutedId = missingGpsRes.body.data.issue.id;

    // Super Admin sees it in unassigned queue and assigns cleanly to Ward 1 + DEPT-ROADS
    const unroutedList = await request(app)
      .get('/api/v1/moderation/unassigned-issues')
      .set('Authorization', `Bearer ${superAdminLogin.accessToken}`);
    expect(unroutedList.status).toBe(200);
    expect(unroutedList.body.data.some((i) => i.id === unroutedId)).toBe(true);

    const assignRes = await request(app)
      .post(`/api/v1/moderation/issues/${unroutedId}/assign-jurisdiction`)
      .set('Authorization', `Bearer ${superAdminLogin.accessToken}`)
      .send({
        wardId: String(seeded.ward1._id),
        departmentId: String(deptRoads._id),
        notes: 'Verified landmark in Ward 1 Campus.'
      });
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.data.routingStatus).toBe('ROUTED');
    expect(assignRes.body.data.routingMethod).toBe('MANUAL_OVERRIDE');
  });
});

describe('2. Configurable Department Escalation Hierarchy, SLA Reminders & Verification Exclusion', () => {
  it('follows configurable Department escalation hierarchy, sends approaching reminders once, avoids duplicates, and skips citizen-verification states', async () => {
    // Configure custom 2-step hierarchy on DEPT-ELECTRIC: Step 1 -> DEPARTMENT_HEAD (2h), Step 2 -> SUPER_ADMIN (6h)
    const deptElectric = await Department.findOne({ code: 'DEPT-ELECTRIC' });
    await createAuthorityUser({
      mobileNumber: '+919000000050',
      fullName: 'Electrical Dept Head',
      designation: 'Chief Electrical Superintendent',
      employeeCode: 'DEPT-EL-HEAD-1',
      authorityLevel: AUTHORITY_LEVELS.DEPARTMENT_HEAD,
      nagarPalikaId: ward2.nagarPalikaId,
      departmentId: deptElectric._id,
      createdBy: superAdminLogin.user.id
    });

    const deptUpdateRes = await request(app)
      .patch(`/api/v1/admin/departments/${String(deptElectric._id)}`)
      .set('Authorization', `Bearer ${superAdminLogin.accessToken}`)
      .send({
        escalationHierarchy: [
          { stepOrder: 1, roleLevel: 'DEPARTMENT_HEAD', label: 'Chief Electrical Superintendent', escalateAfterHours: 2 },
          { stepOrder: 2, roleLevel: 'SUPER_ADMIN', label: 'Municipal Super Admin', escalateAfterHours: 6 }
        ]
      });
    expect(deptUpdateRes.status).toBe(200);

    const elecIssueRes = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizen1Login.accessToken}`)
      .field('title', 'Live electrical transformer sparking Ward 1')
      .field('description', 'Exposed live cable sparking near pedestrian crossing in Campus Block.')
      .field('category', 'ELECTRICITY')
      .field('severity', 'CRITICAL')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('captureLat', '18.5308')
      .field('captureLng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', makePng(111, 112, 113), { filename: 'elec.png', contentType: 'image/png' });
    expect(elecIssueRes.status).toBe(201);
    const elecIssueId = elecIssueRes.body.data.issue.id;

    // 1. Approaching reminder check at +1.6h (80% of 2h CRITICAL response deadline) -> fires ONCE
    const baseCreated = new Date(elecIssueRes.body.data.issue.createdAt);
    await runEscalationSweep(new Date(baseCreated.getTime() + 1.6 * 3600 * 1000));
    await runEscalationSweep(new Date(baseCreated.getTime() + 1.7 * 3600 * 1000));

    const reminders = await Notification.find({ issueId: elecIssueId, type: NOTIFICATION_TYPES.SLA_APPROACHING }).lean();
    expect(reminders.length).toBe(1);

    // 2. Step 1 triggers at +2.2h -> escalates to DEPARTMENT_HEAD; running sweep twice never duplicates!
    await runEscalationSweep(new Date(baseCreated.getTime() + 2.2 * 3600 * 1000));
    await runEscalationSweep(new Date(baseCreated.getTime() + 2.3 * 3600 * 1000));

    let escHistory = await EscalationHistory.find({ issueId: elecIssueId }).sort({ toLevel: 1 }).lean();
    expect(escHistory.length).toBe(1);
    expect(escHistory[0].toLevel).toBe(1);
    expect(escHistory[0].targetRoleLabel).toBe('Chief Electrical Superintendent');

    // 3. Step 2 triggers at +6.5h -> escalates to SUPER_ADMIN
    await runEscalationSweep(new Date(baseCreated.getTime() + 6.5 * 3600 * 1000));
    escHistory = await EscalationHistory.find({ issueId: elecIssueId }).sort({ toLevel: 1 }).lean();
    expect(escHistory.length).toBe(2);
    expect(escHistory[1].toLevel).toBe(2);
    expect(escHistory[1].targetRoleLabel).toBe('Municipal Super Admin');

    // 4. Verify PENDING_CITIZEN_VERIFICATION issues are NEVER escalated even far past deadlines
    await Issue.findByIdAndUpdate(elecIssueId, {
      status: ISSUE_STATUS.PENDING_CITIZEN_VERIFICATION,
      escalationLevel: 1,
      nextEscalationAt: new Date(Date.now() - 48 * 3600 * 1000)
    });
    await runEscalationSweep(new Date(Date.now() + 240 * 3600 * 1000));
    const afterPendingVerify = await Issue.findById(elecIssueId).lean();
    expect(afterPendingVerify.status).toBe(ISSUE_STATUS.PENDING_CITIZEN_VERIFICATION);
  });
});

describe('3. Multi-Layer Image Verification, 3-Strike Policy, False-Positive Protection & Appeals', () => {
  it('flags unrelated/screenshot evidence via ML without auto-striking, supports dismiss vs 3-strike auto-suspension, and allows appeal reinstatement', async () => {
    // 1. Simulate ML identifying a completely irrelevant selfie/screenshot -> HELD_FOR_REVIEW, 0 automatic strikes!
    vi.spyOn(axios, 'post').mockResolvedValueOnce({
      data: {
        model_name: 'openai/clip-vit-base-patch32',
        category: 'other',
        confidence: 0.28,
        needs_review: true,
        embedding: [0.1, 0.2, 0.3],
        perceptual_hash: 'f0f0f0f00f0f0f0f',
        image_quality: { brightness: 130, edge_energy: 14, is_low_quality: false, quality_reasons: [] },
        exif_metadata: { has_exif: false },
        relevance_analysis: {
          is_relevant: false,
          relevance_score: 0.08,
          category_alignment_score: 0.12,
          likely_screenshot: true,
          top_irrelevant_label: 'irrelevant_screenshot',
          verification_status: 'FLAGGED_IRRELEVANT',
          reasons: ['POSSIBLE_SCREENSHOT_CONTENT', 'DETECTED_IRRELEVANT_SCREENSHOT']
        },
        is_duplicate: false,
        duplicate_candidates: [],
        is_image_reused: false,
        reused_image_matches: []
      }
    });

    const flaggedRes = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizen2Login.accessToken}`)
      .field('title', 'Pothole report with irrelevant screenshot')
      .field('description', 'Submitting a phone screenshot pretending to be a civic road crater.')
      .field('category', 'ROAD_POTHOLE')
      .field('severity', 'HIGH')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('captureLat', '18.5308')
      .field('captureLng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', makePng(120, 121, 122), { filename: 'screenshot.png', contentType: 'image/png' });

    expect(flaggedRes.status).toBe(201);
    const heldIssue = flaggedRes.body.data.issue;
    expect(heldIssue.moderationStatus).toBe('HELD_FOR_REVIEW');

    // Held fake complaint is hidden from public community feed and authority queue
    const [feedRes, authIssuesRes] = await Promise.all([
      request(app).get('/api/v1/issues/feed?sort=latest&limit=20'),
      request(app).get('/api/v1/authority/issues').set('Authorization', `Bearer ${ward1RoadsLogin.accessToken}`)
    ]);
    expect(feedRes.body.data.items.some((i) => i.id === heldIssue.id)).toBe(false);
    expect(authIssuesRes.body.data.items.some((i) => i.id === heldIssue.id)).toBe(false);

    // Authorities CANNOT inspect private moderation cases (403)
    const authModAttempt = await request(app)
      .get('/api/v1/moderation/cases')
      .set('Authorization', `Bearer ${ward1RoadsLogin.accessToken}`);
    expect(authModAttempt.status).toBe(403);

    // Crucial false-positive protection: BEFORE moderator confirmation, Citizen 2 still has 0 strikes!
    let modStatus = await request(app)
      .get('/api/v1/moderation/my-status')
      .set('Authorization', `Bearer ${citizen2Login.accessToken}`);
    expect(modStatus.status).toBe(200);
    expect(modStatus.body.data.activeStrikeCount).toBe(0);
    expect(modStatus.body.data.accountStatus).toBe('ACTIVE');

    // Fetch cases as Super Admin & DISMISS first uncertain case -> verify 0 strikes issued!
    const casesRes1 = await request(app)
      .get('/api/v1/moderation/cases?status=PENDING_REVIEW')
      .set('Authorization', `Bearer ${superAdminLogin.accessToken}`);
    expect(casesRes1.status).toBe(200);
    const firstCase = casesRes1.body.data.find((c) => c.issue?.id === heldIssue.id);
    expect(firstCase).toBeTruthy();

    const dismissRes = await request(app)
      .post(`/api/v1/moderation/cases/${firstCase.id}/review`)
      .set('Authorization', `Bearer ${superAdminLogin.accessToken}`)
      .send({ decision: 'DISMISS', notes: 'False positive — genuine damaged street near dark overpass.' });
    expect(dismissRes.status).toBe(200);
    expect(dismissRes.body.data.userStatus).toBe('ACTIVE');

    const userAfterDismiss = await User.findById(citizen2Login.user.id).lean();
    expect(userAfterDismiss.activeStrikeCount).toBe(0);

    // Helper to trigger 3 confirmed cross-account/screenshot violations -> Strikes 1, 2 (cooldown), 3 (auto-suspend)
    const sharedAbusePng = makePng(201, 202, 203);
    // Seed original photo on Citizen 1 so Citizen 2 triggers cross-account reuse automatically!
    await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizen1Login.accessToken}`)
      .field('title', 'Original genuine road issue Citizen 1')
      .field('description', 'Original legitimate citizen submission for cross-account reuse check.')
      .field('category', 'ROAD_POTHOLE')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('captureLat', '18.5308')
      .field('captureLng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', sharedAbusePng, { filename: 'orig.png', contentType: 'image/png' });

    const triggerAndConfirmViolation = async (idx) => {
      const subRes = await request(app)
        .post('/api/v1/issues')
        .set('Authorization', `Bearer ${citizen2Login.accessToken}`)
        .field('title', `Reused abuse photo attempt #${idx}`)
        .field('description', 'Submitting identical photo copied from another citizen account.')
        .field('category', 'ROAD_POTHOLE')
        .field('evidenceSource', 'GALLERY')
        .field('lat', '18.5315')
        .field('lng', '73.8485')
        .attach('photo', sharedAbusePng, { filename: `abuse-${idx}.png`, contentType: 'image/png' });
      expect(subRes.status).toBe(201);
      expect(subRes.body.data.issue.moderationStatus).toBe('HELD_FOR_REVIEW');

      const pendingCase = await ModerationCase.findOne({
        issueId: subRes.body.data.issue.id,
        status: 'PENDING_REVIEW'
      }).lean();
      expect(pendingCase).toBeTruthy();

      const confRes = await request(app)
        .post(`/api/v1/moderation/cases/${String(pendingCase._id)}/review`)
        .set('Authorization', `Bearer ${superAdminLogin.accessToken}`)
        .send({ decision: 'CONFIRM_VIOLATION', notes: `Confirmed reused photo violation #${idx}` });
      expect(confRes.status).toBe(200);
      return confRes.body.data;
    };

    // Strike 1
    const s1 = await triggerAndConfirmViolation(1);
    expect(s1.strike.strikeNumber).toBe(1);
    expect(s1.userStatus).toBe('ACTIVE');

    // Strike 2 -> sets temporary submission restriction cooldown!
    const s2 = await triggerAndConfirmViolation(2);
    expect(s2.strike.strikeNumber).toBe(2);
    expect(s2.userStatus).toBe('ACTIVE');

    const cooldownBlock = await request(app)
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${citizen2Login.accessToken}`)
      .field('title', 'Attempt during strike 2 cooldown')
      .field('description', 'Citizen tries submitting another issue right after second strike cooldown.')
      .field('category', 'GARBAGE')
      .field('lat', '18.5308')
      .field('lng', '73.8475')
      .field('captureLat', '18.5308')
      .field('captureLng', '73.8475')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', makePng(222, 223, 224), { filename: 'cool.png', contentType: 'image/png' });
    expect(cooldownBlock.status).toBe(403);
    expect(cooldownBlock.body.code).toBe('ACCOUNT_TEMP_RESTRICTED');

    // Clear cooldown to simulate post-cooldown 3rd confirmed violation -> triggers AUTO SUSPENSION!
    await User.findByIdAndUpdate(citizen2Login.user.id, { restrictedUntil: null });
    await invalidateAuthCache(citizen2Login.user.id);
    const s3 = await triggerAndConfirmViolation(3);
    expect(s3.strike.strikeNumber).toBe(3);
    expect(s3.userStatus).toBe('SUSPENDED');

    // Suspended user is blocked by backend middleware from creating issues, hyping, and commenting
    const [blockedReport, blockedHype, blockedComment, preservedHistory] = await Promise.all([
      request(app)
        .post('/api/v1/issues')
        .set('Authorization', `Bearer ${citizen2Login.accessToken}`)
        .field('title', 'Blocked after suspension')
        .field('description', 'Suspended user must be rejected by middleware.')
        .field('category', 'GARBAGE')
        .field('lat', '18.5308')
        .field('lng', '73.8475')
        .field('captureLat', '18.5308')
        .field('captureLng', '73.8475')
        .field('capturedAt', new Date().toISOString())
        .attach('photo', makePng(240, 241, 242), { filename: 'blocked.png', contentType: 'image/png' }),
      request(app)
        .post(`/api/v1/issues/${heldIssue.id}/hype`)
        .set('Authorization', `Bearer ${citizen2Login.accessToken}`),
      request(app)
        .post(`/api/v1/issues/${heldIssue.id}/comments`)
        .set('Authorization', `Bearer ${citizen2Login.accessToken}`)
        .send({ body: 'Blocked comment test' }),
      request(app)
        .get('/api/v1/issues/my')
        .set('Authorization', `Bearer ${citizen2Login.accessToken}`)
    ]);

    expect(blockedReport.status).toBe(403);
    expect(blockedReport.body.code).toBe('ACCOUNT_SUSPENDED');
    expect(blockedHype.status).toBe(403);
    expect(blockedComment.status).toBe(403);
    // Existing reports remain intact
    expect(preservedHistory.status).toBe(200);
    expect(preservedHistory.body.data.items.length).toBeGreaterThanOrEqual(1);

    // Suspended user submits Appeal -> Super Admin approves -> Strike #3 removed & account automatically REINSTATED!
    const appealRes = await request(app)
      .post('/api/v1/moderation/appeals')
      .set('Authorization', `Bearer ${citizen2Login.accessToken}`)
      .send({
        type: 'SUSPENSION_APPEAL',
        strikeRecordId: s3.strike._id,
        reason: 'Neighbor shared the same street photo unknowingly; submitting fresh live photo going forward.'
      });
    expect(appealRes.status).toBe(201);

    const approveAppealRes = await request(app)
      .post(`/api/v1/moderation/appeals/${appealRes.body.data._id}/review`)
      .set('Authorization', `Bearer ${superAdminLogin.accessToken}`)
      .send({ decision: 'APPROVE', decisionNote: 'First-time misunderstanding verified; strike #3 removed and reinstated.' });
    expect(approveAppealRes.status).toBe(200);
    expect(approveAppealRes.body.data.status).toBe('APPROVED');

    const reinstatedUser = await User.findById(citizen2Login.user.id).lean();
    expect(reinstatedUser.status).toBe('ACTIVE');
    expect(reinstatedUser.activeStrikeCount).toBe(2);
    const activeStrikesCount = await StrikeRecord.countDocuments({ userId: citizen2Login.user.id, status: 'ACTIVE' });
    expect(activeStrikesCount).toBe(2);
  });
});
