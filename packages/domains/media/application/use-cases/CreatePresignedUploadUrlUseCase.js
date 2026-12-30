const { randomUUID } = require('node:crypto');
const { Result } = require('../../core');
const { MediaAsset } = require('../../domain/entities/MediaAsset');

class CreatePresignedUploadUrlUseCase {
  constructor({ mediaAssetRepository, storageProvider }) {
    this.mediaAssetRepository = mediaAssetRepository;
    this.storageProvider = storageProvider;
  }

  async execute(dto) {
    const { tenantId, uploaderUserId, filename, mimeType, sizeBytes } = dto;

    if (typeof filename !== 'string' || filename.trim().length === 0 || filename.length > 200) {
      return Result.fail('A filename of up to 200 characters is required.');
    }
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1) return Result.fail('Upload size must be a positive integer.');

    const safeFilename = filename.replace(/[^a-zA-Z0-9.-]/g, '_');
    const assetRes = MediaAsset.create({
      tenantId,
      uploaderUserId,
      filename,
      mimeType,
      size: sizeBytes,
      storageKey: `private/${tenantId}/${randomUUID()}-${safeFilename}`
    });

    if (assetRes.isFailure) {
      return Result.fail(assetRes.error);
    }

    const asset = assetRes.getValue();

    let uploadUrl = `/uploads/${asset.storageKey}`;
    if (this.storageProvider && this.storageProvider.getSignedUrl) {
      uploadUrl = await this.storageProvider.getSignedUrl(asset.storageKey, 900, {
        contentType: asset.mimeType.value, sizeBytes: asset.size.bytes
      });
    }

    if (uploadUrl.startsWith('/')) {
      return Result.fail('Direct-to-storage uploads require R2. Use the media upload endpoint instead.');
    }

    if (this.mediaAssetRepository && this.mediaAssetRepository.save) {
      await this.mediaAssetRepository.save(asset);
    }

    return Result.ok({
      id: asset.id,
      tenantId: asset.tenantId,
      filename: asset.filename,
      storageKey: asset.storageKey,
      uploadUrl,
      headers: { 'Content-Type': asset.mimeType.value },
      status: asset.status
    });
  }
}

module.exports = { CreatePresignedUploadUrlUseCase };
