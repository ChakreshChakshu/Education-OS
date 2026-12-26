const { hlsUrl, uploadUrl } = require('../../mediaAccess');
const crypto = require('crypto');
const { mediaDomain } = require('../../../bootstrap/domain-bridge');
const { MimeType } = mediaDomain.domain;
const MEDIA_BODY_LIMIT = 10 * 1024 * 1024;
const { authorize } = require('../../../middleware/authorize');
const { requireTenant, isUuid, getUserId, isDevAuthBypassEnabled } = require('../../../middleware/tenantScope');

const mediaIdParamsSchema = {
  type: 'object',
  required: ['id'],
  additionalProperties: false,
  properties: {
    id: { type: 'string', format: 'uuid' }
  }
};

async function mediaRoutes(fastify, options) {
  const container = options.container;

  fastify.post(
    '/upload',
    {
      bodyLimit: MEDIA_BODY_LIMIT,
      preHandler: authorize('media.upload'),
      schema: {
        body: {
          type: 'object',
          required: ['filename', 'fileData', 'mimeType'],
          additionalProperties: false,
          properties: {
            filename: { type: 'string', minLength: 1, maxLength: 200 },
            fileData: { type: 'string', minLength: 1 },
            mimeType: { type: 'string', minLength: 3, maxLength: 100 }
          }
        }
      }
    },
    async (request, reply) => {
    if (!requireTenant(request, reply)) {
      return;
    }
    const { filename, fileData, mimeType } = request.body || {};

    if (typeof filename !== 'string' || !filename.trim() || filename.length > 200 || typeof fileData !== 'string') {
      return reply.code(400).send({ success: false, error: 'A valid filename and file payload are required.' });
    }

    const base64Data = fileData.replace(/^data:[^;,]*;base64,/, '');
    if (!base64Data.length || base64Data.length % 4 !== 0 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(base64Data)) {
      return reply.code(400).send({ success: false, error: 'Invalid media payload.' });
    }
    const mime = MimeType.create(mimeType);
    if (mime.isFailure) return reply.code(415).send({ success: false, error: 'Unsupported media type.' });
    const { isVideo, value: effectiveMimeType } = mime.getValue();
    const mediaAssetId = crypto.randomUUID();
    const safeFilename = `${Date.now()}_${filename.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
    const buffer = Buffer.from(base64Data, 'base64');

    const storageKey = `private/${mediaAssetId}/${safeFilename}`;
    const storageProvider = container.resolve('PrivateStorageProvider');
    await storageProvider.upload(storageKey, buffer, effectiveMimeType);
    const fileUrl = uploadUrl(storageKey);

    const tenantId = request.tenantId;

    const dbClient = container.resolve('DatabaseClient');
    try {
      await dbClient.transaction(async (client) => {
        await client.query(`
          INSERT INTO media_assets (id, tenant_id, filename, mime_type, size_bytes, storage_key, storage_url, status, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
          ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, storage_url = EXCLUDED.storage_url, updated_at = NOW()
        `, [
          mediaAssetId,
          tenantId,
          safeFilename,
          effectiveMimeType,
          buffer.length,
          storageKey,
          fileUrl,
          isVideo ? 'ENCODING' : 'READY'
        ]);

        if (isVideo) {
          const outboxRepo = container.resolve('OutboxRepository');
          await outboxRepo.create({
            eventName: 'MediaUploaded',
            aggregateType: 'MediaAsset',
            aggregateId: mediaAssetId,
            payload: {
              mediaAssetId,
              filename: safeFilename,
              storageKey,
              tenantId
            }
          });
          request.log.info(`[MediaUpload] Created mediaAsset ${mediaAssetId} and published MediaUploaded outbox event`);
        }
      });
    } catch (error) {
      request.log.error({ err: error }, 'Could not save uploaded media');
      try {
        const { rows } = await dbClient.query('SELECT id FROM media_assets WHERE id = $1', [mediaAssetId]);
        if (!rows.length) await storageProvider.delete(storageKey);
      } catch (cleanupError) {
        request.log.error({ err: cleanupError, mediaAssetId }, 'Could not reconcile uploaded media');
      }
      return reply.code(503).send({ success: false, error: 'Could not save the media upload.' });
    }

    return reply.status(201).send({
      success: true,
      data: {
        id: mediaAssetId,
        filename: safeFilename,
        url: fileUrl,
        hlsUrl: isVideo ? hlsUrl(mediaAssetId) : null,
        status: isVideo ? 'ENCODING' : 'READY',
        mimeType: effectiveMimeType
      }
    });
  });

  fastify.get(
    '/status/:id',
    {
      preHandler: authorize('media.upload'),
      schema: { params: mediaIdParamsSchema }
    },
    async (request, reply) => {
    const { id } = request.params;
    if (!isUuid(id)) {
      return reply.status(400).send({ success: false, error: 'Invalid media asset ID' });
    }
    if (!requireTenant(request, reply)) {
      return;
    }
    try {
      const dbClient = container.resolve('DatabaseClient');
      const res = await dbClient.query(
        `SELECT id, status, filename, hls_manifest_url FROM media_assets
         WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL`,
        [id, request.tenantId]
      );
      const row = res.rows[0];
      if (!row) {
        return reply.status(404).send({ success: false, error: 'Media asset not found' });
      }
      return reply.send({
        success: true,
        data: {
          id: row.id,
          status: row.status,
          filename: row.filename,
          hlsUrl: row.hls_manifest_url ? hlsUrl(id) : null
        }
      });
    } catch (err) {
      request.log.error({ err }, 'Failed to read media status');
      return reply.status(500).send({ success: false, error: 'Failed to read media status' });
    }
  });

  fastify.post(
    '/presign',
    {
      preHandler: authorize('media.upload'),
      schema: {
        body: {
          type: 'object',
          required: ['filename', 'mimeType', 'sizeBytes'],
          properties: {
            tenantId: { type: 'string' },
            filename: { type: 'string', minLength: 1, maxLength: 200 },
            mimeType: { type: 'string', minLength: 3 },
            sizeBytes: { type: 'integer', minimum: 1, maximum: 1024 * 1024 * 1024 }
          }
        }
      }
    },
    async (request, reply) => {
      if (!requireTenant(request, reply)) {
        return;
      }
      const useCase = container.resolve('CreatePresignedUploadUrlUseCase');
      const result = await useCase.execute({
        ...request.body,
        tenantId: request.tenantId,
        uploaderUserId: isDevAuthBypassEnabled() ? null : getUserId(request)
      });

      if (result.isFailure) {
        return reply.status(400).send({
          success: false,
          error: result.error
        });
      }

      return reply.status(201).send({
        success: true,
        data: result.getValue()
      });
    }
  );

  fastify.post(
    '/confirm',
    {
      preHandler: authorize('media.upload'),
      schema: {
        body: {
          type: 'object',
          required: ['mediaAssetId'],
          additionalProperties: false,
          properties: {
            mediaAssetId: { type: 'string', format: 'uuid' },
            moduleId: { type: ['string', 'null'], format: 'uuid' },
            tenantId: { type: 'string' }
          }
        }
      }
    },
    async (request, reply) => {
    if (!requireTenant(request, reply)) {
      return;
    }
    const { mediaAssetId, moduleId } = request.body || {};
    if (!isUuid(mediaAssetId) || (moduleId != null && !isUuid(moduleId))) {
      return reply.status(400).send({ success: false, error: 'Invalid media asset or module ID' });
    }
    const db = container.resolve('DatabaseClient');
    const result = await db.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [mediaAssetId]);
      const confirmation = await container.resolve('ConfirmMediaUploadUseCase').execute({ mediaAssetId, tenantId: request.tenantId });
      if (confirmation.isFailure) return confirmation;
      const media = confirmation.getValue();
      if (media.status === 'ENCODING' && media.newlyConfirmed) {
        await container.resolve('OutboxRepository').create({
          eventName: 'MediaUploaded',
          aggregateType: 'MediaAsset',
          aggregateId: media.id,
          payload: {
            mediaAssetId: media.id,
            filename: media.filename,
            storageKey: media.storageKey,
            tenantId: media.tenantId,
            moduleId: moduleId || null
          }
        });
      }
      return confirmation;
    });
    if (result.isFailure) return reply.code(400).send({ success: false, error: result.error });

    const media = result.getValue();
    return reply.status(200).send({
      success: true,
      data: {
        ...media,
        url: media.storageKey ? uploadUrl(media.storageKey) : null,
        hlsUrl: media.status === 'ENCODING' ? hlsUrl(media.id) : null
      }
    });
  });

  fastify.get('/', { preHandler: authorize('media.upload') }, async (request, reply) => {
    if (!requireTenant(request, reply)) return;
    const db = container.resolve('DatabaseClient');
    const { rows } = await db.query(
      `SELECT m.id, m.filename, m.mime_type, m.size_bytes, m.storage_key, m.storage_url, m.hls_manifest_url, m.status, m.created_at,
              (SELECT COUNT(*)::int FROM lesson_modules lm
               JOIN courses c ON c.id = lm.course_id AND c.tenant_id = m.tenant_id AND c.deleted_at IS NULL
               WHERE lm.deleted_at IS NULL AND (lm.content_url = m.storage_url OR (m.hls_manifest_url IS NOT NULL AND lm.hls_url = m.hls_manifest_url))) AS lesson_count
       FROM media_assets m
       WHERE m.tenant_id = $1 AND m.deleted_at IS NULL
       ORDER BY m.created_at DESC
       LIMIT 100`,
      [request.tenantId]
    );
    return {
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        filename: r.filename,
        mimeType: r.mime_type,
        sizeBytes: Number(r.size_bytes || 0),
        storageUrl: r.storage_url,
        hlsUrl: r.hls_manifest_url,
        status: r.status,
        lessonCount: r.lesson_count || 0,
        createdAt: r.created_at
      }))
    };
  });

  fastify.post(
    '/:id/retry',
    {
      preHandler: authorize('tenant.manage'),
      schema: { params: mediaIdParamsSchema }
    },
    async (request, reply) => {
    if (!requireTenant(request, reply)) return;
    if (!isUuid(request.params.id)) return reply.code(400).send({ success: false, error: 'Invalid media ID.' });
    const db = container.resolve('DatabaseClient');
    const { rows } = await db.query(
      `UPDATE media_assets SET status = 'ENCODING', updated_at = NOW()
       WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL AND status = 'FAILED'
       RETURNING id, filename, storage_key, tenant_id`,
      [request.params.id, request.tenantId]
    );
    if (!rows.length) {
      return reply.code(400).send({ success: false, error: 'Only failed media assets can be retried.' });
    }
    const asset = rows[0];
    await container.resolve('OutboxRepository').create({
      eventName: 'MediaUploaded',
      aggregateType: 'MediaAsset',
      aggregateId: asset.id,
      payload: {
        mediaAssetId: asset.id,
        filename: asset.filename,
        storageKey: asset.storage_key,
        tenantId: asset.tenant_id
      }
    });
    return { success: true };
  });

  fastify.delete(
    '/:id',
    {
      preHandler: authorize('tenant.manage'),
      schema: { params: mediaIdParamsSchema }
    },
    async (request, reply) => {
    if (!requireTenant(request, reply)) return;
    if (!isUuid(request.params.id)) return reply.code(400).send({ success: false, error: 'Invalid media ID.' });
    const db = container.resolve('DatabaseClient');
    const { rows } = await db.query(
      `SELECT id, storage_key, storage_url, hls_manifest_url FROM media_assets
       WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL`,
      [request.params.id, request.tenantId]
    );
    if (!rows.length) return reply.code(404).send({ success: false, error: 'Media asset not found.' });
    const asset = rows[0];
    const refs = await db.query(
      `SELECT 1 FROM lesson_modules lm
       JOIN courses c ON c.id = lm.course_id AND c.tenant_id = $3 AND c.deleted_at IS NULL
       WHERE lm.deleted_at IS NULL AND (lm.content_url = $1 OR ($2::text IS NOT NULL AND lm.hls_url = $2)) LIMIT 1`,
      [asset.storage_url, asset.hls_manifest_url, request.tenantId]
    );
    if (refs.rows.length > 0) {
      return reply.code(409).send({ success: false, error: 'Remove this media from lessons before deleting it.' });
    }
    await db.query('UPDATE media_assets SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1 AND tenant_id = $2', [
      asset.id,
      request.tenantId
    ]);
    try {
      await container.resolve('PrivateStorageProvider').delete(asset.storage_key);
    } catch (err) {
      request.log.warn({ err, mediaAssetId: asset.id }, 'Could not delete storage object');
    }
    return { success: true };
  });
}

module.exports = mediaRoutes;
