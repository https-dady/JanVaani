import axios from 'axios';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { Issue } from '../models/index.js';
import { cosineSimilarity, haversineMeters } from '../utils/geo.js';

const ML_TO_JANVAANI_CATEGORY = {
  pothole: 'ROAD_POTHOLE',
  garbage: 'GARBAGE',
  drainage_damage: 'DRAINAGE_OVERFLOW',
  waterlogging: 'WATERLOGGING',
  streetlight_damage: 'STREETLIGHT',
  other: 'OTHER'
};

function mlHeaders() {
  return {
    'X-ML-Service-Key': env.mlServiceToken
  };
}

/**
 * Fetches nearby active issues AND any recent perceptual-hash / embedding candidates
 * so the ML service can check both local duplicate reports and cross-location image reuse.
 */
async function fetchCandidatePool({ lat, lng, radiusM = 75 }) {
  const hasGeo = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
  const [nearby, recentCitywide] = await Promise.all([
    hasGeo
      ? Issue.find({
          status: { $nin: ['SOLVED'] },
          location: {
            $nearSphere: {
              $geometry: { type: 'Point', coordinates: [Number(lng), Number(lat)] },
              $maxDistance: radiusM
            }
          }
        })
          .select('_id issueCode title category status hypeCount primaryPhotoUrl location imageEmbedding perceptualHash')
          .limit(25)
          .lean()
      : Promise.resolve([]),
    Issue.find({ perceptualHash: { $ne: null } })
      .sort({ createdAt: -1 })
      .select('_id issueCode title category status hypeCount primaryPhotoUrl location imageEmbedding perceptualHash')
      .limit(30)
      .lean()
  ]);

  const seenIds = new Set();
  const merged = [];
  for (const doc of [...nearby, ...recentCitywide]) {
    const id = String(doc._id);
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    merged.push({
      issue_id: id,
      issue_code: doc.issueCode,
      title: doc.title,
      category: doc.category,
      status: doc.status,
      hype_count: doc.hypeCount || 0,
      photo_url: doc.primaryPhotoUrl || '',
      lat: doc.location?.coordinates?.[1] ?? 0,
      lon: doc.location?.coordinates?.[0] ?? 0,
      perceptual_hash: doc.perceptualHash || null,
      embedding: Array.isArray(doc.imageEmbedding) ? doc.imageEmbedding : null
    });
  }
  return merged;
}

export async function analyzeReportWithML({ fileBuffer, mimeType, filename, lat, lng, selectedCategory = null }) {
  const candidates = await fetchCandidatePool({ lat, lng, radiusM: 75 });

  try {
    const form = new FormData();
    const blob = new Blob([fileBuffer], { type: mimeType || 'image/jpeg' });
    form.append('file', blob, filename || 'capture.jpg');
    form.append('lat', String(lat));
    form.append('lon', String(lng));
    if (selectedCategory) {
      form.append('selected_category', selectedCategory);
    }
    form.append(
      'candidates_json',
      JSON.stringify(candidates.filter((c) => Array.isArray(c.embedding) || Boolean(c.perceptual_hash)))
    );

    const response = await axios.post(`${env.mlServiceUrl}/analyze-report`, form, {
      headers: mlHeaders(),
      timeout: env.mlTimeoutMs
    });

    const data = response.data;
    const rel = data.relevance_analysis || {};
    return {
      available: true,
      modelName: data.model_name || 'openai/clip-vit-base-patch32',
      predictedCategory: ML_TO_JANVAANI_CATEGORY[data.category] || selectedCategory || 'OTHER',
      rawMlLabel: data.category,
      confidence: data.confidence,
      needsReview: Boolean(data.needs_review),
      embedding: data.embedding || null,
      perceptualHash: data.perceptual_hash || null,
      imageQuality: data.image_quality || null,
      exifMetadata: data.exif_metadata || null,
      relevanceAnalysis: {
        isRelevant: rel.is_relevant !== false,
        relevanceScore: rel.relevance_score ?? null,
        categoryAlignmentScore: rel.category_alignment_score ?? null,
        likelyScreenshot: Boolean(rel.likely_screenshot),
        topIrrelevantLabel: rel.top_irrelevant_label || null,
        verificationStatus: rel.verification_status || 'VERIFIED',
        reasons: rel.reasons || []
      },
      isDuplicate: Boolean(data.is_duplicate),
      duplicateCandidates: (data.duplicate_candidates || []).map((cand) => ({
        issueId: cand.issue_id,
        issueCode: cand.issue_code,
        title: cand.title,
        category: cand.category,
        status: cand.status,
        hypeCount: cand.hype_count,
        photoUrl: cand.photo_url,
        distanceMeters: cand.distance_m,
        similarityScore: cand.similarity_score,
        perceptualHashDistance: cand.perceptual_hash_distance ?? null
      })),
      isImageReused: Boolean(data.is_image_reused),
      reusedImageMatches: (data.reused_image_matches || []).map((r) => ({
        issueId: r.issue_id,
        issueCode: r.issue_code,
        title: r.title,
        category: r.category,
        status: r.status,
        distanceMeters: r.distance_m,
        similarityScore: r.similarity_score,
        perceptualHashDistance: r.perceptual_hash_distance ?? null,
        matchType: r.match_type || 'IMAGE_REUSE'
      }))
    };
  } catch (err) {
    logger.warn('ML service unavailable during report analysis; falling back to geospatial duplicate heuristic', {
      error: err.message
    });

    const fallbackMatches = candidates
      .filter((c) => c.status !== 'SOLVED')
      .map((c) => {
        const dist = haversineMeters(lat, lng, c.lat, c.lon);
        return {
          issueId: c.issue_id,
          issueCode: c.issue_code,
          title: c.title,
          category: c.category,
          status: c.status,
          hypeCount: c.hype_count,
          photoUrl: c.photo_url,
          distanceMeters: Math.round(dist * 10) / 10,
          similarityScore: null
        };
      })
      .filter((c) => c.distanceMeters <= 50 && (!selectedCategory || c.category === selectedCategory));

    return {
      available: false,
      modelName: 'unavailable-fallback',
      predictedCategory: selectedCategory || 'OTHER',
      rawMlLabel: null,
      confidence: null,
      needsReview: true,
      embedding: null,
      perceptualHash: null,
      imageQuality: null,
      exifMetadata: null,
      relevanceAnalysis: {
        isRelevant: true,
        relevanceScore: null,
        categoryAlignmentScore: null,
        likelyScreenshot: false,
        topIrrelevantLabel: null,
        verificationStatus: 'UNCERTAIN',
        reasons: ['ML_SERVICE_UNAVAILABLE']
      },
      isDuplicate: fallbackMatches.length > 0,
      duplicateCandidates: fallbackMatches,
      isImageReused: false,
      reusedImageMatches: []
    };
  }
}

export async function verifyResolutionWithML({
  resolutionBuffer,
  mimeType,
  originalEmbedding = null,
  originalCategory
}) {
  try {
    const form = new FormData();
    const blob = new Blob([resolutionBuffer], { type: mimeType || 'image/jpeg' });
    form.append('file', blob, 'resolution.jpg');
    form.append('original_category', originalCategory || 'OTHER');
    if (Array.isArray(originalEmbedding) && originalEmbedding.length > 0) {
      form.append('original_embedding_json', JSON.stringify(originalEmbedding));
    }

    const response = await axios.post(`${env.mlServiceUrl}/verify-resolution`, form, {
      headers: mlHeaders(),
      timeout: env.mlTimeoutMs
    });

    const d = response.data;
    return {
      available: true,
      beforeAfterSimilarity: d.before_after_similarity ?? null,
      visualChangeScore: d.visual_change_score ?? null,
      resolutionConfidence: d.resolution_confidence ?? null,
      afterPredictedCategory: ML_TO_JANVAANI_CATEGORY[d.after_predicted_category] || d.after_predicted_category || null,
      suggestedClean: Boolean(d.suggested_clean),
      needsManualReview: Boolean(d.needs_manual_review),
      rawResult: d
    };
  } catch (err) {
    logger.warn('ML service unavailable for resolution verification; flagging for manual review', {
      error: err.message
    });
    return {
      available: false,
      beforeAfterSimilarity: originalEmbedding ? cosineSimilarity(originalEmbedding, originalEmbedding) : null,
      visualChangeScore: null,
      resolutionConfidence: null,
      afterPredictedCategory: null,
      suggestedClean: false,
      needsManualReview: true,
      rawResult: { fallback: true, reason: err.message }
    };
  }
}

export async function checkMlServiceHealth() {
  try {
    const started = Date.now();
    const response = await axios.get(`${env.mlServiceUrl}/health`, {
      headers: mlHeaders(),
      timeout: 5000
    });
    return {
      reachable: true,
      latencyMs: Date.now() - started,
      ...response.data
    };
  } catch (err) {
    return {
      reachable: false,
      error: err.message,
      url: env.mlServiceUrl
    };
  }
}
