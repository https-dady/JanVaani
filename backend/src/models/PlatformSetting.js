import mongoose from 'mongoose';
import { ISSUE_CATEGORIES, SEVERITY } from '../config/constants.js';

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
    escalationHours: {
      day3: { type: Number, default: 72 },
      day5: { type: Number, default: 120 },
      day7: { type: Number, default: 168 },
      day9: { type: Number, default: 216 },
      reopenFastTrack: { type: Number, default: 48 }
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
