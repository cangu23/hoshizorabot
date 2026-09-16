const http = require('http');

function keepAlive() {
  const port = process.env.PORT || 3000;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Hoshizora Bot está activo y despierto!');
  });

  server.listen(port, () => {
    console.log(`✅ Servidor keep-alive escuchando en puerto ${port}`);
  });

  // Auto-ping para prevenir el sueño en Render (plan gratuito)
  const selfUrl = process.env.RENDER_EXTERNAL_URL || `http://localhost:${port}`;
  setInterval(() => {
    http.get(selfUrl, (res) => {
      if (res.statusCode === 200) {
        console.log(`[${new Date().toISOString()}] Auto-ping exitoso - Bot mantenido despierto`);
      }
    }).on('error', () => {
      // Silencioso para evitar spam en consola durante desarrollo local
    });
  }, 240000); // Cada 4 minutos
}

module.exports = keepAlive;
