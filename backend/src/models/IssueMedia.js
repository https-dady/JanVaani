import mongoose from 'mongoose';

const issueMediaSchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      default: null,
      index: true
    },
    uploadedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    mediaType: {
      type: String,
      enum: ['REPORT_EVIDENCE', 'RESOLUTION_EVIDENCE', 'REJECTION_EVIDENCE'],
      required: true
    },
    url: { type: String, required: true },
    storageKey: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    sha256: { type: String, required: true },
    capturedAt: { type: Date, required: true },
    captureLocation: {
      type: { type: String, enum: ['Point'], default: 'Point', required: true },
      coordinates: { type: [Number], required: true }
    },
    accuracyMeters: { type: Number, default: null },
    embedding: {
      type: [Number],
      default: undefined,
      select: false
    },
    integrityRecordId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeviceIntegrityRecord',
      default: null
    }
  },
  { timestamps: true }
);

issueMediaSchema.index({ captureLocation: '2dsphere' });

export const IssueMedia = mongoose.model('IssueMedia', issueMediaSchema, 'issue_media');
