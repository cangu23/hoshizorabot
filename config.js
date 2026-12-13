require('dotenv').config();

module.exports = {
  token: process.env.DISCORD_TOKEN,
  clientId: process.env.CLIENT_ID,
  bot: {
    footerText: '✦ Hoshizora Maid · Gremio Estelar',
    badge: '📢'
  },
  channels: {
    command: process.env.COMMAND_CHANNEL || '1466445473509412876',
    announcement: process.env.ANNOUNCEMENT_CHANNEL || '1544419408829612042',
    announcements: {
      hoshizora: process.env.ANNOUNCEMENT_HOSHIZORA || '1544419408829612042',
      general: process.env.ANNOUNCEMENT_GENERAL || '1334516549566070894'
    }
  },
  instagram: {
    username: process.env.INSTAGRAM_USERNAME || 'hoshizoramaid',
    profileUrl: 'https://www.instagram.com/hoshizoramaid/',
    channelId: process.env.INSTAGRAM_CHANNEL_ID || process.env.ANNOUNCEMENT_HOSHIZORA || '1544419408829612042',
    rssUrl: process.env.INSTAGRAM_RSS_URL || ''
  },
  colors: {
    primary: '#00D4FF',
    secondary: '#FF6B9D',
    success: '#10B981',
    premium: '#D4A030',
    stellar: '#8B5CF6'
  },
  themes: {
    stellar: { name: '✦ Violeta Estelar', hex: '#8B5CF6' },
    maid: { name: '🌸 Rosa Maid', hex: '#FF6B9D' },
    gold: { name: '⭐ Oro Estelar', hex: '#D4A030' },
    blue: { name: '🔵 Azul Cian', hex: '#00D4FF' },
    red: { name: '🔴 Carmesí', hex: '#FF2A6D' },
    green: { name: '🟢 Esmeralda', hex: '#10B981' },
    purple: { name: '🟣 Púrpura', hex: '#6C5CE7' },
    orange: { name: '🟠 Naranja', hex: '#FF7A00' },
    white: { name: '⚪ Blanco', hex: '#FFFFFF' },
    black: { name: '🖤 Obsidiana', hex: '#1A1A2E' }
  },
  templates: {
    maid_open: {
      title: '☕ ¡Abrimos Puertas en Hoshizora Maid Café!',
      description: '¡Bienvenidos amos y aventureros! ✨\nNuestro Maid Café ya está abierto para atenderlos con bebidas cósmicas, juegos y buena compañía.\n\n• **Atención**: En sala principal\n• **Menú especial**: Disponible en barra',
      type: 'special',
      color: '#FF6B9D',
      themeName: '🌸 Rosa Maid',
      fields: [
        { name: '🕰️ Horario', value: '¡Abierto ahora!', inline: true },
        { name: '📍 Sala', value: 'Hoshizora Maid', inline: true }
      ]
    },
    stream: {
      title: '🎬 ¡Directo Especial en Camino!',
      description: '¡Prepárense estrellas! Hoy tenemos transmisión especial del Gremio.\nPásate a saludar, apoyar el chat y pasar un buen rato juntos.',
      type: 'promotional',
      color: '#8B5CF6',
      themeName: '✦ Violeta Estelar',
      fields: [
        { name: '🎮 Categoría', value: 'Charlando / Gaming', inline: true },
        { name: '🌐 Web', value: 'gremioestelar.com', inline: true }
      ]
    },
    event: {
      title: '🎪 Evento del Gremio Estelar',
      description: '¡Atención a todos los miembros! Se aproxima nuestro gran evento de comunidad.\nPrepara a tu equipo y participa por recompensas exclusivas.',
      type: 'event',
      color: '#D4A030',
      themeName: '⭐ Oro Estelar',
      fields: [
        { name: '📅 Fecha & Hora', value: 'Próximo Sábado 20:00', inline: true },
        { name: '📍 Canal de Voz', value: 'Voz Principal #1', inline: true }
      ]
    },
    staff: {
      title: '📋 Comunicado Oficial del Staff',
      description: 'Compartimos información importante para mantener la mejor experiencia dentro del servidor.\nPor favor lean con atención.',
      type: 'news',
      color: '#00D4FF',
      themeName: '🔵 Azul Cian',
      fields: [
        { name: '🛡️ Responsable', value: 'Administración', inline: true },
        { name: '📌 Prioridad', value: 'Alta', inline: true }
      ]
    },
    giveaway: {
      title: '🎁 Gran Sorteo Comunitario',
      description: '¡Estamos sorteando premios especiales para nuestra comunidad! Sigue las instrucciones a continuación para participar.',
      type: 'promotional',
      color: '#FF6B9D',
      themeName: '🌸 Rosa Maid',
      fields: [
        { name: '🎉 Premio Principal', value: 'Rango / Recompensa VIP', inline: true },
        { name: '⏳ Cierre', value: 'En 48 Horas', inline: true }
      ]
    },
    maintenance: {
      title: '🛠️ Mantenimiento Programado',
      description: 'Realizaremos ajustes breves en nuestros servicios para mejorar el rendimiento y la estabilidad.',
      type: 'special',
      color: '#D4A030',
      themeName: '⭐ Oro Estelar',
      fields: [
        { name: '⏱️ Duración', value: '30 - 45 Minutos', inline: true },
        { name: '⚙️ Estado', value: 'En Preparación', inline: true }
      ]
    }
  }
};
