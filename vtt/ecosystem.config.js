// PM2 ecosystem config — manages the VTT as a supervised service on Unraid.
// Usage:
//   npm install -g pm2
//   pm2 start ecosystem.config.js
//   pm2 save          # persist across reboots
//   pm2 startup       # generate init script (follow the printed instructions)

module.exports = {
  apps: [
    {
      name:        'dnd-vtt',
      script:      'server/index.js',
      cwd:         __dirname,
      instances:   1,           // single instance — game state is in-memory
      autorestart: true,        // restart automatically on crash
      watch:       false,       // don't watch files in production
      max_memory_restart: '256M',
      env: {
        NODE_ENV: 'production',
        PORT:     3000
      },
      // Log rotation handled by pm2-logrotate module:
      //   pm2 install pm2-logrotate
      error_file:  'logs/err.log',
      out_file:    'logs/out.log',
      merge_logs:  true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z'
    }
  ]
};
