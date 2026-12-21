import { Router } from 'express';
import * as authCtrl from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { asyncHandler } from '../utils/errors.js';

const router = Router();

const otpLimiter = createRateLimiter({
  prefix: 'otp',
  windowSeconds: 300,
  maxRequests: 10,
  keyGenerator: (req) => `${req.ip}:${req.body?.mobileNumber || ''}`
});

const loginLimiter = createRateLimiter({
  prefix: 'login',
  windowSeconds: 300,
  maxRequests: 25,
  keyGenerator: (req) => `${req.ip}:${req.body?.mobileNumber || ''}`
});

router.post('/citizen/signup/request-otp', otpLimiter, asyncHandler(authCtrl.requestCitizenSignupOtp));
router.post('/citizen/signup/verify-otp', otpLimiter, asyncHandler(authCtrl.verifyCitizenSignupOtp));
router.post('/login', loginLimiter, asyncHandler(authCtrl.login));
router.post('/forgot-password/request-otp', otpLimiter, asyncHandler(authCtrl.requestForgotPasswordOtp));
router.post('/forgot-password/reset', otpLimiter, asyncHandler(authCtrl.resetPasswordWithOtp));
router.post('/refresh', asyncHandler(authCtrl.refreshAccessToken));
router.post('/logout', asyncHandler(authCtrl.logout));

router.get('/me', requireAuth, asyncHandler(authCtrl.getMe));
router.patch('/me/preferences', requireAuth, asyncHandler(authCtrl.updateCitizenPreferences));

export default router;
