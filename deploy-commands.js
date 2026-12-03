const { REST, Routes, ApplicationCommandOptionType, ChannelType, PermissionFlagsBits } = require('discord.js');
const config = require('./config');

const commands = [
  {
    name: 'hz',
    description: 'Panel de control interactivo de anuncios',
    default_member_permissions: String(PermissionFlagsBits.ManageMessages)
  },
  {
    name: 'anuncio',
    description: 'Publica un anuncio directo con embed de forma rápida',
    default_member_permissions: String(PermissionFlagsBits.ManageMessages),
    options: [
      {
        name: 'titulo',
        description: 'Título del anuncio',
        type: ApplicationCommandOptionType.String,
        required: true
      },
      {
        name: 'mensaje',
        description: 'Contenido del anuncio (usa \\n para saltos de línea)',
        type: ApplicationCommandOptionType.String,
        required: true
      },
      {
        name: 'canal',
        description: 'Canal donde publicar (por defecto el canal de Hoshizora)',
        type: ApplicationCommandOptionType.Channel,
        channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
        required: false
      },
      {
        name: 'mencion',
        description: 'Mención del anuncio',
        type: ApplicationCommandOptionType.String,
        required: false,
        choices: [
          { name: '📢 @everyone', value: 'everyone' },
          { name: '🔔 @here', value: 'here' },
          { name: '❌ Sin mención', value: 'none' }
        ]
      },
      {
        name: 'tipo',
        description: 'Estilo visual del anuncio',
        type: ApplicationCommandOptionType.String,
        required: false,
        choices: [
          { name: '🎯 Promocional', value: 'promotional' },
          { name: '🎪 Evento', value: 'event' },
          { name: '📋 Noticias', value: 'news' },
          { name: '⭐ Especial', value: 'special' }
        ]
      },
      {
        name: 'imagen',
        description: 'URL de imagen grande (opcional)',
        type: ApplicationCommandOptionType.String,
        required: false
      },
      {
        name: 'miniatura',
        description: 'URL de miniatura/logo (opcional)',
        type: ApplicationCommandOptionType.String,
        required: false
      },
      {
        name: 'footer',
        description: 'Texto personalizado al pie del anuncio (opcional)',
        type: ApplicationCommandOptionType.String,
        required: false
      }
    ]
  }
];

module.exports = { commands };

if (require.main === module) {
  const rest = new REST({ version: '10' }).setToken(config.token);

  (async () => {
    try {
      console.log('🔄 Registrando comandos de aplicación...');
      await rest.put(
        Routes.applicationCommands(config.clientId),
        { body: commands }
      );
      console.log('✅ Comandos registrados exitosamente en Discord.');
    } catch (error) {
      console.error('❌ Error al registrar comandos:', error.message);
    }
  })();
}
