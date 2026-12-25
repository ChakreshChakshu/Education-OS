const path = require('path');
const fs = require('fs');
const os = require('node:os');
const { DatabaseClient } = require('@eos/infra-database');
const { R2StorageProvider } = require('@eos/infra-storage');
const { ResendMailProvider, createPasswordResetLink } = require('@eos/infra-mail');
const { createLogger } = require('@eos/infra-logger');
const { JOBS } = require('../jobs');
const { VideoTranscoder } = require('../services/transcoder');
const { BillingService } = require('../services/billing');

const logger = createLogger({ service: 'eos-worker', component: 'processors' });
const transcoder = new VideoTranscoder({ logger: logger.child({ component: 'transcoder' }) });
const mailProvider = new ResendMailProvider();
const billingService = new BillingService({ logger: logger.child({ component: 'billing' }) });
let sharedDbClient = null;

function getDbClient(context = {}) {
  if (context?.dbClient) return context.dbClient;
  if (!sharedDbClient) {
    sharedDbClient = new DatabaseClient({ connectionString: process.env.DATABASE_URL });
  }
  return sharedDbClient;
}

function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/g, (character) => entities[character]);
}

function getMimeTypeForFile(filePath) {
  if (filePath.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (filePath.endsWith('.ts')) return 'video/mp2t';
  if (filePath.endsWith('.jpg') || filePath.endsWith('.jpeg')) return 'image/jpeg';
  if (filePath.endsWith('.mp4')) return 'video/mp4';
  return 'application/octet-stream';
}

function resolveInputVideoPath(storageKey, uploadPath) {
  const uploadRoots = [
    path.resolve(__dirname, '../../../api/uploads'),
    path.resolve('uploads'),
    path.join(os.tmpdir(), 'eos_uploads')
  ];

  for (const root of uploadRoots) {
    const candidate = path.resolve(root, storageKey);
    if (!candidate.startsWith(root + path.sep)) continue;
    if (root === uploadRoots[2] && candidate !== uploadPath) continue;
    try {
      const realRoot = fs.realpathSync(root);
      const realFile = fs.realpathSync(candidate);
      if (realFile.startsWith(realRoot + path.sep) && fs.statSync(realFile).isFile()) {
        return realFile;
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
  return null;
}

const PROCESSORS = {
  [JOBS.VIDEO_TRANSCODE]: async (payload, job, context = {}) => {
    const mediaAssetId = payload.mediaAssetId || payload.id;
    logger.info({ mediaAssetId, filename: payload.filename, jobId: job?.id }, 'Processing video.transcode job');

    if (!mediaAssetId) {
      throw new Error('[video.transcode] Missing mediaAssetId in job payload.');
    }

    const hasR2 = Boolean(process.env.R2_ACCOUNT_ID || process.env.R2_BUCKET_NAME || process.env.R2_PRIVATE_BUCKET_NAME);
    const privateBucket = process.env.R2_PRIVATE_BUCKET_NAME;
    if (hasR2 && (!privateBucket ||
      (privateBucket === process.env.R2_BUCKET_NAME && (process.env.R2_PUBLIC_DOMAIN || process.env.MEDIA_CDN_URL)))) {
      throw new Error('Configure R2_PRIVATE_BUCKET_NAME for private transcodes.');
    }
    const privateStorage = hasR2 ? new R2StorageProvider({ bucketName: privateBucket, privateUrls: true }) : null;

    const dbClient = getDbClient(context);
    const { rows } = await dbClient.query(
      'SELECT tenant_id, storage_key, storage_url FROM media_assets WHERE id = $1 AND deleted_at IS NULL',
      [mediaAssetId]
    );
    const assetRow = rows[0];
    if (!assetRow?.storage_key || (payload.tenantId && payload.tenantId !== assetRow.tenant_id)) {
      throw new Error('[video.transcode] Media asset not found for this tenant.');
    }

    const scratchDir = path.resolve('scratch');
    fs.mkdirSync(scratchDir, { recursive: true });
    const tempWorkDir = fs.mkdtempSync(path.join(scratchDir, `transcode_${mediaAssetId}_`));

    const sourceStorage = privateStorage
      ? (assetRow.storage_key.startsWith('private/') ? privateStorage : new R2StorageProvider())
      : null;

    const r2Prefix = `private/hls/${mediaAssetId}`;
    const uploadedKeys = [];

    try {
      let inputPath = resolveInputVideoPath(assetRow.storage_key, payload.filePath);
      if (!inputPath && sourceStorage) {
        const downloadedPath = path.join(tempWorkDir, `source_${path.basename(assetRow.storage_key)}`);
        let downloaded = false;
        if (typeof sourceStorage.downloadToFile === 'function') {
          downloaded = await sourceStorage.downloadToFile(assetRow.storage_key, downloadedPath, {
            signal: context?.signal
          });
        } else {
          const buffer = await sourceStorage.download(assetRow.storage_key);
          if (buffer?.length) {
            fs.writeFileSync(downloadedPath, buffer);
            downloaded = true;
          }
        }
        if (downloaded && fs.existsSync(downloadedPath) && fs.statSync(downloadedPath).size > 0) {
          inputPath = downloadedPath;
        }
      }
      if (!inputPath) {
        throw new Error('[video.transcode] Source video not found.');
      }

      // 4. Prepare HLS output directory
      const hlsOutputDir = path.join(tempWorkDir, 'hls');
      if (!fs.existsSync(hlsOutputDir)) fs.mkdirSync(hlsOutputDir, { recursive: true });

      // 5. Execute Multi-bitrate HLS Transcoding via FFmpeg (streaming chunks directly to R2)
      logger.info({ mediaAssetId, hlsOutputDir }, 'Starting FFmpeg HLS encoding');
      const transcodeResult = await transcoder.transcodeHLS(inputPath, hlsOutputDir, {
        segmentDuration: 10,
        skipUpscale: true,
        deleteUploadedFiles: Boolean(privateStorage),
        uploadConcurrency: 12,
        signal: context?.signal,
        onFileReady: privateStorage
          ? async (fullPath, relativePath) => {
              const targetKey = `${r2Prefix}/${relativePath.replace(/\\/g, '/')}`;
              const mime = getMimeTypeForFile(fullPath);
              if (typeof privateStorage.uploadFromFile === 'function') {
                await privateStorage.uploadFromFile(targetKey, fullPath, mime);
              } else {
                await privateStorage.upload(targetKey, fs.readFileSync(fullPath), mime);
              }
              uploadedKeys.push(targetKey);
            }
          : undefined
      });

      const manifestUrl = `/uploads/hls/${mediaAssetId}/master.m3u8`;
      if (!privateStorage) {
        // Mirror to API local uploads folder only when R2 is not configured
        const apiUploadsDir = path.resolve(__dirname, '../../../api/uploads/hls', mediaAssetId);
        if (!fs.existsSync(apiUploadsDir)) fs.mkdirSync(apiUploadsDir, { recursive: true });
        fs.cpSync(hlsOutputDir, apiUploadsDir, { recursive: true });
      }

      // Match direct uploads by their recorded URL. Explicit module links still require an owned course.
      await dbClient.query(
        `WITH updated_asset AS (
           UPDATE media_assets
           SET status = 'READY', hls_manifest_url = $1, updated_at = NOW()
           WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL
           RETURNING tenant_id, storage_url, storage_key
         )
         UPDATE lesson_modules AS lesson
         SET content_url = $1, updated_at = NOW()
         FROM courses AS course, updated_asset AS asset
         WHERE lesson.course_id = course.id AND course.tenant_id = asset.tenant_id
           AND course.deleted_at IS NULL AND lesson.deleted_at IS NULL
           AND (lesson.content_type = 'VIDEO' OR lesson.content_type IS NULL)
           AND (
             ($4::uuid IS NOT NULL AND lesson.id = $4)
             OR ($4::uuid IS NULL AND (
               NULLIF(asset.storage_url, '') = lesson.content_url
               OR ('/uploads/' || asset.storage_key) = lesson.content_url
               OR lesson.hls_url = $1
             ))
           )`,
        [manifestUrl, mediaAssetId, assetRow.tenant_id, payload.moduleId || null]
      );

      // Remove original source file from R2 so R2 retains only the HLS chunks and manifests
      if (sourceStorage && !assetRow.storage_key.startsWith('private/hls/')) {
        await sourceStorage.delete(assetRow.storage_key).catch((delErr) => {
          logger.warn({ mediaAssetId, storageKey: assetRow.storage_key, err: delErr.message }, 'Could not delete original R2 object');
        });
      }

      return {
        success: true,
        mediaAssetId,
        manifestUrl,
        variants: transcodeResult.variants.map((v) => v.resolution)
      };
    } catch (err) {
      if (privateStorage && uploadedKeys.length > 0) {
        if (typeof privateStorage.deletePrefix === 'function') {
          await privateStorage.deletePrefix(`${r2Prefix}/`).catch((cleanErr) => {
            logger.warn({ mediaAssetId, r2Prefix, err: cleanErr.message }, 'Failed to clean partial R2 prefix');
          });
        } else {
          await Promise.allSettled(uploadedKeys.map((key) => privateStorage.delete(key)));
        }
      }
      throw err;
    } finally {
      try {
        fs.rmSync(tempWorkDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch (cleanupErr) {
        logger.warn({ mediaAssetId, tempWorkDir, err: cleanupErr.message }, 'Failed to clean temporary transcode directory');
      }
    }
  },

  [JOBS.EMAIL_SEND]: async (payload, job, context = {}) => {
    const to = payload.to;
    const template = payload.template || 'welcome';
    const appUrl = process.env.APP_URL || 'http://localhost:3000';
    let subject = payload.subject;
    let html = '';
    let text = '';

    if (template === 'student_invitation') {
      subject = subject || `Course Invitation: ${payload.courseTitle || 'Curriculum Course'}`;
      const activationLink = payload.activationUrl
        ? new URL(payload.activationUrl, appUrl).href
        : new URL('/login', appUrl).href;
      const action = payload.activationUrl ? 'Activate your account' : 'Sign in';

      html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 32px 24px; background-color: #ffffff; color: #1e293b; border-radius: 12px; border: 1px solid #e2e8f0;">
          <div style="margin-bottom: 24px; text-align: center;">
            <div style="display: inline-block; background-color: #0f172a; color: #ffffff; padding: 8px 16px; border-radius: 8px; font-weight: 800; font-size: 14px; letter-spacing: 0.5px;">EDUCATION OS</div>
          </div>
          <h2 style="font-size: 22px; font-weight: 800; color: #0f172a; margin-bottom: 12px; text-align: center;">You have been enrolled in a course!</h2>
          <p style="font-size: 15px; line-height: 1.6; color: #475569; margin-bottom: 20px;">
            Hello <strong>${escapeHtml(payload.name || 'Student')}</strong>,<br/>
            You have been enrolled in <strong>${escapeHtml(payload.courseTitle || 'your academic curriculum')}</strong>${payload.courseCode ? ` (${escapeHtml(payload.courseCode)})` : ''}.
          </p>
          <div style="text-align: center; margin-bottom: 28px;">
            <a href="${escapeHtml(activationLink)}" style="display: inline-block; background-color: #2563eb; color: #ffffff; font-weight: 700; font-size: 15px; padding: 14px 28px; text-decoration: none; border-radius: 8px; box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);">
              ${action}
            </a>
          </div>
          <p style="font-size: 12px; line-height: 1.5; color: #94a3b8; text-align: center; margin-bottom: 0;">
            ${payload.activationUrl ? "This activation link is valid for 7 days." : ""} If you did not expect this invitation, you can safely ignore this email.
          </p>
        </div>
      `;
      text = `Hello ${payload.name || 'Student'},\n\nYou have been enrolled in ${payload.courseTitle || 'your course'}.\n\n${action}: ${activationLink}`;
    } else if (template === 'team_invitation') {
      subject = subject || `Team Invitation: Join ${payload.tenantName || 'EducationOS'}`;
      const activationLink = payload.activationUrl
        ? new URL(payload.activationUrl, appUrl).href
        : new URL('/login', appUrl).href;
      const action = payload.activationUrl ? 'Activate your account' : 'Sign in';
      const roleLabel = payload.role === 'ADMIN' ? 'Administrator' : 'Instructor';

      html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 32px 24px; background-color: #ffffff; color: #1e293b; border-radius: 12px; border: 1px solid #e2e8f0;">
          <div style="margin-bottom: 24px; text-align: center;">
            <div style="display: inline-block; background-color: #0f172a; color: #ffffff; padding: 8px 16px; border-radius: 8px; font-weight: 800; font-size: 14px; letter-spacing: 0.5px;">EDUCATION OS</div>
          </div>
          <h2 style="font-size: 22px; font-weight: 800; color: #0f172a; margin-bottom: 12px; text-align: center;">You've been invited as ${escapeHtml(roleLabel)}</h2>
          <p style="font-size: 15px; line-height: 1.6; color: #475569; margin-bottom: 20px;">
            Hello <strong>${escapeHtml(payload.name || 'Instructor')}</strong>,<br/>
            You have been added as <strong>${escapeHtml(roleLabel)}</strong> at <strong>${escapeHtml(payload.tenantName || 'EducationOS')}</strong>.
          </p>
          <div style="text-align: center; margin-bottom: 28px;">
            <a href="${escapeHtml(activationLink)}" style="display: inline-block; background-color: #2563eb; color: #ffffff; font-weight: 700; font-size: 15px; padding: 14px 28px; text-decoration: none; border-radius: 8px;">
              ${action}
            </a>
          </div>
          <p style="font-size: 12px; line-height: 1.5; color: #94a3b8; text-align: center; margin-bottom: 0;">
            ${payload.activationUrl ? "This activation link is valid for 7 days." : ""} If you did not expect this invitation, you can safely ignore this email.
          </p>
        </div>
      `;
      text = `Hello ${payload.name || 'Instructor'},\n\nYou have been added as ${roleLabel} at ${payload.tenantName || 'EducationOS'}.\n\n${action}: ${activationLink}`;
    } else if (template === 'password_reset') {
      subject = subject || 'Reset Your EducationOS Password';
      let token = payload.resetToken || payload.token;
      if (!token && payload.resetUrl) {
        // Older outbox events contain an absolute URL. Recover the token, then use the configured base.
        try {
          const legacy = new URL(payload.resetUrl);
          token = legacy.searchParams.get('token') || new URLSearchParams(legacy.hash.slice(1)).get('token');
        } catch {
          throw new Error('Invalid queued password reset link.');
        }
      }
      if (typeof token !== 'string' || !token) throw new Error('Password reset email token is missing.');
      const resetLink = createPasswordResetLink(token);

      const recipientName = payload.name || 'User';
      const safeName = escapeHtml(recipientName);

      html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 580px; margin: 0 auto; padding: 36px 24px; background-color: #ffffff; color: #1e293b; border-radius: 16px; border: 1px solid #e2e8f0;">
          <div style="margin-bottom: 24px; text-align: center;">
            <div style="display: inline-block; background-color: #0f172a; color: #ffffff; padding: 8px 18px; border-radius: 10px; font-weight: 800; font-size: 13px; letter-spacing: 0.5px;">EDUCATION OS</div>
          </div>
          <h2 style="font-size: 22px; font-weight: 800; color: #0f172a; margin-bottom: 12px; text-align: center;">Password Reset Request</h2>
          <p style="font-size: 15px; line-height: 1.6; color: #475569; margin-bottom: 24px;">
            Hello <strong>${safeName}</strong>,<br/><br/>
            We received a request to reset the password for your EducationOS account. Click the button below to choose a new password:
          </p>
          <div style="text-align: center; margin: 32px 0;">
            <a href="${escapeHtml(resetLink)}" style="display: inline-block; background-color: #2563eb; color: #ffffff; font-weight: 700; font-size: 15px; padding: 14px 32px; text-decoration: none; border-radius: 10px; box-shadow: 0 2px 4px 0 rgba(37, 99, 235, 0.2);">
              Reset Your Password
            </a>
          </div>
          <p style="font-size: 13px; line-height: 1.6; color: #64748b; margin-bottom: 20px;">
            If the button above does not work, copy and paste this link into your browser:
          </p>
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; font-size: 12px; word-break: break-all; color: #2563eb; font-family: monospace; margin-bottom: 28px;">
            ${escapeHtml(resetLink)}
          </div>
          <div style="border-top: 1px solid #f1f5f9; padding-top: 20px;">
            <p style="font-size: 12px; line-height: 1.5; color: #94a3b8; margin: 0;">
              This link is valid for <strong>1 hour</strong>. If you did not request this password reset, please ignore this email and your password will remain unchanged.
            </p>
          </div>
        </div>
      `;
      text = `Hello ${recipientName},\n\nWe received a request to reset your password for EducationOS.\nPlease use the link below to set a new password:\n${resetLink}\n\nThis link will expire in 1 hour. If you did not request a password reset, you can safely ignore this email.\n\nEducationOS Team`;
    } else {
      subject = subject || 'Welcome to Education Operating System';
      html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 32px 24px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #0f172a; font-size: 20px; font-weight: 800; margin-bottom: 12px;">Welcome to EducationOS, ${escapeHtml(payload.name || 'User')}!</h2>
          <p style="color: #475569; font-size: 14px; line-height: 1.6;">Your multi-tenant academic portal account is ready. Access the campus dashboard below:</p>
          <div style="margin: 24px 0;">
            <a href="${escapeHtml(appUrl)}/dashboard" style="background: #0f172a; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: 700; font-size: 14px;">Open Dashboard</a>
          </div>
        </div>
      `;
      text = `Welcome to EducationOS, ${payload.name || 'User'}!\n\nOpen your dashboard: ${appUrl}/dashboard`;
    }

    const result = await mailProvider.sendMail({
      to,
      subject,
      html,
      text,
      idempotencyKey: job?.id,
      signal: context?.signal
    }).catch((err) => {
      if (template === 'password_reset') throw new Error('Password reset email delivery failed.');
      throw err;
    });

    if (process.env.NODE_ENV === 'production' && result?.mock) {
      throw new Error('Email delivery failed: mock email transport is disallowed in production.');
    }

    if (template === 'password_reset') {
      logger.info({ jobId: job?.id, template }, 'Password reset email processed');
    } else {
      logger.info({ jobId: job?.id, to, emailId: result.id, mock: Boolean(result.mock), template }, 'Dispatched email');
    }
    return { success: true, emailId: result.id, mock: !!result.mock };
  },

  [JOBS.BILLING_RECURRING]: async (payload, job, context = {}) => {
    const dbClient = getDbClient(context);
    return billingService.handleJob(payload, job, { ...context, dbClient });
  }
};

module.exports = { PROCESSORS };
