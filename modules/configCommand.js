// modules/configCommand.js
// Comando /config: configuración en vivo de Hoshizora Maid desde Discord.

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');
const config = require('../config');
const {
  FEATURES,
  MAX_STAFF_ROLES,
  getGuildSettings,
  updateGuildSettings,
  resetGuildSettings
} = require('../utils/settings');
const { DEFAULT_TZ_OFFSET_HOURS, parseReactionsInput } = require('../utils/formatting');

const DEFAULT_STYLE_KEY = 'promo';

function canManageConfig(interaction) {
  const perms = interaction.memberPermissions;
  return Boolean(perms && (perms.has(PermissionFlagsBits.Administrator) || perms.has(PermissionFlagsBits.ManageGuild)));
}

function formatTz(offset) {
  return `UTC${offset >= 0 ? '+' : ''}${offset}`;
}

function buildConfigView(settings, stylePresets = {}) {
  const fallback = ' *(por defecto)*';
  const annChannel = settings.announcementChannel
    ? `<#${settings.announcementChannel}>`
    : `<#${config.channels.announcements.hoshizora}>${fallback}`;
  const cmdChannel = settings.commandChannel
    ? `<#${settings.commandChannel}>`
    : `<#${config.channels.command}>${fallback}`;
  const staff = settings.staffRoles.length
    ? settings.staffRoles.map(id => `<@&${id}>`).join(' ')
    : 'Solo quien tenga **Gestionar mensajes** o **Admin**';
  const styleKey = settings.defaultStyle || DEFAULT_STYLE_KEY;
  const styleLabel = (stylePresets[styleKey]?.label || styleKey) + (settings.defaultStyle ? '' : fallback);
  const tz = settings.tzOffset ?? DEFAULT_TZ_OFFSET_HOURS;
  const features = Object.entries(FEATURES)
    .map(([key, f]) => `${settings.features[key] ? '🟢' : '🔴'} ${f.label} — ${f.description}`)
    .join('\n');

  const embed = new EmbedBuilder()
    .setColor(config.colors.stellar)
    .setTitle('⚙️ Configuración · Hoshizora Maid')
    .setDescription('Cambia estos valores con `/config canales`, `/config staff`, `/config predeterminados` o los botones de abajo.')
    .addFields(
      { name: '📢 Canal de anuncios', value: annChannel, inline: true },
      { name: '💬 Canal de comandos', value: cmdChannel, inline: true },
      { name: '🕒 Zona horaria', value: formatTz(tz) + (settings.tzOffset === null ? fallback : ''), inline: true },
      { name: '🛡️ Roles con acceso', value: staff.slice(0, 1024), inline: false },
      { name: '🔔 Mención por defecto', value: settings.defaultMention || '❌ Sin mención', inline: true },
      { name: '🎨 Estilo por defecto', value: styleLabel, inline: true },
      { name: '📣 Auto-publicar (Anuncios)', value: settings.autoCrosspost !== false ? '🟢 Activado' : '🔴 Desactivado', inline: true },
      { name: '✨ Reacciones por defecto', value: settings.defaultReactions?.length ? settings.defaultReactions.join(' ') : 'Ninguna', inline: true },
      { name: '✍️ Footer por defecto', value: (settings.footerText || `${config.bot.footerText}${fallback}`).slice(0, 1024), inline: false },
      { name: '🧩 Funciones', value: features, inline: false }
    )
    .setFooter({ text: '✦ Los cambios se aplican al instante · Pulsa un botón para activar/desactivar' })
    .setTimestamp();

  const toggleRow = new ActionRowBuilder().addComponents(
    Object.entries(FEATURES).map(([key, f]) =>
      new ButtonBuilder()
        .setCustomId(`cfg_toggle:${key}`)
        .setLabel(f.label.slice(0, 80))
        .setStyle(settings.features[key] ? ButtonStyle.Success : ButtonStyle.Secondary)
    )
  );

  return { embeds: [embed], components: [toggleRow] };
}

function parseMentionOption(mencion, rol) {
  if (rol) return `<@&${rol.id}>`;
  if (mencion === 'everyone') return '@everyone';
  if (mencion === 'here') return '@here';
  if (mencion === 'none') return null;
  return undefined;
}

/**
 * Maneja /config y sus botones. Devuelve true si la interacción era de /config.
 */
async function handleConfigInteraction(interaction, { stylePresets = {} } = {}) {
  const isCommand = interaction.isChatInputCommand?.() && interaction.commandName === 'config';
  const isButton = interaction.isButton?.() && interaction.customId.startsWith('cfg_toggle:');
  if (!isCommand && !isButton) return false;

  const ephemeral = { flags: [MessageFlags.Ephemeral] };

  if (!interaction.guildId) {
    await interaction.reply({ content: '❌ /config solo funciona dentro de un servidor.', ...ephemeral });
    return true;
  }
  if (!canManageConfig(interaction)) {
    await interaction.reply({ content: '❌ Necesitas el permiso **Gestionar servidor** para cambiar la configuración.', ...ephemeral });
    return true;
  }

  const guildId = interaction.guildId;

  if (isButton) {
    const key = interaction.customId.split(':')[1];
    if (!FEATURES[key]) {
      await interaction.reply({ content: '❌ Función desconocida.', ...ephemeral });
      return true;
    }
    const current = getGuildSettings(guildId);
    const updated = updateGuildSettings(guildId, { features: { [key]: !current.features[key] } });
    await interaction.update(buildConfigView(updated, stylePresets));
    return true;
  }

  const sub = interaction.options.getSubcommand();

  if (sub === 'ver') {
    await interaction.reply({ ...buildConfigView(getGuildSettings(guildId), stylePresets), ...ephemeral });
    return true;
  }

  if (sub === 'canales') {
    const anuncios = interaction.options.getChannel('anuncios');
    const comandos = interaction.options.getChannel('comandos');
    if (!anuncios && !comandos) {
      await interaction.reply({ content: 'ℹ️ Elige al menos un canal (`anuncios` o `comandos`).', ...ephemeral });
      return true;
    }
    const patch = {};
    if (anuncios) patch.announcementChannel = anuncios.id;
    if (comandos) patch.commandChannel = comandos.id;
    const updated = updateGuildSettings(guildId, patch);
    await interaction.reply({ content: '✅ Canales actualizados.', ...buildConfigView(updated, stylePresets), ...ephemeral });
    return true;
  }

  if (sub === 'staff') {
    const accion = interaction.options.getString('accion', true);
    const rol = interaction.options.getRole('rol');
    const current = getGuildSettings(guildId);
    let roles = [...current.staffRoles];
    let msg;

    if (accion === 'clear') {
      roles = [];
      msg = '🧹 Se quitaron todos los roles de staff. Solo quienes tengan **Gestionar mensajes** o **Admin** podrán anunciar.';
    } else {
      if (!rol) {
        await interaction.reply({ content: '❌ Indica el `rol` a agregar o quitar.', ...ephemeral });
        return true;
      }
      if (accion === 'add') {
        if (roles.includes(rol.id)) {
          msg = `ℹ️ <@&${rol.id}> ya tenía acceso.`;
        } else if (roles.length >= MAX_STAFF_ROLES) {
          await interaction.reply({ content: `❌ Máximo ${MAX_STAFF_ROLES} roles de staff.`, ...ephemeral });
          return true;
        } else {
          roles.push(rol.id);
          msg = `✅ <@&${rol.id}> ahora puede usar los comandos de anuncios.`;
        }
      } else {
        roles = roles.filter(id => id !== rol.id);
        msg = `➖ <@&${rol.id}> ya no tiene acceso por rol.`;
      }
    }

    const updated = updateGuildSettings(guildId, { staffRoles: roles });
    await interaction.reply({ content: msg, ...buildConfigView(updated, stylePresets), allowedMentions: { parse: [] }, ...ephemeral });
    return true;
  }

  if (sub === 'predeterminados') {
    const patch = {};
    const mention = parseMentionOption(interaction.options.getString('mencion'), interaction.options.getRole('rol'));
    if (mention !== undefined) patch.defaultMention = mention;

    const estilo = interaction.options.getString('estilo');
    if (estilo) patch.defaultStyle = estilo;

    const footer = interaction.options.getString('footer');
    if (footer !== null) {
      const clean = footer.trim();
      patch.footerText = !clean || /^(ninguno|none|-)$/i.test(clean) ? null : clean.slice(0, 2048);
    }

    const tz = interaction.options.getInteger('zona_horaria');
    if (tz !== null) patch.tzOffset = tz;

    const reacciones = interaction.options.getString('reacciones');
    if (reacciones !== null) {
      patch.defaultReactions = parseReactionsInput(reacciones);
    }

    const autoPublicar = interaction.options.getBoolean('auto_publicar');
    if (autoPublicar !== null) {
      patch.autoCrosspost = autoPublicar;
    }

    if (Object.keys(patch).length === 0) {
      await interaction.reply({ content: 'ℹ️ No cambiaste nada. Elige al menos una opción.', ...ephemeral });
      return true;
    }
    const updated = updateGuildSettings(guildId, patch);
    await interaction.reply({
      content: '✅ Valores por defecto actualizados. Se aplican a los **nuevos** borradores (usa ❌ Cerrar en /hz para reiniciar tu borrador actual).',
      ...buildConfigView(updated, stylePresets),
      allowedMentions: { parse: [] },
      ...ephemeral
    });
    return true;
  }

  if (sub === 'funciones') {
    const key = interaction.options.getString('funcion', true);
    const activa = interaction.options.getBoolean('activa', true);
    if (!FEATURES[key]) {
      await interaction.reply({ content: '❌ Función desconocida.', ...ephemeral });
      return true;
    }
    const updated = updateGuildSettings(guildId, { features: { [key]: activa } });
    await interaction.reply({
      content: `${activa ? '🟢' : '🔴'} **${FEATURES[key].label}** ${activa ? 'activada' : 'desactivada'}.`,
      ...buildConfigView(updated, stylePresets),
      ...ephemeral
    });
    return true;
  }

  if (sub === 'restablecer') {
    if (!interaction.options.getBoolean('confirmar', true)) {
      await interaction.reply({ content: 'ℹ️ Cancelado. Usa `confirmar: True` para restablecer.', ...ephemeral });
      return true;
    }
    const fresh = resetGuildSettings(guildId);
    await interaction.reply({ content: '♻️ Configuración restablecida a los valores originales.', ...buildConfigView(fresh, stylePresets), ...ephemeral });
    return true;
  }

  return false;
}

module.exports = {
  DEFAULT_STYLE_KEY,
  canManageConfig,
  buildConfigView,
  handleConfigInteraction
};
