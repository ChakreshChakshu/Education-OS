const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { StorageProvider } = require('./StorageProvider');

class LocalStorageProvider extends StorageProvider {
  constructor(config = {}) {
    super();
    this.root = path.resolve(config.uploadDir || './uploads');
  }

  filePath(key) {
    if (typeof key !== 'string' || /[\\\u0000]/.test(key) ||
        key.split('/').some((part) => !part || part === '.' || part === '..')) {
      throw new Error('Invalid storage key.');
    }
    return path.join(this.root, key);
  }

  async upload(key, fileBuffer) {
    const target = this.filePath(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const root = await fs.realpath(this.root);
    if (await fs.realpath(path.dirname(target)) !== path.dirname(path.join(root, key))) {
      throw new Error('Invalid storage directory.');
    }
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, fileBuffer, { flag: 'wx' });
      await fs.rename(temporary, target);
    } finally {
      await fs.rm(temporary, { force: true });
    }
    return { key, url: `/uploads/${key}` };
  }

  async download(key) {
    try {
      const root = await fs.realpath(this.root);
      const file = await fs.realpath(this.filePath(key));
      return file === path.join(root, key) ? await fs.readFile(file) : null;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async delete(key) {
    try {
      const root = await fs.realpath(this.root);
      const file = await fs.realpath(this.filePath(key));
      if (file !== path.join(root, key)) return false;
      await fs.unlink(file);
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  }

  async metadata() {
    return null;
  }

  async getSignedUrl(key) {
    this.filePath(key);
    return `/uploads/${key}`;
  }
}

module.exports = { LocalStorageProvider };
