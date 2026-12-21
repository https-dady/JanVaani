import { AUTHORITY_LEVELS } from '../config/constants.js';
import { env } from '../config/env.js';
import { AuthorityProfile, Department, Jurisdiction, Ward } from '../models/index.js';

export async function routeIssueToJurisdiction({ lat, lng, category }) {
  const point = { type: 'Point', coordinates: [lng, lat] };

  let ward = await Ward.findOne({
    isActive: true,
    boundary: { $geoIntersects: { $geometry: point } }
  }).lean();

  let routingMethod = 'POLYGON_INTERSECT';

  if (!ward) {
    const jurisdictionRule = await Jurisdiction.findOne({
      isActive: true,
      boundary: { $geoIntersects: { $geometry: point } }
    })
      .sort({ priorityOrder: 1 })
      .lean();

    if (jurisdictionRule) {
      ward = await Ward.findById(jurisdictionRule.wardId).lean();
    }
  }

  if (!ward) {
    ward = await Ward.findOne({
      isActive: true,
      centroid: {
        $nearSphere: {
          $geometry: point,
          $maxDistance: env.fallbackWardMaxMeters
        }
      }
    }).lean();

    routingMethod = ward ? 'NEAREST_CENTROID' : 'UNASSIGNED';
  }

  // Resolve Department from category
  let department = await Department.findOne({
    isActive: true,
    handledCategories: category
  }).lean();

  if (!department) {
    department = await Department.findOne({ isActive: true }).lean();
  }

  let assignedAuthority = null;
  if (ward) {
    assignedAuthority = await AuthorityProfile.findOne({
      isActive: true,
      wardId: ward._id,
      authorityLevel: AUTHORITY_LEVELS.WARD_AUTHORITY,
      ...(department ? { $or: [{ departmentId: department._id }, { departmentId: null }] } : {})
    })
      .sort({ departmentId: -1, createdAt: 1 })
      .lean();

    if (!assignedAuthority) {
      assignedAuthority = await AuthorityProfile.findOne({
        isActive: true,
        blockId: ward.blockId,
        authorityLevel: AUTHORITY_LEVELS.BLOCK_AUTHORITY
      }).lean();
    }

    if (!assignedAuthority) {
      assignedAuthority = await AuthorityProfile.findOne({
        isActive: true,
        nagarPalikaId: ward.nagarPalikaId,
        authorityLevel: AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD
      }).lean();
    }
  }

  return {
    nagarPalikaId: ward ? ward.nagarPalikaId : null,
    blockId: ward ? ward.blockId : null,
    wardId: ward ? ward._id : null,
    departmentId: department ? department._id : null,
    assignedAuthorityId: assignedAuthority ? assignedAuthority._id : null,
    assignedAuthorityUserId: assignedAuthority ? assignedAuthority.userId : null,
    slaHours: department?.slaHours || 72,
    routingMethod
  };
}
