import mongoose from 'mongoose';

const deviceIntegrityRecordSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      default: null,
      index: true
    },
    purpose: {
      type: String,
      enum: ['PRECHECK', 'REPORT_SUBMISSION', 'RESOLUTION_SUBMISSION', 'REJECTION_EVIDENCE'],
      required: true
    },
    platform: { type: String, enum: ['android', 'ios', 'web', 'unknown'], default: 'unknown' },
    appVersion: { type: String, default: '' },
    deviceModel: { type: String, default: '' },
    isMockLocation: { type: Boolean, default: false },
    isEmulator: { type: Boolean, default: false },
    isRootedOrJailbroken: { type: Boolean, default: false },
    playIntegrityTokenPresent: { type: Boolean, default: false },
    playIntegrityVerdict: {
      type: String,
      enum: ['MEETS_STRONG_INTEGRITY', 'MEETS_DEVICE_INTEGRITY', 'MEETS_BASIC_INTEGRITY', 'UNVERIFIED', 'FAILED'],
      default: 'UNVERIFIED'
    },
    gpsAccuracyMeters: { type: Number, default: null },
    captureDistanceMeters: { type: Number, default: null },
    captureTimestampDeltaMs: { type: Number, default: null },
    riskScore: { type: Number, default: 0, min: 0, max: 100 },
    riskReasons: { type: [String], default: [] },
    policyAction: {
      type: String,
      enum: ['ALLOW', 'FLAG_FOR_REVIEW', 'REJECT'],
      default: 'ALLOW',
      index: true
    },
    rawSignals: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  { timestamps: true }
);

deviceIntegrityRecordSchema.index({ policyAction: 1, createdAt: -1 });

export const DeviceIntegrityRecord = mongoose.model(
  'DeviceIntegrityRecord',
  deviceIntegrityRecordSchema,
  'device_integrity_records'
);
