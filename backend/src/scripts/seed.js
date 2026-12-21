import bcrypt from 'bcryptjs';
import {
  AUTHORITY_LEVELS,
  CATEGORY_LABELS,
  ISSUE_CATEGORIES,
  ISSUE_STATUS,
  PUBLIC_REPORTER_NAME,
  ROLES,
  SEVERITY
} from '../config/constants.js';
import { connectDB, disconnectDB } from '../config/db.js';
import {
  AuthorityProfile,
  Block,
  CitizenProfile,
  Department,
  Issue,
  IssueStatusHistory,
  NagarPalika,
  PlatformSetting,
  PrivateIdentity,
  User,
  Ward
} from '../models/index.js';
import { bootstrapSuperAdmin } from './bootstrapSuperAdmin.js';

function makeSquarePolygon(centerLng, centerLat, halfSpanLng, halfSpanLat) {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [centerLng - halfSpanLng, centerLat - halfSpanLat],
        [centerLng + halfSpanLng, centerLat - halfSpanLat],
        [centerLng + halfSpanLng, centerLat + halfSpanLat],
        [centerLng - halfSpanLng, centerLat + halfSpanLat],
        [centerLng - halfSpanLng, centerLat - halfSpanLat]
      ]
    ]
  };
}

export async function runSeed() {
  const superAdmin = await bootstrapSuperAdmin();

  // Platform global settings
  await PlatformSetting.findOneAndUpdate(
    { key: 'GLOBAL' },
    {
      key: 'GLOBAL',
      enabledCategories: ISSUE_CATEGORIES.map((code) => ({
        code,
        label: CATEGORY_LABELS[code] || code,
        defaultSeverity: SEVERITY.MEDIUM,
        slaHours: 72,
        isActive: true
      })),
      updatedBy: superAdmin._id
    },
    { upsert: true }
  );

  // Departments
  const deptDefs = [
    {
      name: 'Roads & Public Works Department',
      code: 'DEPT-ROADS',
      handledCategories: ['ROAD_POTHOLE', 'INFRASTRUCTURE'],
      slaHours: 48,
      officialSocialHandles: { x: '@PWD_Municipal', instagram: '@pwd_municipal' }
    },
    {
      name: 'Sanitation & Solid Waste',
      code: 'DEPT-SANITATION',
      handledCategories: ['GARBAGE'],
      slaHours: 24,
      officialSocialHandles: { x: '@CleanCity_Ops', instagram: '@cleancity_ops' }
    },
    {
      name: 'Stormwater & Drainage Authority',
      code: 'DEPT-DRAINAGE',
      handledCategories: ['DRAINAGE_COVER', 'DRAINAGE_OVERFLOW', 'WATERLOGGING'],
      slaHours: 36,
      officialSocialHandles: { x: '@WaterDrain_Dept' }
    },
    {
      name: 'Street Lighting & Electrical',
      code: 'DEPT-ELECTRIC',
      handledCategories: ['ELECTRICITY', 'STREETLIGHT'],
      slaHours: 36,
      officialSocialHandles: { x: '@UrbanPower_Dept' }
    },
    {
      name: 'Public Transit & Civic Services',
      code: 'DEPT-TRANSIT',
      handledCategories: ['PUBLIC_TRANSPORT', 'OTHER'],
      slaHours: 72,
      officialSocialHandles: { x: '@TransitCivic' }
    }
  ];

  const departments = {};
  for (const d of deptDefs) {
    const doc = await Department.findOneAndUpdate({ code: d.code }, d, { upsert: true, new: true });
    departments[d.code] = doc;
  }

  // Pune / Indore Municipal Demo Jurisdiction (centered around Pune Shivajinagar / North Campus 18.5308, 73.8475)
  const np = await NagarPalika.findOneAndUpdate(
    { code: 'PMC-NORTH' },
    {
      name: 'Pune Municipal North Zone',
      code: 'PMC-NORTH',
      state: 'Maharashtra',
      district: 'Pune',
      boundary: makeSquarePolygon(73.8475, 18.5308, 0.1, 0.1),
      centroid: { type: 'Point', coordinates: [73.8475, 18.5308] },
      population: 450000,
      areaSqKm: 42.5,
      officialSocialHandles: { x: '@PMC_NorthZone', instagram: '@pmc_northzone' }
    },
    { upsert: true, new: true }
  );

  const blockA = await Block.findOneAndUpdate(
    { code: 'BLK-SHIVAJI' },
    {
      nagarPalikaId: np._id,
      name: 'Shivajinagar & North Campus Block',
      code: 'BLK-SHIVAJI',
      boundary: makeSquarePolygon(73.8475, 18.5308, 0.05, 0.05),
      centroid: { type: 'Point', coordinates: [73.8475, 18.5308] },
      population: 140000,
      areaSqKm: 14.2
    },
    { upsert: true, new: true }
  );

  const ward1 = await Ward.findOneAndUpdate(
    { code: 'WARD-01-CAMPUS' },
    {
      nagarPalikaId: np._id,
      blockId: blockA._id,
      wardNumber: 1,
      name: 'Ward 1 — North Campus & Library Gate',
      code: 'WARD-01-CAMPUS',
      boundary: makeSquarePolygon(73.8475, 18.5308, 0.025, 0.025),
      centroid: { type: 'Point', coordinates: [73.8475, 18.5308] },
      population: 38000,
      areaSqKm: 3.8
    },
    { upsert: true, new: true }
  );

  const ward2 = await Ward.findOneAndUpdate(
    { code: 'WARD-02-ANNEX' },
    {
      nagarPalikaId: np._id,
      blockId: blockA._id,
      wardNumber: 2,
      name: 'Ward 2 — Engineering Annex & East Walk',
      code: 'WARD-02-ANNEX',
      boundary: makeSquarePolygon(73.875, 18.5308, 0.025, 0.025),
      centroid: { type: 'Point', coordinates: [73.875, 18.5308] },
      population: 29000,
      areaSqKm: 3.2
    },
    { upsert: true, new: true }
  );

  // Authority Hierarchy (NP Head -> Block Authority -> Ward Authorities)
  const ensureAuthority = async ({
    mobileNumber,
    email,
    password,
    fullName,
    designation,
    employeeCode,
    authorityLevel,
    blockId = null,
    wardId = null,
    departmentId = null,
    parentAuthorityId = null,
    createdBy
  }) => {
    let user = await User.findOne({ mobileNumber });
    if (!user) {
      user = await User.create({
        mobileNumber,
        email,
        passwordHash: await bcrypt.hash(password, 12),
        role: ROLES.AUTHORITY,
        isVerified: true,
        status: 'ACTIVE'
      });
    }
    let profile = await AuthorityProfile.findOne({ userId: user._id });
    if (!profile) {
      profile = await AuthorityProfile.create({
        userId: user._id,
        fullName,
        designation,
        employeeCode,
        authorityLevel,
        nagarPalikaId: np._id,
        blockId,
        wardId,
        departmentId,
        parentAuthorityId,
        createdBy,
        isActive: true
      });
    }
    return { user, profile };
  };

  const npHead = await ensureAuthority({
    mobileNumber: '+919000000010',
    email: 'nphead@janvaani.gov.in',
    password: 'Authority@2026!',
    fullName: 'Dr. Arvind Deshmukh',
    designation: 'Nagar Palika Commissioner (North)',
    employeeCode: 'NP-HEAD-001',
    authorityLevel: AUTHORITY_LEVELS.NAGAR_PALIKA_HEAD,
    createdBy: superAdmin._id
  });

  const blockAuth = await ensureAuthority({
    mobileNumber: '+919000000020',
    email: 'block@janvaani.gov.in',
    password: 'Authority@2026!',
    fullName: 'Sneha Kulkarni',
    designation: 'Block Officer — Shivajinagar',
    employeeCode: 'BLK-AUTH-001',
    authorityLevel: AUTHORITY_LEVELS.BLOCK_AUTHORITY,
    blockId: blockA._id,
    parentAuthorityId: npHead.profile._id,
    createdBy: npHead.user._id
  });

  const wardAuth = await ensureAuthority({
    mobileNumber: '+919000000030',
    email: 'ward1@janvaani.gov.in',
    password: 'Authority@2026!',
    fullName: 'Rajesh Patil',
    designation: 'Ward Engineer — Ward 1',
    employeeCode: 'WRD-AUTH-001',
    authorityLevel: AUTHORITY_LEVELS.WARD_AUTHORITY,
    blockId: blockA._id,
    wardId: ward1._id,
    departmentId: departments['DEPT-ROADS']._id,
    parentAuthorityId: blockAuth.profile._id,
    createdBy: blockAuth.user._id
  });

  // Sample Citizen (Maya Rao from the UI reference)
  let citizenUser = await User.findOne({ mobileNumber: '+919876543210' });
  if (!citizenUser) {
    citizenUser = await User.create({
      mobileNumber: '+919876543210',
      passwordHash: await bcrypt.hash('Citizen@2026!', 12),
      role: ROLES.CITIZEN,
      isVerified: true,
      status: 'ACTIVE'
    });
    await PrivateIdentity.create({
      userId: citizenUser._id,
      fullName: 'Maya Rao',
      mobileNumber: '+919876543210',
      verifiedChannel: 'SMS',
      verifiedAt: new Date()
    });
    await CitizenProfile.create({
      userId: citizenUser._id,
      publicDisplayName: PUBLIC_REPORTER_NAME,
      defaultNagarPalikaId: np._id,
      defaultBlockId: blockA._id,
      defaultWardId: ward1._id
    });
  }

  // Initial realistic issues if none exist
  const existingIssues = await Issue.countDocuments();
  if (existingIssues === 0) {
    const now = Date.now();
    const samples = [
      {
        issueCode: 'JV-2048',
        title: 'Pothole at Library Gate',
        description: 'A deep pothole at the main library gate is forcing cyclists and pedestrians into oncoming traffic.',
        category: 'ROAD_POTHOLE',
        severity: SEVERITY.HIGH,
        status: ISSUE_STATUS.IN_PROGRESS,
        coords: [73.8476, 18.5311],
        addressText: 'Library Gate, North Campus, Pune',
        ward: ward1,
        dept: departments['DEPT-ROADS'],
        hypeCount: 38,
        escalationLevel: 0,
        createdAt: new Date(now - 36 * 3600 * 1000)
      },
      {
        issueCode: 'JV-2081',
        title: 'Pothole near Engineering Annex',
        description: 'A deep pothole near the Engineering Annex entrance is forcing cyclists into the main lane.',
        category: 'ROAD_POTHOLE',
        severity: SEVERITY.MEDIUM,
        status: ISSUE_STATUS.REPORTED,
        coords: [73.8745, 18.5305],
        addressText: 'East Walk, Engineering Annex, Pune',
        ward: ward2,
        dept: departments['DEPT-ROADS'],
        hypeCount: 14,
        escalationLevel: 0,
        createdAt: new Date(now - 4 * 3600 * 1000)
      },
      {
        issueCode: 'JV-2019',
        title: 'Streetlight out by Gate 2',
        description: 'Three consecutive streetlight poles near Gate 2 have been completely dark for 6 nights.',
        category: 'STREETLIGHT',
        severity: SEVERITY.CRITICAL,
        status: ISSUE_STATUS.ESCALATED,
        coords: [73.8492, 18.5292],
        addressText: 'Gate 2 Main Road, North Campus, Pune',
        ward: ward1,
        dept: departments['DEPT-ELECTRIC'],
        hypeCount: 52,
        escalationLevel: 2,
        createdAt: new Date(now - 130 * 3600 * 1000)
      },
      {
        issueCode: 'JV-1988',
        title: 'Overflowing bins at Food Court',
        description: 'Municipal garbage bins behind the civic food court have overflowed onto the footpath.',
        category: 'GARBAGE',
        severity: SEVERITY.LOW,
        status: ISSUE_STATUS.SOLVED,
        coords: [73.8461, 18.5322],
        addressText: 'Food Court Lane, North Campus, Pune',
        ward: ward1,
        dept: departments['DEPT-SANITATION'],
        hypeCount: 19,
        escalationLevel: 0,
        createdAt: new Date(now - 10 * 24 * 3600 * 1000),
        resolvedAt: new Date(now - 2 * 24 * 3600 * 1000)
      }
    ];

    for (const s of samples) {
      const iss = await Issue.create({
        issueCode: s.issueCode,
        reporterUserId: citizenUser._id,
        publicReporterName: PUBLIC_REPORTER_NAME,
        title: s.title,
        description: s.description,
        category: s.category,
        severity: s.severity,
        status: s.status,
        location: { type: 'Point', coordinates: s.coords },
        addressText: s.addressText,
        nagarPalikaId: np._id,
        blockId: blockA._id,
        wardId: s.ward._id,
        departmentId: s.dept._id,
        assignedAuthorityId: wardAuth.profile._id,
        routingMethod: 'POLYGON_INTERSECT',
        hypeCount: s.hypeCount,
        escalationLevel: s.escalationLevel,
        slaDueAt: new Date(s.createdAt.getTime() + 72 * 3600 * 1000),
        nextEscalationAt: s.status === ISSUE_STATUS.SOLVED ? null : new Date(now + 48 * 3600 * 1000),
        resolvedAt: s.resolvedAt || null,
        latestPublicUpdate:
          s.status === ISSUE_STATUS.IN_PROGRESS
            ? 'Field engineering crew dispatched for repair.'
            : s.status === ISSUE_STATUS.ESCALATED
              ? 'SLA missed — escalated to Nagar Palika Head.'
              : s.status === ISSUE_STATUS.SOLVED
                ? 'Cleared and verified by citizen.'
                : 'Awaiting Ward Authority acknowledgment.'
      });

      await IssueStatusHistory.create({
        issueId: iss._id,
        previousStatus: null,
        newStatus: ISSUE_STATUS.REPORTED,
        changedByUserId: citizenUser._id,
        changedByRole: ROLES.CITIZEN,
        changedByLabel: PUBLIC_REPORTER_NAME,
        publicNote: `Issue ${s.issueCode} reported.`,
        timestamp: s.createdAt
      });
    }
  }

  return { superAdmin, np, blockA, ward1, ward2, npHead, blockAuth, wardAuth, citizenUser };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  connectDB()
    .then(() => runSeed())
    .then(() => {
      console.log('JanVaani database seeded successfully.');
      return disconnectDB();
    })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
