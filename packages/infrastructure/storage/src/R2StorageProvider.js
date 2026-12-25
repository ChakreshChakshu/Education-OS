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
  // AWS S3 SDK missing from local workspace
}

class R2StorageProvider extends StorageProvider {
  constructor(config = {}) {
    super();
    this.requestTimeoutMs = config.requestTimeoutMs || 30_000;
    this.maxAttempts = config.maxAttempts || 3;
    this.config = {
      accountId: config.accountId || process.env.R2_ACCOUNT_ID || '',
      accessKeyId: config.accessKeyId || process.env.R2_ACCESS_KEY_ID || '',
      secretAccessKey: config.secretAccessKey || process.env.R2_SECRET_ACCESS_KEY || '',
      bucketName: config.bucketName || process.env.R2_BUCKET_NAME || 'education-os-media',
      publicDomain: config.privateUrls ? '' : (config.publicDomain || process.env.R2_PUBLIC_DOMAIN || ''),
      privateUrls: config.privateUrls === true
    };

    if (config.client) {
      this.client = config.client;
    } else if (S3Client && this.config.accessKeyId && this.config.secretAccessKey && this.config.accountId) {
      this.client = new S3Client({
        region: 'auto',
        endpoint: `https://${this.config.accountId}.r2.cloudflarestorage.com`,
        maxAttempts: this.maxAttempts,
        credentials: {
          accessKeyId: this.config.accessKeyId,
          secretAccessKey: this.config.secretAccessKey
        }
      });
    } else if (process.env.NODE_ENV === 'production' && config.allowMock !== true) {
      throw new Error('[R2StorageProvider FATAL] Cloudflare R2 credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY) are required in production.');
    }
  }

  _requireClient(operation) {
    if (!this.client) {
      throw new Error(`[R2StorageProvider FATAL] R2 S3 client is not configured; cannot perform '${operation}'.`);
    }
    return this.client;
  }

  async _send(command, { signal, timeoutMs = this.requestTimeoutMs } = {}) {
    const client = this._requireClient(command?.constructor?.name || 'S3Command');
    if (signal?.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new Error('R2 request aborted');
    }

    const controller = new AbortController();
    let timedOut = false;
    const onAbort = () => controller.abort(signal.reason);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    const timer = timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort(new Error(`R2 request timed out after ${timeoutMs}ms`));
        }, timeoutMs)
      : null;

    try {
      return await client.send(command, { abortSignal: controller.signal });
    } catch (err) {
      if (timedOut) {
        throw new Error(`R2 request timed out after ${timeoutMs}ms`);
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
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

  async upload(key, fileBody, mimeType, contentLength = null, options = {}) {
    if (this.client && PutObjectCommand) {
      const length = contentLength ?? (Buffer.isBuffer(fileBody) ? fileBody.length : undefined);
      const command = new PutObjectCommand({
        Bucket: this.config.bucketName,
        Key: key,
        Body: fileBody,
        ContentType: mimeType,
        ...(length !== undefined ? { ContentLength: length } : {})
      });
      await this._send(command, {
        signal: options.signal,
        timeoutMs: options.timeoutMs || Math.max(this.requestTimeoutMs, 120_000)
      });
      const url = this.config.privateUrls ? null : await this.getDownloadUrl(key);
      return { key, url };
    }

    throw new Error('[R2StorageProvider FATAL] AWS S3 client not initialized. Cannot upload to Cloudflare R2.');
  }

  async uploadFromFile(key, filePath, mimeType, options = {}) {
    const fh = await fs.promises.open(filePath, 'r');
    const { size } = await fh.stat();
    const stream = fh.createReadStream({ autoClose: false });
    stream.on('error', () => { /* handled via upload/finally */ });
    try {
      return await this.upload(key, stream, mimeType, size, options);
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
        const response = await this._send(command, { signal, timeoutMs: Math.max(this.requestTimeoutMs, 120_000) });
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

    const buffer = await this.download(key, { signal });
    if (buffer?.length) {
      fs.writeFileSync(destinationPath, buffer);
      return true;
    }
    return false;
  }

  async download(key, options = {}) {
    this._requireClient('download');
    if (GetObjectCommand) {
      try {
        const command = new GetObjectCommand({
          Bucket: this.config.bucketName,
          Key: key
        });
        const response = await this._send(command, options);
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

    throw new Error('[R2StorageProvider FATAL] GetObjectCommand unavailable for R2 download.');
  }

  async delete(key, options = {}) {
    this._requireClient('delete');
    if (DeleteObjectCommand) {
      const command = new DeleteObjectCommand({
        Bucket: this.config.bucketName,
        Key: key
      });
      await this._send(command, options);
      return true;
    }

    throw new Error('[R2StorageProvider FATAL] DeleteObjectCommand unavailable for R2 delete.');
  }

  async deletePrefix(prefix, options = {}) {
    if (!prefix) return 0;
    this._requireClient('deletePrefix');
    if (!ListObjectsV2Command || !DeleteObjectsCommand) {
      throw new Error('[R2StorageProvider FATAL] ListObjectsV2Command/DeleteObjectsCommand unavailable.');
    }
    let deletedCount = 0;
    let continuationToken;
    do {
      const list = await this._send(
        new ListObjectsV2Command({
          Bucket: this.config.bucketName,
          Prefix: prefix,
          ContinuationToken: continuationToken
        }),
        options
      );
      const objects = (list.Contents || []).map((item) => ({ Key: item.Key }));
      if (objects.length > 0) {
        await this._send(
          new DeleteObjectsCommand({
            Bucket: this.config.bucketName,
            Delete: { Objects: objects, Quiet: true }
          }),
          options
        );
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

    if (this.config.privateUrls || process.env.NODE_ENV === 'production') {
      throw new Error('[R2StorageProvider FATAL] Signed URL generation requires configured S3Client credentials.');
    }
    const publicUrl = this.getPublicUrl(key);
    return `${publicUrl}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=${expiresInSeconds}`;
  }

  async metadata(key, options = {}) {
    this._requireClient('metadata');
    if (!HeadObjectCommand) throw new Error('Storage metadata is unavailable.');
    try {
      const response = await this._send(
        new HeadObjectCommand({ Bucket: this.config.bucketName, Key: key }),
        options
      );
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
    if (this.config.privateUrls || process.env.NODE_ENV === 'production') {
      throw new Error('[R2StorageProvider FATAL] Signed GET URL generation requires configured S3Client credentials.');
    }
    return this.getPublicUrl(key);
  }
}

module.exports = { R2StorageProvider };
