import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { closeRedis, initRedis } from '../src/config/redis.js';
import { env } from '../src/config/env.js';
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
  tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'janvaani-auth-test-'));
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

describe('Forgot Password, Precheck, and Tiered Authority Provisioning', () => {
  it('resets citizen password via mobile OTP and invalidates prior access tokens', async () => {
    const loginBefore = await request(app).post('/api/v1/auth/login').send({
      mobileNumber: '+919876543210',
      password: 'Citizen@2026!'
    });
    expect(loginBefore.status).toBe(200);
    const oldAccess = loginBefore.body.data.accessToken;

    const reqReset = await request(app).post('/api/v1/auth/forgot-password/request-otp').send({
      mobileNumber: '+919876543210'
    });
    expect(reqReset.status).toBe(200);
    const otp = reqReset.body.data.devPreviewOtp;

    const resetRes = await request(app).post('/api/v1/auth/forgot-password/reset').send({
      mobileNumber: '+919876543210',
      otp,
      newPassword: 'NewCitizen@2026!',
      confirmPassword: 'NewCitizen@2026!'
    });
    expect(resetRes.status).toBe(200);

    // Prior access token is rejected due to tokenVersion increment
    const meOld = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccess}`);
    expect(meOld.status).toBe(401);

    const loginAfter = await request(app).post('/api/v1/auth/login').send({
      mobileNumber: '+919876543210',
      password: 'NewCitizen@2026!'
    });
    expect(loginAfter.status).toBe(200);
  });

  it('runs /issues/precheck and allows NP Head -> Block -> Ward hierarchical provisioning', async () => {
    const citizenLogin = await request(app).post('/api/v1/auth/login').send({
      mobileNumber: '+919876543210',
      password: 'NewCitizen@2026!'
    });
    const citizenToken = citizenLogin.body.data.accessToken;

    const precheckRes = await request(app)
      .post('/api/v1/issues/precheck')
      .set('Authorization', `Bearer ${citizenToken}`)
      .field('category', 'ROAD_POTHOLE')
      .field('lat', '18.5311')
      .field('lng', '73.8476')
      .field('captureLat', '18.5311')
      .field('captureLng', '73.8476')
      .field('capturedAt', new Date().toISOString())
      .attach('photo', VALID_PNG_BUFFER, { filename: 'check.png', contentType: 'image/png' });

    expect(precheckRes.status).toBe(200);
    expect(precheckRes.body.data.locationRouting.routed).toBe(true);
    expect(precheckRes.body.data.integrity.policyAction).toBe('ALLOW');

    // NP Head creates a Block Authority within their NP
    const npLogin = await request(app).post('/api/v1/auth/login').send({
      mobileNumber: '+919000000010',
      password: 'Authority@2026!'
    });
    const createBlockAuth = await request(app)
      .post('/api/v1/authority/accounts')
      .set('Authorization', `Bearer ${npLogin.body.data.accessToken}`)
      .send({
        fullName: 'Meera Joshi',
        mobileNumber: '9822998877',
        password: 'BlockPassword@123',
        designation: 'Assistant Block Officer',
        employeeCode: 'BLK-AUTH-002',
        authorityLevel: 'BLOCK_AUTHORITY',
        nagarPalikaId: String(seeded.np._id),
        blockId: String(seeded.blockA._id)
      });
    expect(createBlockAuth.status).toBe(201);

    // Block Authority creates Ward 2 Authority
    const blockLogin = await request(app).post('/api/v1/auth/login').send({
      mobileNumber: '+919822998877',
      password: 'BlockPassword@123'
    });
    const createWardAuth = await request(app)
      .post('/api/v1/authority/accounts')
      .set('Authorization', `Bearer ${blockLogin.body.data.accessToken}`)
      .send({
        fullName: 'Vikram Shinde',
        mobileNumber: '9822998866',
        password: 'WardPassword@123',
        designation: 'Ward 2 Engineer',
        employeeCode: 'WRD-AUTH-002',
        authorityLevel: 'WARD_AUTHORITY',
        wardId: String(seeded.ward2._id)
      });
    expect(createWardAuth.status).toBe(201);
  });
});
