import mongoose from 'mongoose';
import { ISSUE_CATEGORIES } from '../config/constants.js';

const departmentSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    description: { type: String, default: '' },
    handledCategories: {
      type: [String],
      enum: ISSUE_CATEGORIES,
      default: []
    },
    slaHours: { type: Number, default: 48, min: 1 },
    officialSocialHandles: {
      x: { type: String, default: '' },
      instagram: { type: String, default: '' },
      facebook: { type: String, default: '' },
      threads: { type: String, default: '' }
    },
    isActive: { type: Boolean, default: true, index: true }
  },
  { timestamps: true }
);

export const Department = mongoose.model('Department', departmentSchema, 'departments');
