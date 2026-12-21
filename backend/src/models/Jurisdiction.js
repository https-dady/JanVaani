import mongoose from 'mongoose';
import { ISSUE_CATEGORIES } from '../config/constants.js';

const jurisdictionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    nagarPalikaId: { type: mongoose.Schema.Types.ObjectId, ref: 'NagarPalika', required: true, index: true },
    blockId: { type: mongoose.Schema.Types.ObjectId, ref: 'Block', required: true },
    wardId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ward', required: true },
    boundary: {
      type: { type: String, enum: ['Polygon', 'MultiPolygon'], default: 'Polygon', required: true },
      coordinates: { type: mongoose.Schema.Types.Mixed, required: true }
    },
    categoryDepartmentOverrides: [
      {
        category: { type: String, enum: ISSUE_CATEGORIES, required: true },
        departmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
        authorityProfileId: { type: mongoose.Schema.Types.ObjectId, ref: 'AuthorityProfile', default: null }
      }
    ],
    priorityOrder: { type: Number, default: 100 },
    isActive: { type: Boolean, default: true, index: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { timestamps: true }
);

jurisdictionSchema.index({ boundary: '2dsphere' });

export const Jurisdiction = mongoose.model('Jurisdiction', jurisdictionSchema, 'jurisdictions');
