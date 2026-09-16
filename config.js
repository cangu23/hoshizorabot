require('dotenv').config();

module.exports = {
  token: process.env.DISCORD_TOKEN,
  clientId: process.env.CLIENT_ID,
  bot: {
    footerText: '✨ Hoshizora Announcement Bot',
    badge: '📢'
  },
  channels: {
    command: process.env.COMMAND_CHANNEL || '1466445473509412876',
    announcement: process.env.ANNOUNCEMENT_CHANNEL || '1544419408829612042', // default fallback
    announcements: {
      hoshizora: process.env.ANNOUNCEMENT_HOSHIZORA || '1544419408829612042',
      general: process.env.ANNOUNCEMENT_GENERAL || '1334516549566070894'
    }
  },
  colors: {
    primary: '#00D4FF',
    secondary: '#FF00FF',
    success: '#00FF00',
    premium: '#FFD700'
  },
  themes: {
    blue: { name: '🔵 Azul', hex: '#00D4FF' },
    red: { name: '🔴 Rojo', hex: '#FF2A6D' },
    green: { name: '🟢 Verde', hex: '#00F5D4' },
    yellow: { name: '🟡 Amarillo', hex: '#FFD700' },
    purple: { name: '🟣 Morado', hex: '#6C5CE7' },
    pink: { name: '💗 Rosa', hex: '#FF6B9D' },
    orange: { name: '🟠 Naranja', hex: '#FF7A00' },
    white: { name: '⚪ Blanco', hex: '#FFFFFF' },
    black: { name: '🖤 Negro', hex: '#1A1A2E' }
  },
  templates: {
    event: {
      title: '🎪 Evento de Gremio Hoshizora',
      description: '¡Atención a todos los miembros! Se aproxima nuestro gran evento de gremio. Prepara a tu equipo y participa para ganar recompensas exclusivas.',
      type: 'event',
      fields: [
        { name: '📅 Fecha & Hora', value: 'Próximo Sábado a las 8:00 PM', inline: true },
        { name: '📍 Canal de Voz', value: 'Voz Principal #1', inline: true },
        { name: '🎁 Premios', value: '100k Monedas + Rango VIP', inline: true }
      ]
    },
    staff: {
      title: '📢 Comunicado Oficial del Staff',
      description: 'Se recuerdan las normas de convivencia del servidor. Por favor revisa las reglas actualizadas en el canal correspondiente.',
      type: 'news',
      fields: [
        { name: '📋 Responsable', value: 'Equipo de Administración', inline: true },
        { name: '📌 Prioridad', value: 'Alta', inline: true }
      ]
    },
    maintenance: {
      title: '🛠️ Mantenimiento Programado',
      description: 'El servidor entrará en mantenimiento breve para aplicar mejoras de rendimiento y actualización de servicios.',
      type: 'special',
      fields: [
        { name: '⏱️ Duración Estimada', value: '30 - 45 Minutos', inline: true },
        { name: '⚙️ Estado', value: 'En Preparación', inline: true }
      ]
    },
    giveaway: {
      title: '🎁 Gran Sorteo Comunitario',
      description: '¡Estamos sorteando premios especiales para nuestra comunidad! Sigue las instrucciones a continuación para participar.',
      type: 'promotional',
      fields: [
        { name: '🎉 Premio Principal', value: 'Rango Especial / Sorteo VIP', inline: true },
        { name: '⏳ Cierre de Sorteo', value: 'En 48 Horas', inline: true }
      ]
    }
  }
};