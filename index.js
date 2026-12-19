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
  isDiscordCdnUrl,
  extractAttachmentFilename,
  parseToDiscordTimestamp,
  parseScheduleTime,
  autoFormatMarkdown,
  parseReactionsInput,
  parseButtonsInput,
  parseUrlOrButton,
  DEFAULT_TZ_OFFSET_HOURS
} = require('./utils/formatting');
const {
  addScheduled,
  listScheduled,
  getScheduled,
  rescheduleJob,
  removeScheduled,
  startScheduler
} = require('./utils/scheduler');
const keepAlive = require('./keepAlive');
const { registerAgentWorker } = require('./modules/agentWorker');
const { getGuildSettings, isFeatureEnabled, FEATURES } = require('./utils/settings');
const { handleConfigInteraction, DEFAULT_STYLE_KEY } = require('./modules/configCommand');
const { listGuildTemplates, getGuildTemplate, saveGuildTemplate } = require('./utils/templates');
const { handleTemplatesInteraction } = require('./modules/templatesCommand');
const { registerRsvp } = require('./utils/rsvp');
const { buildRsvpRow, handleRsvpInteraction, isRsvpRow } = require('./modules/rsvpHandler');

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

function getDefaultState(guildId = null) {
  const gs = getGuildSettings(guildId);
  const preset = STYLE_PRESETS[gs.defaultStyle || DEFAULT_STYLE_KEY] || STYLE_PRESETS[DEFAULT_STYLE_KEY];
  return {
    lang: 'es',
    guildId,
    targetChannel: gs.announcementChannel || config.channels.announcements.hoshizora,
    mention: gs.defaultMention,
    color: preset.color,
    themeName: preset.themeName,
    type: preset.type,
    title: '',
    description: '',
    image: null,
    thumbnail: null,
    footer: null,
    url: null,
    buttonText: null,
    buttonUrl: null,
    buttons: [],
    fields: [],
    reactions: [...(gs.defaultReactions || [])],
    rsvpEnabled: false,
    threadName: null,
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
  state.buttons = [];
  state.fields = [];
  state.reactions = [...(getGuildSettings(state.guildId).defaultReactions || [])];
  state.rsvpEnabled = false;
  state.threadName = null;
  state.templateName = 'Ninguna';
}

function getUserState(userId, guildId = null) {
  if (!userState.has(userId)) {
    userState.set(userId, getDefaultState(guildId));
  }
  const state = userState.get(userId);
  if (guildId) state.guildId = guildId;
  return state;
}

function getTzOffset(guildId) {
  const tz = getGuildSettings(guildId).tzOffset;
  return tz ?? DEFAULT_TZ_OFFSET_HOURS;
}

function formatTzLabel(offset) {
  return `UTC${offset >= 0 ? '+' : ''}${offset}`;
}

// Responde con aviso si la función está desactivada en /config. Devuelve true si se bloqueó.
async function blockIfDisabled(interaction, feature) {
  if (isFeatureEnabled(interaction.guildId, feature)) return false;
  const label = FEATURES[feature]?.label || feature;
  const payload = {
    content: `🔒 **${label}** está desactivado en este servidor. Un admin puede activarlo con \`/config funciones\` o \`/config ver\`.`,
    flags: [MessageFlags.Ephemeral]
  };
  if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
  else await interaction.reply(payload);
  return true;
}

function buildEmbed(data, lang = 'es') {
  const o = {
    title: data.title || 'Título del Anuncio',
    description: data.description || 'Descripción del anuncio...',
    image: data.image,
    thumbnail: data.thumbnail,
    url: data.url,
    footer: data.footer || (data.guildId ? getGuildSettings(data.guildId).footerText : null),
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

function getMemberRoleIds(member) {
  if (!member) return [];
  if (Array.isArray(member.roles)) return member.roles; // APIInteractionGuildMember
  if (member.roles?.cache) return [...member.roles.cache.keys()];
  return [];
}

function canUseAnnouncements(interaction) {
  const gs = getGuildSettings(interaction.guildId);
  const commandChannel = gs.commandChannel || config.channels.command;
  if (interaction.channelId === commandChannel) return true;
  if (gs.staffRoles.length > 0) {
    const memberRoles = getMemberRoleIds(interaction.member);
    if (memberRoles.some(id => gs.staffRoles.includes(id))) return true;
  }
  if (!interaction.memberPermissions) return false;
  return (
    interaction.memberPermissions.has(PermissionFlagsBits.Administrator) ||
    interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild) ||
    interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages)
  );
}

function resolveDefaultChannelId(guild, fallbackChannelId) {
  const configured = getGuildSettings(guild?.id).announcementChannel;
  if (!guild) return configured || config.channels.announcements.hoshizora || fallbackChannelId;
  const candidates = [
    configured,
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

  const targetGuildId = targetGuild?.id || state.guildId;
  const useAttachmentReupload = isDiscordCdnUrl(state.image);
  const attachmentName = useAttachmentReupload ? extractAttachmentFilename(state.image) : null;
  const embedState = useAttachmentReupload
    ? { ...state, image: `attachment://${attachmentName}` }
    : state;

  const components = [];
  const linkRow = embedBuilder.buildLinkButtonRow(state);
  if (linkRow) components.push(linkRow);
  if (state.rsvpEnabled) components.push(buildRsvpRow());

  const sendOptions = {
    embeds: [buildEmbed(embedState, lang)],
    allowedMentions: { parse: ['everyone', 'roles', 'users'] }
  };
  if (state.mention) {
    sendOptions.content = state.mention;
  }
  if (components.length > 0) {
    sendOptions.components = components;
  }
  if (useAttachmentReupload) {
    sendOptions.files = [{ attachment: state.image.trim(), name: attachmentName }];
  }

  try {
    let sentMessage;
    try {
      sentMessage = await channel.send(sendOptions);
    } catch (sendErr) {
      if (useAttachmentReupload) {
        const fallbackOptions = {
          ...sendOptions,
          embeds: [buildEmbed(state, lang)]
        };
        delete fallbackOptions.files;
        sentMessage = await channel.send(fallbackOptions);
      } else {
        throw sendErr;
      }
    }

    if (state.rsvpEnabled) {
      registerRsvp(sentMessage.id, {
        guildId: targetGuildId,
        channelId: channel.id,
        title: state.title
      });
    }

    if (Array.isArray(state.reactions) && state.reactions.length > 0 && typeof sentMessage.react === 'function') {
      for (const emoji of state.reactions.slice(0, 5)) {
        try {
          await sentMessage.react(emoji);
        } catch (_) {}
      }
    }

    if (
      channel.type === ChannelType.GuildAnnouncement &&
      getGuildSettings(targetGuildId).autoCrosspost !== false &&
      typeof sentMessage.crosspost === 'function'
    ) {
      try {
        await sentMessage.crosspost();
      } catch (_) {}
    }

    if (state.threadName && typeof sentMessage.startThread === 'function') {
      try {
        await sentMessage.startThread({
          name: String(state.threadName).trim().slice(0, 100),
          autoArchiveDuration: 1440
        });
      } catch (_) {}
    }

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

  const sendLabel = state.mention === '@everyone'
    ? '📤 Publicar (@everyone)'
    : (state.mention === '@here' ? '📤 Publicar (@here)' : '📤 Publicar');

  const buttonsRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('db_btn_redact').setLabel('📝 Escribir').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('db_btn_send').setLabel(sendLabel).setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('db_btn_schedule').setLabel('⏰ Programar').setStyle(ButtonStyle.Secondary)
      .setDisabled(Boolean(guild) && !isFeatureEnabled(guild.id, 'scheduling')),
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

function formatButtonsField(state) {
  if (Array.isArray(state.buttons) && state.buttons.length > 0) {
    return state.buttons.map(b => `${b.label} | ${b.url}`).join(' ; ');
  }
  if (state.buttonText && state.buttonUrl) {
    return `${state.buttonText} | ${state.buttonUrl}`;
  }
  return state.url || '';
}

function buildFieldsModal(state) {
  const modal = new ModalBuilder().setCustomId('db_modal_fields').setTitle('Campos Extra y Botones');

  const f1_name = state.fields?.[0] ? String(state.fields[0].name).slice(0, 256) : '';
  const f1_val = state.fields?.[0] ? String(state.fields[0].value).slice(0, 1024) : '';
  const f2_name = state.fields?.[1] ? String(state.fields[1].name).slice(0, 256) : '';
  const f2_val = state.fields?.[1] ? String(state.fields[1].value).slice(0, 1024) : '';
  const existingBtn = formatButtonsField(state);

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
    .setLabel('Botones (Texto | https://... ; hasta 3)')
    .setPlaceholder('☕ Ir | https://... ; 📜 Reglas | https://...')
    .setStyle(TextInputStyle.Paragraph)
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

function extractLinkButtonsFromMessage(msg) {
  const buttons = [];
  for (const row of msg?.components || []) {
    for (const c of row?.components || []) {
      const url = c?.url || c?.data?.url;
      const label = c?.label || c?.data?.label;
      if (url && isValidHttpUrl(url)) {
        buttons.push({ label: String(label || '🔗 Ver enlace').slice(0, 80), url });
      }
    }
  }
  return buttons.slice(0, 5);
}

function buildEditFieldsModal(channelId, messageId, existingEmbed, existingLinkButtons = []) {
  const modal = new ModalBuilder()
    .setCustomId(`edit_modal_fields:${channelId}:${messageId}`)
    .setTitle('Editar Campos y Botones');

  const f1 = existingEmbed?.fields?.[0];
  const f2 = existingEmbed?.fields?.[1];
  const existingBtn = existingLinkButtons.length > 0
    ? existingLinkButtons.map(b => `${b.label} | ${b.url}`).join(' ; ')
    : (existingEmbed?.url || '');

  const f1t = new TextInputBuilder().setCustomId('f1_t').setLabel('Campo 1 - Nombre').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(256);
  if (f1?.name) f1t.setValue(String(f1.name).slice(0, 256));

  const f1v = new TextInputBuilder().setCustomId('f1_v').setLabel('Campo 1 - Valor').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(1024);
  if (f1?.value) f1v.setValue(String(f1.value).slice(0, 1024));

  const f2t = new TextInputBuilder().setCustomId('f2_t').setLabel('Campo 2 - Nombre').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(256);
  if (f2?.name) f2t.setValue(String(f2.name).slice(0, 256));

  const f2v = new TextInputBuilder().setCustomId('f2_v').setLabel('Campo 2 - Valor').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(1024);
  if (f2?.value) f2v.setValue(String(f2.value).slice(0, 1024));

  const btnInput = new TextInputBuilder()
    .setCustomId('btn')
    .setLabel('Botones (Texto | https://... ; hasta 3)')
    .setPlaceholder('Deja vacío para quitar botones de enlace')
    .setStyle(TextInputStyle.Paragraph)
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

function buildEditPanelView(msg) {
  const existingEmbed = msg.embeds?.[0];
  const color = existingEmbed?.color ?? config.colors.stellar;
  const infoEmbed = new EmbedBuilder()
    .setColor(color)
    .setTitle('✏️ Editar Anuncio Publicado')
    .setDescription(
      `Editando: **${String(existingEmbed?.title || 'Sin título').slice(0, 120)}**\n` +
      (msg.url ? `🔗 [Ir al mensaje](${msg.url})\n\n` : '\n') +
      'Todos los cambios se aplican **sin volver a hacer ping** y conservando los botones de asistencia (RSVP) si existen.'
    )
    .setFooter({ text: '✦ Elige un color abajo o pulsa una herramienta de edición' });

  const styleOptions = Object.entries(STYLE_PRESETS).map(([key, preset]) => ({
    label: preset.label,
    description: preset.description,
    value: key
  }));
  styleOptions.push({
    label: '🎨 Color HEX Personalizado',
    description: 'Cambiar solo el color con un código #RRGGBB',
    value: 'custom_hex'
  });

  const styleRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`edit_style:${msg.channelId}:${msg.id}`)
      .setPlaceholder('🎨 Cambiar Estilo / Color del Borde...')
      .addOptions(styleOptions)
  );

  const btnRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`edit_btn_text:${msg.channelId}:${msg.id}`).setLabel('📝 Texto e Imágenes').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`edit_btn_fields:${msg.channelId}:${msg.id}`).setLabel('📌 Campos y Botones').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`edit_btn_clone:${msg.channelId}:${msg.id}`).setLabel('📋 Clonar en /hz').setStyle(ButtonStyle.Success)
  );

  return { embeds: [infoEmbed], components: [styleRow, btnRow] };
}

function buildToolsView(state, guildId = null) {
  const rsvpState = state.rsvpEnabled ? '🟢 Activado' : '⚪ Desactivado';
  const reactionsText = state.reactions?.length ? state.reactions.join(' ') : 'Ninguna';
  const threadText = state.threadName || 'Ninguno';

  const formatEmbed = new EmbedBuilder()
    .setColor(state.color || config.colors.stellar)
    .setTitle('✨ Más Opciones: Plantillas, Botones y Extras')
    .setDescription(
      'Carga una plantilla (propia o incluida), añade campos/botones, activa **asistencia (RSVP)**, reacciones automáticas o un hilo de comentarios.\n\n' +
      '**Extras actuales del borrador:**\n' +
      `• 🎟️ Asistencia (RSVP): **${rsvpState}**\n` +
      `• ✨ Reacciones: **${reactionsText}**\n` +
      `• 🧵 Hilo automático: **${threadText}**\n\n` +
      '**Atajos de Markdown:** `**negrita**` · `*cursiva*` · `__subrayado__` · `> cita` · `[Texto](https://url)`'
    )
    .setFooter({ text: '✦ Puedes guardar este borrador como plantilla con 💾 Guardar Plantilla' });

  const customTemplates = listGuildTemplates(guildId || state.guildId);
  const templateOptions = [];
  for (const t of customTemplates) {
    if (templateOptions.length >= 19) break;
    templateOptions.push({
      label: `⭐ ${t.name}`.slice(0, 100),
      description: String(t.title || 'Plantilla personalizada').slice(0, 100),
      value: `custom:${t.slug}`
    });
  }
  const builtins = [
    { label: '☕ Apertura Hoshizora Maid', description: 'Anuncio de apertura del Maid Café', value: 'maid_open' },
    { label: '🎬 Directo / Colab', description: 'Aviso de transmisión especial del Gremio', value: 'stream' },
    { label: '🎪 Evento del Gremio', description: 'Torneo, actividad o reunión comunitaria', value: 'event' },
    { label: '📋 Comunicado de Staff', description: 'Aviso o actualización oficial', value: 'staff' },
    { label: '🎁 Gran Sorteo', description: 'Sorteo con premios y fecha de cierre', value: 'giveaway' },
    { label: '🛠️ Mantenimiento', description: 'Aviso técnico de mantenimiento', value: 'maintenance' }
  ];
  for (const b of builtins) {
    if (templateOptions.length >= 25) break;
    templateOptions.push(b);
  }

  const templateSelect = new StringSelectMenuBuilder()
    .setCustomId('db_template')
    .setPlaceholder('📑 Cargar una Plantilla...')
    .addOptions(templateOptions);

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('db_btn_fields').setLabel('📌 Campos / Botones').setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('db_btn_rsvp')
      .setLabel(state.rsvpEnabled ? '🎟️ Asistencia: ON' : '🎟️ Asistencia: OFF')
      .setStyle(state.rsvpEnabled ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('db_btn_extras').setLabel('✨ Reacciones / Hilo').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('db_btn_save_template').setLabel('💾 Guardar Plantilla').setStyle(ButtonStyle.Secondary)
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('db_btn_auto_format').setLabel('✨ Auto-Negritas').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('db_btn_clear_draft').setLabel('🧹 Limpiar').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('db_btn_return').setLabel('🔙 Volver').setStyle(ButtonStyle.Secondary)
  );

  return {
    embeds: [formatEmbed],
    components: [
      new ActionRowBuilder().addComponents(templateSelect),
      row1,
      row2
    ]
  };
}

function registerHandlers() {
  client.once(Events.ClientReady, async c => {
    console.log(`✅ Bot listo! Conectado como ${c.user.tag}`);
    c.user.setActivity('📢 /hz · /anuncio · /plantillas', { type: ActivityType.Watching });
    loadDrafts();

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
        console.log('✅ Comandos registrados (/hz, /anuncio, /anuncios-programados, /config, /plantillas y menús)!');
    } catch (error) {
      console.error('Error comandos:', error.message);
    }
  });

  client.on(Events.InteractionCreate, async interaction => {
    try {
      // 0. /config y sus botones (configuración en vivo)
      if (await handleConfigInteraction(interaction, { stylePresets: STYLE_PRESETS })) return;

      // 0.05 Botones de asistencia (RSVP) en anuncios publicados
      if (await handleRsvpInteraction(interaction)) return;

      // 0.08 Comando /plantillas
      if (await handleTemplatesInteraction(interaction, { canUseAnnouncements, getUserState, stylePresets: STYLE_PRESETS })) return;

      // 0.1 Message Context Menu: "📢 Publicar como Anuncio"
      if (interaction.isMessageContextMenuCommand() && interaction.commandName === '📢 Publicar como Anuncio') {
        if (await blockIfDisabled(interaction, 'contextMenus')) return;
        if (!canUseAnnouncements(interaction)) {
          return interaction.reply({ content: '❌ No tienes permisos para publicar anuncios.', flags: [MessageFlags.Ephemeral] });
        }
        const msg = interaction.targetMessage;
        const state = getUserState(interaction.user.id, interaction.guildId);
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
        if (await blockIfDisabled(interaction, 'contextMenus')) return;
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
        return interaction.reply({
          ...buildEditPanelView(msg),
          flags: [MessageFlags.Ephemeral]
        });
      }

      // Edit Panel: Style / Color select
      if (interaction.isStringSelectMenu() && interaction.customId.startsWith('edit_style:')) {
        if (!canUseAnnouncements(interaction)) {
          return interaction.reply({ content: '❌ No tienes permisos para editar anuncios.', flags: [MessageFlags.Ephemeral] });
        }
        const [, channelId, messageId] = interaction.customId.split(':');
        const val = interaction.values[0];
        if (val === 'custom_hex') {
          const modal = new ModalBuilder().setCustomId(`edit_modal_hex:${channelId}:${messageId}`).setTitle('Color HEX del Anuncio');
          const input = new TextInputBuilder().setCustomId('hex').setLabel('Código HEX (#8B5CF6)').setPlaceholder('#FF6B9D').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(7);
          modal.addComponents(new ActionRowBuilder().addComponents(input));
          return interaction.showModal(modal);
        }
        const preset = STYLE_PRESETS[val];
        if (!preset) return interaction.reply({ content: '❌ Estilo inválido.', flags: [MessageFlags.Ephemeral] });
        await interaction.deferUpdate();
        const ch = client.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null);
        const targetMsg = ch && ch.isTextBased() ? await ch.messages.fetch(messageId).catch(() => null) : null;
        if (!targetMsg || !targetMsg.embeds?.[0]) {
          return interaction.followUp({ content: '❌ No encontré el mensaje original.', flags: [MessageFlags.Ephemeral] });
        }
        const edited = EmbedBuilder.from(targetMsg.embeds[0]).setColor(preset.color);
        await targetMsg.edit({ embeds: [edited] });
        return interaction.editReply(buildEditPanelView({
          id: targetMsg.id,
          channelId: targetMsg.channelId,
          url: targetMsg.url,
          embeds: [edited]
        }));
      }

      // Edit Panel: Custom HEX modal submit
      if (interaction.isModalSubmit() && interaction.customId.startsWith('edit_modal_hex:')) {
        await interaction.deferReply({ flags: [MessageFlags.Ephemeral] });
        const [, channelId, messageId] = interaction.customId.split(':');
        let hex = interaction.fields.getTextInputValue('hex').trim();
        if (!hex.startsWith('#')) hex = '#' + hex;
        if (!/^#[0-9A-F]{6}$/i.test(hex)) {
          return interaction.editReply({ content: '❌ Código HEX inválido. Usa formato `#RRGGBB` (ej: `#8B5CF6`).' });
        }
        const ch = client.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null);
        const targetMsg = ch && ch.isTextBased() ? await ch.messages.fetch(messageId).catch(() => null) : null;
        if (!targetMsg || !targetMsg.embeds?.[0]) {
          return interaction.editReply({ content: '❌ No encontré el mensaje original.' });
        }
        const edited = EmbedBuilder.from(targetMsg.embeds[0]).setColor(hex);
        await targetMsg.edit({ embeds: [edited] });
        return interaction.editReply({ content: `✅ Color actualizado a \`${hex.toUpperCase()}\`: [Ir al mensaje](${targetMsg.url})` });
      }

      // Edit Panel: Open Text & Images modal
      if (interaction.isButton() && interaction.customId.startsWith('edit_btn_text:')) {
        const [, channelId, messageId] = interaction.customId.split(':');
        const ch = client.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null);
        const targetMsg = ch && ch.isTextBased() ? await ch.messages.fetch(messageId).catch(() => null) : null;
        if (!targetMsg || !targetMsg.embeds?.[0]) {
          return interaction.reply({ content: '❌ No encontré el mensaje original.', flags: [MessageFlags.Ephemeral] });
        }
        return interaction.showModal(buildEditMessageModal(channelId, messageId, targetMsg.embeds[0]));
      }

      // Edit Panel: Open Fields & CTA Buttons modal
      if (interaction.isButton() && interaction.customId.startsWith('edit_btn_fields:')) {
        const [, channelId, messageId] = interaction.customId.split(':');
        const ch = client.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null);
        const targetMsg = ch && ch.isTextBased() ? await ch.messages.fetch(messageId).catch(() => null) : null;
        if (!targetMsg || !targetMsg.embeds?.[0]) {
          return interaction.reply({ content: '❌ No encontré el mensaje original.', flags: [MessageFlags.Ephemeral] });
        }
        return interaction.showModal(buildEditFieldsModal(channelId, messageId, targetMsg.embeds[0], extractLinkButtonsFromMessage(targetMsg)));
      }

      // Edit Panel: Save Fields & Buttons (preserving any RSVP row!)
      if (interaction.isModalSubmit() && interaction.customId.startsWith('edit_modal_fields:')) {
        await interaction.deferReply({ flags: [MessageFlags.Ephemeral] });
        const [, channelId, messageId] = interaction.customId.split(':');
        const ch = client.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null);
        const targetMsg = ch && ch.isTextBased() ? await ch.messages.fetch(messageId).catch(() => null) : null;
        if (!targetMsg || !targetMsg.embeds?.[0]) {
          return interaction.editReply({ content: '❌ No encontré el mensaje original.' });
        }
        const edited = EmbedBuilder.from(targetMsg.embeds[0]);
        const fields = [];
        const f1_t = interaction.fields.getTextInputValue('f1_t').trim();
        let f1_v = interaction.fields.getTextInputValue('f1_v').trim();
        if (f1_t && f1_v) {
          f1_v = parseToDiscordTimestamp(f1_v, getTzOffset(interaction.guildId));
          fields.push({ name: f1_t.slice(0, 256), value: f1_v.slice(0, 1024), inline: !f1_v.includes('<t:') && f1_v.length <= 25 });
        }
        const f2_t = interaction.fields.getTextInputValue('f2_t').trim();
        let f2_v = interaction.fields.getTextInputValue('f2_v').trim();
        if (f2_t && f2_v) {
          f2_v = parseToDiscordTimestamp(f2_v, getTzOffset(interaction.guildId));
          fields.push({ name: f2_t.slice(0, 256), value: f2_v.slice(0, 1024), inline: !f2_v.includes('<t:') && f2_v.length <= 25 });
        }
        edited.setFields(fields);

        const parsedBtn = parseButtonsInput(interaction.fields.getTextInputValue('btn'));
        edited.setURL(parsedBtn.url || null);

        const preservedRsvpRows = (targetMsg.components || [])
          .filter(isRsvpRow)
          .map(r => ActionRowBuilder.from(r));
        const newComponents = [];
        const newLinkRow = embedBuilder.buildLinkButtonRow(parsedBtn);
        if (newLinkRow) newComponents.push(newLinkRow);
        newComponents.push(...preservedRsvpRows);

        await targetMsg.edit({ embeds: [edited], components: newComponents });
        return interaction.editReply({
          content: `✅ Campos y botones actualizados sin volver a hacer ping: [Ir al mensaje](${targetMsg.url})`
        });
      }

      // Edit Panel: Clone published announcement into /hz draft
      if (interaction.isButton() && interaction.customId.startsWith('edit_btn_clone:')) {
        if (!canUseAnnouncements(interaction)) {
          return interaction.reply({ content: '❌ No tienes permisos para publicar anuncios.', flags: [MessageFlags.Ephemeral] });
        }
        const [, channelId, messageId] = interaction.customId.split(':');
        const ch = client.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null);
        const targetMsg = ch && ch.isTextBased() ? await ch.messages.fetch(messageId).catch(() => null) : null;
        if (!targetMsg || !targetMsg.embeds?.[0]) {
          return interaction.reply({ content: '❌ No encontré el mensaje original.', flags: [MessageFlags.Ephemeral] });
        }
        const src = targetMsg.embeds[0];
        const state = getUserState(interaction.user.id, interaction.guildId);
        state.title = src.title || '';
        state.description = src.description && src.description !== '\u200b' ? src.description : '';
        state.image = src.image?.url || null;
        state.thumbnail = src.thumbnail?.url || null;
        state.footer = src.footer?.text || null;
        state.url = src.url || null;
        if (typeof src.color === 'number') {
          state.color = `#${src.color.toString(16).padStart(6, '0').toUpperCase()}`;
          state.themeName = `🎨 ${state.color}`;
        }
        state.fields = (src.fields || []).slice(0, 10).map(f => ({ name: f.name, value: f.value, inline: f.inline }));
        const clonedBtns = extractLinkButtonsFromMessage(targetMsg).slice(0, 3);
        state.buttons = clonedBtns;
        state.buttonText = clonedBtns[0]?.label || null;
        state.buttonUrl = clonedBtns[0]?.url || null;
        state.rsvpEnabled = (targetMsg.components || []).some(isRsvpRow);
        state.targetChannel = targetMsg.channelId;
        state.templateName = 'CLONADO';
        saveDrafts();

        return interaction.update({
          content: '📋 Anuncio clonado en tu panel. Ajusta lo que quieras y pulsa **📤 Publicar**.',
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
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
        if (await blockIfDisabled(interaction, 'panel')) return;
        if (!canUseAnnouncements(interaction)) {
          const cmdChannel = getGuildSettings(interaction.guildId).commandChannel || config.channels.command;
          return interaction.reply({
            content: `❌ Necesitas permisos de Staff/Admin o usar este comando en <#${cmdChannel}>`,
            flags: [MessageFlags.Ephemeral]
          });
        }
        const state = getUserState(interaction.user.id, interaction.guildId);
        const adjuntoOpt = interaction.options.getAttachment?.('adjunto');
        if (adjuntoOpt?.url && (adjuntoOpt.contentType?.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif)$/i.test(adjuntoOpt.name || ''))) {
          state.image = adjuntoOpt.url;
          saveDrafts();
        }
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
        if (await blockIfDisabled(interaction, 'quickAnnounce')) return;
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
        const guildDefaults = getDefaultState(interaction.guildId);
        const tipoOpt = interaction.options.getString('tipo') || guildDefaults.type;
        const temaOpt = interaction.options.getString('tema');
        const adjuntoOpt = interaction.options.getAttachment('adjunto');
        const imagenOpt = interaction.options.getString('imagen');
        const miniaturaOpt = interaction.options.getString('miniatura');
        const footerOpt = interaction.options.getString('footer');
        const btnTextOpt = interaction.options.getString('boton_texto');
        const btnUrlOpt = interaction.options.getString('boton_url');
        const btn2TextOpt = interaction.options.getString('boton2_texto');
        const btn2UrlOpt = interaction.options.getString('boton2_url');
        const asistenciaOpt = interaction.options.getBoolean('asistencia');
        const reaccionesOpt = interaction.options.getString('reacciones');
        const hiloOpt = interaction.options.getString('hilo');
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
          : guildDefaults.color;

        const imageUrl = adjuntoOpt?.url || (imagenOpt ? imagenOpt.trim() : null);

        const buttons = [];
        if (isValidHttpUrl(btnUrlOpt)) {
          buttons.push({ label: (btnTextOpt ? btnTextOpt.trim() : '🔗 Abrir enlace').slice(0, 80), url: btnUrlOpt.trim() });
        }
        if (isValidHttpUrl(btn2UrlOpt)) {
          buttons.push({ label: (btn2TextOpt ? btn2TextOpt.trim() : '🔗 Ver más').slice(0, 80), url: btn2UrlOpt.trim() });
        }

        const reactions = reaccionesOpt !== null
          ? parseReactionsInput(reaccionesOpt)
          : [...(getGuildSettings(interaction.guildId).defaultReactions || [])];

        const payloadState = {
          lang: 'es',
          guildId: interaction.guildId,
          type: tipoOpt,
          title: titulo,
          description: mensaje,
          mention,
          image: imageUrl,
          thumbnail: miniaturaOpt ? miniaturaOpt.trim() : null,
          footer: footerOpt ? footerOpt.trim() : null,
          url: buttons[0]?.url || null,
          buttonText: buttons[0]?.label || null,
          buttonUrl: buttons[0]?.url || null,
          buttons,
          fields: [],
          reactions,
          rsvpEnabled: Boolean(asistenciaOpt),
          threadName: hiloOpt ? hiloOpt.trim().slice(0, 100) : null,
          color: themeColor
        };

        if (programarOpt) {
          if (!isFeatureEnabled(interaction.guildId, 'scheduling')) {
            return interaction.editReply({ content: '🔒 La programación de anuncios está desactivada (`/config funciones`). Publica sin `programar` o pídele a un admin que la active.' });
          }
          const parsed = parseScheduleTime(programarOpt, Date.now(), getTzOffset(interaction.guildId));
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
        if (sub === 'reprogramar') {
          const id = interaction.options.getString('id', true).trim();
          const cuando = interaction.options.getString('cuando', true).trim();
          if (!getScheduled(id, interaction.guildId)) {
            return interaction.reply({
              content: `❌ No encontré ningún anuncio programado con ID \`${id}\`.`,
              flags: [MessageFlags.Ephemeral]
            });
          }
          const parsed = parseScheduleTime(cuando, Date.now(), getTzOffset(interaction.guildId));
          if (!parsed.ok) {
            return interaction.reply({ content: `❌ ${parsed.error}`, flags: [MessageFlags.Ephemeral] });
          }
          const updated = rescheduleJob(id, parsed.runAtMs, interaction.guildId);
          const unix = Math.floor(updated.runAtMs / 1000);
          return interaction.reply({
            content: `⏰ Anuncio \`${id}\` (**${updated.state?.title || 'Sin título'}**) reprogramado para <t:${unix}:F> (<t:${unix}:R>).`,
            flags: [MessageFlags.Ephemeral]
          });
        }
        if (sub === 'publicar-ahora') {
          const id = interaction.options.getString('id', true).trim();
          const existing = getScheduled(id, interaction.guildId);
          if (!existing) {
            return interaction.reply({
              content: `❌ No encontré ningún anuncio programado con ID \`${id}\`.`,
              flags: [MessageFlags.Ephemeral]
            });
          }
          await interaction.deferReply({ flags: [MessageFlags.Ephemeral] });
          removeScheduled(id, interaction.guildId);
          const res = await publishAnnouncementToChannel(interaction.guild, existing.channelId, existing.state, existing.state?.lang || 'es');
          if (!res.ok) {
            return interaction.editReply({ content: res.error });
          }
          return interaction.editReply({
            content: `✅ Anuncio \`${id}\` publicado ahora en <#${res.channel.id}>! ([Ver mensaje](${res.sentMessage.url}))`
          });
        }
      }

      // 1.5 Type Change (legacy compatibility)
      if (interaction.isStringSelectMenu() && interaction.customId === 'db_type') {
        const state = getUserState(interaction.user.id, interaction.guildId);
        state.type = interaction.values[0];
        saveDrafts();
        return interaction.update({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // 1.6 Unified Style + Color Change
      if (interaction.isStringSelectMenu() && interaction.customId === 'db_style') {
        const state = getUserState(interaction.user.id, interaction.guildId);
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
        const state = getUserState(interaction.user.id, interaction.guildId);
        state.targetChannel = interaction.values[0];
        saveDrafts();
        return interaction.update({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // 4. Mention Change
      if (interaction.isStringSelectMenu() && interaction.customId === 'db_mention') {
        const state = getUserState(interaction.user.id, interaction.guildId);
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
        const state = getUserState(interaction.user.id, interaction.guildId);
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
        const state = getUserState(interaction.user.id, interaction.guildId);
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
        const state = getUserState(interaction.user.id, interaction.guildId);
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
        const state = getUserState(interaction.user.id, interaction.guildId);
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

      // 6. Template Change (custom or built-in)
      if (interaction.isStringSelectMenu() && interaction.customId === 'db_template') {
        const state = getUserState(interaction.user.id, interaction.guildId);
        const val = interaction.values[0];

        if (val.startsWith('custom:')) {
          const slug = val.slice('custom:'.length);
          const custom = getGuildTemplate(interaction.guildId, slug);
          if (custom) {
            state.title = custom.title;
            state.description = custom.description;
            state.type = custom.type;
            state.color = custom.color;
            state.themeName = custom.themeName;
            state.footer = custom.footer || null;
            state.fields = [...(custom.fields || [])];
            state.buttons = [...(custom.buttons || [])];
            state.url = state.buttons[0]?.url || null;
            state.buttonText = state.buttons[0]?.label || null;
            state.buttonUrl = state.buttons[0]?.url || null;
            state.reactions = [...(custom.reactions || [])];
            state.rsvpEnabled = Boolean(custom.rsvpEnabled);
            state.threadName = custom.threadName || null;
            state.templateName = `⭐ ${custom.name}`;
          }
        } else {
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
        const state = getUserState(interaction.user.id, interaction.guildId);
        return interaction.showModal(buildContentModal(state));
      }

      // 7.5 Templates & Format Button
      if (interaction.isButton() && interaction.customId === 'db_btn_format') {
        const state = getUserState(interaction.user.id, interaction.guildId);
        return interaction.update({ content: null, ...buildToolsView(state, interaction.guildId) });
      }

      // 7.6 Toggle RSVP Attendance Button
      if (interaction.isButton() && interaction.customId === 'db_btn_rsvp') {
        const state = getUserState(interaction.user.id, interaction.guildId);
        state.rsvpEnabled = !state.rsvpEnabled;
        saveDrafts();
        return interaction.update({ content: null, ...buildToolsView(state, interaction.guildId) });
      }

      // 7.7 Extras Modal (Reactions + Auto Thread)
      if (interaction.isButton() && interaction.customId === 'db_btn_extras') {
        const state = getUserState(interaction.user.id, interaction.guildId);
        const modal = new ModalBuilder().setCustomId('db_modal_extras').setTitle('Reacciones y Hilo');
        const reactInput = new TextInputBuilder()
          .setCustomId('reactions')
          .setLabel('Reacciones automáticas (ej: ✨ 💖 🎉)')
          .setPlaceholder('Deja vacío para quitar las reacciones')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setMaxLength(200);
        if (state.reactions?.length) reactInput.setValue(state.reactions.join(' '));

        const threadInput = new TextInputBuilder()
          .setCustomId('thread')
          .setLabel('Nombre del hilo de comentarios (opcional)')
          .setPlaceholder('Ej: 💬 Charla sobre el evento')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setMaxLength(100);
        if (state.threadName) threadInput.setValue(String(state.threadName).slice(0, 100));

        modal.addComponents(
          new ActionRowBuilder().addComponents(reactInput),
          new ActionRowBuilder().addComponents(threadInput)
        );
        return interaction.showModal(modal);
      }

      // 7.7b Extras Modal Submit
      if (interaction.isModalSubmit() && interaction.customId === 'db_modal_extras') {
        const state = getUserState(interaction.user.id, interaction.guildId);
        state.reactions = parseReactionsInput(interaction.fields.getTextInputValue('reactions'));
        state.threadName = (interaction.fields.getTextInputValue('thread') || '').trim().slice(0, 100) || null;
        saveDrafts();
        return interaction.update({ content: null, ...buildToolsView(state, interaction.guildId) });
      }

      // 7.8 Save Current Draft as Custom Template
      if (interaction.isButton() && interaction.customId === 'db_btn_save_template') {
        const state = getUserState(interaction.user.id, interaction.guildId);
        if (!state.title || !state.description) {
          return interaction.reply({
            content: '❌ Primero escribe un título y mensaje (botón **📝 Escribir**) antes de guardar la plantilla.',
            flags: [MessageFlags.Ephemeral]
          });
        }
        const modal = new ModalBuilder().setCustomId('db_modal_save_template').setTitle('Guardar como Plantilla');
        const nameInput = new TextInputBuilder()
          .setCustomId('name')
          .setLabel('Nombre de la plantilla')
          .setPlaceholder('Ej: Apertura Viernes')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(60);
        modal.addComponents(new ActionRowBuilder().addComponents(nameInput));
        return interaction.showModal(modal);
      }

      // 7.8b Save Template Modal Submit
      if (interaction.isModalSubmit() && interaction.customId === 'db_modal_save_template') {
        const state = getUserState(interaction.user.id, interaction.guildId);
        const name = interaction.fields.getTextInputValue('name').trim();
        const res = saveGuildTemplate(interaction.guildId, name, {
          title: state.title,
          description: state.description,
          type: state.type,
          color: state.color,
          themeName: state.themeName,
          footer: state.footer,
          fields: state.fields,
          buttons: state.buttons,
          reactions: state.reactions,
          rsvpEnabled: state.rsvpEnabled,
          threadName: state.threadName,
          updatedBy: interaction.user.id
        });
        if (!res.ok) {
          return interaction.reply({ content: `❌ ${res.error}`, flags: [MessageFlags.Ephemeral] });
        }
        return interaction.update({
          content: `✅ Plantilla **${res.template.name}** ${res.updated ? 'actualizada' : 'guardada'}. Ya aparece en el selector de abajo.`,
          ...buildToolsView(state, interaction.guildId)
        });
      }

      // Auto Format Button
      if (interaction.isButton() && interaction.customId === 'db_btn_auto_format') {
        const state = getUserState(interaction.user.id, interaction.guildId);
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
        const state = getUserState(interaction.user.id, interaction.guildId);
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
        if (await blockIfDisabled(interaction, 'scheduling')) return;
        const state = getUserState(interaction.user.id, interaction.guildId);
        if (!state.title || !state.description) {
          return interaction.showModal(buildContentModal(state));
        }
        const modal = new ModalBuilder().setCustomId('db_modal_schedule').setTitle('Programar Anuncio');
        const whenInput = new TextInputBuilder()
          .setCustomId('when')
          .setLabel(`¿Cuándo enviarlo? (Hora ${formatTzLabel(getTzOffset(interaction.guildId))})`)
          .setPlaceholder('Ej: 15m, 2h, 20:30 o 05/12/2026 20:00')
          .setStyle(TextInputStyle.Short)
          .setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(whenInput));
        return interaction.showModal(modal);
      }

      // Schedule Modal Submit
      if (interaction.isModalSubmit() && interaction.customId === 'db_modal_schedule') {
        if (await blockIfDisabled(interaction, 'scheduling')) return;
        const state = getUserState(interaction.user.id, interaction.guildId);
        const whenRaw = interaction.fields.getTextInputValue('when').trim();
        const parsed = parseScheduleTime(whenRaw, Date.now(), getTzOffset(interaction.guildId));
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
        const state = getUserState(interaction.user.id, interaction.guildId);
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
        const state = getUserState(interaction.user.id, interaction.guildId);
        return interaction.showModal(buildFieldsModal(state));
      }

      // Extra Fields Modal Submit
      if (interaction.isModalSubmit() && interaction.customId === 'db_modal_fields') {
        const state = getUserState(interaction.user.id, interaction.guildId);
        const fields = [];

        const f1_t = interaction.fields.getTextInputValue('f1_t').trim();
        let f1_v = interaction.fields.getTextInputValue('f1_v').trim();
        if (f1_t && f1_v) {
          f1_v = parseToDiscordTimestamp(f1_v, getTzOffset(interaction.guildId));
          fields.push({ name: f1_t, value: f1_v, inline: true });
        }

        const f2_t = interaction.fields.getTextInputValue('f2_t').trim();
        let f2_v = interaction.fields.getTextInputValue('f2_v').trim();
        if (f2_t && f2_v) {
          f2_v = parseToDiscordTimestamp(f2_v, getTzOffset(interaction.guildId));
          fields.push({ name: f2_t, value: f2_v, inline: true });
        }

        const btnParsed = parseButtonsInput(interaction.fields.getTextInputValue('btn'));
        state.fields = fields;
        state.url = btnParsed.url;
        state.buttonText = btnParsed.buttonText;
        state.buttonUrl = btnParsed.buttonUrl;
        state.buttons = btnParsed.buttons;
        saveDrafts();

        return interaction.update({
          embeds: getDashboardEmbeds(state, state.lang),
          components: buildDashboardComponents(state, state.lang, interaction.guild)
        });
      }

      // 9. Send Announcement Button
      if (interaction.isButton() && interaction.customId === 'db_btn_send') {
        const state = getUserState(interaction.user.id, interaction.guildId);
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
        const state = getUserState(interaction.user.id, interaction.guildId);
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

  keepAlive();
  client.login(config.token);
}

if (require.main === module) {
  startBot();
}

module.exports = {
  buildContentModal,
  buildFieldsModal,
  buildEditMessageModal,
  buildEditFieldsModal,
  buildEditPanelView,
  buildToolsView,
  buildDashboardComponents,
  buildEmbed,
  getDefaultState,
  getUserState,
  canUseAnnouncements,
  STYLE_PRESETS,
  resetDraftContent
};
