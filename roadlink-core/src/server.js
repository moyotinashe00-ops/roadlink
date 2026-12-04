const http = require('http');
const config = require('./config');
const { pool } = require('./db');
const { createApp } = require('./app');
const { attach } = require('./realtime/socket');
const notifications = require('./services/notifications');
const escalation = require('./services/escalation');
const mode = require('./services/mode');

const server = http.createServer(createApp());
const io = attach(server);
notifications.init(io);
escalation.start();

// Start in the mode an administrator last chose (training or live), then keep in step with other running copies.
mode.load()
  .catch((err) => console.error('[mode] could not read the saved mode, using TRAINING_MODE:', err.message))
  .finally(() => {
    mode.startRefresh();
    server.listen(config.port, () => {
      console.log(`[roadlink-core] listening on :${config.port} (${config.env}, ${mode.current()} mode)`);
    });
  });

function shutdown(signal) {
  console.log(`[roadlink-core] ${signal} received, shutting down`);
  escalation.stop();
  mode.stopRefresh();
  io.close();
  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
