import { Router } from 'express';
import * as issueCtrl from '../controllers/issueController.js';
import { ROLES } from '../config/constants.js';
import { optionalAuth, requireAuth, requireNotSuspended, requireRole } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { uploadReportEvidencePhotos, uploadSingleEvidencePhoto } from '../services/storageService.js';
import { asyncHandler } from '../utils/errors.js';

const router = Router();

const reportLimiter = createRateLimiter({
  prefix: 'report',
  windowSeconds: 300,
  maxRequests: 20,
  keyGenerator: (req) => req.user?.id || req.ip
});

router.get('/feed', optionalAuth, asyncHandler(issueCtrl.getCommunityFeed));
router.get('/map', optionalAuth, asyncHandler(issueCtrl.getProgressiveMapIssues));
router.get('/my', requireAuth, requireRole(ROLES.CITIZEN), asyncHandler(issueCtrl.getMyIssues));

router.post(
  '/precheck',
  requireAuth,
  requireNotSuspended({ enforceCooldown: true }),
  reportLimiter,
  uploadSingleEvidencePhoto,
  asyncHandler(issueCtrl.precheckIssueReport)
);

router.post(
  '/',
  requireAuth,
  requireRole(ROLES.CITIZEN),
  requireNotSuspended({ enforceCooldown: true }),
  reportLimiter,
  uploadReportEvidencePhotos,
  asyncHandler(issueCtrl.createIssue)
);

router.get('/:id', optionalAuth, asyncHandler(issueCtrl.getIssueById));
router.post('/:id/hype', requireAuth, requireNotSuspended(), asyncHandler(issueCtrl.addHype));
router.delete('/:id/hype', requireAuth, requireNotSuspended(), asyncHandler(issueCtrl.removeHype));
router.post('/:id/comments', requireAuth, requireNotSuspended(), asyncHandler(issueCtrl.addComment));
router.patch('/comments/:commentId', requireAuth, requireNotSuspended(), asyncHandler(issueCtrl.editComment));
router.delete('/comments/:commentId', requireAuth, requireNotSuspended(), asyncHandler(issueCtrl.deleteComment));
router.post('/:id/share', optionalAuth, asyncHandler(issueCtrl.recordShare));

router.patch(
  '/:id/status',
  requireAuth,
  requireRole(ROLES.AUTHORITY, ROLES.SUPER_ADMIN),
  asyncHandler(issueCtrl.updateIssueStatusByAuthority)
);

router.post(
  '/:id/resolution',
  requireAuth,
  requireRole(ROLES.AUTHORITY, ROLES.SUPER_ADMIN),
  uploadSingleEvidencePhoto,
  asyncHandler(issueCtrl.submitResolutionEvidence)
);

router.post(
  '/:id/verify',
  requireAuth,
  requireRole(ROLES.CITIZEN),
  uploadSingleEvidencePhoto,
  asyncHandler(issueCtrl.verifyResolutionByCitizen)
);

export default router;
