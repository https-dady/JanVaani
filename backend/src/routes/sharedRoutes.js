import { Router } from 'express';
import * as notifCtrl from '../controllers/notificationController.js';
import * as analyticsCtrl from '../controllers/analyticsController.js';
import { ROLES } from '../config/constants.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';

export const notificationRouter = Router();
notificationRouter.use(requireAuth);
notificationRouter.get('/', asyncHandler(notifCtrl.listNotifications));
notificationRouter.patch('/:id/read', asyncHandler(notifCtrl.markNotificationRead));
notificationRouter.post('/read-all', asyncHandler(notifCtrl.markAllNotificationsRead));

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth, requireRole(ROLES.AUTHORITY, ROLES.SUPER_ADMIN));
analyticsRouter.get('/overview', asyncHandler(analyticsCtrl.overview));
analyticsRouter.get('/critical-zones', asyncHandler(analyticsCtrl.criticalZones));
analyticsRouter.get('/authority-performance', asyncHandler(analyticsCtrl.authorityPerformance));
