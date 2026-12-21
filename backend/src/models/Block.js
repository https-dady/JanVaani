import mongoose from 'mongoose';

const blockSchema = new mongoose.Schema(
  {
    nagarPalikaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'NagarPalika',
      required: true,
      index: true
    },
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
    population: { type: Number, default: 30000, min: 1 },
    areaSqKm: { type: Number, default: 15, min: 0.1 },
    isActive: { type: Boolean, default: true, index: true }
  },
  { timestamps: true }
);

blockSchema.index({ boundary: '2dsphere' });
blockSchema.index({ centroid: '2dsphere' });
blockSchema.index({ nagarPalikaId: 1, name: 1 });

export const Block = mongoose.model('Block', blockSchema, 'blocks');
