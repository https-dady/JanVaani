import { Router } from 'express';
import * as adminCtrl from '../controllers/adminController.js';
import { ROLES } from '../config/constants.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';

const router = Router();

// Jurisdiction list endpoints accessible to authenticated authorities/admins for dropdowns
router.get(
  '/jurisdictions/nagar-palikas',
  requireAuth,
  requireRole(ROLES.SUPER_ADMIN, ROLES.AUTHORITY),
  asyncHandler(adminCtrl.listNagarPalikas)
);
router.get(
  '/jurisdictions/blocks',
  requireAuth,
  requireRole(ROLES.SUPER_ADMIN, ROLES.AUTHORITY),
  asyncHandler(adminCtrl.listBlocks)
);
router.get(
  '/jurisdictions/wards',
  requireAuth,
  requireRole(ROLES.SUPER_ADMIN, ROLES.AUTHORITY),
  asyncHandler(adminCtrl.listWards)
);
router.get(
  '/departments',
  requireAuth,
  asyncHandler(adminCtrl.listDepartments)
);

// Super Admin exclusive endpoints
router.use(requireAuth, requireRole(ROLES.SUPER_ADMIN));

router.post('/jurisdictions/nagar-palikas', asyncHandler(adminCtrl.createNagarPalika));
router.post('/jurisdictions/blocks', asyncHandler(adminCtrl.createBlock));
router.post('/jurisdictions/wards', asyncHandler(adminCtrl.createWard));
router.post('/departments', asyncHandler(adminCtrl.createDepartment));
router.patch('/departments/:id', asyncHandler(adminCtrl.updateDepartment));

router.get('/citizens', asyncHandler(adminCtrl.listCitizensForSuperAdmin));
router.get('/citizens/:id/identity', asyncHandler(adminCtrl.revealCitizenPrivateIdentity));
router.patch('/citizens/:id/status', asyncHandler(adminCtrl.updateCitizenStatus));

router.get('/escalations', asyncHandler(adminCtrl.listEscalations));
router.get('/disputes', asyncHandler(adminCtrl.listDisputes));
router.post('/disputes/:id/resolve', asyncHandler(adminCtrl.resolveDisputeByAdmin));
router.get('/audit-logs', asyncHandler(adminCtrl.listAuditLogs));
router.get('/integrity-flags', asyncHandler(adminCtrl.listIntegrityFlags));

router.get('/social-posts', asyncHandler(adminCtrl.listSocialPosts));
router.post('/social-posts/:id/publish', asyncHandler(adminCtrl.approveAndPublishSocialPost));
router.post('/social-posts/:id/mark-manual', asyncHandler(adminCtrl.markSocialPostManualPublished));

router.get('/settings', asyncHandler(adminCtrl.getPlatformSettings));
router.patch('/settings', asyncHandler(adminCtrl.updatePlatformSettings));

router.get('/ml-health', asyncHandler(adminCtrl.getMlMonitoring));
router.post('/sla-sweep', asyncHandler(adminCtrl.triggerSlaSweep));

export default router;
