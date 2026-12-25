const VALID_ENVS = new Set(['development', 'test', 'production']);
const INSECURE_DB_URLS = new Set([
  'postgresql://postgres:password@localhost:5432/education_os'
]);
const INSECURE_JWT_SECRETS = new Set([
  'super_secret_jwt_entropy_key_change_in_production',
  'changeme',
  'secret'
]);

function parsePort(rawPort, fallback = 3001) {
  if (rawPort === undefined || rawPort === null || rawPort === '') return fallback;
  const parsed = Number(rawPort);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`[Config FATAL] Invalid PORT "${rawPort}". Expected integer between 1 and 65535.`);
  }
  return parsed;
}

function loadConfig(env = process.env) {
  return {
    env: env.NODE_ENV || 'development',
    port: parsePort(env.PORT, 3001),
    appUrl: env.APP_URL || '',
    webOrigin: env.WEB_ORIGIN || '',
    database: {
      url: env.DATABASE_URL || ''
    },
    jwt: {
      secret: env.JWT_SECRET || '',
      expiresIn: env.JWT_EXPIRES_IN || '15m'
    },
    r2: {
      accountId: env.R2_ACCOUNT_ID || '',
      accessKeyId: env.R2_ACCESS_KEY_ID || '',
      secretAccessKey: env.R2_SECRET_ACCESS_KEY || '',
      bucketName: env.R2_BUCKET_NAME || '',
      privateBucketName: env.R2_PRIVATE_BUCKET_NAME || ''
    },
    mail: {
      resendApiKey: env.RESEND_API_KEY || '',
      fromEmail: env.RESEND_FROM_EMAIL || ''
    },
    billing: {
      razorpayKeyId: env.RAZORPAY_KEY_ID || '',
      razorpayKeySecret: env.RAZORPAY_KEY_SECRET || ''
    },
    constants: {
      DEFAULT_TENANT_ID: 'system',
      SUPPORT_EMAIL: env.SUPPORT_EMAIL || 'support@educationos.com'
    }
  };
}

function validateConfig(env = process.env, options = {}) {
  const cfg = loadConfig(env);
  const errors = [];
  const strict = Boolean(options.strict || cfg.env === 'production');

  if (!VALID_ENVS.has(cfg.env)) {
    errors.push(`NODE_ENV "${cfg.env}" must be one of development, test, production.`);
  }

  if (strict) {
    if (!cfg.database.url || (!cfg.database.url.startsWith('postgres://') && !cfg.database.url.startsWith('postgresql://'))) {
      errors.push('DATABASE_URL must be a valid postgres:// or postgresql:// connection string in production.');
    } else if (INSECURE_DB_URLS.has(cfg.database.url)) {
      errors.push('DATABASE_URL cannot use an insecure default password.');
    }

    if (!cfg.jwt.secret || cfg.jwt.secret.length < 32 || INSECURE_JWT_SECRETS.has(cfg.jwt.secret)) {
      errors.push('JWT_SECRET must be at least 32 characters and non-default in production.');
    }

    if (!cfg.appUrl) {
      errors.push('APP_URL is required in production.');
    } else {
      try {
        const parsed = new URL(cfg.appUrl);
        if (parsed.protocol !== 'https:') {
          errors.push('APP_URL must use https:// in production.');
        }
      } catch {
        errors.push('APP_URL must be a valid URL in production.');
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`[Config FATAL] Invalid configuration:\n- ${errors.join('\n- ')}`);
  }

  return cfg;
}

const config = loadConfig(process.env);
if (process.env.EOS_VALIDATE_CONFIG === 'true') {
  validateConfig(process.env, { strict: true });
}

module.exports = {
  ...config,
  loadConfig,
  validateConfig,
  parsePort
};
