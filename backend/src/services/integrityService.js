import { env } from '../config/env.js';
import { DeviceIntegrityRecord, PlatformSetting } from '../models/index.js';
import { BadRequestError } from '../utils/errors.js';
import { haversineMeters } from '../utils/geo.js';

/**
 * Evaluates capture timestamps, coordinate proximity, GPS accuracy,
 * evidence source (LIVE_CAMERA vs GALLERY vs LIVE_WEBCAM), mock-location flags,
 * emulator/root signals, and Play Integrity status.
 */
export async function evaluateAndRecordIntegrity({
  userId,
  issueId = null,
  purpose,
  captureLat,
  captureLng,
  submittedLat,
  submittedLng,
  capturedAt,
  accuracyMeters = null,
  deviceIntegrity = {}
}) {
  const settings = await PlatformSetting.findOne({ key: 'GLOBAL' }).lean();
  const configuredPolicy = settings?.integrityPolicy || env.integrityPolicy || 'FLAG_FOR_REVIEW';
  const rawSource = String(deviceIntegrity?.captureSource || 'LIVE_CAMERA').toUpperCase();
  const evidenceSource = ['LIVE_CAMERA', 'GALLERY', 'LIVE_WEBCAM'].includes(rawSource)
    ? rawSource
    : 'LIVE_CAMERA';

  const captureDate = capturedAt ? new Date(capturedAt) : null;
  if (!captureDate || Number.isNaN(captureDate.getTime())) {
    if (evidenceSource === 'GALLERY') {
      // Gallery uploads preserve current timestamp fallback if original capture timestamp is stripped
    } else {
      throw new BadRequestError('Valid camera capture timestamp (capturedAt) is required');
    }
  }

  const now = Date.now();
  const captureTimestampDeltaMs = captureDate && !Number.isNaN(captureDate.getTime()) ? now - captureDate.getTime() : 0;
  const hasGeoPair =
    Number.isFinite(Number(captureLat)) &&
    Number.isFinite(Number(captureLng)) &&
    Number.isFinite(Number(submittedLat)) &&
    Number.isFinite(Number(submittedLng));
  const captureDistanceMeters = hasGeoPair
    ? haversineMeters(captureLat, captureLng, submittedLat, submittedLng)
    : 0;

  const reasons = [];
  let riskScore = 0;

  if (evidenceSource !== 'GALLERY') {
    if (captureTimestampDeltaMs < -60 * 1000) {
      reasons.push('CAPTURE_TIMESTAMP_IN_FUTURE');
      riskScore += 35;
    } else if (captureTimestampDeltaMs > env.maxCaptureAgeMs) {
      reasons.push('CAPTURE_TIMESTAMP_STALE');
      riskScore += 30;
    }
  } else {
    reasons.push('GALLERY_UPLOAD_EVIDENCE');
    riskScore += 10;
  }

  if (hasGeoPair && captureDistanceMeters > env.maxCaptureToIssueDistanceM) {
    reasons.push(`CAPTURE_LOCATION_MISMATCH_${Math.round(captureDistanceMeters)}M`);
    riskScore += evidenceSource === 'GALLERY' ? 20 : 45;
  }

  if (accuracyMeters !== null && accuracyMeters !== undefined && Number(accuracyMeters) > env.maxGpsAccuracyM) {
    reasons.push(`LOW_GPS_ACCURACY_${Math.round(accuracyMeters)}M`);
    riskScore += 20;
  }

  const isMockLocation = Boolean(deviceIntegrity?.isMockLocation);
  const isEmulator = Boolean(deviceIntegrity?.isEmulator);
  const isRootedOrJailbroken = Boolean(deviceIntegrity?.isRootedOrJailbroken);
  const playIntegrityTokenPresent = Boolean(deviceIntegrity?.playIntegrityToken);

  if (isMockLocation) {
    reasons.push('MOCK_LOCATION_SIGNAL_DETECTED');
    riskScore += 60;
  }
  if (isEmulator) {
    reasons.push('EMULATOR_ENVIRONMENT_DETECTED');
    riskScore += 30;
  }
  if (isRootedOrJailbroken) {
    reasons.push('ROOT_OR_JAILBREAK_SIGNAL_DETECTED');
    riskScore += 30;
  }

  let playIntegrityVerdict = 'UNVERIFIED';
  if (playIntegrityTokenPresent) {
    if (deviceIntegrity?.playIntegrityVerdict) {
      playIntegrityVerdict = deviceIntegrity.playIntegrityVerdict;
    } else if (env.googleCloudProjectNumber) {
      playIntegrityVerdict = 'UNVERIFIED';
    }
  }
  if (playIntegrityVerdict === 'FAILED') {
    reasons.push('PLAY_INTEGRITY_FAILED');
    riskScore += 50;
  }

  riskScore = Math.min(100, riskScore);

  let policyAction = 'ALLOW';
  if (isMockLocation || (evidenceSource !== 'GALLERY' && captureDistanceMeters > env.maxCaptureToIssueDistanceM * 3) || riskScore >= 70) {
    policyAction = configuredPolicy === 'ALLOW_WITH_WARNING' ? 'FLAG_FOR_REVIEW' : 'REJECT';
  } else if (reasons.length > 0 && riskScore >= 25) {
    policyAction = configuredPolicy === 'REJECT' ? 'REJECT' : 'FLAG_FOR_REVIEW';
  }

  const record = await DeviceIntegrityRecord.create({
    userId,
    issueId,
    purpose,
    platform: ['android', 'ios', 'web'].includes(deviceIntegrity?.platform)
      ? deviceIntegrity.platform
      : 'unknown',
    appVersion: String(deviceIntegrity?.appVersion || ''),
    deviceModel: String(deviceIntegrity?.deviceModel || ''),
    isMockLocation,
    isEmulator,
    isRootedOrJailbroken,
    playIntegrityTokenPresent,
    playIntegrityVerdict,
    gpsAccuracyMeters: accuracyMeters !== null && accuracyMeters !== undefined ? Number(accuracyMeters) : null,
    captureDistanceMeters: Math.round(captureDistanceMeters * 10) / 10,
    captureTimestampDeltaMs,
    riskScore,
    riskReasons: reasons,
    policyAction,
    rawSignals: {
      captureSource: evidenceSource,
      developerOptionsWarningShown: Boolean(deviceIntegrity?.developerOptionsWarningShown)
    }
  });

  if (policyAction === 'REJECT') {
    throw new BadRequestError(
      'Live evidence failed location/integrity verification. Please capture a fresh photo directly at the issue site with mock locations disabled.',
      {
        integrityRecordId: String(record._id),
        riskScore,
        riskReasons: reasons,
        captureDistanceMeters: record.captureDistanceMeters
      }
    );
  }

  return record;
}
