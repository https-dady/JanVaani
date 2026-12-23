import fs from 'fs';
import os from 'os';
import path from 'path';
import axios from 'axios';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { NOTIFICATION_TYPES } from '../src/config/constants.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { closeRedis, initRedis } from '../src/config/redis.js';
import { Notification, User } from '../src/models/index.js';
import { runSeed } from '../src/scripts/seed.js';
import { checkExpoPushReceipts, createNotification, sendExpoPush } from '../src/services/notificationService.js';

let mongod;
let app;
let seeded;
let tempUploadDir;
const prevPushToken = env.expoPushAccessToken;

beforeAll(async () => {
  tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'janvaani-push-test-'));
  env.uploadDir = tempUploadDir;

  mongod = await MongoMemoryServer.create();
  await connectDB(mongod.getUri());
  await initRedis();
  seeded = await runSeed();
  app = createApp();
}, 60000);

afterEach(() => {
  vi.restoreAllMocks();
  env.expoPushAccessToken = prevPushToken;
});

afterAll(async () => {
  env.expoPushAccessToken = prevPushToken;
  await closeRedis();
  await disconnectDB();
  if (mongod) await mongod.stop();
  if (tempUploadDir) fs.rmSync(tempUploadDir, { recursive: true, force: true });
});

async function loginAs(mobileNumber, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ mobileNumber, password });
  expect(res.status).toBe(200);
  return res.body.data;
}

describe('Android Expo + FCM V1 Push Notifications Backend Verification', () => {
  const validTokenA = 'ExponentPushToken[citizen-device-alpha-001]';
  const validTokenDead = 'ExponentPushToken[unregistered-device-999]';

  it('strictly blocks SUPER_ADMIN and AUTHORITY from /auth/me/preferences (403) while saving deduplicated citizen tokens', async () => {
    const superAdmin = await loginAs('+919000000001', 'SuperAdmin@JanVaani2026!');
    const wardAuthority = await loginAs('+919000000030', 'Authority@2026!');
    const citizen = await loginAs('+919876543210', 'Citizen@2026!');

    // Super Admin cannot update citizen preferences or push tokens
    const saPrefRes = await request(app)
      .patch('/api/v1/auth/me/preferences')
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ expoPushToken: validTokenA });
    expect(saPrefRes.status).toBe(403);
    expect(saPrefRes.body.message).toMatch(/Only citizens/i);

    // Authority cannot update citizen preferences or push tokens
    const authPrefRes = await request(app)
      .patch('/api/v1/auth/me/preferences')
      .set('Authorization', `Bearer ${wardAuthority.accessToken}`)
      .send({ expoPushToken: validTokenA });
    expect(authPrefRes.status).toBe(403);

    // Reject malformed token format on citizen account
    const badTokenRes = await request(app)
      .patch('/api/v1/auth/me/preferences')
      .set('Authorization', `Bearer ${citizen.accessToken}`)
      .send({ expoPushToken: 'InvalidTokenString' });
    expect(badTokenRes.status).toBe(400);

    // Register valid Expo token for citizen
    const regRes1 = await request(app)
      .patch('/api/v1/auth/me/preferences')
      .set('Authorization', `Bearer ${citizen.accessToken}`)
      .send({ expoPushToken: validTokenA });
    expect(regRes1.status).toBe(200);
    expect(regRes1.body.data.pushTokenRegistered).toBe(true);
    expect(regRes1.body.data.pushTokenCount).toBe(1);

    // Duplicate registration of same token never duplicates array entry
    const regRes2 = await request(app)
      .patch('/api/v1/auth/me/preferences')
      .set('Authorization', `Bearer ${citizen.accessToken}`)
      .send({ expoPushToken: validTokenA });
    expect(regRes2.status).toBe(200);
    expect(regRes2.body.data.pushTokenCount).toBe(1);

    const dbCitizen = await User.findById(citizen.user.id).lean();
    expect(dbCitizen.expoPushTokens).toEqual([validTokenA]);

    // /auth/me exposes pushTokenCount safely for citizens without exposing raw push tokens
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${citizen.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.pushTokenCount).toBe(1);
    expect(meRes.body.data.expoPushTokens).toBeUndefined();
  });

  it('detaches device token on shared-device account switch and authenticated logout only', async () => {
    // Sign up second citizen via OTP flow
    const otpReq = await request(app).post('/api/v1/auth/citizen/signup/request-otp').send({
      fullName: 'Vikram Kulkarni',
      mobileNumber: '9822334455',
      password: 'CitizenTwo@2026!',
      confirmPassword: 'CitizenTwo@2026!'
    });
    expect(otpReq.status).toBe(200);
    const otpVerify = await request(app).post('/api/v1/auth/citizen/signup/verify-otp').send({
      mobileNumber: '9822334455',
      otp: otpReq.body.data.devPreviewOtp
    });
    expect(otpVerify.status).toBe(201);
    const citizenTwo = otpVerify.body.data;
    const citizenOne = await loginAs('+919876543210', 'Citizen@2026!');

    // Citizen 2 registers the exact same physical device token -> Citizen 1 loses it
    const switchRes = await request(app)
      .patch('/api/v1/auth/me/preferences')
      .set('Authorization', `Bearer ${citizenTwo.accessToken}`)
      .send({ expoPushToken: validTokenA });
    expect(switchRes.status).toBe(200);

    const [dbOneAfterSwitch, dbTwoAfterSwitch] = await Promise.all([
      User.findById(citizenOne.user.id).lean(),
      User.findById(citizenTwo.user.id).lean()
    ]);
    expect(dbOneAfterSwitch.expoPushTokens).not.toContain(validTokenA);
    expect(dbTwoAfterSwitch.expoPushTokens).toContain(validTokenA);

    // Forged unauthenticated logout cannot detach Citizen 2's token
    const forgedLogout = await request(app).post('/api/v1/auth/logout').send({
      refreshToken: 'tampered.refresh.token',
      expoPushToken: validTokenA
    });
    expect(forgedLogout.status).toBe(200);
    const stillAttached = await User.findById(citizenTwo.user.id).lean();
    expect(stillAttached.expoPushTokens).toContain(validTokenA);

    // Legitimate logout with valid refresh token detaches device token cleanly
    const realLogout = await request(app).post('/api/v1/auth/logout').send({
      refreshToken: citizenTwo.refreshToken,
      expoPushToken: validTokenA
    });
    expect(realLogout.status).toBe(200);
    const detachedAfterLogout = await User.findById(citizenTwo.user.id).lean();
    expect(detachedAfterLogout.expoPushTokens).not.toContain(validTokenA);
  });

  it('verifies Expo push tickets, Bearer auth header, DeviceNotRegistered removal, and receipt reconciliation', async () => {
    const citizen = await loginAs('+919876543210', 'Citizen@2026!');
    await User.findByIdAndUpdate(citizen.user.id, {
      $set: { expoPushTokens: [validTokenA, validTokenDead] }
    });

    env.expoPushAccessToken = 'unit-test-expo-token-placeholder';

    const postSpy = vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
      if (url.endsWith('/push/send')) {
        return {
          data: {
            data: body.map((msg) =>
              msg.to === validTokenDead
                ? {
                    status: 'error',
                    message: `"${validTokenDead}" is not a registered push notification recipient`,
                    details: { error: 'DeviceNotRegistered' }
                  }
                : { status: 'ok', id: 'receipt-ticket-001' }
            )
          }
        };
      }
      if (url.endsWith('/push/getReceipts')) {
        return {
          data: {
            data: {
              'receipt-ticket-001': { status: 'ok' }
            }
          }
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const notif = await createNotification({
      recipientUserId: citizen.user.id,
      type: NOTIFICATION_TYPES.STATUS_CHANGED,
      title: 'Issue In Progress',
      body: 'Municipal team started repair.',
      issueId: seeded.issue?._id || null
    });

    expect(postSpy).toHaveBeenCalledWith(
      'https://exp.host/--/api/v2/push/send',
      expect.arrayContaining([
        expect.objectContaining({
          to: validTokenA,
          channelId: 'default',
          priority: 'high',
          sound: 'default'
        })
      ]),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer unit-test-expo-token-placeholder'
        })
      })
    );

    // Dead token is removed immediately after DeviceNotRegistered ticket error
    const updatedUser = await User.findById(citizen.user.id).lean();
    expect(updatedUser.expoPushTokens).toEqual([validTokenA]);

    // Notification records partial ticket acceptance (never prematurely claims DELIVERED)
    expect(notif.pushDelivery.status).toBe('PARTIAL');
    expect(notif.pushDelivery.acceptedCount).toBe(1);
    expect(notif.pushDelivery.failedCount).toBe(1);
    expect(notif.pushDelivery.ticketIds).toEqual(['receipt-ticket-001']);

    // Receipt check confirms FCM/APNs delivery status -> updates Notification to DELIVERED
    const receiptRes = await checkExpoPushReceipts({
      notificationId: notif._id,
      ticketRecords: [{ id: 'receipt-ticket-001', token: validTokenA }]
    });
    expect(receiptRes.deliveredCount).toBe(1);

    const reconciled = await Notification.findById(notif._id).lean();
    expect(reconciled.pushDelivery.status).toBe('DELIVERED');
    expect(reconciled.pushDelivery.receiptCheckedAt).toBeTruthy();

    // Receipt error DeviceNotRegistered removes validTokenA and downgrades pushDelivery to FAILED
    postSpy.mockResolvedValueOnce({
      data: {
        data: {
          'receipt-ticket-001': {
            status: 'error',
            message: 'FCM token unregistered',
            details: { error: 'DeviceNotRegistered' }
          }
        }
      }
    });

    const lateFailRes = await checkExpoPushReceipts({
      notificationId: notif._id,
      ticketRecords: [{ id: 'receipt-ticket-001', token: validTokenA }]
    });
    expect(lateFailRes.failedCount).toBe(1);
    expect(lateFailRes.invalidTokensRemoved).toEqual([validTokenA]);

    const cleanedUser = await User.findById(citizen.user.id).lean();
    expect(cleanedUser.expoPushTokens).toEqual([]);
    const downgradedNotif = await Notification.findById(notif._id).lean();
    expect(downgradedNotif.pushDelivery.status).toBe('FAILED');
    expect(downgradedNotif.channelsDispatched.push).toBe(false);
  });

  it('handles Expo 401 auth errors cleanly without marking notification push as delivered', async () => {
    const citizen = await loginAs('+919876543210', 'Citizen@2026!');
    vi.spyOn(axios, 'post').mockRejectedValueOnce({
      response: { status: 401, data: { errors: [{ code: 'UNAUTHORIZED', message: 'Invalid Expo access token' }] } },
      message: 'Request failed with status code 401'
    });

    const res = await sendExpoPush([validTokenA], 'Auth Failure Test', 'Testing 401 safety', { type: 'TEST' });
    expect(res.ok).toBe(false);
    expect(res.status).toBe('FAILED');
    expect(res.errors[0].code).toBe('EXPO_AUTH_ERROR');
  });
});
