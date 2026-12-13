const fs = require('fs');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  Events,
  ActivityType,
  ChannelType,
  PermissionFlagsBits,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ChannelSelectMenuBuilder,
  RoleSelectMenuBuilder,
  EmbedBuilder,
  MessageFlags
} = require('discord.js');
const config = require('./config');
const { commands } = require('./deploy-commands');
const embedBuilder = require('./utils/embedBuilder');
const {
  isValidHttpUrl,
  parseToDiscordTimestamp,
  parseScheduleTime,
  autoFormatMarkdown,
  parseUrlOrButton
} = require('./utils/formatting');
const {
  addScheduled,
  listScheduled,
  removeScheduled,
  startScheduler
} = require('./utils/scheduler');
const keepAlive = require('./keepAlive');
const { registerAgentWorker } = require('./modules/agentWorker');
const {
  getInstagramState,
  updateInstagramConfig,
  getWebhookEndpointUrl,
  publishInstagramPost,
  checkInstagramUpdates,
  handleInstagramWebhook,
  startInstagramWatcher
} = require('./modules/instagramWatcher');

const STYLE_PRESETS = {
  maid: {
    type: 'special',
    color: '#FF6B9D',
    themeName: '🌸 Rosa Maid',
    label: '🌸 Hoshizora Maid',
    description: 'Estilo especial Rosa Maid'
  },
  promo: {
    type: 'promotional',
    color: '#8B5CF6',
    themeName: '✦ Violeta Estelar',
    label: '✦ Promocional Estelar',
    description: 'Promociones y destacados (Violeta)'
  },
  event: {
    type: 'event',
    color: '#D4A030',
    themeName: '⭐ Oro Estelar',
    label: '🎪 Evento del Gremio',
    description: 'Eventos, torneos y actividades (Oro)'
  },
  news: {
    type: 'news',
    color: '#00D4FF',
    themeName: '🔵 Azul Cian',
    label: '📋 Noticias / Aviso',
    description: 'Comunicados oficiales del staff (Cian)'
  },
  alert: {
    type: 'special',
    color: '#FF2A6D',
    themeName: '🔴 Carmesí',
    label: '🔴 Alerta / Urgente',
    description: 'Avisos urgentes o importantes (Rojo)'
  },
  green: {
    type: 'promotional',
    color: '#10B981',
    themeName: '🟢 Esmeralda',
    label: '🟢 Novedad / Logro',
    description: 'Buenas noticias y logros (Esmeralda)'
  }
};

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers
  ]
});

const DRAFTS_FILE = path.join(__dirname, 'drafts.json');
const userState = new Map();

function getBotIcon() {
  try {
    return client.user ? client.user.displayAvatarURL() : null;
  } catch {
    return null;
  }
}

function loadDrafts() {
  try {
    if (fs.existsSync(DRAFTS_FILE)) {
      const raw = fs.readFileSync(DRAFTS_FILE, 'utf8');
      const data = JSON.parse(raw);
      for (const [userId, state] of Object.entries(data)) {
        userState.set(userId, state);
      }
      console.log(`✅ ${userState.size} borradores cargados desde drafts.json`);
    }
  } catch (err) {
    console.error('Error cargando borradores:', err.message);
  }
}

function saveDrafts() {
  try {
    const obj = {};
    for (const [userId, state] of userState.entries()) {
      obj[userId] = state;
    }
    fs.writeFileSync(DRAFTS_FILE, JSON.stringify(obj, null, 2), 'utf8');
  } catch (err) {
    console.error('Error guardando borradores:', err.message);
  }
}

function getDefaultState() {
  return {
    lang: 'es',
    targetChannel: config.channels.announcements.hoshizora,
    mention: '@everyone',
    color: config.colors.stellar || config.colors.primary,
    themeName: '✦ Violeta Estelar',
    type: 'promotional',
    title: '',
    description: '',
    image: null,
    thumbnail: null,
    footer: null,
    url: null,
    buttonText: null,
    buttonUrl: null,
    fields: [],
    templateName: 'Ninguna'
  };
}

function resetDraftContent(state) {
  state.title = '';
  state.description = '';
  state.url = null;
  state.image = null;
  state.thumbnail = null;
  state.footer = null;
  state.buttonText = null;
  state.buttonUrl = null;
  state.fields = [];
  state.templateName = 'Ninguna';
}

function getUserState(userId) {
  if (!userState.has(userId)) {
    userState.set(userId, getDefaultState());
  }
  return userState.get(userId);
}

function buildEmbed(data, lang = 'es') {
  const o = {
    title: data.title || 'Título del Anuncio',
    description: data.description || 'Descripción del anuncio...',
    image: data.image,
    thumbnail: data.thumbnail,
    url: data.url,
    footer: data.footer,
    fields: data.fields || [],
    color: data.color,
    botIcon: data.botIcon || getBotIcon(),
    lang
  };
  if (data.type === 'promotional') return embedBuilder.createPromotional(o);
  if (data.type === 'event') return embedBuilder.createEvent(o);
  if (data.type === 'news') return embedBuilder.createNews(o);
  if (data.type === 'special') return embedBuilder.createSpecial(o);
  return embedBuilder.createAnnouncement(o);
}

function canUseAnnouncements(interaction) {
  if (interaction.channelId === config.channels.command) return true;
  if (!interaction.memberPermissions) return false;
  return (
    interaction.memberPermissions.has(PermissionFlagsBits.Administrator) ||
    interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild) ||
    interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages)
  );
}

function resolveDefaultChannelId(guild, fallbackChannelId) {
  if (!guild) return config.channels.announcements.hoshizora || fallbackChannelId;
  const candidates = [
    config.channels.announcements.hoshizora,
    config.channels.announcements.general,
    fallbackChannelId
  ].filter(Boolean);
  for (const id of candidates) {
    const ch = guild.channels.cache.get(id);
    if (ch && ch.isTextBased()) return ch.id;
  }
  return fallbackChannelId;
}

async function publishAnnouncementToChannel(guild, channelId, state, lang = 'es') {
  let channel = client.channels.cache.get(channelId);
  if (!channel) {
    try {
      channel = await client.channels.fetch(channelId);
    } catch (_) {}
  }

  if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
    return {
      ok: false,
      error: `❌ No se encontró el canal de anuncios destino (${channelId || 'sin canal'}) o no es un canal de texto.`
    };
  }

  const targetGuild = guild || channel.guild || null;
  if (targetGuild && typeof channel.permissionsFor === 'function') {
    const me = targetGuild.members.me || await targetGuild.members.fetchMe().catch(() => null);
    if (me) {
      const perms = channel.permissionsFor(me);
      const missing = [];
      if (!perms?.has(PermissionFlagsBits.ViewChannel)) missing.push('Ver canal');
      if (!perms?.has(PermissionFlagsBits.SendMessages)) missing.push('Enviar mensajes');
      if (!perms?.has(PermissionFlagsBits.EmbedLinks)) missing.push('Insertar enlaces (Embeds)');
      if (missing.length > 0) {
        return {
          ok: false,
          error: `❌ No tengo permisos en <#${channel.id}>. Me falta: **${missing.join(', ')}**.`
        };
      }
    }
  }

  let targetRole = null;
  let toggledMentionable = false;
  if (state.mention && state.mention.startsWith('<@&') && targetGuild) {
    const roleId = state.mention.replace(/[<@&>]/g, '');
    try {
      targetRole = targetGuild.roles.cache.get(roleId) || await targetGuild.roles.fetch(roleId);
    } catch (_) {}
    if (targetRole && !targetRole.mentionable) {
      try {
        await targetRole.setMentionable(true);
        toggledMentionable = true;
      } catch (e) {
        console.error('No se pudo activar mentionable temporalmente:', e.message);
      }
    }
  }

  const sendOptions = {
    embeds: [buildEmbed(state, lang)],
    allowedMentions: { parse: ['everyone', 'roles', 'users'] }
  };
  if (state.mention) {
    sendOptions.content = state.mention;
  }
  const linkRow = embedBuilder.buildLinkButtonRow(state);
  if (linkRow) {
    sendOptions.components = [linkRow];
  }

  try {
    const sentMessage = await channel.send(sendOptions);
    return { ok: true, channel, sentMessage };
  } catch (err) {
    return {
      ok: false,
      error: `❌ Discord rechazó el envío en <#${channel.id}>: ${err.message}`
    };
  } finally {
    if (targetRole && toggledMentionable) {
      try {
        await targetRole.setMentionable(false);
      } catch (_) {}
    }
  }
}

function buildDashboardComponents(state, lang = 'es', guild = null) {
  const channelSelect = new ChannelSelectMenuBuilder()
    .setCustomId('db_channel')
    .setPlaceholder('📢 1. Elegir Canal Destino...')
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    .setMinValues(1)
    .setMaxValues(1);
  if (guild && state.targetChannel && guild.channels.cache.has(state.targetChannel)) {
    const ch = guild.channels.cache.get(state.targetChannel);
    if (ch && (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement)) {
      channelSelect.setDefaultChannels(state.targetChannel);
    }
  }

  const mentionSelect = new StringSelectMenuBuilder()
    .setCustomId('db_mention')
    .setPlaceholder('🔔 2. ¿A quién avisar?...')
    .addOptions([
      { label: '📢 @everyone', description: 'Notificar a todos los miembros', value: 'everyone', default: state.mention === '@everyone' },
      { label: '🔔 @here', description: 'Notificar solo a miembros conectados', value: 'here', default: state.mention === '@here' },
      { label: '🎭 Elegir Rol del Servidor', description: 'Seleccionar un rol específico', value: 'role', default: state.mention != null && state.mention.startsWith('<@&') },
      { label: '❌ Sin Mención', description: 'Publicar sin hacer pings', value: 'none', default: state.mention === null }
    ]);

  let matchedStyle = null;
  for (const [key, preset] of Object.entries(STYLE_PRESETS)) {
    if (
      state.type === preset.type &&
      state.color?.toLowerCase() === preset.color.toLowerCase()
    ) {
      matchedStyle = key;
      break;
    }
  }

  const styleOptions = Object.entries(STYLE_PRESETS).map(([key, preset]) => ({
    label: preset.label,
    description: preset.description,
    value: key,
    default: matchedStyle === key
  }));
  styleOptions.push({
    label: '🎨 Color HEX Personalizado',
    description: 'Ingresar un código HEX propio (#8B5CF6)',
    value: 'custom_hex',
    default: false
  });

  const styleSelect = new StringSelectMenuBuilder()
    .setCustomId('db_style')
    .setPlaceholder('🎨 3. Estilo y Color del Anuncio...')
    .addOptions(styleOptions);

  const buttonsRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('db_btn_redact').setLabel('📝 Escribir').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('db_btn_send').setLabel('📤 Publicar').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('db_btn_schedule').setLabel('⏰ Programar').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('db_btn_format').setLabel('✨ Más Opciones').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('db_btn_cancel').setLabel('❌ Cerrar').setStyle(ButtonStyle.Danger)
  );

  return [
    new ActionRowBuilder().addComponents(channelSelect),
    new ActionRowBuilder().addComponents(mentionSelect),
    new ActionRowBuilder().addComponents(styleSelect),
    buttonsRow
  ];
}

function getDashboardEmbeds(state, lang = 'es') {
  const embeds = [embedBuilder.createDashboard(state, lang, getBotIcon())];
  if (state.title || state.description) {
    embeds.push(buildEmbed(state, lang));
  }
  return embeds;
}

// Discord limita Modals a un MÁXIMO de 5 ActionRows.
function buildContentModal(state) {
  const modal = new ModalBuilder().setCustomId('db_modal_content').setTitle('Redactar Anuncio');

  const titleInput = new TextInputBuilder()
    .setCustomId('t')
    .setLabel('Título del Anuncio')
    .setPlaceholder('Ingresa el título (Soporta **Negritas**)')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(256);
  if (state.title) titleInput.setValue(String(state.title).slice(0, 256));

  const descInput = new TextInputBuilder()
    .setCustomId('d')
    .setLabel('Descripción / Mensaje (Soporta Markdown)')
    .setPlaceholder('Ej: **¡ATENCIÓN!**\n> Comunicado oficial.\n\n• **Lugar**: Voz #1')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(4000);
  if (state.description) descInput.setValue(String(state.description).slice(0, 4000));

  const imgInput = new TextInputBuilder()
    .setCustomId('img')
    .setLabel('URL Imagen Grande (opcional)')
    .setPlaceholder('https://ejemplo.com/imagen.png')
    .setStyle(TextInputStyle.Short)
    .setRequired(false);
  if (state.image) imgInput.setValue(String(state.image).slice(0, 4000));

  const thumbInput = new TextInputBuilder()
    .setCustomId('thumb')
    .setLabel('URL Miniatura / Logo (opcional)')
    .setPlaceholder('https://ejemplo.com/logo.png')
    .setStyle(TextInputStyle.Short)
    .setRequired(false);
  if (state.thumbnail) thumbInput.setValue(String(state.thumbnail).slice(0, 4000));

  const footerInput = new TextInputBuilder()
    .setCustomId('ft')
    .setLabel('Texto Footer Personalizado (opcional)')
    .setPlaceholder('Texto al pie del anuncio...')
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(2048);
  if (state.footer) footerInput.setValue(String(state.footer).slice(0, 2048));

  modal.addComponents(
    new ActionRowBuilder().addComponents(titleInput),
    new ActionRowBuilder().addComponents(descInput),
    new ActionRowBuilder().addComponents(imgInput),
    new ActionRowBuilder().addComponents(thumbInput),
    new ActionRowBuilder().addComponents(footerInput)
  );
  return modal;
}

function buildFieldsModal(state) {
  const modal = new ModalBuilder().setCustomId('db_modal_fields').setTitle('Campos Extra y Botón');

  const f1_name = state.fields?.[0] ? String(state.fields[0].name).slice(0, 256) : '';
  const f1_val = state.fields?.[0] ? String(state.fields[0].value).slice(0, 1024) : '';
  const f2_name = state.fields?.[1] ? String(state.fields[1].name).slice(0, 256) : '';
  const f2_val = state.fields?.[1] ? String(state.fields[1].value).slice(0, 1024) : '';
  const existingBtn = state.buttonText && state.buttonUrl
    ? `${state.buttonText} | ${state.buttonUrl}`
    : (state.url || '');

  const f1t = new TextInputBuilder().setCustomId('f1_t').setLabel('Campo 1 - Nombre (ej: 📅 Fecha & Hora)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(256);
  if (f1_name) f1t.setValue(f1_name);

  const f1v = new TextInputBuilder().setCustomId('f1_v').setLabel('Campo 1 - Valor (ej: 05/12/2026 20:00)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(1024);
  if (f1_val) f1v.setValue(f1_val);

  const f2t = new TextInputBuilder().setCustomId('f2_t').setLabel('Campo 2 - Nombre (ej: 📍 Lugar)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(256);
  if (f2_name) f2t.setValue(f2_name);

  const f2v = new TextInputBuilder().setCustomId('f2_v').setLabel('Campo 2 - Valor (ej: Voz Principal)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(1024);
  if (f2_val) f2v.setValue(f2_val);

  const btnInput = new TextInputBuilder()
    .setCustomId('btn')
    .setLabel('Enlace o Botón (Texto | https://...)')
    .setPlaceholder('https://... o "☕ Ir al Evento | https://..."')
    .setStyle(TextInputStyle.Short)
    .setRequired(false);
  if (existingBtn) btnInput.setValue(String(existingBtn).slice(0, 4000));

  modal.addComponents(
    new ActionRowBuilder().addComponents(f1t),
    new ActionRowBuilder().addComponents(f1v),
    new ActionRowBuilder().addComponents(f2t),
    new ActionRowBuilder().addComponents(f2v),
    new ActionRowBuilder().addComponents(btnInput)
  );
  return modal;
}

function buildEditMessageModal(channelId, messageId, existingEmbed) {
  const modal = new ModalBuilder()
    .setCustomId(`db_modal_edit:${channelId}:${messageId}`)
    .setTitle('Editar Anuncio Publicado');

  const titleInput = new TextInputBuilder()
    .setCustomId('t')
    .setLabel('Título del Anuncio')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(256);
  if (existingEmbed?.title) titleInput.setValue(String(existingEmbed.title).slice(0, 256));

  const descInput = new TextInputBuilder()
    .setCustomId('d')
    .setLabel('Descripción / Mensaje')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(4000);
  if (existingEmbed?.description && existingEmbed.description !== '\u200b') {
    descInput.setValue(String(existingEmbed.description).slice(0, 4000));
  }

  const imgInput = new TextInputBuilder()
    .setCustomId('img')
    .setLabel('URL Imagen Grande (opcional)')
    .setStyle(TextInputStyle.Short)
    .setRequired(false);
  if (existingEmbed?.image?.url) imgInput.setValue(String(existingEmbed.image.url).slice(0, 4000));

  const thumbInput = new TextInputBuilder()
    .setCustomId('thumb')
    .setLabel('URL Miniatura / Logo (opcional)')
    .setStyle(TextInputStyle.Short)
    .setRequired(false);
  if (existingEmbed?.thumbnail?.url) thumbInput.setValue(String(existingEmbed.thumbnail.url).slice(0, 4000));

  const footerInput = new TextInputBuilder()
    .setCustomId('ft')
    .setLabel('Texto Footer (opcional)')
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(2048);
  if (existingEmbed?.footer?.text) footerInput.setValue(String(existingEmbed.footer.text).slice(0, 2048));

  modal.addComponents(
    new ActionRowBuilder().addComponents(titleInput),
    new ActionRowBuilder().addComponents(descInput),
    new ActionRowBuilder().addComponents(imgInput),
    new ActionRowBuilder().addComponents(thumbInput),
    new ActionRowBuilder().addComponents(footerInput)
  );
  return modal;
}

function buildToolsView(state) {
  const formatEmbed = new EmbedBuilder()
    .setColor(state.color || config.colors.stellar)
    .setTitle('✨ Más Opciones: Plantillas, Botón y Formato')
    .setDescription(
      'Carga una plantilla lista para **Hoshizora Maid / Gremio**, añade campos o un botón con enlace, o formatea negritas automáticamente.\n\n' +
      '**Atajos de Markdown en Discord:**\n' +
      '• `**negrita**` · `*cursiva*` · `__subrayado__`\n' +
      '• `# Título` · `> Cita destacada` · `[Texto](https://url)`'
    )
    .setFooter({ text: '✦ Selecciona una plantilla o herramienta abajo' });

  const templateSelect = new StringSelectMenuBuilder()
    .setCustomId('db_template')
    .setPlaceholder('📑 Cargar una Plantilla Prearmada...')
    .addOptions([
      { label: '☕ Apertura Hoshizora Maid', description: 'Anuncio de apertura del Maid Café', value: 'maid_open' },
      { label: '🎬 Directo / Colab', description: 'Aviso de transmisión especial del Gremio', value: 'stream' },
      { label: '🎪 Evento del Gremio', description: 'Torneo, actividad o reunión comunitaria', value: 'event' },
      { label: '📋 Comunicado de Staff', description: 'Aviso o actualización oficial', value: 'staff' },
      { label: '🎁 Gran Sorteo', description: 'Sorteo con premios y fecha de cierre', value: 'giveaway' },
      { label: '🛠️ Mantenimiento', description: 'Aviso técnico de mantenimiento', value: 'maintenance' }
    ]);

  const actionRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('db_btn_fields').setLabel('📌 Campos / Botón').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('db_btn_auto_format').setLabel('✨ Auto-Negritas').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('db_btn_clear_draft').setLabel('🧹 Limpiar').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('db_btn_return').setLabel('🔙 Volver').setStyle(ButtonStyle.Secondary)
  );

  return {
    embeds: [formatEmbed],
    components: [
      new ActionRowBuilder().addComponents(templateSelect),
      actionRow
    ]
  };
}

function registerHandlers() {
  client.once(Events.ClientReady, async c => {
    console.log(`✅ Bot listo! Conectado como ${c.user.tag}`);
    c.user.setActivity('📢 /hz · /anuncio · /instagram', { type: ActivityType.Watching });
    loadDrafts();
    startInstagramWatcher(client);

    startScheduler(async (job) => {
      const guild = client.guilds.cache.get(job.guildId) || null;
      const res = await publishAnnouncementToChannel(guild, job.channelId, job.state, job.state?.lang || 'es');
      if (res.ok) {
        console.log(`⏰ Anuncio programado ${job.id} publicado en #${res.channel.name}`);
      } else {
        console.error(`❌ Falló anuncio programado ${job.id}: ${res.error}`);
      }
    });

    try {
      const { REST, Routes } = require('discord.js');
      const rest = new REST({ version: '10' }).setToken(config.token);
        await rest.put(Routes.applicationCommands(config.clientId), { body: commands });
        console.log('✅ Comandos registrados (/hz, /anuncio, /anuncios-programados, /instagram y menús)!');
    } catch (error) {
      console.error('Error comandos:', error.message);
    }
  });

  client.on(Events.InteractionCreate, async interaction => {
    try {
      // 0. Message Context Menu: "📢 Publicar como Anuncio"
      if (interaction.isMessageContextMenuCommand() && interaction.commandName === '📢 Publicar como Anuncio') {
        if (!canUseAnnouncements(interaction)) {
          return interaction.reply({ content: '❌ No tienes permisos para publicar anuncios.', flags: [MessageFlags.Ephemeral] });
        }
        const msg = interaction.targetMessage;
        const state = getUserState(interaction.user.id);
        const rawText = (msg.content || '').trim();
        const lines = rawText.split(/\r?\n/);

        if (lines.length >= 2 && lines[0].trim().length <= 120) {
          state.title = lines[0].replace(/^#+\s*/, '').trim() || '📢 Anuncio del Gremio';
          state.description = lines.slice(1).join('\n').trim() || rawText;
        } else {
          state.title = '📢 Anuncio Oficial · Gremio Estelar';
          state.description = rawText || (msg.embeds[0]?.description || 'Anuncio con imagen adjunta');
        }

        const imgAttachment = msg.attachments?.find(
          a => a.contentType?.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(a.name || '')
        );
        if (imgAttachment?.url) {
          state.image = imgAttachment.url;
        } else if (msg.embeds[0]?.image?.url) {
          state.image = msg.embeds[0].image.url;
        }

        if (interaction.guild && !interaction.guild.channels.cache.has(state.targetChannel)) {
          state.targetChannel = resolveDefaultChannelId(interaction.guild, interaction.channelId);
        }
        saveDrafts();

        return interaction.reply({
          content: '✨ Mensaje cargado en el panel. Revisa el canal/mención y pulsa **📤 Publicar**.',
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild),
          flags: [MessageFlags.Ephemeral]
        });
      }

      // 0.5 Message Context Menu: "✏️ Editar Anuncio"
      if (interaction.isMessageContextMenuCommand() && interaction.commandName === '✏️ Editar Anuncio') {
        if (!canUseAnnouncements(interaction)) {
          return interaction.reply({ content: '❌ No tienes permisos para editar anuncios.', flags: [MessageFlags.Ephemeral] });
        }
        const msg = interaction.targetMessage;
        if (msg.author.id !== client.user.id) {
          return interaction.reply({
            content: '❌ Solo puedo editar mensajes enviados por este bot.',
            flags: [MessageFlags.Ephemeral]
          });
        }
        const existingEmbed = msg.embeds?.[0];
        if (!existingEmbed) {
          return interaction.reply({
            content: '❌ Ese mensaje no contiene un anuncio con embed para editar.',
            flags: [MessageFlags.Ephemeral]
          });
        }
        return interaction.showModal(buildEditMessageModal(msg.channelId, msg.id, existingEmbed));
      }

      // Modal submit: Edit published announcement in-place
      if (interaction.isModalSubmit() && interaction.customId.startsWith('db_modal_edit:')) {
        await interaction.deferReply({ flags: [MessageFlags.Ephemeral] });
        const [, channelId, messageId] = interaction.customId.split(':');
        const ch = client.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null);
        if (!ch || !ch.isTextBased()) {
          return interaction.editReply({ content: '❌ No encontré el canal de ese mensaje.' });
        }
        const targetMsg = await ch.messages.fetch(messageId).catch(() => null);
        if (!targetMsg) {
          return interaction.editReply({ content: '❌ No encontré el mensaje original.' });
        }
        const prev = targetMsg.embeds?.[0];
        const edited = EmbedBuilder.from(prev);
        edited.setTitle(interaction.fields.getTextInputValue('t').slice(0, 256));
        edited.setDescription(interaction.fields.getTextInputValue('d').slice(0, 4096));

        const newImg = (interaction.fields.getTextInputValue('img') || '').trim();
        edited.setImage(isValidHttpUrl(newImg) ? newImg : null);

        const newThumb = (interaction.fields.getTextInputValue('thumb') || '').trim();
        edited.setThumbnail(isValidHttpUrl(newThumb) ? newThumb : null);

        const newFt = (interaction.fields.getTextInputValue('ft') || '').trim();
        if (newFt) {
          edited.setFooter({
            text: newFt.slice(0, 2048),
            ...(getBotIcon() ? { iconURL: getBotIcon() } : {})
          });
        }

        await targetMsg.edit({ embeds: [edited] });
        return interaction.editReply({
          content: `✅ Anuncio actualizado sin volver a hacer ping: [Ir al mensaje](${targetMsg.url})`
        });
      }

      // 1. Slash command /hz
      if (interaction.isChatInputCommand() && interaction.commandName === 'hz') {
        if (!canUseAnnouncements(interaction)) {
          return interaction.reply({
            content: `❌ Necesitas permisos de Staff/Admin o usar este comando en <#${config.channels.command}>`,
            flags: [MessageFlags.Ephemeral]
          });
        }
        const state = getUserState(interaction.user.id);
        if (interaction.guild && !interaction.guild.channels.cache.has(state.targetChannel)) {
          state.targetChannel = resolveDefaultChannelId(interaction.guild, interaction.channelId);
        }
        return interaction.reply({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild),
          flags: [MessageFlags.Ephemeral]
        });
      }

      // 1.2 Slash command /anuncio
      if (interaction.isChatInputCommand() && interaction.commandName === 'anuncio') {
        if (!canUseAnnouncements(interaction)) {
          return interaction.reply({
            content: '❌ No tienes permisos para publicar anuncios.',
            flags: [MessageFlags.Ephemeral]
          });
        }
        await interaction.deferReply({ flags: [MessageFlags.Ephemeral] });

        const titulo = interaction.options.getString('titulo', true);
        const mensaje = interaction.options.getString('mensaje', true).replace(/\\n/g, '\n');
        const canalOpt = interaction.options.getChannel('canal');
        const mencionOpt = interaction.options.getString('mencion');
        const rolOpt = interaction.options.getRole('rol');
        const tipoOpt = interaction.options.getString('tipo') || 'promotional';
        const temaOpt = interaction.options.getString('tema');
        const adjuntoOpt = interaction.options.getAttachment('adjunto');
        const imagenOpt = interaction.options.getString('imagen');
        const miniaturaOpt = interaction.options.getString('miniatura');
        const footerOpt = interaction.options.getString('footer');
        const btnTextOpt = interaction.options.getString('boton_texto');
        const btnUrlOpt = interaction.options.getString('boton_url');
        const programarOpt = interaction.options.getString('programar');

        const targetChannelId = canalOpt
          ? canalOpt.id
          : resolveDefaultChannelId(interaction.guild, interaction.channelId);

        let mention = null;
        if (rolOpt) mention = `<@&${rolOpt.id}>`;
        else if (mencionOpt === 'everyone') mention = '@everyone';
        else if (mencionOpt === 'here') mention = '@here';

        const themeColor = temaOpt && config.themes[temaOpt]
          ? config.themes[temaOpt].hex
          : config.colors.stellar;

        const imageUrl = adjuntoOpt?.url || (imagenOpt ? imagenOpt.trim() : null);

        const payloadState = {
          lang: 'es',
          type: tipoOpt,
          title: titulo,
          description: mensaje,
          mention,
          image: imageUrl,
          thumbnail: miniaturaOpt ? miniaturaOpt.trim() : null,
          footer: footerOpt ? footerOpt.trim() : null,
          url: isValidHttpUrl(btnUrlOpt) ? btnUrlOpt.trim() : null,
          buttonText: btnTextOpt ? btnTextOpt.trim() : (isValidHttpUrl(btnUrlOpt) ? '🔗 Abrir enlace' : null),
          buttonUrl: isValidHttpUrl(btnUrlOpt) ? btnUrlOpt.trim() : null,
          fields: [],
          color: themeColor
        };

        if (programarOpt) {
          const parsed = parseScheduleTime(programarOpt);
          if (!parsed.ok) {
            return interaction.editReply({ content: `❌ ${parsed.error}` });
          }
          const job = addScheduled({
            guildId: interaction.guildId,
            channelId: targetChannelId,
            authorId: interaction.user.id,
            runAtMs: parsed.runAtMs,
            state: payloadState
          });
          const unix = Math.floor(parsed.runAtMs / 1000);
          return interaction.editReply({
            content: `⏰ Anuncio programado (ID: \`${job.id}\`) para <#${targetChannelId}> el <t:${unix}:F> (<t:${unix}:R>).`
          });
        }

        const res = await publishAnnouncementToChannel(interaction.guild, targetChannelId, payloadState, 'es');
        if (!res.ok) {
          return interaction.editReply({ content: res.error });
        }
        return interaction.editReply({
          content: `✅ ¡Anuncio publicado en <#${res.channel.id}>! ([Ver mensaje](${res.sentMessage.url}))`
        });
      }

      // 1.3 Slash command /anuncios-programados
      if (interaction.isChatInputCommand() && interaction.commandName === 'anuncios-programados') {
        if (!canUseAnnouncements(interaction)) {
          return interaction.reply({ content: '❌ Sin permisos.', flags: [MessageFlags.Ephemeral] });
        }
        const sub = interaction.options.getSubcommand();
        if (sub === 'ver') {
          const jobs = listScheduled(interaction.guildId);
          if (jobs.length === 0) {
            return interaction.reply({
              content: '📭 No hay anuncios programados pendientes en este servidor.',
              flags: [MessageFlags.Ephemeral]
            });
          }
          const lines = jobs.slice(0, 15).map(j => {
            const unix = Math.floor(j.runAtMs / 1000);
            const title = (j.state?.title || 'Sin título').slice(0, 50);
            return `• \`${j.id}\` — **${title}** → <#${j.channelId}> (<t:${unix}:F> · <t:${unix}:R>)`;
          });
          return interaction.reply({
            content: `⏰ **Anuncios programados (${jobs.length}):**\n${lines.join('\n')}`,
            flags: [MessageFlags.Ephemeral]
          });
        }
        if (sub === 'cancelar') {
          const id = interaction.options.getString('id', true).trim();
          const removed = removeScheduled(id, interaction.guildId);
          if (!removed) {
            return interaction.reply({
              content: `❌ No encontré ningún anuncio programado con ID \`${id}\`.`,
              flags: [MessageFlags.Ephemeral]
            });
          }
          return interaction.reply({
            content: `🗑️ Anuncio programado \`${id}\` (**${removed.state?.title || 'Sin título'}**) cancelado.`,
            flags: [MessageFlags.Ephemeral]
          });
        }
      }

      // 1.4 Slash command /instagram
      if (interaction.isChatInputCommand() && interaction.commandName === 'instagram') {
        if (!canUseAnnouncements(interaction)) {
          return interaction.reply({ content: '❌ No tienes permisos para gestionar Instagram.', flags: [MessageFlags.Ephemeral] });
        }

        const sub = interaction.options.getSubcommand();

        if (sub === 'configurar') {
          const canalOpt = interaction.options.getChannel('canal', true);
          const cuentaOpt = interaction.options.getString('cuenta');
          const mencionOpt = interaction.options.getString('mencion');
          const rolOpt = interaction.options.getRole('rol');
          const rssOpt = interaction.options.getString('rss_url');
          const mensajeOpt = interaction.options.getString('mensaje');

          const patch = {
            enabled: true,
            channelId: canalOpt.id
          };
          if (cuentaOpt !== null) patch.username = cuentaOpt;
          if (rolOpt) {
            patch.mention = `<@&${rolOpt.id}>`;
          } else if (mencionOpt === 'everyone') {
            patch.mention = '@everyone';
          } else if (mencionOpt === 'here') {
            patch.mention = '@here';
          } else if (mencionOpt === 'none') {
            patch.mention = null;
          }
          if (rssOpt !== null) {
            const trimmedRss = rssOpt.trim();
            if (trimmedRss && !isValidHttpUrl(trimmedRss)) {
              return interaction.reply({
                content: '❌ La URL del feed RSS debe empezar con `https://` o `http://`.',
                flags: [MessageFlags.Ephemeral]
              });
            }
            patch.rssUrl = trimmedRss;
          }
          if (mensajeOpt !== null) {
            patch.header = mensajeOpt.trim();
          }

          const updated = updateInstagramConfig(patch);
          const fuente = process.env.INSTAGRAM_ACCESS_TOKEN
            ? '🔑 Graph API oficial'
            : (isValidHttpUrl(updated.rssUrl) ? '📡 Feed RSS automático' : '🪝 Webhook (Make.com / IFTTT / Zapier)');

          return interaction.reply({
            content:
              `✅ **Instagram configurado correctamente:**\n` +
              `• **Canal:** <#${updated.channelId}>\n` +
              `• **Cuenta:** ${updated.username ? `@${updated.username}` : 'Sin especificar'}\n` +
              `• **Mención:** ${updated.mention || 'Sin mención'}\n` +
              `• **Fuente:** ${fuente}\n\n` +
              `Usa \`/instagram estado\` para ver tu URL privada del Webhook o \`/instagram probar\` para enviar una prueba.`,
            flags: [MessageFlags.Ephemeral]
          });
        }

        if (sub === 'estado') {
          const st = getInstagramState();
          const webhookUrl = getWebhookEndpointUrl(st);
          const hasGraph = Boolean((process.env.INSTAGRAM_ACCESS_TOKEN || '').trim());
          const hasRss = isValidHttpUrl(st.rssUrl);
          const sourceLabel = hasGraph
            ? '🔑 Instagram Graph API + Webhook'
            : (hasRss ? `📡 Feed RSS (${st.pollMinutes} min) + Webhook` : '🪝 Webhook (Make.com / IFTTT / Zapier)');

          const lastCheckText = st.lastCheckAt
            ? `<t:${Math.floor(Date.parse(st.lastCheckAt) / 1000)}:R>`
            : 'Aún no';
          const lastPostText = st.lastPostUrl
            ? `[Último post](${st.lastPostUrl})`
            : 'Ninguno aún';

          const cuentaDisplay = st.username
            ? `[@${st.username}](https://www.instagram.com/${st.username}/)`
            : '—';

          const statusEmbed = new EmbedBuilder()
            .setColor('#E1306C')
            .setTitle('📸 Integración Instagram → Discord')
            .setDescription(
              `**Webhook URL (para Make.com / IFTTT / Zapier):**\n` +
              `\`\`\`\n${webhookUrl}\n\`\`\`\n` +
              `**JSON de ejemplo (POST):**\n` +
              `\`\`\`json\n{"username":"${st.username || 'hoshizoramaid'}","url":"https://www.instagram.com/p/Ejemplo/","caption":"¡Nuevo post!","image_url":"https://..."}\n\`\`\``
            )
            .addFields(
              { name: 'Estado', value: st.enabled ? '🟢 Activo' : '⏸️ Pausado', inline: true },
              { name: 'Canal Destino', value: st.channelId ? `<#${st.channelId}>` : 'Sin canal', inline: true },
              { name: 'Cuenta / Ping', value: `${cuentaDisplay} · ${st.mention || 'Sin ping'}`, inline: true },
              { name: 'Fuente Activa', value: sourceLabel, inline: true },
              { name: 'Publicados', value: `${st.totalPublished || 0}`, inline: true },
              { name: 'Última Revisión', value: `${lastCheckText} · ${lastPostText}`, inline: true }
            )
            .setFooter({ text: '✦ Usa /instagram probar para validar el envío al canal' })
            .setTimestamp();

          if (st.lastError) {
            statusEmbed.addFields({ name: '⚠️ Último Error', value: String(st.lastError).slice(0, 1000), inline: false });
          }

          return interaction.reply({ embeds: [statusEmbed], flags: [MessageFlags.Ephemeral] });
        }

        if (sub === 'probar') {
          await interaction.deferReply({ flags: [MessageFlags.Ephemeral] });
          const st = getInstagramState();
          const handle = st.username || config.instagram?.username || 'hoshizoramaid';
          const samplePost = {
            id: `test_${Date.now()}`,
            url: `https://www.instagram.com/${handle}/`,
            caption:
              '✨ **Publicación de prueba desde Instagram**\n' +
              'Si ves este anuncio con su imagen y el botón de enlace abajo, tu canal está listo para recibir publicaciones automáticas.',
            imageUrl: getBotIcon() || '',
            username: handle,
            mediaType: 'IMAGE',
            publishedAt: new Date().toISOString()
          };
          const res = await publishInstagramPost(client, samplePost, { isTest: true, skipDedupe: true });
          if (!res.ok) {
            return interaction.editReply({ content: res.error });
          }
          return interaction.editReply({
            content: `✅ ¡Anuncio de prueba de Instagram enviado a <#${res.channel.id}>! ([Ver mensaje](${res.sentMessage.url}))`
          });
        }

        if (sub === 'comprobar') {
          await interaction.deferReply({ flags: [MessageFlags.Ephemeral] });
          const publishLatest = Boolean(interaction.options.getBoolean('publicar_ultimo'));
          const res = await checkInstagramUpdates(client, { force: true, publishLatest });
          if (res.reason === 'no_source') {
            return interaction.editReply({
              content:
                'ℹ️ Ahora mismo estás en modo **Webhook directo** (Make.com / IFTTT / Zapier), que publica al instante cuando subes algo a Instagram.\n' +
                'Si prefieres revisión automática por feed, agrega tu `rss_url` con `/instagram configurar`.'
            });
          }
          if (!res.ok) {
            return interaction.editReply({ content: `❌ Error al revisar Instagram: ${res.error || res.reason}` });
          }
          if (res.seeded && res.published === 0) {
            return interaction.editReply({
              content: `✅ Feed sincronizado (${res.fetched} posts detectados). Las **próximas** publicaciones nuevas se anunciarán solas. (Usa \`publicar_ultimo: True\` si quieres anunciar la más reciente ahora).`
            });
          }
          return interaction.editReply({
            content: res.published > 0
              ? `✅ Se publicaron **${res.published}** anuncio(s) nuevos de Instagram.`
              : `✅ Revisión completada (${res.fetched} posts revisados). No había publicaciones nuevas pendientes.`
          });
        }

        if (sub === 'publicar') {
          await interaction.deferReply({ flags: [MessageFlags.Ephemeral] });
          const postUrl = interaction.options.getString('url', true).trim();
          if (!isValidHttpUrl(postUrl)) {
            return interaction.editReply({ content: '❌ El enlace debe empezar por `https://` (ej: `https://www.instagram.com/p/...`).' });
          }
          const st = getInstagramState();
          const descripcion = (interaction.options.getString('descripcion') || '').replace(/\\n/g, '\n').trim();
          const adjunto = interaction.options.getAttachment('adjunto');
          const imagenOpt = interaction.options.getString('imagen');
          const cuentaOpt = interaction.options.getString('cuenta');

          const post = {
            id: postUrl,
            url: postUrl,
            caption: descripcion,
            imageUrl: adjunto?.url || (isValidHttpUrl(imagenOpt) ? imagenOpt.trim() : ''),
            username: cuentaOpt || st.username,
            mediaType: /\/reel\//i.test(postUrl) ? 'REEL' : 'IMAGE',
            publishedAt: new Date().toISOString()
          };

          const res = await publishInstagramPost(client, post, { skipDedupe: true });
          if (!res.ok) {
            return interaction.editReply({ content: res.error });
          }
          return interaction.editReply({
            content: `✅ ¡Publicación de Instagram anunciada en <#${res.channel.id}>! ([Ver mensaje](${res.sentMessage.url}))`
          });
        }

        if (sub === 'activar' || sub === 'pausar') {
          const enabled = sub === 'activar';
          updateInstagramConfig({ enabled });
          return interaction.reply({
            content: enabled
              ? '🟢 Anuncios automáticos de Instagram **activados**.'
              : '⏸️ Anuncios automáticos de Instagram **pausados**.',
            flags: [MessageFlags.Ephemeral]
          });
        }
      }

      // 1.5 Type Change (legacy compatibility)
      if (interaction.isStringSelectMenu() && interaction.customId === 'db_type') {
        const state = getUserState(interaction.user.id);
        state.type = interaction.values[0];
        saveDrafts();
        return interaction.update({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // 1.6 Unified Style + Color Change
      if (interaction.isStringSelectMenu() && interaction.customId === 'db_style') {
        const state = getUserState(interaction.user.id);
        const val = interaction.values[0];

        if (val === 'custom_hex') {
          const modal = new ModalBuilder().setCustomId('db_modal_hex').setTitle('Color HEX Personalizado');
          const input = new TextInputBuilder().setCustomId('hex').setLabel('Código de Color HEX').setPlaceholder('#8B5CF6 o #FF6B9D').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(7);
          modal.addComponents(new ActionRowBuilder().addComponents(input));
          return interaction.showModal(modal);
        }

        const preset = STYLE_PRESETS[val];
        if (preset) {
          state.type = preset.type;
          state.color = preset.color;
          state.themeName = preset.themeName;
        }
        saveDrafts();
        return interaction.update({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // 3. Channel Change
      if ((interaction.isChannelSelectMenu() || interaction.isStringSelectMenu()) && interaction.customId === 'db_channel') {
        const state = getUserState(interaction.user.id);
        state.targetChannel = interaction.values[0];
        saveDrafts();
        return interaction.update({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // 4. Mention Change
      if (interaction.isStringSelectMenu() && interaction.customId === 'db_mention') {
        const state = getUserState(interaction.user.id);
        const val = interaction.values[0];

        if (val === 'everyone') state.mention = '@everyone';
        if (val === 'here') state.mention = '@here';
        if (val === 'none') state.mention = null;

        if (val === 'role') {
          if (!interaction.guild) {
            return interaction.reply({ content: '❌ Este comando debe ejecutarse en un servidor.', flags: [MessageFlags.Ephemeral] });
          }

          const roleSelect = new RoleSelectMenuBuilder()
            .setCustomId('db_role_select')
            .setPlaceholder('🎭 Selecciona el rol que quieres mencionar...')
            .setMinValues(1)
            .setMaxValues(1);

          const backRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('db_btn_return').setLabel('🔙 Volver al Panel').setStyle(ButtonStyle.Secondary)
          );

          return interaction.update({
            embeds: getDashboardEmbeds(state, state.lang),
            components: [
              new ActionRowBuilder().addComponents(roleSelect),
              backRow
            ]
          });
        }

        saveDrafts();
        return interaction.update({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // Role Selection (native RoleSelectMenu or legacy StringSelectMenu)
      if ((interaction.isRoleSelectMenu() || interaction.isStringSelectMenu()) && interaction.customId === 'db_role_select') {
        const state = getUserState(interaction.user.id);
        const val = interaction.values[0];

        if (val === 'search_role') {
          const modal = new ModalBuilder().setCustomId('db_modal_search_role').setTitle('Buscar Rol del Servidor');
          const input = new TextInputBuilder().setCustomId('q').setLabel('Nombre del Rol').setPlaceholder('Ej: Staff, Maid, Hoshizora...').setStyle(TextInputStyle.Short).setRequired(true);
          modal.addComponents(new ActionRowBuilder().addComponents(input));
          return interaction.showModal(modal);
        }

        state.mention = `<@&${val}>`;
        saveDrafts();
        return interaction.update({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // Role search modal submit
      if (interaction.isModalSubmit() && interaction.customId === 'db_modal_search_role') {
        await interaction.deferUpdate();
        const state = getUserState(interaction.user.id);
        const query = interaction.fields.getTextInputValue('q').trim().toLowerCase();

        if (interaction.guild) {
          const allRoles = await interaction.guild.roles.fetch();
          const cleanQuery = query.replace(/[<@&>]/g, '');
          const found = allRoles.find(r => r.id === cleanQuery || r.name.toLowerCase() === query || r.name.toLowerCase().includes(query));
          state.mention = found ? `<@&${found.id}>` : `@${query}`;
        }

        saveDrafts();
        return interaction.editReply({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // 5. Theme / Color Change
      if (interaction.isStringSelectMenu() && interaction.customId === 'db_theme') {
        const state = getUserState(interaction.user.id);
        const val = interaction.values[0];

        if (val === 'custom_hex') {
          const modal = new ModalBuilder().setCustomId('db_modal_hex').setTitle('Color HEX Personalizado');
          const input = new TextInputBuilder().setCustomId('hex').setLabel('Código de Color HEX').setPlaceholder('#8B5CF6 o #FF6B9D').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(7);
          modal.addComponents(new ActionRowBuilder().addComponents(input));
          return interaction.showModal(modal);
        }

        const theme = config.themes[val];
        if (theme) {
          state.color = theme.hex;
          state.themeName = theme.name;
        }

        saveDrafts();
        return interaction.update({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // HEX Modal submit
      if (interaction.isModalSubmit() && interaction.customId === 'db_modal_hex') {
        const state = getUserState(interaction.user.id);
        let hex = interaction.fields.getTextInputValue('hex').trim();
        if (!hex.startsWith('#')) hex = '#' + hex;

        if (/^#[0-9A-F]{6}$/i.test(hex)) {
          state.color = hex;
          state.themeName = `🎨 Custom ${hex.toUpperCase()}`;
        }

        saveDrafts();
        return interaction.update({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // 6. Template Change
      if (interaction.isStringSelectMenu() && interaction.customId === 'db_template') {
        const state = getUserState(interaction.user.id);
        const val = interaction.values[0];
        const tmpl = config.templates[val];

        if (tmpl) {
          state.title = tmpl.title;
          state.description = tmpl.description;
          state.type = tmpl.type;
          state.fields = [...tmpl.fields];
          state.templateName = val.toUpperCase();
          if (tmpl.color) state.color = tmpl.color;
          if (tmpl.themeName) state.themeName = tmpl.themeName;
        }

        saveDrafts();
        return interaction.update({
          content: null,
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // 7. Redact Content Button
      if (interaction.isButton() && interaction.customId === 'db_btn_redact') {
        const state = getUserState(interaction.user.id);
        return interaction.showModal(buildContentModal(state));
      }

      // 7.5 Templates & Format Button
      if (interaction.isButton() && interaction.customId === 'db_btn_format') {
        const state = getUserState(interaction.user.id);
        return interaction.update({ content: null, ...buildToolsView(state) });
      }

      // Auto Format Button
      if (interaction.isButton() && interaction.customId === 'db_btn_auto_format') {
        const state = getUserState(interaction.user.id);
        if (state.description) state.description = autoFormatMarkdown(state.description);
        if (state.title) state.title = autoFormatMarkdown(state.title);
        saveDrafts();

        return interaction.update({
          content: null,
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // Clear Draft Button
      if (interaction.isButton() && interaction.customId === 'db_btn_clear_draft') {
        const state = getUserState(interaction.user.id);
        resetDraftContent(state);
        saveDrafts();
        return interaction.update({
          content: null,
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // Schedule Button -> Modal
      if (interaction.isButton() && interaction.customId === 'db_btn_schedule') {
        const state = getUserState(interaction.user.id);
        if (!state.title || !state.description) {
          return interaction.showModal(buildContentModal(state));
        }
        const modal = new ModalBuilder().setCustomId('db_modal_schedule').setTitle('Programar Anuncio');
        const whenInput = new TextInputBuilder()
          .setCustomId('when')
          .setLabel('¿Cuándo enviarlo? (Hora Perú/Colombia UTC-5)')
          .setPlaceholder('Ej: 15m, 2h, 20:30 o 05/12/2026 20:00')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(whenInput));
        return interaction.showModal(modal);
      }

      // Schedule Modal Submit
      if (interaction.isModalSubmit() && interaction.customId === 'db_modal_schedule') {
        const state = getUserState(interaction.user.id);
        const whenRaw = interaction.fields.getTextInputValue('when').trim();
        const parsed = parseScheduleTime(whenRaw);
        if (!parsed.ok) {
          return interaction.reply({ content: `❌ ${parsed.error}`, flags: [MessageFlags.Ephemeral] });
        }

        const snapshot = JSON.parse(JSON.stringify(state));
        const job = addScheduled({
          guildId: interaction.guildId,
          channelId: state.targetChannel,
          authorId: interaction.user.id,
          runAtMs: parsed.runAtMs,
          state: snapshot
        });

        resetDraftContent(state);
        saveDrafts();

        const unix = Math.floor(parsed.runAtMs / 1000);
        const schEmbed = new EmbedBuilder()
          .setColor(config.colors.stellar)
          .setTitle('⏰ ¡Anuncio Programado!')
          .setDescription(`Se enviará automáticamente en <#${job.channelId}> el <t:${unix}:F> (<t:${unix}:R>).`)
          .addFields(
            { name: '🆔 ID del Envío', value: `\`${job.id}\``, inline: true },
            { name: '📌 Cancelar con', value: `/anuncios-programados cancelar id:${job.id}`, inline: true }
          )
          .setTimestamp();

        const returnRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('db_btn_return').setLabel('✨ Volver al Panel').setStyle(ButtonStyle.Primary)
        );
        return interaction.update({ content: null, embeds: [schEmbed], components: [returnRow] });
      }

      // Content Modal Submit
      if (interaction.isModalSubmit() && interaction.customId === 'db_modal_content') {
        const state = getUserState(interaction.user.id);
        state.title = interaction.fields.getTextInputValue('t');
        state.description = interaction.fields.getTextInputValue('d');
        state.image = (interaction.fields.getTextInputValue('img') || '').trim() || null;
        state.thumbnail = (interaction.fields.getTextInputValue('thumb') || '').trim() || null;
        state.footer = (interaction.fields.getTextInputValue('ft') || '').trim() || null;
        saveDrafts();

        return interaction.update({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // 8. Extra Fields + Button Modal
      if (interaction.isButton() && interaction.customId === 'db_btn_fields') {
        const state = getUserState(interaction.user.id);
        return interaction.showModal(buildFieldsModal(state));
      }

      // Extra Fields Modal Submit
      if (interaction.isModalSubmit() && interaction.customId === 'db_modal_fields') {
        const state = getUserState(interaction.user.id);
        const fields = [];

        const f1_t = interaction.fields.getTextInputValue('f1_t').trim();
        let f1_v = interaction.fields.getTextInputValue('f1_v').trim();
        if (f1_t && f1_v) {
          f1_v = parseToDiscordTimestamp(f1_v);
          fields.push({ name: f1_t, value: f1_v, inline: true });
        }

        const f2_t = interaction.fields.getTextInputValue('f2_t').trim();
        let f2_v = interaction.fields.getTextInputValue('f2_v').trim();
        if (f2_t && f2_v) {
          f2_v = parseToDiscordTimestamp(f2_v);
          fields.push({ name: f2_t, value: f2_v, inline: true });
        }

        const btnParsed = parseUrlOrButton(interaction.fields.getTextInputValue('btn'));
        state.fields = fields;
        state.url = btnParsed.url;
        state.buttonText = btnParsed.buttonText;
        state.buttonUrl = btnParsed.buttonUrl;
        saveDrafts();

        return interaction.update({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // 9. Send Announcement Button
      if (interaction.isButton() && interaction.customId === 'db_btn_send') {
        const state = getUserState(interaction.user.id);
        if (!state.title || !state.description) {
          return interaction.showModal(buildContentModal(state));
        }

        await interaction.deferUpdate();

        const res = await publishAnnouncementToChannel(interaction.guild, state.targetChannel, state, state.lang);
        if (!res.ok) {
          return interaction.followUp({ content: res.error, flags: [MessageFlags.Ephemeral] });
        }

        const usedMention = state.mention;
        const usedThemeName = state.themeName;
        resetDraftContent(state);
        saveDrafts();

        const successEmbed = new EmbedBuilder()
          .setColor(config.colors.success)
          .setTitle('🎉 ¡Anuncio Publicado Exitosamente!')
          .setDescription(`Tu anuncio ha sido publicado en <#${res.channel.id}>.\n🔗 [Ir al anuncio](${res.sentMessage.url})`)
          .addFields(
            { name: '📢 Canal Destino', value: `<#${res.channel.id}>`, inline: true },
            { name: '🔔 Mención', value: usedMention || 'Sin mención', inline: true },
            { name: '🎨 Tema / Color', value: usedThemeName || '✦ Violeta Estelar', inline: true }
          )
          .setFooter({ text: '✨ Puedes cerrar este aviso o volver al panel para publicar otro' })
          .setTimestamp();

        const returnRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('db_btn_return').setLabel('✨ Volver al Panel / Crear Otro').setStyle(ButtonStyle.Primary)
        );

        return interaction.editReply({
          content: null,
          embeds: [successEmbed],
          components: [returnRow]
        });
      }

      // 9.5 Return to Dashboard Button
      if (interaction.isButton() && interaction.customId === 'db_btn_return') {
        const state = getUserState(interaction.user.id);
        return interaction.update({
          content: null,
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // 10. Cancel Button
      if (interaction.isButton() && interaction.customId === 'db_btn_cancel') {
        userState.delete(interaction.user.id);
        saveDrafts();
        return interaction.update({
          content: '❌ **Panel de Anuncios cerrado.** (Tu sesión anterior se limpió).',
          embeds: [],
          components: []
        });
      }
    } catch (error) {
      console.error('Error en interacción:', error);
      try {
        const errMsg = `❌ Error al procesar esta acción: ${error?.message || 'Error desconocido'}`.slice(0, 1900);
        if (!interaction.replied && !interaction.deferred) {
          await interaction.reply({ content: errMsg, flags: [MessageFlags.Ephemeral] });
        } else {
          await interaction.followUp({ content: errMsg, flags: [MessageFlags.Ephemeral] });
        }
      } catch (_) {}
    }
  });

  // Worker del protocolo CHRISTEND-AGENT v1
  registerAgentWorker(client, buildEmbed);
}

function startBot() {
  registerHandlers();

  process.on('unhandledRejection', error => {
    console.error('Unhandled promise rejection:', error);
  });

  process.on('uncaughtException', error => {
    console.error('Uncaught exception:', error);
  });

  client.on(Events.Error, error => console.error('Error cliente:', error.message));

  keepAlive({
    onInstagramWebhook: (req, res) => handleInstagramWebhook(req, res, client)
  });
  client.login(config.token);
}

if (require.main === module) {
  startBot();
}

module.exports = {
  buildContentModal,
  buildFieldsModal,
  buildEditMessageModal,
  buildDashboardComponents,
  buildEmbed,
  getDefaultState,
  getUserState,
  resetDraftContent
};
