import {
  detectCriticalZones,
  getAuthorityPerformanceAnalytics,
  getOverviewAnalytics
} from '../services/analyticsService.js';

export async function overview(req, res) {
  const data = await getOverviewAnalytics(req.user, req.query);
  res.json({ success: true, data });
}

export async function criticalZones(req, res) {
  const data = await detectCriticalZones(req.user);
  res.json({ success: true, data });
}

export async function authorityPerformance(req, res) {
  const data = await getAuthorityPerformanceAnalytics(req.user);
  res.json({ success: true, data });
}
