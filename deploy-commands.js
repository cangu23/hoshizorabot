const {
  REST,
  Routes,
  ApplicationCommandType,
  ApplicationCommandOptionType,
  ChannelType,
  PermissionFlagsBits
} = require('discord.js');
const config = require('./config');

const commands = [
  {
    name: 'hz',
    type: ApplicationCommandType.ChatInput,
    description: 'Abre el panel interactivo de anuncios de Hoshizora Maid',
    default_member_permissions: String(PermissionFlagsBits.ManageMessages)
  },
  {
    name: 'anuncio',
    type: ApplicationCommandType.ChatInput,
    description: 'Publica o programa un anuncio con embed, imagen adjunta y botón opcional',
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
        description: 'Mención general (@everyone, @here o ninguna)',
        type: ApplicationCommandOptionType.String,
        required: false,
        choices: [
          { name: '📢 @everyone', value: 'everyone' },
          { name: '🔔 @here', value: 'here' },
          { name: '❌ Sin mención', value: 'none' }
        ]
      },
      {
        name: 'rol',
        description: 'Rol específico a mencionar (anula la opción general)',
        type: ApplicationCommandOptionType.Role,
        required: false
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
        name: 'tema',
        description: 'Color del borde del anuncio',
        type: ApplicationCommandOptionType.String,
        required: false,
        choices: [
          { name: '✦ Violeta Estelar', value: 'stellar' },
          { name: '🌸 Rosa Maid', value: 'maid' },
          { name: '⭐ Oro Estelar', value: 'gold' },
          { name: '🔵 Azul Cian', value: 'blue' },
          { name: '🔴 Carmesí', value: 'red' },
          { name: '🟢 Esmeralda', value: 'green' },
          { name: '🟠 Naranja', value: 'orange' },
          { name: '⚪ Blanco', value: 'white' }
        ]
      },
      {
        name: 'adjunto',
        description: 'Sube una imagen directamente desde tu PC o celular',
        type: ApplicationCommandOptionType.Attachment,
        required: false
      },
      {
        name: 'imagen',
        description: 'URL de imagen grande (si no usas adjunto)',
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
        description: 'Texto personalizado al pie del anuncio',
        type: ApplicationCommandOptionType.String,
        required: false
      },
      {
        name: 'boton_texto',
        description: 'Texto del botón de enlace debajo del anuncio (requiere boton_url)',
        type: ApplicationCommandOptionType.String,
        required: false
      },
      {
        name: 'boton_url',
        description: 'URL del botón (https://...)',
        type: ApplicationCommandOptionType.String,
        required: false
      },
      {
        name: 'programar',
        description: 'Programa el envío (ej: 15m, 2h, 20:30 o DD/MM/YYYY HH:MM)',
        type: ApplicationCommandOptionType.String,
        required: false
      }
    ]
  },
  {
    name: 'anuncios-programados',
    type: ApplicationCommandType.ChatInput,
    description: 'Lista o cancela anuncios programados pendientes',
    default_member_permissions: String(PermissionFlagsBits.ManageMessages),
    options: [
      {
        name: 'ver',
        description: 'Muestra todos los anuncios programados pendientes',
        type: ApplicationCommandOptionType.Subcommand
      },
      {
        name: 'cancelar',
        description: 'Cancela un anuncio programado por su ID',
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: 'id',
            description: 'ID del anuncio programado (ej: sch_...)',
            type: ApplicationCommandOptionType.String,
            required: true
          }
        ]
      }
    ]
  },
  {
    name: '📢 Publicar como Anuncio',
    type: ApplicationCommandType.Message,
    default_member_permissions: String(PermissionFlagsBits.ManageMessages)
  },
  {
    name: '✏️ Editar Anuncio',
    type: ApplicationCommandType.Message,
    default_member_permissions: String(PermissionFlagsBits.ManageMessages)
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
      process.exitCode = 1;
    }
  })();
}
