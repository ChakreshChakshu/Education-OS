const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const { migrateFromEnvironment } = require('../../packages/infrastructure/database/src/migrations');
migrateFromEnvironment();
