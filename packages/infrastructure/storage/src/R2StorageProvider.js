const fs = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { StorageProvider } = require('./StorageProvider');

let S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand, DeleteObjectsCommand, ListObjectsV2Command, getSignedUrl;

try {
  const s3 = require('@aws-sdk/client-s3');
  const presigner = require('@aws-sdk/s3-request-presigner');
  S3Client = s3.S3Client;
  PutObjectCommand = s3.PutObjectCommand;
  GetObjectCommand = s3.GetObjectCommand;
  HeadObjectCommand = s3.HeadObjectCommand;
  DeleteObjectCommand = s3.DeleteObjectCommand;
  DeleteObjectsCommand = s3.DeleteObjectsCommand;
  ListObjectsV2Command = s3.ListObjectsV2Command;
  getSignedUrl = presigner.getSignedUrl;
} catch (e) {
  // S3 client fallback mode when AWS SDK is not installed in local workspace
}

class R2StorageProvider extends StorageProvider {
  constructor(config = {}) {
    super();
    this.config = {
      accountId: config.accountId || process.env.R2_ACCOUNT_ID || '',
      accessKeyId: config.accessKeyId || process.env.R2_ACCESS_KEY_ID || '',
      secretAccessKey: config.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY || '',
      bucketName: config.bucketName || process.env.R2_BUCKET_NAME || 'education-os-media',
      publicDomain: config.privateUrls ? '' : (config.publicDomain || process.env.R2_PUBLIC_DOMAIN || ''),
      privateUrls: config.privateUrls === true
    };

    if (S3Client && this.config.accessKeyId && this.config.secretAccessKey && this.config.accountId) {
      this.client = new S3Client({
        region: 'auto',
        endpoint: `https://${this.config.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: this.config.accessKeyId,
          secretAccessKey: this.config.secretAccessKey
        }
      });
    }
  }

  getPublicUrl(key) {
    if (this.config.privateUrls) throw new Error('Private storage has no public URL.');
    if (this.config.publicDomain) {
      const domain = this.config.publicDomain.replace(/\/$/, '');
      return `${domain}/${key}`;
    }
    return `https://${this.config.bucketName}.r2.cloudflarestorage.com/${key}`;
  }

  async getDownloadUrl(key, expiresInSeconds = 604800) {
    if (this.config.publicDomain && !this.config.publicDomain.includes('.r2.cloudflarestorage.com')) {
      return this.getPublicUrl(key);
    }
    return await this.getSignedGetUrl(key, expiresInSeconds);
  }

  async upload(key, fileBody, mimeType, contentLength = null) {
    if (this.client && PutObjectCommand) {
      const length = contentLength ?? (Buffer.isBuffer(fileBody) ? fileBody.length : undefined);
      const command = new PutObjectCommand({
        Bucket: this.config.bucketName,
        Key: key,
        Body: fileBody,
        ContentType: mimeType,
        ...(length !== undefined ? { ContentLength: length } : {})
      });
      await this.client.send(command);
      const url = this.config.privateUrls ? null : await this.getDownloadUrl(key);
      return { key, url };
    }

    throw new Error('[R2StorageProvider FATAL] AWS S3 client not initialized. Cannot upload to Cloudflare R2.');
  }

  async uploadFromFile(key, filePath, mimeType) {
    const fh = await fs.promises.open(filePath, 'r');
    const { size } = await fh.stat();
    const stream = fh.createReadStream({ autoClose: false });
    stream.on('error', () => { /* handled via upload/finally */ });
    try {
      return await this.upload(key, stream, mimeType, size);
    } finally {
      if (!stream.destroyed) stream.destroy();
      await fh.close().catch(() => { /* already closed */ });
    }
  }

  async downloadToFile(key, destinationPath, { signal } = {}) {
    if (this.client && GetObjectCommand) {
      try {
        const command = new GetObjectCommand({
          Bucket: this.config.bucketName,
          Key: key
        });
        const response = await this.client.send(command, signal ? { abortSignal: signal } : undefined);
        if (!response.Body) return false;
        await pipeline(response.Body, fs.createWriteStream(destinationPath), signal ? { signal } : undefined);
        return true;
      } catch (err) {
        if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) {
          return false;
        }
        throw err;
      }
    }

    const buffer = await this.download(key);
    if (buffer?.length) {
      fs.writeFileSync(destinationPath, buffer);
      return true;
    }
    return false;
  }

  async download(key) {
    if (this.client && GetObjectCommand) {
      try {
        const command = new GetObjectCommand({
          Bucket: this.config.bucketName,
          Key: key
        });
        const response = await this.client.send(command);
        if (response.Body && typeof response.Body.transformToByteArray === 'function') {
          const bytes = await response.Body.transformToByteArray();
          return Buffer.from(bytes);
        }
        const chunks = [];
        for await (const chunk of response.Body) {
          chunks.push(chunk);
        }
        return Buffer.concat(chunks);
      } catch (err) {
        if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) {
          return null;
        }
        throw err;
      }
    }

    console.log(`[R2StorageProvider] Mock downloading ${key}`);
    return Buffer.from('');
  }

  async delete(key) {
    if (this.client && DeleteObjectCommand) {
      const command = new DeleteObjectCommand({
        Bucket: this.config.bucketName,
        Key: key
      });
      await this.client.send(command);
      return true;
    }

    console.log(`[R2StorageProvider] Mock deleting ${key} from R2 bucket ${this.config.bucketName}`);
    return true;
  }

  async deletePrefix(prefix) {
    if (!prefix) return 0;
    if (!this.client || !ListObjectsV2Command || !DeleteObjectsCommand) {
      return 0;
    }
    let deletedCount = 0;
    let continuationToken;
    do {
      const list = await this.client.send(new ListObjectsV2Command({
        Bucket: this.config.bucketName,
        Prefix: prefix,
        ContinuationToken: continuationToken
      }));
      const objects = (list.Contents || []).map((item) => ({ Key: item.Key }));
      if (objects.length > 0) {
        await this.client.send(new DeleteObjectsCommand({
          Bucket: this.config.bucketName,
          Delete: { Objects: objects, Quiet: true }
        }));
        deletedCount += objects.length;
      }
      continuationToken = list.IsTruncated ? list.NextContinuationToken : undefined;
    } while (continuationToken);
    return deletedCount;
  }

  async getSignedUrl(key, expiresInSeconds = 3600, { contentType, sizeBytes } = {}) {
    if (this.client && this.client.config && PutObjectCommand && getSignedUrl) {
      const command = new PutObjectCommand({
        Bucket: this.config.bucketName,
        Key: key,
        ContentType: contentType,
        ContentLength: sizeBytes
      });
      const signableHeaders = new Set();
      if (contentType) signableHeaders.add('content-type');
      if (sizeBytes) signableHeaders.add('content-length');
      return await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds, signableHeaders });
    }

    if (this.config.privateUrls) throw new Error('Private upload signing is unavailable.');
    const publicUrl = this.getPublicUrl(key);
    return `${publicUrl}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=${expiresInSeconds}`;
  }

  async metadata(key) {
    if (!this.client || !HeadObjectCommand) throw new Error('Storage metadata is unavailable.');
    try {
      const response = await this.client.send(new HeadObjectCommand({ Bucket: this.config.bucketName, Key: key }));
      return { contentType: response.ContentType, sizeBytes: response.ContentLength };
    } catch (error) {
      if (error.$metadata?.httpStatusCode === 404) return null;
      throw error;
    }
  }

  async getSignedGetUrl(key, expiresInSeconds = 86400) {
    if (this.client && this.client.config && GetObjectCommand && getSignedUrl) {
      const command = new GetObjectCommand({
        Bucket: this.config.bucketName,
        Key: key
      });
      return await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
    }
    return this.getPublicUrl(key);
  }
}

module.exports = { R2StorageProvider };
