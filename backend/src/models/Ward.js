import mongoose from 'mongoose';

const wardSchema = new mongoose.Schema(
  {
    nagarPalikaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'NagarPalika',
      required: true,
      index: true
    },
    blockId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Block',
      required: true,
      index: true
    },
    wardNumber: { type: Number, required: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    boundary: {
      type: { type: String, enum: ['Polygon', 'MultiPolygon'], default: 'Polygon', required: true },
      coordinates: { type: mongoose.Schema.Types.Mixed, required: true }
    },
    centroid: {
      type: { type: String, enum: ['Point'], default: 'Point', required: true },
      coordinates: { type: [Number], required: true }
    },
    population: { type: Number, default: 10000, min: 1 },
    areaSqKm: { type: Number, default: 4, min: 0.05 },
    isActive: { type: Boolean, default: true, index: true }
  },
  { timestamps: true }
);

wardSchema.index({ boundary: '2dsphere' });
wardSchema.index({ centroid: '2dsphere' });
wardSchema.index({ blockId: 1, wardNumber: 1 }, { unique: true });

export const Ward = mongoose.model('Ward', wardSchema, 'wards');
