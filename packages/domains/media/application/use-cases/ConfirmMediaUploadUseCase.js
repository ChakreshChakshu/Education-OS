const { Result } = require('../../core');

class ConfirmMediaUploadUseCase {
  constructor({ mediaAssetRepository, storageProvider }) {
    this.mediaAssetRepository = mediaAssetRepository;
    this.storageProvider = storageProvider;
  }

  async execute(dto) {
    const { mediaAssetId, tenantId } = dto;

    const asset = await this.mediaAssetRepository.findById(mediaAssetId);
    if (!tenantId || asset?.tenantId !== tenantId) {
      return Result.fail('Media asset not found.');
    }

    const newlyConfirmed = asset.status === 'PENDING_UPLOAD';
    if (newlyConfirmed) {
      if (this.storageProvider) {
        const metadata = await this.storageProvider.metadata(asset.storageKey);
        if (metadata?.contentType !== asset.mimeType.value || metadata.sizeBytes !== asset.size.bytes) {
          return Result.fail('The uploaded object does not match the expected type and size.');
        }
      }
      asset.markUploaded();
      await this.mediaAssetRepository.save(asset);
    }

    return Result.ok({
      id: asset.id,
      tenantId: asset.tenantId,
      filename: asset.filename,
      status: asset.status,
      storageKey: asset.storageKey,
      newlyConfirmed
    });
  }
}

module.exports = { ConfirmMediaUploadUseCase };
