import mongoose from 'mongoose';

const escalationHistorySchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: true,
      index: true
    },
    fromLevel: { type: Number, required: true },
    toLevel: { type: Number, required: true },
    fromAuthorityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AuthorityProfile',
      default: null
    },
    toAuthorityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AuthorityProfile',
      default: null
    },
    targetRoleLabel: { type: String, required: true },
    triggerReason: { type: String, required: true },
    elapsedHours: { type: Number, required: true },
    socialAlertTriggered: { type: Boolean, default: false },
    escalatedAt: { type: Date, default: Date.now, index: true }
  },
  { timestamps: true }
);

escalationHistorySchema.index({ issueId: 1, toLevel: 1 });

export const EscalationHistory = mongoose.model(
  'EscalationHistory',
  escalationHistorySchema,
  'escalation_history'
);
