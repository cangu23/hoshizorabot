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
    dm_permission: false,
    description: 'Abre el panel interactivo de anuncios de Hoshizora Maid'
  },
  {
    name: 'anuncio',
    type: ApplicationCommandType.ChatInput,
    dm_permission: false,
    description: 'Publica o programa un anuncio con embed, imagen adjunta y botón opcional',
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
    dm_permission: false,
    description: 'Lista o cancela anuncios programados pendientes',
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
    name: 'config',
    type: ApplicationCommandType.ChatInput,
    description: 'Configura Hoshizora Maid en vivo (canales, permisos, valores por defecto y funciones)',
    default_member_permissions: String(PermissionFlagsBits.ManageGuild),
    dm_permission: false,
    options: [
      {
        name: 'ver',
        description: 'Muestra la configuración actual y botones para activar/desactivar funciones',
        type: ApplicationCommandOptionType.Subcommand
      },
      {
        name: 'canales',
        description: 'Cambia el canal de anuncios por defecto y/o el canal de comandos',
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: 'anuncios',
            description: 'Canal donde se publican los anuncios por defecto',
            type: ApplicationCommandOptionType.Channel,
            channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
            required: false
          },
          {
            name: 'comandos',
            description: 'Canal donde cualquiera puede usar el panel (sin permisos de staff)',
            type: ApplicationCommandOptionType.Channel,
            channel_types: [ChannelType.GuildText],
            required: false
          }
        ]
      },
      {
        name: 'staff',
        description: 'Gestiona los roles que pueden usar los comandos de anuncios',
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: 'accion',
            description: 'Qué hacer con el rol',
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: [
              { name: '➕ Agregar rol', value: 'add' },
              { name: '➖ Quitar rol', value: 'remove' },
              { name: '🧹 Quitar todos', value: 'clear' }
            ]
          },
          {
            name: 'rol',
            description: 'Rol a agregar o quitar',
            type: ApplicationCommandOptionType.Role,
            required: false
          }
        ]
      },
      {
        name: 'predeterminados',
        description: 'Valores por defecto de los anuncios nuevos',
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: 'mencion',
            description: 'Mención por defecto',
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
            description: 'Rol a mencionar por defecto (anula la opción mencion)',
            type: ApplicationCommandOptionType.Role,
            required: false
          },
          {
            name: 'estilo',
            description: 'Estilo y color por defecto',
            type: ApplicationCommandOptionType.String,
            required: false,
            choices: [
              { name: '🌸 Hoshizora Maid (Rosa)', value: 'maid' },
              { name: '✦ Promocional Estelar (Violeta)', value: 'promo' },
              { name: '🎪 Evento del Gremio (Oro)', value: 'event' },
              { name: '📋 Noticias / Aviso (Cian)', value: 'news' },
              { name: '🔴 Alerta / Urgente (Rojo)', value: 'alert' },
              { name: '🟢 Novedad / Logro (Esmeralda)', value: 'green' }
            ]
          },
          {
            name: 'footer',
            description: 'Texto al pie por defecto (escribe "ninguno" para volver al original)',
            type: ApplicationCommandOptionType.String,
            required: false,
            max_length: 2048
          },
          {
            name: 'zona_horaria',
            description: 'Desfase UTC para programar (ej: -5 Perú/Colombia, -6 México, -3 Argentina)',
            type: ApplicationCommandOptionType.Integer,
            required: false,
            min_value: -12,
            max_value: 14
          }
        ]
      },
      {
        name: 'funciones',
        description: 'Activa o desactiva una función del bot',
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: 'funcion',
            description: 'Función a cambiar',
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: [
              { name: '📢 Panel /hz', value: 'panel' },
              { name: '⚡ /anuncio', value: 'quickAnnounce' },
              { name: '⏰ Programación de anuncios', value: 'scheduling' },
              { name: '🖱️ Menús contextuales', value: 'contextMenus' },
              { name: '🤖 Órdenes de Christend', value: 'agentWorker' }
            ]
          },
          {
            name: 'activa',
            description: 'True para activar, False para desactivar',
            type: ApplicationCommandOptionType.Boolean,
            required: true
          }
        ]
      },
      {
        name: 'restablecer',
        description: 'Vuelve toda la configuración a los valores originales',
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: 'confirmar',
            description: 'Debe ser True para confirmar',
            type: ApplicationCommandOptionType.Boolean,
            required: true
          }
        ]
      }
    ]
  },
  {
    name: '📢 Publicar como Anuncio',
    type: ApplicationCommandType.Message,
    dm_permission: false
  },
  {
    name: '✏️ Editar Anuncio',
    type: ApplicationCommandType.Message,
    dm_permission: false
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
