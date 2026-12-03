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
  MessageFlags
} = require('discord.js');
const config = require('./config');
const { commands } = require('./deploy-commands');
const embedBuilder = require('./utils/embedBuilder');
const { texts } = require('./utils/embedBuilder');
const keepAlive = require('./keepAlive');
const { registerAgentWorker } = require('./modules/agentWorker');

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMembers]
});

const fs = require('fs');
const path = require('path');
const DRAFTS_FILE = path.join(__dirname, 'drafts.json');

// User State Map for Dashboard V2
const userState = new Map();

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

client.once(Events.ClientReady, async c => {
  console.log(`✅ Bot listo! Conectado como ${c.user.tag}`);
  c.user.setActivity('📢 /hz · Anuncios del Gremio', { type: ActivityType.Watching });
  loadDrafts();
  try {
    const { REST, Routes } = require('discord.js');
    const rest = new REST({ version: '10' }).setToken(config.token);
    await rest.put(Routes.applicationCommands(config.clientId), {
      body: commands
    });
    console.log('✅ Comandos registrados (/hz, /anuncio)!');
  } catch (error) {
    console.error('Error comandos:', error.message);
  }
});

function getDefaultState(userId) {
  return {
    lang: 'es',
    targetChannel: config.channels.announcements.hoshizora,
    mention: '@everyone',
    color: config.colors.primary,
    themeName: '🔵 Azul',
    type: 'promotional',
    title: '',
    description: '',
    image: null,
    thumbnail: null,
    footer: null,
    url: null,
    fields: [],
    templateName: 'Ninguna'
  };
}

function parseToDiscordTimestamp(input) {
  if (!input) return input;
  const str = input.trim();

  // If input is already in Discord timestamp format <t:12345:F>
  if (/<t:\d+:[a-zA-Z]>/.test(str)) {
    return str;
  }

  // Match DD/MM/YYYY HH:MM or DD/MM/YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10) - 1;
    const year = parseInt(dmyMatch[3], 10);
    const hour = dmyMatch[4] ? parseInt(dmyMatch[4], 10) : 0;
    const min = dmyMatch[5] ? parseInt(dmyMatch[5], 10) : 0;
    const sec = dmyMatch[6] ? parseInt(dmyMatch[6], 10) : 0;

    const date = new Date(year, month, day, hour, min, sec);
    if (!isNaN(date.getTime())) {
      const unix = Math.floor(date.getTime() / 1000);
      return `<t:${unix}:F> • <t:${unix}:R>`;
    }
  }

  // Match YYYY-MM-DD HH:MM or YYYY-MM-DD
  const ymdMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10) - 1;
    const day = parseInt(ymdMatch[3], 10);
    const hour = ymdMatch[4] ? parseInt(ymdMatch[4], 10) : 0;
    const min = ymdMatch[5] ? parseInt(ymdMatch[5], 10) : 0;
    const sec = ymdMatch[6] ? parseInt(ymdMatch[6], 10) : 0;

    const date = new Date(year, month, day, hour, min, sec);
    if (!isNaN(date.getTime())) {
      const unix = Math.floor(date.getTime() / 1000);
      return `<t:${unix}:F> • <t:${unix}:R>`;
    }
  }

  return str;
}

function autoFormatMarkdown(text) {
  if (!text) return text;
  let formatted = text;

  const keywords = ['Atención', 'Importante', 'Fecha', 'Hora', 'Lugar', 'Canal', 'Premios', 'Recompensas', 'Reglas', 'Requisitos', 'Staff', 'Nota', 'Aviso', 'Sorteo', 'Evento'];
  keywords.forEach(word => {
    // Matches the word only if NOT already surrounded by ** (avoids ****word****)
    const regex = new RegExp(`(?<!\\*\\*)\\b(${word})\\b(?!\\*\\*)`, 'gi');
    formatted = formatted.replace(regex, '**$1**');
  });

  return formatted;
}

function getUserState(userId) {
  if (!userState.has(userId)) {
    userState.set(userId, getDefaultState(userId));
  }
  return userState.get(userId);
}

function buildEmbed(data, lang) {
    const o = {
    title: data.title || 'Título del Anuncio',
    description: data.description || 'Descripción del anuncio...',
    image: data.image,
    thumbnail: data.thumbnail,
    url: data.url,
    footer: data.footer,
    fields: data.fields || [],
    color: data.color,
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

  if (guild && typeof channel.permissionsFor === 'function') {
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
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

  // Check if mentioning a specific role that is not mentionable and temporarily toggle it
  let targetRole = null;
  let toggledMentionable = false;
  if (state.mention && state.mention.startsWith('<@&') && guild) {
    const roleId = state.mention.replace(/[<@&>]/g, '');
    try {
      targetRole = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId);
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
  // 1. Type Select
  const typeSelect = new StringSelectMenuBuilder()
    .setCustomId('db_type')
    .setPlaceholder('📌 Seleccionar Tipo de Anuncio...')
    .addOptions([
      { label: '🎯 Promocional', description: 'Anuncios promocionales y publicitarios', value: 'promotional', default: state.type === 'promotional' },
      { label: '🎪 Evento', description: 'Eventos de gremio, torneos o reuniones', value: 'event', default: state.type === 'event' },
      { label: '📋 Noticias', description: 'Noticias, actualizaciones e información del staff', value: 'news', default: state.type === 'news' },
      { label: '⭐ Especial', description: 'Anuncios especiales de alta importancia', value: 'special', default: state.type === 'special' }
    ]);

  // 2. Native Channel Select (permite elegir CUALQUIER canal de texto o anuncios del servidor)
  const channelSelect = new ChannelSelectMenuBuilder()
    .setCustomId('db_channel')
    .setPlaceholder('📢 Seleccionar Canal Destino...')
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    .setMinValues(1)
    .setMaxValues(1);
  if (guild && state.targetChannel && guild.channels.cache.has(state.targetChannel)) {
    const ch = guild.channels.cache.get(state.targetChannel);
    if (ch && (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement)) {
      channelSelect.setDefaultChannels(state.targetChannel);
    }
  }

  // 3. Mention Select
  const mentionSelect = new StringSelectMenuBuilder()
    .setCustomId('db_mention')
    .setPlaceholder('🔔 Seleccionar Mención...')
    .addOptions([
      { label: '📢 @everyone', description: 'Notificar a todos los miembros', value: 'everyone', default: state.mention === '@everyone' },
      { label: '🔔 @here', description: 'Notificar a miembros conectados', value: 'here', default: state.mention === '@here' },
      { label: '🎭 Mencionar Rol del Servidor', description: 'Seleccionar un rol de la lista', value: 'role', default: state.mention != null && state.mention.startsWith('<@&') },
      { label: '❌ Sin Mención', description: 'Sin pings', value: 'none', default: state.mention === null }
    ]);

  // 4. Theme / Color Select
  const themeSelect = new StringSelectMenuBuilder()
    .setCustomId('db_theme')
    .setPlaceholder('🎨 Seleccionar Color...')
    .addOptions([
      { label: '🔵 Azul', value: 'blue' },
      { label: '🔴 Rojo', value: 'red' },
      { label: '🟢 Verde', value: 'green' },
      { label: '🟡 Amarillo', value: 'yellow' },
      { label: '🟣 Morado', value: 'purple' },
      { label: '💗 Rosa', value: 'pink' },
      { label: '🟠 Naranja', value: 'orange' },
      { label: '⚪ Blanco', value: 'white' },
      { label: '🖤 Negro', value: 'black' },
      { label: '🎨 Código HEX Personalizado', description: 'Ingresar código HEX de color (#00D4FF)', value: 'custom_hex' }
    ]);

  // 5. Action Control Buttons
  const buttonsRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('db_btn_redact').setLabel('📝 Redactar').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('db_btn_format').setLabel('🎨 Formato Pro').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('db_btn_fields').setLabel('📌 Campos / URL').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('db_btn_send').setLabel('📤 Publicar').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('db_btn_cancel').setLabel('❌ Cancelar').setStyle(ButtonStyle.Danger)
  );

  return [
    new ActionRowBuilder().addComponents(typeSelect),
    new ActionRowBuilder().addComponents(channelSelect),
    new ActionRowBuilder().addComponents(mentionSelect),
    new ActionRowBuilder().addComponents(themeSelect),
    buttonsRow
  ];
}

function getDashboardEmbeds(state, lang = 'es') {
  const embeds = [embedBuilder.createDashboard(state, lang)];
  if (state.title || state.description) {
    embeds.push(buildEmbed(state, lang));
  }
  return embeds;
}

// Discord limita los Modals a un MÁXIMO de 5 ActionRows.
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

client.on(Events.InteractionCreate, async interaction => {
  try {
    // 1. Slash command /hz (Panel interactivo completo)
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

    // 1.2 Slash command /anuncio (Publicación directa rápida)
    if (interaction.isChatInputCommand() && interaction.commandName === 'anuncio') {
      if (!canUseAnnouncements(interaction)) {
        return interaction.reply({
          content: '❌ No tienes permisos para publicar anuncios.',
          flags: [MessageFlags.Ephemeral]
        });
      }
      await interaction.deferReply({ flags: [MessageFlags.Ephemeral] });

      const titulo = interaction.options.getString('titulo', true);
      const mensajeRaw = interaction.options.getString('mensaje', true);
      const mensaje = mensajeRaw.replace(/\\n/g, '\n');
      const canalOpt = interaction.options.getChannel('canal');
      const mencionOpt = interaction.options.getString('mencion');
      const tipoOpt = interaction.options.getString('tipo') || 'promotional';
      const imagenOpt = interaction.options.getString('imagen');
      const miniaturaOpt = interaction.options.getString('miniatura');
      const footerOpt = interaction.options.getString('footer');

      const targetChannelId = canalOpt
        ? canalOpt.id
        : resolveDefaultChannelId(interaction.guild, interaction.channelId);

      let mention = null;
      if (mencionOpt === 'everyone') mention = '@everyone';
      else if (mencionOpt === 'here') mention = '@here';

      const payloadState = {
        lang: 'es',
        type: tipoOpt,
        title: titulo,
        description: mensaje,
        mention,
        image: imagenOpt ? imagenOpt.trim() : null,
        thumbnail: miniaturaOpt ? miniaturaOpt.trim() : null,
        footer: footerOpt ? footerOpt.trim() : null,
        url: null,
        fields: [],
        color: config.colors.primary
      };

      const res = await publishAnnouncementToChannel(interaction.guild, targetChannelId, payloadState, 'es');
      if (!res.ok) {
        return interaction.editReply({ content: res.error });
      }
      return interaction.editReply({
        content: `✅ ¡Anuncio publicado en <#${res.channel.id}>! ([Ver mensaje](${res.sentMessage.url}))`
      });
    }

    // 1.5 Type Change
    if (interaction.isStringSelectMenu() && interaction.customId === 'db_type') {
      const state = getUserState(interaction.user.id);
      state.type = interaction.values[0];
      saveDrafts();
      return interaction.update({
        embeds: getDashboardEmbeds(state, state.lang),
        components: buildDashboardComponents(state, state.lang, interaction.guild)
      });
    }

    // 2. Language Change
    if (interaction.isStringSelectMenu() && interaction.customId === 'db_lang') {
      const state = getUserState(interaction.user.id);
      state.lang = interaction.values[0];
      saveDrafts();
      return interaction.update({
        embeds: getDashboardEmbeds(state, state.lang),
        components: buildDashboardComponents(state, state.lang, interaction.guild)
      });
    }

    // 3. Channel Change (soporta ChannelSelectMenu y StringSelectMenu)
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
        await interaction.deferUpdate();
        const allRoles = await interaction.guild.roles.fetch();
        const validRoles = Array.from(allRoles.values())
          .filter(r => r.name !== '@everyone')
          .sort((a, b) => b.position - a.position);

        const roleOptions = validRoles.slice(0, 24).map(r => ({
          label: r.name.length > 100 ? r.name.substring(0, 97) + '...' : r.name,
          description: `Mencionar al grupo @${r.name.substring(0, 80)}`,
          value: r.id
        }));

        roleOptions.push({
          label: '🔍 Buscar o escribir nombre de rol...',
          description: 'Buscar un rol manualmente',
          value: 'search_role'
        });

        const roleSelect = new StringSelectMenuBuilder()
          .setCustomId('db_role_select')
          .setPlaceholder('Selecciona el rol del servidor...')
          .addOptions(roleOptions);

        return interaction.editReply({
          embeds: getDashboardEmbeds(state, state.lang),
          components: [new ActionRowBuilder().addComponents(roleSelect)]
        });
      }

      saveDrafts();
      return interaction.update({
        embeds: getDashboardEmbeds(state, state.lang),
        components: buildDashboardComponents(state, state.lang, interaction.guild)
      });
    }

    // Role Selection
    if (interaction.isStringSelectMenu() && interaction.customId === 'db_role_select') {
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
        if (found) {
          state.mention = `<@&${found.id}>`;
        } else {
          state.mention = `@${query}`;
        }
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
        const input = new TextInputBuilder().setCustomId('hex').setLabel('Código de Color HEX').setPlaceholder('#FF007F o #00D4FF').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(7);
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
      }

      saveDrafts();
      return interaction.update({
        embeds: getDashboardEmbeds(state, state.lang),
        components: buildDashboardComponents(state, state.lang, interaction.guild)
      });
    }

    // 7. Redact Content Button -> Must show modal directly (NO defer)
    if (interaction.isButton() && interaction.customId === 'db_btn_redact') {
      const state = getUserState(interaction.user.id);
      return interaction.showModal(buildContentModal(state, state.lang));
    }

    // 7.5 Format Pro Button
    if (interaction.isButton() && interaction.customId === 'db_btn_format') {
      const state = getUserState(interaction.user.id);
      const { EmbedBuilder } = require('discord.js');
      
      const formatEmbed = new EmbedBuilder()
        .setColor(config.colors.primary)
        .setTitle('🎨 Guía & Herramientas de Formato Profesional (Markdown)')
        .setDescription('Usa estos estilos en **📝 Redactar** para crear anuncios espectaculares:')
        .addFields(
          { name: '✨ Negrita', value: '`**Texto en negrita**` -> **Texto en negrita**', inline: true },
          { name: '✒️ Cursiva', value: '`*Texto en cursiva*` -> *Texto en cursiva*', inline: true },
          { name: '📑 Subrayado', value: '`__Texto subrayado__` -> __Texto subrayado__', inline: true },
          { name: '📌 Encabezados', value: '`# Título Grande` | `## Título Mediano`', inline: true },
          { name: '💬 Cita Destacada', value: '`> Texto en cita elegante`', inline: true },
          { name: '📦 Bloque Oscuro', value: '`` `Texto en caja` `` o ````texto````', inline: true },
          { name: '• Listas', value: '`• Punto 1` | `• Punto 2`', inline: true }
        )
        .setFooter({ text: '💡 Presiona "Auto-Formatear Negritas" abajo para detectar y resaltar palabras clave automáticamente' });

      const formatRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('db_btn_auto_format').setLabel('✨ Auto-Formatear Negritas').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('db_btn_return').setLabel('🔙 Volver al Panel').setStyle(ButtonStyle.Secondary)
      );

      return interaction.update({
        content: null,
        embeds: [formatEmbed],
        components: [formatRow]
      });
    }

    // Auto Format Button
    if (interaction.isButton() && interaction.customId === 'db_btn_auto_format') {
      const state = getUserState(interaction.user.id);
      if (state.description) {
        state.description = autoFormatMarkdown(state.description);
      }
      if (state.title) {
        state.title = autoFormatMarkdown(state.title);
      }
      saveDrafts();

      return interaction.update({
        content: null,
        embeds: getDashboardEmbeds(state, state.lang),
        components: buildDashboardComponents(state, state.lang, interaction.guild)
      });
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

    // 8. Extra Fields + URL Button -> Must show modal directly (NO defer, máx 5 rows)
    if (interaction.isButton() && interaction.customId === 'db_btn_fields') {
      const state = getUserState(interaction.user.id);
      const modal = new ModalBuilder().setCustomId('db_modal_fields').setTitle('Campos Extra y Enlace');

      const f1_name = state.fields[0] ? String(state.fields[0].name).slice(0, 256) : '';
      const f1_val = state.fields[0] ? String(state.fields[0].value).slice(0, 1024) : '';
      const f2_name = state.fields[1] ? String(state.fields[1].name).slice(0, 256) : '';
      const f2_val = state.fields[1] ? String(state.fields[1].value).slice(0, 1024) : '';

      const f1t = new TextInputBuilder().setCustomId('f1_t').setLabel('Campo 1 - Nombre (ej: 📅 Fecha & Hora)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(256);
      if (f1_name) f1t.setValue(f1_name);

      const f1v = new TextInputBuilder().setCustomId('f1_v').setLabel('Campo 1 - Valor (ej: 12/09/2026 20:00)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(1024);
      if (f1_val) f1v.setValue(f1_val);

      const f2t = new TextInputBuilder().setCustomId('f2_t').setLabel('Campo 2 - Nombre (ej: 📍 Lugar)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(256);
      if (f2_name) f2t.setValue(f2_name);

      const f2v = new TextInputBuilder().setCustomId('f2_v').setLabel('Campo 2 - Valor (ej: Voz Principal)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(1024);
      if (f2_val) f2v.setValue(f2_val);

      const urlInput = new TextInputBuilder().setCustomId('url').setLabel('URL Enlace en el Título (opcional)').setPlaceholder('https://ejemplo.com').setStyle(TextInputStyle.Short).setRequired(false);
      if (state.url) urlInput.setValue(String(state.url).slice(0, 4000));

      modal.addComponents(
        new ActionRowBuilder().addComponents(f1t),
        new ActionRowBuilder().addComponents(f1v),
        new ActionRowBuilder().addComponents(f2t),
        new ActionRowBuilder().addComponents(f2v),
        new ActionRowBuilder().addComponents(urlInput)
      );

      return interaction.showModal(modal);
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

      state.fields = fields;
      state.url = (interaction.fields.getTextInputValue('url') || '').trim() || null;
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

      // Save values before reset for the success embed
      const usedMention = state.mention;
      const usedThemeName = state.themeName;

      // Reset content draft so future /hz or return starts 100% fresh!
      state.title = '';
      state.description = '';
      state.url = null;
      state.image = null;
      state.thumbnail = null;
      state.footer = null;
      state.fields = [];
      state.templateName = 'Ninguna';
      saveDrafts();

      // Build Success Embed
      const { EmbedBuilder } = require('discord.js');
      const successEmbed = new EmbedBuilder()
        .setColor(config.colors.success)
        .setTitle('🎉 ¡Anuncio Publicado Exitosamente!')
        .setDescription(`Tu anuncio ha sido enviado y publicado correctamente en <#${res.channel.id}>.\n🔗 [Ir al anuncio](${res.sentMessage.url})`)
        .addFields(
          { name: '📢 Canal Destino', value: `<#${res.channel.id}>`, inline: true },
          { name: '🔔 Mención Utilizada', value: usedMention || 'Sin mención', inline: true },
          { name: '🎨 Tema / Color', value: usedThemeName || '🔵 Azul', inline: true }
        )
        .setFooter({ text: '✨ Presiona el botón abajo si deseas volver al panel de control para editar o publicar otro' })
        .setTimestamp();

      const returnRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('db_btn_return').setLabel('✨ Volver al Panel de Control / Editar').setStyle(ButtonStyle.Primary)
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
        content: '❌ **Sesión del Panel de Control cancelada.**',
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

// Worker del protocolo CHRISTEND-AGENT v1: recibe órdenes de Christend
registerAgentWorker(client, buildEmbed);

// Error Prevention Listeners
process.on('unhandledRejection', error => {
  console.error('Unhandled promise rejection:', error);
});

process.on('uncaughtException', error => {
  console.error('Uncaught exception:', error);
});

client.on(Events.Error, error => console.error('Error cliente:', error.message));

// Iniciar keep-alive HTTP server para mantener el bot activo en Render
keepAlive();

client.login(config.token);
