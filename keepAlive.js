const http = require('http');
const https = require('https');

function keepAlive(options = {}) {
  const port = process.env.PORT || 3000;

  const server = http.createServer((req, res) => {
    let pathname = '/';
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      pathname = urlObj.pathname;
    } catch {
      pathname = '/';
    }

    if (req.method === 'POST' && pathname === '/webhook/instagram') {
      if (typeof options.onInstagramWebhook === 'function') {
        Promise.resolve(options.onInstagramWebhook(req, res)).catch(err => {
          console.error('[Webhook Instagram] Error interno:', err);
          if (!res.writableEnded) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: 'Error interno en webhook' }));
          }
        });
      } else {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Webhook handler no inicializado' }));
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        ok: true,
        bot: 'Hoshizora Maid',
        timestamp: new Date().toISOString()
      }));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('✦ Hoshizora Maid Bot activo y despierto en Gremio Estelar');
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`✅ Servidor HTTP/keep-alive escuchando en 0.0.0.0:${port}`);
  });

  // Auto-ping con soporte HTTPS nativo para Render
  const selfUrl = process.env.RENDER_EXTERNAL_URL;
  if (selfUrl) {
    const requester = selfUrl.startsWith('https') ? https : http;
    const pingTimer = setInterval(() => {
      requester.get(selfUrl, (res) => {
        if (res.statusCode === 200) {
          console.log(`[${new Date().toISOString()}] Auto-ping exitoso a ${selfUrl}`);
        }
      }).on('error', (err) => {
        console.warn(`[KeepAlive] Error en auto-ping: ${err.message}`);
      });
    }, 4 * 60 * 1000);
    if (typeof pingTimer.unref === 'function') pingTimer.unref();
  }

  return server;
}

module.exports = keepAlive;
