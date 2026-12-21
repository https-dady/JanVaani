import mongoose from 'mongoose';
import { SOCIAL_PLATFORMS } from '../config/constants.js';

const socialMediaIntegrationSchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: true,
      index: true
    },
    platform: {
      type: String,
      enum: SOCIAL_PLATFORMS,
      required: true,
      index: true
    },
    status: {
      type: String,
      enum: ['DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'MANUAL_REQUIRED', 'FAILED'],
      default: 'PENDING_APPROVAL',
      index: true
    },
    caption: { type: String, required: true, maxlength: 2200 },
    authorityMentions: { type: [String], default: [] },
    mediaUrl: { type: String, default: '' },
    areaLabel: { type: String, default: '' },
    issueCode: { type: String, required: true },
    externalPostId: { type: String, default: null },
    externalPostUrl: { type: String, default: null },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    approvedAt: { type: Date, default: null },
    publishedAt: { type: Date, default: null },
    manualPublishedReference: { type: String, default: null },
    errorMessage: { type: String, default: null },
    retryCount: { type: Number, default: 0 }
  },
  { timestamps: true }
);

socialMediaIntegrationSchema.index({ issueId: 1, platform: 1 }, { unique: true });

export const SocialMediaIntegration = mongoose.model(
  'SocialMediaIntegration',
  socialMediaIntegrationSchema,
  'social_media_integrations'
);
