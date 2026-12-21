import mongoose from 'mongoose';

const geoPointSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['Point'], default: 'Point', required: true },
    coordinates: { type: [Number], required: true } // [lng, lat]
  },
  { _id: false }
);

const geoPolygonSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['Polygon', 'MultiPolygon'], default: 'Polygon', required: true },
    coordinates: { type: mongoose.Schema.Types.Mixed, required: true }
  },
  { _id: false }
);

const nagarPalikaSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    state: { type: String, required: true, trim: true },
    district: { type: String, required: true, trim: true },
    boundary: { type: geoPolygonSchema, required: true },
    centroid: { type: geoPointSchema, required: true },
    population: { type: Number, default: 100000, min: 1 },
    areaSqKm: { type: Number, default: 50, min: 0.1 },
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

nagarPalikaSchema.index({ boundary: '2dsphere' });
nagarPalikaSchema.index({ centroid: '2dsphere' });

export const NagarPalika = mongoose.model('NagarPalika', nagarPalikaSchema, 'nagar_palikas');
