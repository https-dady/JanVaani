import mongoose from 'mongoose';

const verificationRecordSchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: true,
      index: true
    },
    resolutionSubmissionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ResolutionSubmission',
      required: true
    },
    citizenUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    decision: {
      type: String,
      enum: ['PENDING', 'ACCEPTED', 'REJECTED', 'EXPIRED'],
      default: 'PENDING',
      index: true
    },
    rejectionMediaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IssueMedia',
      default: null
    },
    rejectionPhotoUrl: { type: String, default: null },
    rejectionReason: { type: String, default: null, maxlength: 1000 },
    rejectionDistanceMeters: { type: Number, default: null },
    expiresAt: { type: Date, required: true, index: true },
    decidedAt: { type: Date, default: null },
    adminReviewNotes: { type: String, default: null },
    reviewedByAdminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    }
  },
  { timestamps: true }
);

export const VerificationRecord = mongoose.model(
  'VerificationRecord',
  verificationRecordSchema,
  'verification_records'
);
