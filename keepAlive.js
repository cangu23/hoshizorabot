const http = require('http');
const https = require('https');

function keepAlive() {
  const port = process.env.PORT || 3000;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('✦ Hoshizora Bot activo y despierto en Gremio Estelar');
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`✅ Servidor keep-alive escuchando en 0.0.0.0:${port}`);
  });

  // Auto-ping con soporte HTTPS nativo para Render
  const selfUrl = process.env.RENDER_EXTERNAL_URL;
  if (selfUrl) {
    const requester = selfUrl.startsWith('https') ? https : http;
    setInterval(() => {
      requester.get(selfUrl, (res) => {
        if (res.statusCode === 200) {
          console.log(`[${new Date().toISOString()}] Auto-ping exitoso a ${selfUrl}`);
        }
      }).on('error', (err) => {
        console.warn(`[KeepAlive] Error en auto-ping: ${err.message}`);
      });
    }, 4 * 60 * 1000); // Cada 4 minutos
  }
}

module.exports = keepAlive;
