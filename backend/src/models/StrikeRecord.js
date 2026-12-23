import mongoose from 'mongoose';

const strikeRecordSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    moderationCaseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ModerationCase',
      default: null
    },
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      default: null
    },
    strikeNumber: {
      type: Number,
      required: true,
      min: 1
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'REMOVED'],
      default: 'ACTIVE',
      index: true
    },
    issuedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    removedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    removalReason: {
      type: String,
      default: ''
    },
    removedAt: {
      type: Date,
      default: null
    }
  },
  { timestamps: true }
);

strikeRecordSchema.index({ userId: 1, status: 1, createdAt: -1 });

export const StrikeRecord = mongoose.model('StrikeRecord', strikeRecordSchema, 'strike_records');
