const path = require('node:path');

const quote = (files) => files.map((f) => `"${f}"`).join(' ');

module.exports = {
  'apps/web/**/*.{js,jsx,mjs,ts,tsx}': (files) => {
    const webDir = path.resolve(__dirname, 'apps', 'web');
    const relFiles = files.map((f) => path.relative(webDir, f));
    return `pnpm --filter @eos/web exec eslint ${quote(relFiles)}`;
  },
  '{apps/api,apps/worker,packages}/**/*.js': (files) => `pnpm exec eslint ${quote(files)}`
};
