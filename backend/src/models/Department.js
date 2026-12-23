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
    escalationHierarchy: {
      type: [
        {
          stepOrder: { type: Number, required: true, min: 1 },
          roleLevel: {
            type: String,
            enum: ['WARD_AUTHORITY', 'BLOCK_AUTHORITY', 'DEPARTMENT_HEAD', 'NAGAR_PALIKA_HEAD', 'SUPER_ADMIN'],
            required: true
          },
          label: { type: String, required: true, trim: true },
          escalateAfterHours: { type: Number, required: true, min: 0.25 }
        }
      ],
      default: []
    },
    severitySlaOverrides: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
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
