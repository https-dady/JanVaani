import mongoose from 'mongoose';

const privateIdentitySchema = new mongoose.Schema(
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
    mobileNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: null
    },
    verifiedChannel: {
      type: String,
      enum: ['WHATSAPP', 'SMS', 'ADMIN_PROVISIONED', 'DEV_PREVIEW'],
      default: 'SMS'
    },
    verifiedAt: {
      type: Date,
      default: null
    },
    identityAccessCount: {
      type: Number,
      default: 0
    },
    lastAccessedAt: {
      type: Date,
      default: null
    }
  },
  { timestamps: true }
);

export const PrivateIdentity = mongoose.model('PrivateIdentity', privateIdentitySchema, 'private_identities');
