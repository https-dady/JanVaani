import mongoose from 'mongoose';
import { DEFAULT_SEVERITY_SLAS, ISSUE_CATEGORIES, SEVERITY } from '../config/constants.js';

const severityWindowSchema = new mongoose.Schema(
  {
    responseHours: { type: Number, min: 0.25, required: true },
    resolutionHours: { type: Number, min: 0.5, required: true }
  },
  { _id: false }
);

const platformSettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'GLOBAL' },
    enabledCategories: {
      type: [
        {
          code: { type: String, enum: ISSUE_CATEGORIES, required: true },
          label: { type: String, required: true },
          defaultSeverity: { type: String, enum: Object.values(SEVERITY), default: SEVERITY.MEDIUM },
          slaHours: { type: Number, default: 72 },
          isActive: { type: Boolean, default: true }
        }
      ],
      default: []
    },
    severitySlas: {
      CRITICAL: { type: severityWindowSchema, default: () => ({ ...DEFAULT_SEVERITY_SLAS.CRITICAL }) },
      HIGH: { type: severityWindowSchema, default: () => ({ ...DEFAULT_SEVERITY_SLAS.HIGH }) },
      MEDIUM: { type: severityWindowSchema, default: () => ({ ...DEFAULT_SEVERITY_SLAS.MEDIUM }) },
      LOW: { type: severityWindowSchema, default: () => ({ ...DEFAULT_SEVERITY_SLAS.LOW }) }
    },
    slaReminderRatio: { type: Number, default: 0.75, min: 0.1, max: 0.99 },
    escalationHours: {
      day3: { type: Number, default: 72 },
      day5: { type: Number, default: 120 },
      day7: { type: Number, default: 168 },
      day9: { type: Number, default: 216 },
      reopenFastTrack: { type: Number, default: 48 }
    },
    defaultEscalationHierarchy: {
      type: [
        {
          stepOrder: { type: Number, required: true },
          roleLevel: {
            type: String,
            enum: ['WARD_AUTHORITY', 'BLOCK_AUTHORITY', 'DEPARTMENT_HEAD', 'NAGAR_PALIKA_HEAD', 'SUPER_ADMIN'],
            required: true
          },
          label: { type: String, required: true }
        }
      ],
      default: [
        { stepOrder: 1, roleLevel: 'BLOCK_AUTHORITY', label: 'Block Authority' },
        { stepOrder: 2, roleLevel: 'DEPARTMENT_HEAD', label: 'Department Head' },
        { stepOrder: 3, roleLevel: 'NAGAR_PALIKA_HEAD', label: 'Nagar Palika Head' },
        { stepOrder: 4, roleLevel: 'SUPER_ADMIN', label: 'Super Admin & Public Alert' }
      ]
    },
    strikePolicy: {
      maxStrikes: { type: Number, default: 3, min: 1, max: 10 },
      secondStrikeCooldownHours: { type: Number, default: 24, min: 0 }
    },
    verificationWindowHours: { type: Number, default: 72 },
    integrityPolicy: {
      type: String,
      enum: ['REJECT', 'FLAG_FOR_REVIEW', 'ALLOW_WITH_WARNING'],
      default: 'FLAG_FOR_REVIEW'
    },
    maxResolutionDistanceMeters: { type: Number, default: 200 },
    socialAutoPublishDay9: { type: Boolean, default: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { timestamps: true }
);

export const PlatformSetting = mongoose.model('PlatformSetting', platformSettingSchema, 'platform_settings');
