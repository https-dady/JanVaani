import { AUTHORITY_LEVELS, ISSUE_STATUS, SEVERITY_WEIGHT } from '../config/constants.js';
import {
  AuthorityProfile,
  Block,
  Department,
  Issue,
  NagarPalika,
  ResolutionSubmission,
  VerificationRecord,
  Ward
} from '../models/index.js';
import { buildAuthorityScopeFilter } from '../middleware/auth.js';

export async function getOverviewAnalytics(reqUser, extraFilters = {}) {
  const scopeFilter = buildAuthorityScopeFilter(reqUser);
  const query = { ...scopeFilter };

  if (extraFilters.nagarPalikaId && reqUser.role === 'SUPER_ADMIN') {
    query.nagarPalikaId = extraFilters.nagarPalikaId;
  }
  if (extraFilters.blockId && (reqUser.role === 'SUPER_ADMIN' || reqUser.authorityProfile?.authorityLevel === AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD)) {
    query.blockId = extraFilters.blockId;
  }
  if (extraFilters.wardId) {
    query.wardId = extraFilters.wardId;
  }
  if (extraFilters.departmentId) {
    query.departmentId = extraFilters.departmentId;
  }

  const [
    totalIssues,
    statusBreakdown,
    categoryBreakdown,
    severityBreakdown,
    escalatedCount,
    disputedCount,
    resolvedIssues
  ] = await Promise.all([
    Issue.countDocuments(query),
    Issue.aggregate([{ $match: query }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Issue.aggregate([{ $match: query }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
    Issue.aggregate([{ $match: query }, { $group: { _id: '$severity', count: { $sum: 1 } } }]),
    Issue.countDocuments({ ...query, escalationLevel: { $gt: 0 }, status: { $ne: ISSUE_STATUS.SOLVED } }),
    Issue.countDocuments({ ...query, isDisputed: true }),
    Issue.find({ ...query, status: ISSUE_STATUS.SOLVED, resolvedAt: { $ne: null } })
      .select('createdAt resolvedAt')
      .lean()
  ]);

  let avgResolutionHours = 0;
  if (resolvedIssues.length > 0) {
    const totalHrs = resolvedIssues.reduce((acc, doc) => {
      return acc + Math.max(0, (new Date(doc.resolvedAt) - new Date(doc.createdAt)) / 3600000);
    }, 0);
    avgResolutionHours = Math.round((totalHrs / resolvedIssues.length) * 10) / 10;
  }

  const statusMap = Object.fromEntries(statusBreakdown.map((s) => [s._id, s.count]));
  const solvedCount = statusMap[ISSUE_STATUS.SOLVED] || 0;
  const inProgressCount =
    (statusMap[ISSUE_STATUS.SEEN_BY_AUTHORITY] || 0) +
    (statusMap[ISSUE_STATUS.IN_PROGRESS] || 0) +
    (statusMap[ISSUE_STATUS.RESOLUTION_SUBMITTED] || 0) +
    (statusMap[ISSUE_STATUS.PENDING_CITIZEN_VERIFICATION] || 0);
  const pendingCount = (statusMap[ISSUE_STATUS.REPORTED] || 0) + (statusMap[ISSUE_STATUS.REJECTED_REOPENED] || 0);

  // 30-day trend
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000);
  const dailyTrend = await Issue.aggregate([
    { $match: { ...query, createdAt: { $gte: thirtyDaysAgo } } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        reported: { $sum: 1 },
        solved: { $sum: { $cond: [{ $eq: ['$status', ISSUE_STATUS.SOLVED] }, 1, 0] } }
      }
    },
    { $sort: { _id: 1 } }
  ]);

  return {
    summary: {
      totalIssues,
      pendingCount,
      inProgressCount,
      solvedCount,
      escalatedCount,
      disputedCount,
      avgResolutionHours,
      resolutionRatePercent: totalIssues > 0 ? Math.round((solvedCount / totalIssues) * 1000) / 10 : 0
    },
    statusBreakdown: statusMap,
    categoryBreakdown: Object.fromEntries(categoryBreakdown.map((c) => [c._id, c.count])),
    severityBreakdown: Object.fromEntries(severityBreakdown.map((s) => [s._id, s.count])),
    dailyTrend: dailyTrend.map((d) => ({ date: d._id, reported: d.reported, solved: d.solved }))
  };
}

/**
 * Critical Zone Detection:
 * Does NOT classify an area as critical by raw report count alone.
 * Normalizes by ward population, geographic area (sq km), severity weights,
 * recurrence (reopenedCount), and unresolved ratio, plus spatial cluster density.
 */
export async function detectCriticalZones(reqUser) {
  const scopeFilter = buildAuthorityScopeFilter(reqUser);
  const wardQuery = { isActive: true };
  if (scopeFilter.nagarPalikaId) wardQuery.nagarPalikaId = scopeFilter.nagarPalikaId;
  if (scopeFilter.blockId) wardQuery.blockId = scopeFilter.blockId;
  if (scopeFilter.wardId) wardQuery._id = scopeFilter.wardId;

  const [wards, blocks, nagarPalikas, issues] = await Promise.all([
    Ward.find(wardQuery).lean(),
    Block.find(scopeFilter.nagarPalikaId ? { nagarPalikaId: scopeFilter.nagarPalikaId } : {}).lean(),
    NagarPalika.find(scopeFilter.nagarPalikaId ? { _id: scopeFilter.nagarPalikaId } : {}).lean(),
    Issue.find(scopeFilter)
      .select('wardId blockId nagarPalikaId category severity status reopenedCount hypeCount location createdAt')
      .lean()
  ]);

  const wardMap = new Map(wards.map((w) => [String(w._id), w]));
  const blockMap = new Map(blocks.map((b) => [String(b._id), b]));
  const npMap = new Map(nagarPalikas.map((n) => [String(n._id), n]));

  const wardStats = new Map();
  for (const w of wards) {
    wardStats.set(String(w._id), {
      wardId: String(w._id),
      wardName: w.name,
      wardNumber: w.wardNumber,
      blockName: blockMap.get(String(w.blockId))?.name || '',
      nagarPalikaName: npMap.get(String(w.nagarPalikaId))?.name || '',
      centroid: w.centroid,
      population: w.population || 10000,
      areaSqKm: w.areaSqKm || 4,
      totalIssues: 0,
      unresolvedIssues: 0,
      reopenedIssues: 0,
      severityWeightSum: 0,
      categoryCounts: {}
    });
  }

  // Repeated problem spatial micro-clusters (rounded ~110m grid cells)
  const microClusters = new Map();

  for (const issue of issues) {
    const wId = issue.wardId ? String(issue.wardId) : null;
    if (wId && wardStats.has(wId)) {
      const st = wardStats.get(wId);
      st.totalIssues += 1;
      if (issue.status !== ISSUE_STATUS.SOLVED) st.unresolvedIssues += 1;
      if ((issue.reopenedCount || 0) > 0) st.reopenedIssues += 1;
      st.severityWeightSum += SEVERITY_WEIGHT[issue.severity] || 2;
      st.categoryCounts[issue.category] = (st.categoryCounts[issue.category] || 0) + 1;
    }

    if (issue.location?.coordinates) {
      const [lng, lat] = issue.location.coordinates;
      const cellKey = `${lat.toFixed(3)}:${lng.toFixed(3)}`;
      const existing = microClusters.get(cellKey) || {
        lat: Number(lat.toFixed(3)),
        lng: Number(lng.toFixed(3)),
        count: 0,
        unresolvedCount: 0,
        severityScore: 0,
        categories: {}
      };
      existing.count += 1;
      if (issue.status !== ISSUE_STATUS.SOLVED) existing.unresolvedCount += 1;
      existing.severityScore += SEVERITY_WEIGHT[issue.severity] || 2;
      existing.categories[issue.category] = (existing.categories[issue.category] || 0) + 1;
      microClusters.set(cellKey, existing);
    }
  }

  const zones = Array.from(wardStats.values())
    .map((st) => {
      const densityPerSqKm = st.totalIssues / Math.max(st.areaSqKm, 0.1);
      const per10kCapita = (st.totalIssues / Math.max(st.population, 1000)) * 10000;
      const unresolvedRatio = st.totalIssues > 0 ? st.unresolvedIssues / st.totalIssues : 0;
      const avgSeverity = st.totalIssues > 0 ? st.severityWeightSum / st.totalIssues : 0;
      const recurrenceBonus = st.reopenedIssues * 3;

      const criticalityScore =
        Math.round(
          (densityPerSqKm * 4 + per10kCapita * 2.5 + avgSeverity * 6 + unresolvedRatio * 20 + recurrenceBonus) * 10
        ) / 10;

      let riskTier = 'NORMAL';
      if (criticalityScore >= 45 && st.unresolvedIssues >= 2) riskTier = 'CRITICAL';
      else if (criticalityScore >= 28 && st.totalIssues >= 2) riskTier = 'HIGH';
      else if (criticalityScore >= 15 && st.totalIssues >= 1) riskTier = 'ELEVATED';

      return {
        ...st,
        densityPerSqKm: Math.round(densityPerSqKm * 100) / 100,
        per10kCapita: Math.round(per10kCapita * 100) / 100,
        unresolvedRatio: Math.round(unresolvedRatio * 1000) / 10,
        criticalityScore,
        riskTier
      };
    })
    .sort((a, b) => b.criticalityScore - a.criticalityScore);

  const heatmapPoints = Array.from(microClusters.values())
    .map((cell) => ({
      ...cell,
      intensity: Math.min(1, cell.severityScore / 20)
    }))
    .sort((a, b) => b.severityScore - a.severityScore);

  const repeatedLocations = heatmapPoints.filter((c) => c.count >= 2);

  return {
    methodology:
      'Composite normalized index combining spatial density (issues/sq km), population-adjusted rate (per 10k residents), severity weights, unresolved ratio, and recurrence.',
    criticalZones: zones,
    heatmapPoints,
    repeatedLocations
  };
}

/**
 * Authority Performance Analytics:
 * Uses normalized performance rates (resolution rate, citizen confirmation rate,
 * SLA adherence rate, reopen rate, average resolution time) rather than raw solved counts.
 */
export async function getAuthorityPerformanceAnalytics(reqUser) {
  const scopeFilter = buildAuthorityScopeFilter(reqUser);
  const authQuery = { isActive: true };
  if (scopeFilter.nagarPalikaId) authQuery.nagarPalikaId = scopeFilter.nagarPalikaId;
  if (scopeFilter.blockId) authQuery.blockId = scopeFilter.blockId;
  if (scopeFilter.wardId) authQuery.wardId = scopeFilter.wardId;

  const [authorities, issues, verifications, wards, departments] = await Promise.all([
    AuthorityProfile.find(authQuery).lean(),
    Issue.find(scopeFilter)
      .select('assignedAuthorityId wardId blockId nagarPalikaId status createdAt resolvedAt slaDueAt reopenedCount escalationLevel')
      .lean(),
    VerificationRecord.find({}).select('issueId decision').lean(),
    Ward.find({}).select('_id name population areaSqKm').lean(),
    Department.find({}).select('_id name').lean()
  ]);

  const wardMap = new Map(wards.map((w) => [String(w._id), w]));
  const deptMap = new Map(departments.map((d) => [String(d._id), d.name]));
  const issueVerificationMap = new Map();
  for (const v of verifications) {
    const list = issueVerificationMap.get(String(v.issueId)) || [];
    list.push(v.decision);
    issueVerificationMap.set(String(v.issueId), list);
  }

  const now = Date.now();
  const rows = authorities.map((auth) => {
    const authId = String(auth._id);
    const assigned = issues.filter((iss) => {
      if (String(iss.assignedAuthorityId) === authId) return true;
      if (auth.authorityLevel === AUTHORITY_LEVELS.WARD_AUTHORITY && String(iss.wardId) === String(auth.wardId)) {
        return true;
      }
      if (auth.authorityLevel === AUTHORITY_LEVELS.BLOCK_AUTHORITY && String(iss.blockId) === String(auth.blockId)) {
        return true;
      }
      if (auth.authorityLevel === AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD && String(iss.nagarPalikaId) === String(auth.nagarPalikaId)) {
        return true;
      }
      return false;
    });

    const totalAssigned = assigned.length;
    const solved = assigned.filter((i) => i.status === ISSUE_STATUS.SOLVED);
    const pending = assigned.filter((i) => i.status !== ISSUE_STATUS.SOLVED);
    const overdue = pending.filter((i) => i.slaDueAt && new Date(i.slaDueAt).getTime() < now);
    const reopened = assigned.filter((i) => (i.reopenedCount || 0) > 0);

    let confirmedByCitizen = 0;
    let totalVerifications = 0;
    for (const iss of assigned) {
      const decs = issueVerificationMap.get(String(iss._id)) || [];
      for (const d of decs) {
        if (d === 'ACCEPTED' || d === 'REJECTED') {
          totalVerifications += 1;
          if (d === 'ACCEPTED') confirmedByCitizen += 1;
        }
      }
    }

    const avgResolutionHours =
      solved.length > 0
        ? Math.round(
            (solved.reduce((acc, i) => {
              const end = i.resolvedAt ? new Date(i.resolvedAt).getTime() : now;
              return acc + Math.max(0, (end - new Date(i.createdAt).getTime()) / 3600000);
            }, 0) /
              solved.length) *
              10
          ) / 10
        : 0;

    const resolutionRate = totalAssigned > 0 ? Math.round((solved.length / totalAssigned) * 1000) / 10 : 0;
    const citizenConfirmationRate =
      totalVerifications > 0 ? Math.round((confirmedByCitizen / totalVerifications) * 1000) / 10 : 100;
    const reopenRate = totalAssigned > 0 ? Math.round((reopened.length / totalAssigned) * 1000) / 10 : 0;
    const slaComplianceRate =
      totalAssigned > 0 ? Math.round(((totalAssigned - overdue.length) / totalAssigned) * 1000) / 10 : 100;

    const wardPop = auth.wardId ? wardMap.get(String(auth.wardId))?.population || 10000 : null;
    const performanceScore = Math.round(
      resolutionRate * 0.4 + citizenConfirmationRate * 0.3 + slaComplianceRate * 0.3 - reopenRate * 0.25
    );

    return {
      authorityProfileId: authId,
      fullName: auth.fullName,
      designation: auth.designation,
      employeeCode: auth.employeeCode,
      authorityLevel: auth.authorityLevel,
      wardName: auth.wardId ? wardMap.get(String(auth.wardId))?.name || '' : '',
      departmentName: auth.departmentId ? deptMap.get(String(auth.departmentId)) || '' : 'General',
      wardPopulation: wardPop,
      totalAssigned,
      issuesResolved: solved.length,
      issuesPending: pending.length,
      overdueIssues: overdue.length,
      reopenedIssues: reopened.length,
      citizenConfirmedResolutions: confirmedByCitizen,
      avgResolutionHours,
      resolutionRatePercent: resolutionRate,
      citizenConfirmationRatePercent: citizenConfirmationRate,
      slaComplianceRatePercent: slaComplianceRate,
      reopenRatePercent: reopenRate,
      normalizedPerformanceScore: Math.max(0, Math.min(100, performanceScore))
    };
  });

  return rows.sort((a, b) => b.normalizedPerformanceScore - a.normalizedPerformanceScore);
}
