// modules/agentWorker.js (Hoshizora)
// Worker del protocolo CHRISTEND-AGENT v1: recibe órdenes de Christend
// publicadas en el canal de coordinación, las ejecuta con las funciones
// nativas del panel de anuncios (/hz) y confirma con un JSON de respuesta.
//
// Tarea soportada:
//  - anuncio: publica un embed usando buildEmbed() de index.js y la
//             lógica de mención (con toggle temporal de mentionable).

const config = require('../config');
const { isFeatureEnabled, getGuildSettings } = require('../utils/settings');

const PROTOCOLO = 'CHRISTEND-AGENT v1';

// Canal de coordinación (la "sala de máquinas" compartida por todos los bots)
const CANAL_COORDINACION = process.env.AGENT_COORD_CHANNEL || '1466445473509412876';

// Colores temáticos compatibles con config.themes (por nombre o HEX)
const THEMES = {
  blue: '#00D4FF', red: '#FF2A6D', green: '#00F5D4', yellow: '#FFD700',
  purple: '#6C5CE7', pink: '#FF6B9D', orange: '#FF7A00', white: '#FFFFFF',
  black: '#1A1A2E',
};

function resolverColor(color) {
  if (!color) return null;
  const c = String(color).trim().toLowerCase();
  if (THEMES[c]) return THEMES[c];
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  return null;
}

/**
 * Registra el worker. Se llama una vez desde index.js con las dependencias
 * del panel de anuncios para reutilizar su lógica nativa.
 * @param {Client} client
 * @param {Function} buildEmbedFn  buildEmbed(state, lang) de index.js
 */
function registerAgentWorker(client, buildEmbedFn) {
  client.on('messageCreate', async (message) => {
    try {
      if (message.author.bot === false) return;      // solo bots (Christend)
      if (message.author.id === client.user.id) return;
      if (message.channel.id !== CANAL_COORDINACION) return;

      const m = message.content.match(/\{[\s\S]*\}/);
      if (!m) return;

      let orden;
      try { orden = JSON.parse(m[0]); } catch { return; }
      if (orden.protocolo !== PROTOCOLO) return;
      if (orden.worker !== 'hoshizora') return;

      await ejecutarOrden(message, orden);
    } catch (err) {
      console.error('agentWorker error:', err.message);
    }
  });

  async function ejecutarOrden(message, orden) {
  const confirmar = async (estado, detalle) => {
    const respuesta = JSON.stringify({
      protocolo: PROTOCOLO,
      orden_id: orden.orden_id,
      worker: 'hoshizora',
      estado,
      detalle: String(detalle || '').slice(0, 400),
    });
    try {
      await message.reply(`\`\`\`json\n${respuesta}\n\`\`\``);
    } catch (e) {
      console.error('agentWorker: no pude confirmar la orden:', e.message);
    }
  };

  if (orden.tarea !== 'anuncio') {
    return confirmar('error', `Tarea desconocida para Hoshizora: ${orden.tarea}`);
  }

  if (!isFeatureEnabled(message.guildId, 'agentWorker')) {
    return confirmar('error', 'Las órdenes de Christend están desactivadas en este servidor (/config funciones).');
  }

  const p = orden.payload || {};
  if (!p.titulo || !p.descripcion) {
    return confirmar('error', 'Faltan "titulo" y "descripcion" en el payload.');
  }

  // Resolver canal destino (payload.canal_id o el canal general por defecto)
  const canalId = p.canal_id || getGuildSettings(message.guildId).announcementChannel || config.channels.announcements.general;
  let canal = null;
  if (canalId) {
    canal = client.channels.cache.get(canalId);
    if (!canal) {
      try { canal = await client.channels.fetch(canalId); } catch (_) {}
    }
  }
  if (!canal || typeof canal.send !== 'function') {
    return confirmar('error', `No encontré el canal destino ${canalId || '(sin canal)'}.`);
  }

  // Mención: everyone | here | none | <@&id>
  let mencion = null;
  if (p.mencion === 'everyone') mencion = '@everyone';
  else if (p.mencion === 'here') mencion = '@here';
  else if (typeof p.mencion === 'string' && p.mencion.startsWith('<@&')) mencion = p.mencion;

  // Construir el estado compatible con buildEmbed() de index.js
  const state = {
    guildId: message.guildId,
    title: String(p.titulo).slice(0, 256),
    description: String(p.descripcion).slice(0, 4000),
    type: ['event', 'news', 'special', 'promotional'].includes(p.tipo) ? p.tipo : 'announcement',
    color: resolverColor(p.color) || '#00D4FF',
    image: p.imagen || null,
    thumbnail: p.miniatura || null,
    footer: p.footer || null,
    fields: Array.isArray(p.campos)
      ? p.campos.slice(0, 10).map(f => ({
          name: String(f.nombre || f.name || 'Campo').slice(0, 256),
          value: String(f.valor || f.value || '—').slice(0, 1024),
          inline: true,
        }))
      : [],
  };

  const embed = buildEmbedFn(state, 'es');

  // Toggle temporal de mentionable para roles (misma lógica del panel /hz)
  let targetRole = null;
  let toggled = false;
  if (mencion && mencion.startsWith('<@&') && message.guild) {
    const roleId = mencion.replace(/[<@&>]/g, '');
    try {
      targetRole = message.guild.roles.cache.get(roleId)
        || await message.guild.roles.fetch(roleId);
    } catch (_) {}
    if (targetRole && !targetRole.mentionable) {
      try {
        await targetRole.setMentionable(true);
        toggled = true;
      } catch (_) {}
    }
  }

  try {
    const sendOptions = {
      embeds: [embed],
      allowedMentions: { parse: ['everyone', 'roles', 'users'] },
    };
    if (mencion) sendOptions.content = mencion;
    await canal.send(sendOptions);
    return confirmar('completada', `Anuncio publicado en #${canal.name}`);
  } catch (e) {
    return confirmar('error', `Falló el envío: ${e.message}`);
  } finally {
    if (targetRole && toggled) {
      try { await targetRole.setMentionable(false); } catch (_) {}
    }
  }
}
}

module.exports = { registerAgentWorker };
