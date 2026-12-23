import { AUTHORITY_LEVELS, ROLES } from '../config/constants.js';
import { env } from '../config/env.js';
import { AuthorityProfile, Department, Jurisdiction, User, Ward } from '../models/index.js';
import { haversineMeters } from '../utils/geo.js';

function isValidCoordinatePair(lat, lng) {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
  if (nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) return false;
  // Reject uninitialized Null Island (0, 0) placeholder coordinates
  if (Math.abs(nLat) < 0.0001 && Math.abs(nLng) < 0.0001) return false;
  return true;
}

async function resolveAvailableAuthority({ ward, department, preferredAuthorityProfileId = null }) {
  if (!ward && !preferredAuthorityProfileId) {
    return { authority: null, note: 'No ward matched for location' };
  }

  const candidateQueries = [];
  if (preferredAuthorityProfileId) {
    candidateQueries.push({
      filter: { _id: preferredAuthorityProfileId },
      note: 'Assigned via explicit jurisdiction rule override'
    });
  }

  if (ward) {
    if (department) {
      candidateQueries.push({
        filter: {
          wardId: ward._id,
          authorityLevel: AUTHORITY_LEVELS.WARD_AUTHORITY,
          departmentId: department._id
        },
        note: 'Assigned to department-specific Ward Authority'
      });
    }

    candidateQueries.push({
      filter: {
        wardId: ward._id,
        authorityLevel: AUTHORITY_LEVELS.WARD_AUTHORITY,
        $or: [{ departmentId: null }, ...(department ? [{ departmentId: department._id }] : [])]
      },
      note: 'Assigned to Ward Authority'
    });

    candidateQueries.push({
      filter: {
        blockId: ward.blockId,
        authorityLevel: AUTHORITY_LEVELS.BLOCK_AUTHORITY,
        ...(department ? { $or: [{ departmentId: department._id }, { departmentId: null }] } : {})
      },
      note: 'Ward Authority unavailable; routed to Block Authority'
    });

    if (department) {
      candidateQueries.push({
        filter: {
          nagarPalikaId: ward.nagarPalikaId,
          authorityLevel: AUTHORITY_LEVELS.DEPARTMENT_HEAD,
          departmentId: department._id
        },
        note: 'Lower officers unavailable; routed to Department Head'
      });
    }

    candidateQueries.push({
      filter: {
        nagarPalikaId: ward.nagarPalikaId,
        authorityLevel: AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD
      },
      note: 'Ward/Block authorities unavailable; routed to Nagar Palika Head'
    });
  }

  const now = new Date();
  for (const step of candidateQueries) {
    const profiles = await AuthorityProfile.find({ isActive: true, ...step.filter })
      .sort({ departmentId: -1, createdAt: 1 })
      .lean();

    for (const prof of profiles) {
      const temporarilyDown =
        Boolean(prof.isTemporarilyUnavailable) &&
        (!prof.unavailableUntil || new Date(prof.unavailableUntil) > now);

      if (temporarilyDown) {
        if (prof.backupAuthorityId) {
          const backup = await AuthorityProfile.findOne({
            _id: prof.backupAuthorityId,
            isActive: true
          }).lean();
          if (backup && !backup.isTemporarilyUnavailable) {
            const backupUser = await User.findById(backup.userId).select('status role').lean();
            if (backupUser && backupUser.status === 'ACTIVE' && backupUser.role === ROLES.AUTHORITY) {
              return {
                authority: backup,
                note: `Primary authority unavailable; routed to designated backup (${backup.designation})`
              };
            }
          }
        }
        continue;
      }

      const linkedUser = await User.findById(prof.userId).select('status role').lean();
      if (linkedUser && linkedUser.status === 'ACTIVE' && linkedUser.role === ROLES.AUTHORITY) {
        return { authority: prof, note: step.note };
      }
    }
  }

  return { authority: null, note: 'No active/available authority found in this jurisdiction' };
}

/**
 * Deterministic geospatial, departmental, and authority availability router.
 * Handles overlapping boundaries, near-boundary tolerances, multi-department overrides,
 * invalid/missing GPS, unassigned jurisdictions, and temporarily unavailable authorities.
 */
export async function routeIssueToJurisdiction({ lat, lng, category, departmentIdOverride = null }) {
  if (!isValidCoordinatePair(lat, lng)) {
    return {
      nagarPalikaId: null,
      blockId: null,
      wardId: null,
      departmentId: null,
      assignedAuthorityId: null,
      assignedAuthorityUserId: null,
      slaHours: 72,
      routingMethod: 'UNASSIGNED',
      routingStatus: 'NEEDS_ADMIN_REVIEW',
      requiresAdminReview: true,
      routingNotes: 'Invalid or missing GPS coordinates; queued for administrative jurisdiction review.',
      candidateWardIds: []
    };
  }

  const nLat = Number(lat);
  const nLng = Number(lng);
  const point = { type: 'Point', coordinates: [nLng, nLat] };

  const [jurisdictionRules, intersectingWards] = await Promise.all([
    Jurisdiction.find({
      isActive: true,
      boundary: { $geoIntersects: { $geometry: point } }
    })
      .sort({ priorityOrder: 1, createdAt: 1 })
      .lean(),
    Ward.find({
      isActive: true,
      boundary: { $geoIntersects: { $geometry: point } }
    }).lean()
  ]);

  let ward = null;
  let routingMethod = 'UNASSIGNED';
  let routingStatus = 'NEEDS_ADMIN_REVIEW';
  let routingNotes = '';
  let candidateWardIds = intersectingWards.map((w) => w._id);
  let matchedRule = jurisdictionRules[0] || null;

  if (matchedRule) {
    ward = await Ward.findOne({ _id: matchedRule.wardId, isActive: true }).lean();
    if (ward) {
      routingMethod = 'JURISDICTION_OVERRIDE';
      routingStatus = jurisdictionRules.length > 1 ? 'BOUNDARY_DISAMBIGUATED' : 'ROUTED';
      if (!candidateWardIds.some((id) => String(id) === String(ward._id))) {
        candidateWardIds = [ward._id, ...candidateWardIds];
      }
      if (jurisdictionRules.length > 1) {
        routingNotes = 'Overlapping jurisdiction rules disambiguated by configured priorityOrder.';
      }
    }
  }

  if (!ward && intersectingWards.length > 0) {
    // Disambiguate overlapping ward boundaries deterministically by smallest areaSqKm, then closest centroid
    const sorted = [...intersectingWards].sort((a, b) => {
      const areaDiff = (a.areaSqKm || 9999) - (b.areaSqKm || 9999);
      if (Math.abs(areaDiff) > 0.05) return areaDiff;
      const distA = a.centroid?.coordinates
        ? haversineMeters(nLat, nLng, a.centroid.coordinates[1], a.centroid.coordinates[0])
        : Number.MAX_SAFE_INTEGER;
      const distB = b.centroid?.coordinates
        ? haversineMeters(nLat, nLng, b.centroid.coordinates[1], b.centroid.coordinates[0])
        : Number.MAX_SAFE_INTEGER;
      return distA - distB;
    });
    ward = sorted[0];
    routingMethod = 'POLYGON_INTERSECT';
    routingStatus = sorted.length > 1 ? 'BOUNDARY_DISAMBIGUATED' : 'ROUTED';
    if (sorted.length > 1) {
      routingNotes = `Boundary overlap detected across ${sorted.length} wards; routed deterministically to ${ward.name}.`;
    }
  }

  if (!ward) {
    const nearestWard = await Ward.findOne({
      isActive: true,
      centroid: {
        $nearSphere: {
          $geometry: point,
          $maxDistance: env.fallbackWardMaxMeters
        }
      }
    }).lean();

    if (nearestWard) {
      const centroidDist = nearestWard.centroid?.coordinates
        ? haversineMeters(nLat, nLng, nearestWard.centroid.coordinates[1], nearestWard.centroid.coordinates[0])
        : env.fallbackWardMaxMeters;
      ward = nearestWard;
      candidateWardIds = [nearestWard._id];
      // Treat close border coordinates cleanly as NEAR_BOUNDARY vs broader NEAREST_CENTROID
      routingMethod = centroidDist <= Math.min(3500, env.fallbackWardMaxMeters * 0.25) ? 'NEAR_BOUNDARY' : 'NEAREST_CENTROID';
      routingStatus = 'BOUNDARY_DISAMBIGUATED';
      routingNotes = `Near-boundary point matched ${Math.round(centroidDist)}m from ${nearestWard.name} centroid.`;
    }
  }

  // Resolve responsible department (explicit override -> Jurisdiction category override -> handledCategories)
  let department = null;
  let ruleAuthorityOverrideId = null;

  if (departmentIdOverride) {
    department = await Department.findOne({ _id: departmentIdOverride, isActive: true }).lean();
  }

  if (!department && matchedRule?.categoryDepartmentOverrides?.length) {
    const catOverride = matchedRule.categoryDepartmentOverrides.find((o) => o.category === category);
    if (catOverride) {
      department = await Department.findOne({ _id: catOverride.departmentId, isActive: true }).lean();
      ruleAuthorityOverrideId = catOverride.authorityProfileId || null;
    }
  }

  if (!department) {
    const matchingDepartments = await Department.find({
      isActive: true,
      handledCategories: category
    })
      .sort({ slaHours: 1, createdAt: 1 })
      .lean();

    if (matchingDepartments.length === 1) {
      department = matchingDepartments[0];
    } else if (matchingDepartments.length > 1) {
      // Multi-department overlap: prefer a department that actually has an active authority in this ward
      if (ward) {
        const deptWithOfficer = await AuthorityProfile.findOne({
          isActive: true,
          isTemporarilyUnavailable: { $ne: true },
          wardId: ward._id,
          departmentId: { $in: matchingDepartments.map((d) => d._id) }
        })
          .select('departmentId')
          .lean();
        if (deptWithOfficer) {
          department = matchingDepartments.find((d) => String(d._id) === String(deptWithOfficer.departmentId));
        }
      }
      if (!department) {
        department = matchingDepartments[0];
      }
      routingNotes = `${routingNotes ? `${routingNotes} ` : ''}Selected ${department.name} from ${matchingDepartments.length} matching departments.`.trim();
    }
  }

  // Never silently assign complaints without a known ward or matching department
  if (!ward || !department) {
    return {
      nagarPalikaId: ward ? ward.nagarPalikaId : null,
      blockId: ward ? ward.blockId : null,
      wardId: ward ? ward._id : null,
      departmentId: department ? department._id : null,
      assignedAuthorityId: null,
      assignedAuthorityUserId: null,
      slaHours: department?.slaHours || 72,
      routingMethod: ward ? routingMethod : 'UNASSIGNED',
      routingStatus: 'NEEDS_ADMIN_REVIEW',
      requiresAdminReview: true,
      routingNotes: !ward
        ? 'No configured jurisdiction polygon covers these coordinates; queued for Super Admin review.'
        : `No active department configured for category ${category}; queued for Super Admin review.`,
      candidateWardIds
    };
  }

  const { authority: assignedAuthority, note: authNote } = await resolveAvailableAuthority({
    ward,
    department,
    preferredAuthorityProfileId: ruleAuthorityOverrideId
  });

  if (!assignedAuthority) {
    return {
      nagarPalikaId: ward.nagarPalikaId,
      blockId: ward.blockId,
      wardId: ward._id,
      departmentId: department._id,
      assignedAuthorityId: null,
      assignedAuthorityUserId: null,
      slaHours: department.slaHours || 72,
      routingMethod,
      routingStatus: 'NEEDS_ADMIN_REVIEW',
      requiresAdminReview: true,
      routingNotes: `${routingNotes ? `${routingNotes} ` : ''}${authNote}. Queued for Super Admin assignment.`.trim(),
      candidateWardIds
    };
  }

  return {
    nagarPalikaId: ward.nagarPalikaId,
    blockId: ward.blockId,
    wardId: ward._id,
    departmentId: department._id,
    assignedAuthorityId: assignedAuthority._id,
    assignedAuthorityUserId: assignedAuthority.userId,
    slaHours: department.slaHours || 72,
    routingMethod,
    routingStatus,
    requiresAdminReview: false,
    routingNotes: `${routingNotes ? `${routingNotes} ` : ''}${authNote}`.trim(),
    candidateWardIds
  };
}
