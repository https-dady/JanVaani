import mongoose from 'mongoose';

const hypeSchema = new mongoose.Schema(
  {
    issueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      required: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    }
  },
  { timestamps: true }
);

hypeSchema.index({ issueId: 1, userId: 1 }, { unique: true });
hypeSchema.index({ userId: 1, createdAt: -1 });

export const Hype = mongoose.model('Hype', hypeSchema, 'hypes');
