import crypto from 'crypto';
import axios from 'axios';
import { env } from '../config/env.js';
import { getRedis } from '../config/redis.js';
import { logger } from '../config/logger.js';
import { BadRequestError, TooManyRequestsError } from '../utils/errors.js';

function hashOtp(mobileNumber, purpose, otp) {
  return crypto
    .createHmac('sha256', env.jwtAccessSecret)
    .update(`${mobileNumber}:${purpose}:${otp}`)
    .digest('hex');
}

async function sendViaWhatsAppBusiness(mobileNumber, otp) {
  if (!env.whatsappAccessToken || !env.whatsappPhoneNumberId) {
    return { delivered: false, reason: 'WHATSAPP_NOT_CONFIGURED' };
  }

  const recipient = mobileNumber.replace(/^\+/, '');
  const url = `https://graph.facebook.com/v21.0/${env.whatsappPhoneNumberId}/messages`;

  await axios.post(
    url,
    {
      messaging_product: 'whatsapp',
      to: recipient,
      type: 'template',
      template: {
        name: env.whatsappOtpTemplateName,
        language: { code: 'en_US' },
        components: [
          {
            type: 'body',
            parameters: [{ type: 'text', text: otp }]
          },
          {
            type: 'button',
            sub_type: 'url',
            index: '0',
            parameters: [{ type: 'text', text: otp }]
          }
        ]
      }
    },
    {
      headers: {
        Authorization: `Bearer ${env.whatsappAccessToken}`,
        'Content-Type': 'application/json'
      },
      timeout: 8000
    }
  );

  return { delivered: true, channel: 'WHATSAPP' };
}

async function sendViaSmsProvider(mobileNumber, otp, purpose) {
  const text = `Your JanVaani ${purpose === 'SIGNUP' ? 'verification' : 'password reset'} OTP is ${otp}. Valid for ${Math.floor(env.otpExpirySeconds / 60)} minutes. Do not share it.`;

  if (env.smsProvider === 'twilio' && env.twilioAccountSid && env.twilioAuthToken && env.twilioFromNumber) {
    const auth = Buffer.from(`${env.twilioAccountSid}:${env.twilioAuthToken}`).toString('base64');
    const params = new URLSearchParams({
      To: mobileNumber,
      From: env.twilioFromNumber,
      Body: text
    });
    await axios.post(
      `https://api.twilio.com/2010-04-01/Accounts/${env.twilioAccountSid}/Messages.json`,
      params.toString(),
      {
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        timeout: 8000
      }
    );
    return { delivered: true, channel: 'SMS' };
  }

  if (env.smsProvider === 'msg91' && env.msg91AuthKey && env.msg91TemplateId) {
    await axios.post(
      'https://control.msg91.com/api/v5/otp',
      {
        template_id: env.msg91TemplateId,
        mobile: mobileNumber.replace(/^\+/, ''),
        otp
      },
      {
        headers: {
          authkey: env.msg91AuthKey,
          'Content-Type': 'application/json'
        },
        timeout: 8000
      }
    );
    return { delivered: true, channel: 'SMS' };
  }

  return { delivered: false, reason: 'SMS_NOT_CONFIGURED' };
}

export async function issueOtp({ mobileNumber, purpose, payload = null }) {
  const redis = getRedis();
  const cooldownKey = `otp:cooldown:${purpose}:${mobileNumber}`;
  const existingCooldown = await redis.ttl(cooldownKey);
  if (existingCooldown > 0) {
    throw new TooManyRequestsError(`Please wait ${existingCooldown} seconds before requesting another OTP`, {
      retryAfterSeconds: existingCooldown
    });
  }

  const otp = String(crypto.randomInt(100000, 999999));
  const otpKey = `otp:record:${purpose}:${mobileNumber}`;
  await redis.set(cooldownKey, '1', 'EX', env.otpResendCooldownSeconds);

  // 1. Prefer official WhatsApp Business Cloud API
  let delivery = { delivered: false, channel: null };
  try {
    delivery = await sendViaWhatsAppBusiness(mobileNumber, otp);
  } catch (err) {
    logger.warn('WhatsApp OTP delivery failed, attempting SMS fallback', { error: err.message });
  }

  // 2. Fallback to authorized SMS provider
  if (!delivery.delivered) {
    try {
      delivery = await sendViaSmsProvider(mobileNumber, otp, purpose);
    } catch (err) {
      logger.error('SMS OTP delivery failed', { error: err.message });
    }
  }

  // 3. Production safety guard: do not silently fake OTP delivery in production
  if (!delivery.delivered) {
    if (env.nodeEnv === 'production') {
      await redis.del(otpKey, cooldownKey);
      throw new BadRequestError(
        'OTP delivery gateway is not configured (WhatsApp Business API and SMS provider credentials missing).'
      );
    }

    const record = {
      hash: hashOtp(mobileNumber, purpose, otp),
      attempts: 0,
      payload,
      channel: 'DEV_PREVIEW',
      createdAt: Date.now()
    };
    await redis.set(otpKey, JSON.stringify(record), 'EX', env.otpExpirySeconds);

    logger.info('Development/test OTP issued (external messaging credentials not configured)', {
      mobileNumber,
      purpose
    });

    return {
      channel: 'DEV_PREVIEW',
      expiresInSeconds: env.otpExpirySeconds,
      resendCooldownSeconds: env.otpResendCooldownSeconds,
      externalProviderConfigured: false,
      devPreviewOtp: otp
    };
  }

  const record = {
    hash: hashOtp(mobileNumber, purpose, otp),
    attempts: 0,
    payload,
    channel: delivery.channel,
    createdAt: Date.now()
  };
  await redis.set(otpKey, JSON.stringify(record), 'EX', env.otpExpirySeconds);

  return {
    channel: delivery.channel,
    expiresInSeconds: env.otpExpirySeconds,
    resendCooldownSeconds: env.otpResendCooldownSeconds,
    externalProviderConfigured: true
  };
}

export async function verifyOtp({ mobileNumber, purpose, otp }) {
  const redis = getRedis();
  const otpKey = `otp:record:${purpose}:${mobileNumber}`;
  const raw = await redis.get(otpKey);
  if (!raw) {
    throw new BadRequestError('OTP has expired or was not requested');
  }

  const record = JSON.parse(raw);
  if (record.attempts >= env.otpMaxAttempts) {
    await redis.del(otpKey);
    throw new TooManyRequestsError('Maximum OTP verification attempts exceeded. Request a new OTP.');
  }

  const candidateHash = hashOtp(mobileNumber, purpose, String(otp).trim());
  const valid = crypto.timingSafeEqual(Buffer.from(candidateHash), Buffer.from(record.hash));

  if (!valid) {
    record.attempts += 1;
    const ttlRemaining = await redis.ttl(otpKey);
    await redis.set(otpKey, JSON.stringify(record), 'EX', Math.max(ttlRemaining, 1));
    throw new BadRequestError(
      `Invalid OTP. ${Math.max(0, env.otpMaxAttempts - record.attempts)} attempts remaining.`
    );
  }

  await redis.del(otpKey);
  return {
    verified: true,
    channel: record.channel || 'SMS',
    payload: record.payload
  };
}
