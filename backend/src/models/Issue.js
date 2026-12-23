import mongoose from 'mongoose';
import { ISSUE_CATEGORIES, ISSUE_STATUS, PUBLIC_REPORTER_NAME, SEVERITY } from '../config/constants.js';

const issueSchema = new mongoose.Schema(
  {
    issueCode: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    reporterUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    publicReporterName: {
      type: String,
      default: PUBLIC_REPORTER_NAME,
      immutable: true
    },
    reportAnonymously: {
      type: Boolean,
      default: true
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000
    },
    category: {
      type: String,
      enum: ISSUE_CATEGORIES,
      required: true,
      index: true
    },
    severity: {
      type: String,
      enum: Object.values(SEVERITY),
      default: SEVERITY.MEDIUM,
      index: true
    },
    status: {
      type: String,
      enum: Object.values(ISSUE_STATUS),
      default: ISSUE_STATUS.REPORTED,
      index: true
    },
    location: {
      type: { type: String, enum: ['Point'], default: 'Point', required: true },
      coordinates: { type: [Number], required: true } // [lng, lat]
    },
    addressText: {
      type: String,
      default: ''
    },
    landmark: {
      type: String,
      default: ''
    },
    nagarPalikaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'NagarPalika',
      default: null,
      index: true
    },
    blockId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Block',
      default: null,
      index: true
    },
    wardId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ward',
      default: null,
      index: true
    },
    departmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
      index: true
    },
    assignedAuthorityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AuthorityProfile',
      default: null,
      index: true
    },
    routingMethod: {
      type: String,
      enum: [
        'POLYGON_INTERSECT',
        'JURISDICTION_OVERRIDE',
        'NEAR_BOUNDARY',
        'NEAREST_CENTROID',
        'MANUAL_OVERRIDE',
        'UNASSIGNED'
      ],
      default: 'UNASSIGNED'
    },
    routingStatus: {
      type: String,
      enum: ['ROUTED', 'BOUNDARY_DISAMBIGUATED', 'NEEDS_ADMIN_REVIEW'],
      default: 'ROUTED',
      index: true
    },
    routingNotes: { type: String, default: '' },
    candidateWardIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Ward' }],
      default: []
    },
    evidenceSource: {
      type: String,
      enum: ['LIVE_CAMERA', 'GALLERY', 'LIVE_WEBCAM'],
      default: 'LIVE_CAMERA'
    },
    perceptualHash: {
      type: String,
      default: null,
      index: true
    },
    moderationStatus: {
      type: String,
      enum: ['CLEAR', 'PENDING_MODERATION', 'HELD_FOR_REVIEW', 'DISMISSED', 'CONFIRMED_VIOLATION'],
      default: 'CLEAR',
      index: true
    },
    moderationReason: { type: String, default: '' },
    primaryMediaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IssueMedia',
      default: null
    },
    primaryPhotoUrl: {
      type: String,
      default: ''
    },
    imageEmbedding: {
      type: [Number],
      default: undefined,
      select: false
    },
    aiAnalysis: {
      predictedCategory: { type: String, default: null },
      confidence: { type: Number, default: null },
      needsReview: { type: Boolean, default: false },
      modelName: { type: String, default: null },
      duplicateCheckedAt: { type: Date, default: null },
      relevanceScore: { type: Number, default: null },
      categoryAlignmentScore: { type: Number, default: null },
      likelyScreenshot: { type: Boolean, default: false },
      verificationDecision: { type: String, default: 'VERIFIED' },
      verificationReasons: { type: [String], default: [] },
      duplicateImageMatches: { type: [mongoose.Schema.Types.Mixed], default: [] },
      locationInconsistencies: { type: [String], default: [] }
    },
    hypeCount: {
      type: Number,
      default: 0,
      min: 0,
      index: true
    },
    commentCount: {
      type: Number,
      default: 0,
      min: 0
    },
    shareCount: {
      type: Number,
      default: 0,
      min: 0
    },
    duplicateReportCount: {
      type: Number,
      default: 1,
      min: 1
    },
    escalationLevel: {
      type: Number,
      default: 0, // 0=Ward, 1=Block(D3), 2=NPHead(D5), 3=NP+SuperAdminAlert(D7), 4=SuperAdmin+Social(D9)
      min: 0,
      max: 4,
      index: true
    },
    isHighlyEscalated: {
      type: Boolean,
      default: false,
      index: true
    },
    isDisputed: {
      type: Boolean,
      default: false,
      index: true
    },
    reopenedCount: {
      type: Number,
      default: 0
    },
    lastAuthorityActionAt: {
      type: Date,
      default: null
    },
    responseDueAt: {
      type: Date,
      default: null,
      index: true
    },
    firstResponseAt: {
      type: Date,
      default: null
    },
    slaDueAt: {
      type: Date,
      default: null
    },
    slaReminderSentAt: {
      type: Date,
      default: null
    },
    slaBreachedAt: {
      type: Date,
      default: null
    },
    nextEscalationAt: {
      type: Date,
      default: null,
      index: true
    },
    verificationDeadline: {
      type: Date,
      default: null,
      index: true
    },
    resolvedAt: {
      type: Date,
      default: null
    },
    integrityFlag: {
      type: String,
      enum: ['VERIFIED', 'FLAGGED', 'UNVERIFIED'],
      default: 'VERIFIED'
    },
    latestPublicUpdate: {
      type: String,
      default: 'Issue reported and routed to ward authority.'
    }
  },
  { timestamps: true }
);

issueSchema.index({ location: '2dsphere' });
issueSchema.index({ wardId: 1, status: 1, createdAt: -1 });
issueSchema.index({ blockId: 1, status: 1, escalationLevel: -1 });
issueSchema.index({ nagarPalikaId: 1, category: 1, status: 1 });
issueSchema.index({ status: 1, nextEscalationAt: 1 });
issueSchema.index({ status: 1, verificationDeadline: 1 });
issueSchema.index({ hypeCount: -1, createdAt: -1 });
issueSchema.index({ title: 'text', description: 'text', addressText: 'text', issueCode: 'text' });

export const Issue = mongoose.model('Issue', issueSchema, 'issues');
