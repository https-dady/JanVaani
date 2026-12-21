import axios from 'axios';
import { CATEGORY_LABELS, SOCIAL_PLATFORMS } from '../config/constants.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { Department, NagarPalika, SocialMediaIntegration, Ward } from '../models/index.js';

function buildAwarenessCaption({ issue, wardName, npName, mentions }) {
  const categoryName = CATEGORY_LABELS[issue.category] || issue.category;
  const area = [wardName, npName].filter(Boolean).join(', ') || issue.addressText || 'Local Jurisdiction';
  const mentionLine = mentions.length ? `\nAttention: ${mentions.join(' ')}` : '';

  // Strictly anonymized — NEVER includes citizen PII
  return (
    `[JanVaani Day-9 Escalation Alert] ${issue.issueCode}\n` +
    `Issue: ${issue.title} (${categoryName})\n` +
    `Area: ${area}\n` +
    `Status: Unresolved for 9+ days despite tiered escalation.\n` +
    `Reported by: JanVaani User (Anonymous Civic Report)\n` +
    `${mentionLine}\n` +
    `#JanVaani #CivicAccountability #PublicWorks`
  ).slice(0, 2100);
}

async function publishToExternalPlatform(post) {
  if (post.platform === 'X') {
    if (!env.xAccessToken) {
      return {
        status: 'MANUAL_REQUIRED',
        errorMessage: 'X API user access token (X_ACCESS_TOKEN) not configured; manual publishing required.'
      };
    }
    const resp = await axios.post(
      'https://api.twitter.com/2/tweets',
      { text: post.caption.slice(0, 280) },
      {
        headers: {
          Authorization: `Bearer ${env.xAccessToken}`,
          'Content-Type': 'application/json'
        },
        timeout: 10000
      }
    );
    const id = resp.data?.data?.id || null;
    if (!id) {
      return { status: 'FAILED', errorMessage: 'X API did not return tweet ID' };
    }
    return {
      status: 'PUBLISHED',
      externalPostId: id,
      externalPostUrl: `https://x.com/i/web/status/${id}`
    };
  }

  if (post.platform === 'FACEBOOK') {
    if (!env.metaGraphAccessToken || !env.facebookPageId) {
      return {
        status: 'MANUAL_REQUIRED',
        errorMessage: 'Meta Graph token / Facebook Page ID not configured; manual publishing required.'
      };
    }
    const resp = await axios.post(
      `https://graph.facebook.com/v21.0/${env.facebookPageId}/feed`,
      { message: post.caption, access_token: env.metaGraphAccessToken },
      { timeout: 10000 }
    );
    const id = resp.data?.id || null;
    if (!id) return { status: 'FAILED', errorMessage: 'Facebook API did not return post ID' };
    return {
      status: 'PUBLISHED',
      externalPostId: id,
      externalPostUrl: `https://facebook.com/${id}`
    };
  }

  if (post.platform === 'INSTAGRAM') {
    if (!env.metaGraphAccessToken || !env.instagramBusinessId || !post.mediaUrl) {
      return {
        status: 'MANUAL_REQUIRED',
        errorMessage: 'Instagram Business API requires public media URL and Meta Graph credentials; manual workflow active.'
      };
    }
    const container = await axios.post(
      `https://graph.facebook.com/v21.0/${env.instagramBusinessId}/media`,
      {
        image_url: post.mediaUrl,
        caption: post.caption,
        access_token: env.metaGraphAccessToken
      },
      { timeout: 10000 }
    );
    const creationId = container.data?.id;
    const pub = await axios.post(
      `https://graph.facebook.com/v21.0/${env.instagramBusinessId}/media_publish`,
      { creation_id: creationId, access_token: env.metaGraphAccessToken },
      { timeout: 10000 }
    );
    const id = pub.data?.id || null;
    if (!id) return { status: 'FAILED', errorMessage: 'Instagram publish failed' };
    return {
      status: 'PUBLISHED',
      externalPostId: id,
      externalPostUrl: null
    };
  }

  if (post.platform === 'THREADS') {
    if (!env.metaGraphAccessToken || !env.threadsUserId) {
      return {
        status: 'MANUAL_REQUIRED',
        errorMessage: 'Threads API user ID / token not configured; manual publishing required.'
      };
    }
    const container = await axios.post(
      `https://graph.threads.net/v1.0/${env.threadsUserId}/threads`,
      { media_type: 'TEXT', text: post.caption.slice(0, 500), access_token: env.metaGraphAccessToken },
      { timeout: 10000 }
    );
    const pub = await axios.post(
      `https://graph.threads.net/v1.0/${env.threadsUserId}/threads_publish`,
      { creation_id: container.data?.id, access_token: env.metaGraphAccessToken },
      { timeout: 10000 }
    );
    const id = pub.data?.id || null;
    if (!id) return { status: 'FAILED', errorMessage: 'Threads publish failed' };
    return {
      status: 'PUBLISHED',
      externalPostId: id,
      externalPostUrl: null
    };
  }

  return { status: 'MANUAL_REQUIRED', errorMessage: 'Unsupported platform' };
}

export async function prepareDay9SocialAwarenessPosts(issue) {
  const [ward, np, dept] = await Promise.all([
    issue.wardId ? Ward.findById(issue.wardId).lean() : null,
    issue.nagarPalikaId ? NagarPalika.findById(issue.nagarPalikaId).lean() : null,
    issue.departmentId ? Department.findById(issue.departmentId).lean() : null
  ]);

  const createdPosts = [];
  for (const platform of SOCIAL_PLATFORMS) {
    const key = platform.toLowerCase();
    const mentions = [
      np?.officialSocialHandles?.[key],
      dept?.officialSocialHandles?.[key]
    ].filter(Boolean);

    const caption = buildAwarenessCaption({
      issue,
      wardName: ward?.name,
      npName: np?.name,
      mentions
    });

    const existing = await SocialMediaIntegration.findOne({ issueId: issue._id, platform });
    if (existing) {
      createdPosts.push(existing);
      continue;
    }

    const post = await SocialMediaIntegration.create({
      issueId: issue._id,
      platform,
      status: env.socialAutoPublishDay9 ? 'PENDING_APPROVAL' : 'PENDING_APPROVAL',
      caption,
      authorityMentions: mentions,
      mediaUrl: issue.primaryPhotoUrl || '',
      areaLabel: [ward?.name, np?.name].filter(Boolean).join(', ') || issue.addressText || '',
      issueCode: issue.issueCode
    });

    if (env.socialAutoPublishDay9) {
      try {
        const result = await publishToExternalPlatform(post);
        post.status = result.status;
        post.externalPostId = result.externalPostId || null;
        post.externalPostUrl = result.externalPostUrl || null;
        post.errorMessage = result.errorMessage || null;
        if (result.status === 'PUBLISHED') {
          post.publishedAt = new Date();
        }
        await post.save();
      } catch (err) {
        logger.warn('Auto-publish attempt failed for Day-9 social post', {
          platform,
          issueCode: issue.issueCode,
          error: err.message
        });
        post.status = 'MANUAL_REQUIRED';
        post.errorMessage = err.message;
        await post.save();
      }
    }

    createdPosts.push(post);
  }

  return createdPosts;
}

export async function executeSocialPostPublish(post, adminUserId) {
  post.approvedBy = adminUserId;
  post.approvedAt = new Date();
  try {
    const result = await publishToExternalPlatform(post);
    post.status = result.status;
    post.externalPostId = result.externalPostId || null;
    post.externalPostUrl = result.externalPostUrl || null;
    post.errorMessage = result.errorMessage || null;
    if (result.status === 'PUBLISHED') {
      post.publishedAt = new Date();
    }
  } catch (err) {
    post.status = 'FAILED';
    post.errorMessage = err.message;
    post.retryCount += 1;
  }
  await post.save();
  return post;
}
