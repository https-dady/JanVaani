import mongoose from 'mongoose';
import { AUTHORITY_LEVELS } from '../config/constants.js';

const resolutionSubmissionSchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: true,
      index: true
    },
    authorityUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    authorityProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AuthorityProfile',
      required: true
    },
    authorityLevel: {
      type: String,
      enum: Object.values(AUTHORITY_LEVELS),
      required: true
    },
    mediaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IssueMedia',
      required: true
    },
    photoUrl: { type: String, required: true },
    description: { type: String, required: true, trim: true, maxlength: 1500 },
    captureLocation: {
      type: { type: String, enum: ['Point'], default: 'Point', required: true },
      coordinates: { type: [Number], required: true }
    },
    capturedAt: { type: Date, required: true },
    distanceFromIssueMeters: { type: Number, required: true },
    withinTolerance: { type: Boolean, required: true },
    mlVerification: {
      beforeAfterSimilarity: { type: Number, default: null },
      visualChangeScore: { type: Number, default: null },
      resolutionConfidence: { type: Number, default: null },
      afterPredictedCategory: { type: String, default: null },
      suggestedClean: { type: Boolean, default: null },
      needsManualReview: { type: Boolean, default: false },
      rawResult: { type: mongoose.Schema.Types.Mixed, default: null }
    }
  },
  { timestamps: true }
);

export const ResolutionSubmission = mongoose.model(
  'ResolutionSubmission',
  resolutionSubmissionSchema,
  'resolution_submissions'
);
