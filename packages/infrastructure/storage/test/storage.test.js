const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { LocalStorageProvider, R2StorageProvider } = require('../src');

test('LocalStorageProvider uploads, reads and removes files', async (t) => {
  const uploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'educationos-storage-'));
  t.after(() => fs.rm(uploadDir, { recursive: true, force: true }));
  const provider = new LocalStorageProvider({ uploadDir });
  const uploadRes = await provider.upload('lesson-1.mp4', Buffer.from('test-data'), 'video/mp4');

  assert.equal(uploadRes.key, 'lesson-1.mp4');
  assert.equal(uploadRes.url, '/uploads/lesson-1.mp4');

  const signedUrl = await provider.getSignedUrl('lesson-1.mp4', 3600);
  assert.equal(signedUrl, '/uploads/lesson-1.mp4');
  assert.equal((await provider.download('lesson-1.mp4')).toString(), 'test-data');
  assert.equal(await provider.delete('lesson-1.mp4'), true);
  assert.equal(await provider.download('lesson-1.mp4'), null);
});

test('R2StorageProvider constructs Cloudflare R2 URLs and presigned targets', async () => {
  const provider = new R2StorageProvider({
    bucketName: 'production-media',
    publicDomain: 'https://cdn.skillyards.com'
  });
  provider.client = { send: async () => ({}) };

  const uploadRes = await provider.upload('videos/intro.mp4', Buffer.from('video-stream'), 'video/mp4');
  assert.equal(uploadRes.key, 'videos/intro.mp4');
  assert.equal(uploadRes.url, 'https://cdn.skillyards.com/videos/intro.mp4');

  const signedUrl = await provider.getSignedUrl('videos/intro.mp4', 1800);
  assert.equal(signedUrl.includes('https://cdn.skillyards.com/videos/intro.mp4'), true);
  assert.equal(signedUrl.includes('X-Amz-Expires=1800'), true);
});

test('R2 presigned uploads bind content type and length', async () => {
  const provider = new R2StorageProvider({
    accountId: 'fixture-account',
    bucketName: 'fixture-private',
    privateUrls: true,
    accessKeyId: 'fixture-key',
    secretAccessKey: 'fixture-secret'
  });
  const url = new URL(await provider.getSignedUrl('private/video.mp4', 300, { contentType: 'video/mp4', sizeBytes: 100 }));
  assert.deepEqual(url.searchParams.get('X-Amz-SignedHeaders').split(';'), ['content-length', 'content-type', 'host']);
  assert.equal(url.searchParams.get('X-Amz-Expires'), '300');
});
