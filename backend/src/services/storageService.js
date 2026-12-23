import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env.js';
import { BadRequestError } from '../utils/errors.js';
import { createClient } from '@supabase/supabase-js';

let supabaseClient = null;

function getSupabaseClient() {
  if (!env.supabaseUrl || !env.supabaseSecretKey || !env.supabaseBucket) {
    throw new Error('Supabase Storage configuration is incomplete');
  }
  if (!supabaseClient) {
    supabaseClient = createClient(env.supabaseUrl, env.supabaseSecretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    });
  }
  return supabaseClient;
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif'
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024, // 8 MB max per live capture
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new BadRequestError(`Unsupported image type: ${file.mimetype}. Only JPEG, PNG, WEBP, or HEIC allowed.`));
      return;
    }
    cb(null, true);
  }
});

export const uploadSingleEvidencePhoto = upload.single('photo');

const multiUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 4
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new BadRequestError(`Unsupported image type: ${file.mimetype}. Only JPEG, PNG, WEBP, or HEIC allowed.`));
      return;
    }
    cb(null, true);
  }
});

export const uploadReportEvidencePhotos = multiUpload.fields([
  { name: 'photo', maxCount: 1 },
  { name: 'photos', maxCount: 4 }
]);

function validateMagicBytes(buffer, mimeType) {
  if (!buffer || buffer.length < 12) return false;
  // JPEG FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
  // PNG 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return true;
  // WEBP RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  // HEIC / ISO BMFF ftyp
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') return true;
  // Fallback in test buffers if explicitly png/jpeg header missing? No, tests should pass valid magic bytes!
  return mimeType === 'image/heic' || mimeType === 'image/heif'
    ? buffer.subarray(4, 8).toString('ascii') === 'ftyp'
    : false;
}

function extensionFromMime(mimeType) {
  switch (mimeType) {
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    case 'image/heic':
    case 'image/heif':
      return '.heic';
    default:
      return '.jpg';
  }
}

export async function saveEvidenceMedia({ file, folder = 'issues' }) {
  if (!file || !file.buffer) {
    throw new BadRequestError('Live camera photograph is required');
  }
  if (!validateMagicBytes(file.buffer, file.mimetype)) {
    throw new BadRequestError('Uploaded file content does not match a valid image signature');
  }

  const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
  const ext = extensionFromMime(file.mimetype);
  const filename = `${Date.now()}-${uuidv4()}${ext}`;
  const storageKey = `${folder}/${filename}`;

  if (env.storageDriver === 'supabase') {
    const supabase = getSupabaseClient();
    const { error } = await supabase.storage
      .from(env.supabaseBucket)
      .upload(storageKey, file.buffer, {
        contentType: file.mimetype,
        upsert: false,
        cacheControl: '3600',
      });

    if (error) {
      console.error('Supabase upload failed:', error.message);
      throw new Error('Unable to upload evidence image');
    }

    const { data } = supabase.storage
      .from(env.supabaseBucket)
      .getPublicUrl(storageKey);

    return {
      url: data.publicUrl,
      storageKey,
      mimeType: file.mimetype,
      sizeBytes: file.buffer.length,
      sha256,
    };
  }

  const targetDir = path.join(env.uploadDir, folder);
  await fs.mkdir(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, filename);
  await fs.writeFile(targetPath, file.buffer);

  const base = (env.cdnBaseUrl || env.publicApiBaseUrl).replace(/\/$/, '');
  const url = `${base}/uploads/${storageKey}`;

  return {
    url,
    storageKey,
    mimeType: file.mimetype,
    sizeBytes: file.buffer.length,
    sha256
  };
}
