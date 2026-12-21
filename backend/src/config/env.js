import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

const parseIntEnv = (key, fallback) => {
  const val = process.env[key];
  if (val === undefined || val === '') return fallback;
  const parsed = Number.parseInt(val, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
};

const parseFloatEnv = (key, fallback) => {
  const val = process.env[key];
  if (val === undefined || val === '') return fallback;
  const parsed = Number.parseFloat(val);
  return Number.isNaN(parsed) ? fallback : parsed;
};

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseIntEnv('PORT', 5000),
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/janvaani',
  redisUrl: process.env.REDIS_URL || '',
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET || 'dev-only-access-secret-change-in-production-min-32-chars',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'dev-only-refresh-secret-change-in-production-min-32-chars',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:8081,http://localhost:19006')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  // ML Service
  mlServiceUrl: process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000',
  mlServiceToken: process.env.ML_SERVICE_TOKEN || 'dev-ml-service-shared-secret',
  mlTimeoutMs: parseIntEnv('ML_TIMEOUT_MS', 15000),

  // Media Storage (local or S3-compatible)
  storageDriver: process.env.STORAGE_DRIVER || 'local',
  uploadDir: process.env.UPLOAD_DIR || path.resolve(__dirname, '../../uploads'),
  publicApiBaseUrl: process.env.PUBLIC_API_BASE_URL || 'http://localhost:5000',
  cdnBaseUrl: process.env.CDN_BASE_URL || '',
  s3Bucket: process.env.S3_BUCKET || '',
  s3Region: process.env.S3_REGION || '',
  s3Endpoint: process.env.S3_ENDPOINT || '',
  s3AccessKeyId: process.env.S3_ACCESS_KEY_ID || '',
  s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',

  // Messaging (WhatsApp Business Cloud API + SMS Fallback)
  whatsappAccessToken: process.env.WHATSAPP_ACCESS_TOKEN || '',
  whatsappPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  whatsappOtpTemplateName: process.env.WHATSAPP_OTP_TEMPLATE_NAME || 'janvaani_otp',
  smsProvider: process.env.SMS_PROVIDER || 'none', // 'twilio' | 'msg91' | 'none'
  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID || '',
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN || '',
  twilioFromNumber: process.env.TWILIO_FROM_NUMBER || '',
  msg91AuthKey: process.env.MSG91_AUTH_KEY || '',
  msg91TemplateId: process.env.MSG91_TEMPLATE_ID || '',
  fcmServerKey: process.env.FCM_SERVER_KEY || '',
  expoPushAccessToken: process.env.EXPO_PUSH_ACCESS_TOKEN || '',

  // OTP Policies
  otpExpirySeconds: parseIntEnv('OTP_EXPIRY_SECONDS', 300),
  otpMaxAttempts: parseIntEnv('OTP_MAX_ATTEMPTS', 5),
  otpResendCooldownSeconds: parseIntEnv('OTP_RESEND_COOLDOWN_SECONDS', 60),

  // Location, Camera & Integrity Policies
  maxCaptureAgeMs: parseIntEnv('MAX_CAPTURE_AGE_MS', 5 * 60 * 1000),
  maxCaptureToIssueDistanceM: parseFloatEnv('MAX_CAPTURE_TO_ISSUE_DISTANCE_M', 150),
  maxResolutionDistanceM: parseFloatEnv('MAX_RESOLUTION_DISTANCE_M', 200),
  maxGpsAccuracyM: parseFloatEnv('MAX_GPS_ACCURACY_M', 150),
  integrityPolicy: process.env.INTEGRITY_POLICY || 'FLAG_FOR_REVIEW', // REJECT | FLAG_FOR_REVIEW | ALLOW_WITH_WARNING
  playIntegrityExpectedPackage: process.env.PLAY_INTEGRITY_PACKAGE_NAME || 'com.janvaani.app',
  googleCloudProjectNumber: process.env.GOOGLE_CLOUD_PROJECT_NUMBER || '',

  // Routing & Escalation
  fallbackWardMaxMeters: parseFloatEnv('FALLBACK_WARD_MAX_METERS', 25000),
  escalationSweepIntervalMs: parseIntEnv('ESCALATION_SWEEP_INTERVAL_MS', 60 * 1000),
  verificationWindowHours: parseIntEnv('VERIFICATION_WINDOW_HOURS', 72),
  escalationDay3Hours: parseFloatEnv('ESCALATION_DAY3_HOURS', 72),
  escalationDay5Hours: parseFloatEnv('ESCALATION_DAY5_HOURS', 120),
  escalationDay7Hours: parseFloatEnv('ESCALATION_DAY7_HOURS', 168),
  escalationDay9Hours: parseFloatEnv('ESCALATION_DAY9_HOURS', 216),
  reopenFastTrackHours: parseFloatEnv('REOPEN_FAST_TRACK_HOURS', 48),

  // Social Media Official APIs
  xBearerToken: process.env.X_BEARER_TOKEN || '',
  xAccessToken: process.env.X_ACCESS_TOKEN || '',
  metaGraphAccessToken: process.env.META_GRAPH_ACCESS_TOKEN || '',
  facebookPageId: process.env.FACEBOOK_PAGE_ID || '',
  instagramBusinessId: process.env.INSTAGRAM_BUSINESS_ID || '',
  threadsUserId: process.env.THREADS_USER_ID || '',
  socialAutoPublishDay9: process.env.SOCIAL_AUTO_PUBLISH_DAY9 === 'true',

  // Super Admin Seed / Bootstrap
  seedSuperAdminMobile: process.env.SEED_SUPER_ADMIN_MOBILE || '+919000000001',
  seedSuperAdminName: process.env.SEED_SUPER_ADMIN_NAME || 'JanVaani Platform Super Admin',
  seedSuperAdminPassword: process.env.SEED_SUPER_ADMIN_PASSWORD || 'SuperAdmin@JanVaani2026!'
};

export function validateProductionConfig() {
  if (env.nodeEnv !== 'production') return;
  const insecureDefaults = [
    ['JWT_ACCESS_SECRET', env.jwtAccessSecret, 'dev-only-access-secret-change-in-production-min-32-chars'],
    ['JWT_REFRESH_SECRET', env.jwtRefreshSecret, 'dev-only-refresh-secret-change-in-production-min-32-chars'],
    ['ML_SERVICE_TOKEN', env.mlServiceToken, 'dev-ml-service-shared-secret'],
    ['SEED_SUPER_ADMIN_PASSWORD', env.seedSuperAdminPassword, 'SuperAdmin@JanVaani2026!']
  ];
  for (const [name, actual, fallback] of insecureDefaults) {
    if (!actual || actual === fallback || actual.length < 16) {
      throw new Error(`Security configuration error: ${name} must be explicitly configured with a strong secret in production.`);
    }
  }
}
