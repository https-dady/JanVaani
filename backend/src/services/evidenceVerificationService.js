import crypto from 'crypto';
import { env } from '../config/env.js';
import { IssueMedia } from '../models/index.js';
import { haversineMeters } from '../utils/geo.js';

export function hammingDistanceHex(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== hexB.length) return null;
  try {
    const diff = BigInt(`0x${hexA}`) ^ BigInt(`0x${hexB}`);
    let count = 0;
    let x = diff;
    while (x > 0n) {
      count += Number(x & 1n);
      x >>= 1n;
    }
    return count;
  } catch {
    return null;
  }
}

/**
 * Multi-layer evidence verification combining SHA-256 + perceptual dHash reuse,
 * cross-account duplicate abuse, EXIF & capture GPS consistency, and ML relevance signals.
 *
 * FALSE-POSITIVE SAFEGUARD:
 * Never flags or holds a complaint merely because EXIF metadata is stripped/missing
 * or because image quality/ML confidence is low.
 */
export async function verifyComplaintEvidence({
  reporterUserId,
  fileBuffer,
  selectedCategory,
  submittedLat,
  submittedLng,
  captureLat,
  captureLng,
  capturedAt,
  evidenceSource = 'LIVE_CAMERA',
  integrityRecord = null,
  mlResult = null
}) {
  const sha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');
  const perceptualHash = mlResult?.perceptualHash || null;
  const exif = mlResult?.exifMetadata || {};
  const relevance = mlResult?.relevanceAnalysis || {};

  const reasons = new Set(relevance.reasons || []);
  const locationInconsistencies = [];
  const duplicateImageMatches = [];

  // 1. Check cross-account and cross-location exact SHA-256 & perceptual hash matches in DB
  const hashFilters = [{ sha256 }];
  if (perceptualHash) {
    hashFilters.push({ perceptualHash });
  }

  const recentMedia = await IssueMedia.find({
    mediaType: 'REPORT_EVIDENCE',
    $or: hashFilters
  })
    .sort({ createdAt: -1 })
    .limit(20)
    .populate('issueId', 'issueCode title category status location')
    .lean();

  let crossAccountExactOrPerceptualReuse = false;
  let farReuseDetected = false;

  for (const media of recentMedia) {
    if (!media.issueId) continue;
    const isSameSha = media.sha256 === sha256;
    const hashDist = perceptualHash && media.perceptualHash ? hammingDistanceHex(perceptualHash, media.perceptualHash) : null;
    if (!isSameSha && (hashDist === null || hashDist > 6)) continue;

    const sameAccount = String(media.uploadedByUserId) === String(reporterUserId);
    const issueCoords = media.issueId.location?.coordinates;
    const distMeters =
      Array.isArray(issueCoords) && issueCoords.length === 2
        ? Math.round(haversineMeters(submittedLat, submittedLng, issueCoords[1], issueCoords[0]))
        : null;

    if (!sameAccount) crossAccountExactOrPerceptualReuse = true;
    if (distMeters !== null && distMeters > 100) farReuseDetected = true;

    duplicateImageMatches.push({
      issueId: String(media.issueId._id),
      issueCode: media.issueId.issueCode,
      title: media.issueId.title,
      category: media.issueId.category,
      distanceMeters: distMeters,
      sameAccount,
      matchKind: isSameSha ? 'EXACT_SHA256' : 'PERCEPTUAL_DHASH',
      hammingDistance: hashDist
    });
  }

  // Merge ML citywide CLIP/dHash reuse matches not already captured
  for (const r of mlResult?.reusedImageMatches || []) {
    if (!duplicateImageMatches.some((m) => m.issueId === r.issueId)) {
      farReuseDetected = true;
      duplicateImageMatches.push({
        issueId: r.issueId,
        issueCode: r.issueCode,
        title: r.title,
        category: r.category,
        distanceMeters: r.distanceMeters,
        sameAccount: false,
        matchKind: r.matchType || 'CLIP_CROSS_LOCATION_REUSE',
        similarityScore: r.similarityScore
      });
    }
  }

  if (crossAccountExactOrPerceptualReuse) {
    reasons.add('CROSS_ACCOUNT_REUSED_PHOTOGRAPH');
  }
  if (farReuseDetected) {
    reasons.add('REUSED_IMAGE_DIFFERENT_LOCATION');
  } else if (duplicateImageMatches.length > 0 && evidenceSource === 'GALLERY') {
    reasons.add('REUPLOADED_EXISTING_EVIDENCE');
  }

  // 2. EXIF & Capture Location consistency (NEVER penalize when EXIF is absent)
  if (exif.exif_lat !== null && exif.exif_lat !== undefined && exif.exif_lon !== null && exif.exif_lon !== undefined) {
    const exifDist = haversineMeters(submittedLat, submittedLng, Number(exif.exif_lat), Number(exif.exif_lon));
    if (exifDist > Math.max(500, env.maxCaptureToIssueDistanceM * 3)) {
      const msg = `EXIF GPS differs from reported site by ${Math.round(exifDist)}m`;
      locationInconsistencies.push(msg);
      reasons.add('EXIF_LOCATION_MISMATCH');
    }
  }

  if (captureLat !== undefined && captureLng !== undefined && captureLat !== null && captureLng !== null) {
    const capDist = haversineMeters(captureLat, captureLng, submittedLat, submittedLng);
    if (capDist > env.maxCaptureToIssueDistanceM && evidenceSource === 'LIVE_CAMERA') {
      locationInconsistencies.push(`Live capture coordinates differ from issue site by ${Math.round(capDist)}m`);
      reasons.add('CAPTURE_SITE_DISTANCE_MISMATCH');
    }
  }

  if (integrityRecord?.riskReasons?.length) {
    for (const rr of integrityRecord.riskReasons) {
      if (rr.startsWith('CAPTURE_LOCATION_MISMATCH')) {
        locationInconsistencies.push(rr);
      }
      if (rr !== 'CAPTURE_TIMESTAMP_STALE' || evidenceSource === 'LIVE_CAMERA') {
        reasons.add(rr);
      }
    }
  }

  // Check EXIF timestamp age for stale live claims when EXIF timestamp is present
  if (exif.exif_timestamp && evidenceSource === 'LIVE_CAMERA') {
    const parsedIso = String(exif.exif_timestamp).replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3');
    const exifDate = new Date(parsedIso);
    if (!Number.isNaN(exifDate.getTime())) {
      const ageDays = (Date.now() - exifDate.getTime()) / (86400 * 1000);
      if (ageDays > 30) {
        reasons.add('EXIF_OLD_IMAGE_PRESENTED_AS_LIVE');
        locationInconsistencies.push(`Image EXIF timestamp is ${Math.round(ageDays)} days old during live capture`);
      }
    }
  }

  // 3. Determine nuanced verification decision with explicit false-positive safeguards
  const mlStatus = relevance.verificationStatus || 'VERIFIED';
  let verificationDecision = 'VERIFIED';
  let triggerSource = null;
  let moderationSeverity = 'LOW';

  const hasIrrelevantContent = mlStatus === 'FLAGGED_IRRELEVANT' || Boolean(relevance.likelyScreenshot);
  const hasSeriousDuplicateAbuse = crossAccountExactOrPerceptualReuse || farReuseDetected;
  const hasSeriousLocationConflict = locationInconsistencies.length > 0 && (hasSeriousDuplicateAbuse || hasIrrelevantContent || evidenceSource === 'LIVE_CAMERA');

  if (hasIrrelevantContent || hasSeriousDuplicateAbuse) {
    verificationDecision = 'FLAGGED_SUSPICIOUS';
    moderationSeverity = hasSeriousDuplicateAbuse && hasIrrelevantContent ? 'HIGH' : 'HIGH';
    triggerSource =
      hasIrrelevantContent && hasSeriousDuplicateAbuse
        ? 'MULTI_FACTOR'
        : hasIrrelevantContent
          ? 'AI_RELEVANCE'
          : 'DUPLICATE_ABUSE';
  } else if (
    mlStatus === 'UNCERTAIN' ||
    mlResult?.needsReview ||
    hasSeriousLocationConflict ||
    integrityRecord?.policyAction === 'FLAG_FOR_REVIEW' ||
    evidenceSource === 'GALLERY' && duplicateImageMatches.length > 0
  ) {
    verificationDecision = 'UNCERTAIN_REVIEW';
    moderationSeverity = hasSeriousLocationConflict ? 'MEDIUM' : 'LOW';
    triggerSource = hasSeriousLocationConflict
      ? 'LOCATION_MISMATCH'
      : duplicateImageMatches.length > 0
        ? 'DUPLICATE_ABUSE'
        : 'AI_RELEVANCE';
  }

  return {
    sha256,
    perceptualHash,
    evidenceSource,
    selectedCategory,
    capturedAt: capturedAt || new Date().toISOString(),
    verificationDecision,
    shouldHoldForModeration: verificationDecision === 'FLAGGED_SUSPICIOUS',
    needsSoftModerationQueue: verificationDecision === 'UNCERTAIN_REVIEW' && reasons.size > 0,
    triggerSource,
    moderationSeverity,
    reasons: Array.from(reasons),
    locationInconsistencies,
    duplicateImageMatches,
    aiConfidence: mlResult?.confidence ?? null,
    relevanceScore: relevance.relevanceScore ?? null,
    categoryAlignmentScore: relevance.categoryAlignmentScore ?? null,
    predictedCategory: mlResult?.predictedCategory || null,
    likelyScreenshot: Boolean(relevance.likelyScreenshot),
    exifMetadata: exif
  };
}
