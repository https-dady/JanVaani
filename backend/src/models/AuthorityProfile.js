import mongoose from 'mongoose';
import { AUTHORITY_LEVELS } from '../config/constants.js';

const authorityProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true
    },
    fullName: {
      type: String,
      required: true,
      trim: true
    },
    designation: {
      type: String,
      required: true,
      trim: true
    },
    employeeCode: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    authorityLevel: {
      type: String,
      enum: Object.values(AUTHORITY_LEVELS),
      required: true,
      index: true
    },
    nagarPalikaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'NagarPalika',
      required: true,
      index: true
    },
    blockId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Block',
      default: null,
      index: true
    },
    wardId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ward',
      default: null,
      index: true
    },
    departmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
      index: true
    },
    parentAuthorityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AuthorityProfile',
      default: null,
      index: true
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true
    },
    isTemporarilyUnavailable: {
      type: Boolean,
      default: false,
      index: true
    },
    unavailableReason: {
      type: String,
      default: ''
    },
    unavailableUntil: {
      type: Date,
      default: null
    },
    backupAuthorityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AuthorityProfile',
      default: null
    }
  },
  { timestamps: true }
);

authorityProfileSchema.index({ authorityLevel: 1, nagarPalikaId: 1, blockId: 1, wardId: 1 });

export const AuthorityProfile = mongoose.model('AuthorityProfile', authorityProfileSchema, 'authority_profiles');
