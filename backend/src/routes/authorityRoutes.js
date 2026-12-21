import { Router } from 'express';
import * as authCtrl from '../controllers/authorityController.js';
import { ROLES } from '../config/constants.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';

const router = Router();

router.use(requireAuth, requireRole(ROLES.AUTHORITY, ROLES.SUPER_ADMIN));

router.get('/issues', asyncHandler(authCtrl.listScopedIssuesForAuthority));
router.get('/accounts', asyncHandler(authCtrl.listSubordinateAuthorities));
router.post('/accounts', asyncHandler(authCtrl.createSubordinateAuthority));
router.patch('/accounts/:id', asyncHandler(authCtrl.updateAuthorityAccount));

export default router;
