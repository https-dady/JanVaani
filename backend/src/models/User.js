import mongoose from 'mongoose';
import { ROLES } from '../config/constants.js';

const userSchema = new mongoose.Schema(
  {
    mobileNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      sparse: true,
      index: true
    },
    passwordHash: {
      type: String,
      required: true,
      select: false
    },
    role: {
      type: String,
      enum: Object.values(ROLES),
      required: true,
      index: true
    },
    isVerified: {
      type: Boolean,
      default: false,
      index: true
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED', 'LOCKED'],
      default: 'ACTIVE',
      index: true
    },
    tokenVersion: {
      type: Number,
      default: 0
    },
    failedLoginAttempts: {
      type: Number,
      default: 0
    },
    lockedUntil: {
      type: Date,
      default: null
    },
    lastLoginAt: {
      type: Date,
      default: null
    },
    expoPushTokens: {
      type: [String],
      default: []
    },
    activeStrikeCount: {
      type: Number,
      default: 0,
      min: 0
    },
    totalConfirmedViolations: {
      type: Number,
      default: 0,
      min: 0
    },
    restrictedUntil: {
      type: Date,
      default: null
    },
    suspensionReason: {
      type: String,
      default: ''
    },
    suspendedAt: {
      type: Date,
      default: null
    }
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema, 'users');
