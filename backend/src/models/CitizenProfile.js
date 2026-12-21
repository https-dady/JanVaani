import mongoose from 'mongoose';
import { PUBLIC_REPORTER_NAME } from '../config/constants.js';

const citizenProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true
    },
    publicDisplayName: {
      type: String,
      default: PUBLIC_REPORTER_NAME,
      immutable: true
    },
    anonymousByDefault: {
      type: Boolean,
      default: true
    },
    defaultNagarPalikaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'NagarPalika',
      default: null
    },
    defaultBlockId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Block',
      default: null
    },
    defaultWardId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ward',
      default: null
    },
    notificationPreferences: {
      inApp: { type: Boolean, default: true },
      push: { type: Boolean, default: true },
      whatsapp: { type: Boolean, default: true },
      sms: { type: Boolean, default: false },
      communityUpdates: { type: Boolean, default: true }
    },
    stats: {
      totalReports: { type: Number, default: 0 },
      solvedReports: { type: Number, default: 0 },
      hypesGiven: { type: Number, default: 0 }
    }
  },
  { timestamps: true }
);

export const CitizenProfile = mongoose.model('CitizenProfile', citizenProfileSchema, 'citizen_profiles');
