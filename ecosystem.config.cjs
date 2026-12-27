module.exports = {
  apps: [
    {
      name: 'eos-api',
      cwd: './apps/api',
      script: 'src/index.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        PORT: 3101,
        EOS_VALIDATE_CONFIG: 'true'
      }
    },
    {
      name: 'eos-web',
      cwd: './apps/web/.next/standalone/apps/web',
      script: 'server.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        HOSTNAME: '127.0.0.1',
        PORT: 3100,
        API_ORIGIN: 'http://127.0.0.1:3101'
      }
    },
    {
      name: 'eos-worker',
      cwd: './apps/worker',
      script: 'src/index.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '1500M',
      kill_timeout: 20000,
      env: {
        NODE_ENV: 'production',
        EOS_VALIDATE_CONFIG: 'true',
        WORKER_HEALTH_HOST: '127.0.0.1',
        WORKER_HEALTH_PORT: 3102
      }
    }
  ]
};
