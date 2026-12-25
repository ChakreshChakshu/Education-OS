const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const path = require('path');
const { VideoTranscoder } = require('../src/services/transcoder');

const TEST_SCRATCH = path.resolve(__dirname, '../scratch/test');

test.before(() => {
  if (!fs.existsSync(TEST_SCRATCH)) {
    fs.mkdirSync(TEST_SCRATCH, { recursive: true });
  }
});

test.after(() => {
  try {
    fs.rmSync(TEST_SCRATCH, { recursive: true, force: true });
  } catch (e) {
    // cleanup
  }
});

test('VideoTranscoder generates synthetic test video', async () => {
  const transcoder = new VideoTranscoder();
  const testVideoPath = path.join(TEST_SCRATCH, 'synthetic_test.mp4');

  await transcoder.createSyntheticVideo(testVideoPath, 2);
  assert.equal(fs.existsSync(testVideoPath), true);
  assert.ok(fs.statSync(testVideoPath).size > 0);
});

test('VideoTranscoder probes video duration, dimensions, and codec', async () => {
  const transcoder = new VideoTranscoder();
  const testVideoPath = path.join(TEST_SCRATCH, 'synthetic_test.mp4');

  const info = await transcoder.probe(testVideoPath);
  assert.equal(info.width, 1280);
  assert.equal(info.height, 720);
  assert.equal(info.codec, 'h264');
  assert.ok(info.duration >= 1.9);
});

test('VideoTranscoder transcodes MP4 into multi-bitrate HLS and poster thumbnail', async () => {
  const transcoder = new VideoTranscoder();
  const testVideoPath = path.join(TEST_SCRATCH, 'synthetic_test.mp4');
  const hlsOutputDir = path.join(TEST_SCRATCH, 'hls_output');

  const result = await transcoder.transcodeHLS(testVideoPath, hlsOutputDir, {
    segmentDuration: 2
  });

  // Verify master playlist
  assert.equal(fs.existsSync(result.masterPlaylistPath), true);
  const masterContent = fs.readFileSync(result.masterPlaylistPath, 'utf-8');
  assert.ok(masterContent.includes('#EXTM3U'));
  assert.ok(masterContent.includes('480p/index.m3u8'));
  assert.ok(masterContent.includes('720p/index.m3u8'));
  assert.equal(masterContent.includes('360p/index.m3u8'), false);
  assert.equal(masterContent.includes('1080p/index.m3u8'), false);

  // Verify variant playlists and segments
  assert.equal(fs.existsSync(path.join(hlsOutputDir, '480p', 'index.m3u8')), true);
  assert.equal(fs.existsSync(path.join(hlsOutputDir, '720p', 'index.m3u8')), true);
  assert.equal(fs.existsSync(path.join(hlsOutputDir, '360p', 'index.m3u8')), false);
  assert.equal(fs.existsSync(path.join(hlsOutputDir, '1080p', 'index.m3u8')), false);

  // Verify poster thumbnail
  assert.equal(fs.existsSync(result.posterPath), true);
  assert.ok(fs.statSync(result.posterPath).size > 0);
});

test('Video transcoding processor verifies asset ownership and updates only matching lessons', async (t) => {
  const savedEnv = {
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
    R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
    R2_PRIVATE_BUCKET_NAME: process.env.R2_PRIVATE_BUCKET_NAME
  };
  delete process.env.R2_ACCOUNT_ID;
  delete process.env.R2_BUCKET_NAME;
  delete process.env.R2_PRIVATE_BUCKET_NAME;
  const { PROCESSORS } = require('../src/processors');
  const { JOBS } = require('../src/jobs');
  const { DatabaseClient } = require('../../../packages/infrastructure/database/src');
  const { R2StorageProvider } = require('../../../packages/infrastructure/storage/src');
  const transcoder = new VideoTranscoder();
  const mediaAssetId = randomUUID();
  const tenantId = randomUUID();
  const storageKey = `${mediaAssetId}.mp4`;
  const storageUrl = `/uploads/${storageKey}`;
  const tempUploads = path.join(os.tmpdir(), 'eos_uploads');
  fs.mkdirSync(tempUploads, { recursive: true });
  const testVideoPath = path.join(tempUploads, storageKey);
  const mirroredOutput = path.resolve(__dirname, '../../api/uploads/hls', mediaAssetId);
  t.after(() => {
    fs.rmSync(testVideoPath, { force: true });
    fs.rmSync(mirroredOutput, { recursive: true, force: true });
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  t.mock.method(R2StorageProvider.prototype, 'upload', async () => {});
  t.mock.method(R2StorageProvider.prototype, 'download', async () => null);
  const changes = [];
  t.mock.method(DatabaseClient.prototype, 'query', async (sql, params) => {
    if (sql.startsWith('SELECT')) {
      assert.deepEqual(params, [mediaAssetId]);
      return { rows: [{ tenant_id: tenantId, storage_key: storageKey, storage_url: storageUrl }] };
    }
    changes.push({ sql, params });
    return { rows: [] };
  });

  await assert.rejects(
    PROCESSORS[JOBS.VIDEO_TRANSCODE]({ mediaAssetId, tenantId: randomUUID() }),
    /Media asset not found for this tenant/
  );
  await assert.rejects(
    PROCESSORS[JOBS.VIDEO_TRANSCODE]({ mediaAssetId, tenantId }),
    /Source video not found/
  );
  assert.equal(changes.length, 0);

  await transcoder.createSyntheticVideo(testVideoPath, 2);
  const result = await PROCESSORS[JOBS.VIDEO_TRANSCODE]({ mediaAssetId, tenantId, filePath: testVideoPath });

  assert.equal(result.success, true);
  assert.equal(result.mediaAssetId, mediaAssetId);
  assert.match(result.manifestUrl, /master\.m3u8$/);
  assert.deepEqual(result.variants, ['480p', '720p']);
  assert.equal(changes.length, 1);
  assert.deepEqual(changes[0].params, [result.manifestUrl, mediaAssetId, tenantId, null]);
  assert.match(changes[0].sql, /course.tenant_id = asset.tenant_id/);
  assert.match(changes[0].sql, /NULLIF\(asset.storage_url, ''\) = lesson.content_url/);
});

test('VideoTranscoder streams HLS chunks via onFileReady and deletes local files immediately', async () => {
  const transcoder = new VideoTranscoder();
  const testVideoPath = path.join(TEST_SCRATCH, 'synthetic_test.mp4');
  const streamOutDir = path.join(TEST_SCRATCH, 'hls_stream_out');
  const uploaded = [];

  const result = await transcoder.transcodeHLS(testVideoPath, streamOutDir, {
    segmentDuration: 2,
    skipUpscale: true,
    deleteUploadedFiles: true,
    onFileReady: async (fullPath, relativePath) => {
      assert.equal(fs.existsSync(fullPath), true);
      uploaded.push(relativePath);
    }
  });

  assert.deepEqual(result.variants.map((v) => v.resolution), ['480p', '720p']);
  assert.ok(uploaded.some((p) => p.startsWith('480p/seg-') && p.endsWith('.ts')));
  assert.ok(uploaded.includes('480p/index.m3u8'));
  assert.ok(uploaded.includes('720p/index.m3u8'));
  assert.ok(uploaded.includes('master.m3u8'));
  assert.ok(uploaded.includes('poster.jpg'));
  assert.equal(fs.existsSync(path.join(streamOutDir, 'master.m3u8')), false);
  assert.equal(fs.existsSync(path.join(streamOutDir, 'poster.jpg')), false);
  assert.equal(fs.existsSync(path.join(streamOutDir, '480p', 'index.m3u8')), false);
});

test('Video transcoding processor streams chunks to R2, skips local mirror, and deletes source file from R2', async (t) => {
  const savedEnv = {
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
    R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
    R2_PRIVATE_BUCKET_NAME: process.env.R2_PRIVATE_BUCKET_NAME
  };
  process.env.R2_ACCOUNT_ID = 'test-account';
  process.env.R2_PRIVATE_BUCKET_NAME = 'test-private-bucket';
  delete process.env.R2_BUCKET_NAME;

  const { PROCESSORS } = require('../src/processors');
  const { JOBS } = require('../src/jobs');
  const { DatabaseClient } = require('../../../packages/infrastructure/database/src');
  const { R2StorageProvider } = require('../../../packages/infrastructure/storage/src');
  const transcoder = new VideoTranscoder();
  const mediaAssetId = randomUUID();
  const tenantId = randomUUID();
  const storageKey = `private/${tenantId}/${mediaAssetId}-source.mp4`;
  const sourceVideoPath = path.join(TEST_SCRATCH, 'r2_source.mp4');
  await transcoder.createSyntheticVideo(sourceVideoPath, 2);
  const sourceBuffer = fs.readFileSync(sourceVideoPath);
  const mirroredOutput = path.resolve(__dirname, '../../api/uploads/hls', mediaAssetId);

  t.after(() => {
    fs.rmSync(mirroredOutput, { recursive: true, force: true });
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const uploadedKeys = [];
  const deletedKeys = [];
  t.mock.method(R2StorageProvider.prototype, 'download', async (key) => {
    assert.equal(key, storageKey);
    return sourceBuffer;
  });
  t.mock.method(R2StorageProvider.prototype, 'upload', async (key) => {
    uploadedKeys.push(key);
  });
  t.mock.method(R2StorageProvider.prototype, 'delete', async (key) => {
    deletedKeys.push(key);
    return true;
  });
  t.mock.method(DatabaseClient.prototype, 'query', async (sql) => {
    if (sql.startsWith('SELECT')) {
      return { rows: [{ tenant_id: tenantId, storage_key: storageKey, storage_url: null }] };
    }
    return { rows: [] };
  });

  const result = await PROCESSORS[JOBS.VIDEO_TRANSCODE]({ mediaAssetId, tenantId });
  assert.equal(result.success, true);
  assert.ok(uploadedKeys.some((k) => k.startsWith(`private/hls/${mediaAssetId}/480p/seg-`)));
  assert.ok(uploadedKeys.some((k) => k.startsWith(`private/hls/${mediaAssetId}/720p/seg-`)));
  assert.equal(uploadedKeys.some((k) => k.includes('/360p/') || k.includes('/1080p/')), false);
  assert.ok(uploadedKeys.includes(`private/hls/${mediaAssetId}/master.m3u8`));
  assert.ok(uploadedKeys.includes(`private/hls/${mediaAssetId}/poster.jpg`));
  assert.equal(uploadedKeys.some((k) => k.endsWith('.mp4')), false);
  assert.deepEqual(deletedKeys, [storageKey]);
  assert.equal(fs.existsSync(mirroredOutput), false);
});

test('Video transcoding reuses shared dbClient and cleans up partial R2 orphans on mid-stream failure', async (t) => {
  const savedEnv = {
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
    R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
    R2_PRIVATE_BUCKET_NAME: process.env.R2_PRIVATE_BUCKET_NAME
  };
  process.env.R2_ACCOUNT_ID = 'test-account';
  process.env.R2_PRIVATE_BUCKET_NAME = 'test-private-bucket';
  delete process.env.R2_BUCKET_NAME;

  t.after(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const { PROCESSORS } = require('../src/processors');
  const { JOBS } = require('../src/jobs');
  const { R2StorageProvider } = require('../../../packages/infrastructure/storage/src');
  const mediaAssetId = randomUUID();
  const tenantId = randomUUID();
  const storageKey = `private/${tenantId}/${mediaAssetId}-source.mp4`;
  const sourceVideoPath = path.join(TEST_SCRATCH, 'r2_source.mp4');
  const sourceBuffer = fs.readFileSync(sourceVideoPath);

  let uploadAttempts = 0;
  const cleanedPrefixes = [];
  let disconnectedCalled = false;

  t.mock.method(R2StorageProvider.prototype, 'downloadToFile', async (key, dest) => {
    assert.equal(key, storageKey);
    fs.writeFileSync(dest, sourceBuffer);
    return true;
  });
  t.mock.method(R2StorageProvider.prototype, 'uploadFromFile', async () => {
    uploadAttempts++;
    if (uploadAttempts >= 2) {
      throw new Error('Simulated R2 network drop');
    }
  });
  t.mock.method(R2StorageProvider.prototype, 'deletePrefix', async (prefix) => {
    cleanedPrefixes.push(prefix);
    return 1;
  });

  const sharedDbClient = {
    query: async (sql) => {
      if (sql.startsWith('SELECT')) {
        return { rows: [{ tenant_id: tenantId, storage_key: storageKey, storage_url: null }] };
      }
      return { rows: [] };
    },
    disconnect: async () => { disconnectedCalled = true; }
  };

  await assert.rejects(
    PROCESSORS[JOBS.VIDEO_TRANSCODE]({ mediaAssetId, tenantId }, {}, { dbClient: sharedDbClient }),
    /Simulated R2 network drop/
  );
  assert.equal(disconnectedCalled, false);
  assert.deepEqual(cleanedPrefixes, [`private/hls/${mediaAssetId}/`]);
});

test('VideoTranscoder enforces ffmpegTimeoutMs and aborts long encodes', async () => {
  const transcoder = new VideoTranscoder();
  const testVideoPath = path.join(TEST_SCRATCH, 'synthetic_test.mp4');
  const timeoutOutDir = path.join(TEST_SCRATCH, 'hls_timeout_out');

  await assert.rejects(
    transcoder.transcodeHLS(testVideoPath, timeoutOutDir, { ffmpegTimeoutMs: 1 }),
    /timed out|aborted/i
  );
});

test('Email processor renders a student invitation without sending mail', async (t) => {
  const { ResendMailProvider } = require('../../../packages/infrastructure/mail/src');
  t.mock.method(ResendMailProvider.prototype, 'sendMail', async (message) => {
    assert.equal(message.to, 'student@example.test');
    assert.match(message.html, /Enterprise Domain Architecture/);
    assert.match(message.html, /Test Student &amp; Team/);
    return { id: 'fixture-message' };
  });
  const { PROCESSORS } = require('../src/processors');
  const { JOBS } = require('../src/jobs');

  const result = await PROCESSORS[JOBS.EMAIL_SEND]({
    to: 'student@example.test',
    template: 'student_invitation',
    name: 'Test Student & Team',
    courseTitle: 'Enterprise Domain Architecture',
    courseCode: 'CS-401',
    activationUrl: '/activate?token=fixture'
  });

  assert.equal(result.success, true);
  assert.ok(result.emailId);
});


