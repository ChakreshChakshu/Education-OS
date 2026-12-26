const { infraStorage } = require('./domain-bridge');

const { LocalStorageProvider, R2StorageProvider } = infraStorage;

function registerProviders(container) {
  const hasR2 = Boolean(
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY
  );

  if (!hasR2 || !R2StorageProvider) {
    if (process.env.NODE_ENV === 'test') {
      container.register('StorageProvider', () => new LocalStorageProvider({ uploadDir: './uploads' }));
      container.register('PrivateStorageProvider', () => new LocalStorageProvider({ uploadDir: './uploads' }));
      return;
    }
    throw new Error('[StorageProvider FATAL] Cloudflare R2 credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY) are missing! Local storage fallback is disabled.');
  }

  container.register('StorageProvider', () => new R2StorageProvider({
    accountId: process.env.R2_ACCOUNT_ID,
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    bucketName: process.env.R2_BUCKET_NAME,
    publicDomain: process.env.R2_PUBLIC_DOMAIN
  }));

  container.register('PrivateStorageProvider', () => {
    const bucketName = process.env.R2_PRIVATE_BUCKET_NAME;
    if (!bucketName || (bucketName === process.env.R2_BUCKET_NAME && (process.env.R2_PUBLIC_DOMAIN || process.env.MEDIA_CDN_URL))) {
      throw new Error('Configure R2_PRIVATE_BUCKET_NAME for private uploads.');
    }
    return new R2StorageProvider({ bucketName, privateUrls: true });
  });

  console.log('[StorageProvider] Initialized Cloudflare R2StorageProvider (Direct Cloud Storage Only)');
}

module.exports = { registerProviders };
