import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import * as modCtrl from '../controllers/moderationController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';

const router = Router();

router.use(requireAuth);

// Citizen self-service moderation status & appeal filing (accessible even while suspended)
router.get('/my-status', requireRole(ROLES.CITIZEN), asyncHandler(modCtrl.getMyModerationStatus));
router.post('/appeals', requireRole(ROLES.CITIZEN), asyncHandler(modCtrl.createCitizenAppeal));

// Super Admin exclusive moderation, strikes, appeals & unrouted queue
router.use(requireRole(ROLES.SUPER_ADMIN));

router.get('/cases', asyncHandler(modCtrl.listModerationCases));
router.post('/cases/:id/review', asyncHandler(modCtrl.reviewModerationCaseAction));
router.get('/strikes', asyncHandler(modCtrl.listAllStrikes));
router.post('/strikes/:id/remove', asyncHandler(modCtrl.removeStrikeAction));
router.get('/appeals', asyncHandler(modCtrl.listAppealsForAdmin));
router.post('/appeals/:id/review', asyncHandler(modCtrl.reviewAppealAction));
router.post('/users/:id/reinstate', asyncHandler(modCtrl.reinstateCitizenAction));
router.get('/unassigned-issues', asyncHandler(modCtrl.listUnassignedIssues));
router.post('/issues/:id/assign-jurisdiction', asyncHandler(modCtrl.assignIssueJurisdictionByAdmin));

export default router;
