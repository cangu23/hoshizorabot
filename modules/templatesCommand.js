// modules/templatesCommand.js
// Comando /plantillas: gestiona plantillas personalizadas por servidor desde Discord.

const { EmbedBuilder, MessageFlags } = require('discord.js');
const config = require('../config');
const {
  MAX_TEMPLATES_PER_GUILD,
  listGuildTemplates,
  saveGuildTemplate,
  deleteGuildTemplate
} = require('../utils/templates');
const { parseReactionsInput } = require('../utils/formatting');

/**
 * Maneja /plantillas ver | guardar | eliminar.
 * Devuelve true si la interacción era de /plantillas.
 */
async function handleTemplatesInteraction(interaction, { canUseAnnouncements, getUserState, stylePresets = {} }) {
  if (!interaction.isChatInputCommand?.() || interaction.commandName !== 'plantillas') {
    return false;
  }

  const ephemeral = { flags: [MessageFlags.Ephemeral] };
  if (!interaction.guildId) {
    await interaction.reply({ content: '❌ /plantillas solo funciona dentro de un servidor.', ...ephemeral });
    return true;
  }
  if (!canUseAnnouncements(interaction)) {
    await interaction.reply({ content: '❌ No tienes permisos para gestionar plantillas.', ...ephemeral });
    return true;
  }

  const guildId = interaction.guildId;
  const sub = interaction.options.getSubcommand();

  if (sub === 'ver') {
    const custom = listGuildTemplates(guildId);
    const builtins = Object.entries(config.templates || {});

    const customLines = custom.length > 0
      ? custom.map(t => {
          const flags = [];
          if (t.rsvpEnabled) flags.push('🎟️');
          if (t.reactions?.length) flags.push(t.reactions.join(''));
          const extra = flags.length ? ` (${flags.join(' ')})` : '';
          return `• ⭐ **${t.name}** \`${t.slug}\` — ${t.title.slice(0, 50)}${extra}`;
        }).join('\n')
      : '*Aún no hay plantillas personalizadas. Usa `/plantillas guardar` o el botón **💾 Guardar Plantilla** dentro de `/hz`.*';

    const builtinLines = builtins
      .map(([key, t]) => `• \`${key}\` — ${t.title}`)
      .join('\n');

    const embed = new EmbedBuilder()
      .setColor(config.colors.stellar)
      .setTitle('📑 Plantillas de Anuncios')
      .addFields(
        { name: `⭐ Personalizadas (${custom.length}/${MAX_TEMPLATES_PER_GUILD})`, value: customLines.slice(0, 1024), inline: false },
        { name: '📦 Incluidas de fábrica', value: builtinLines.slice(0, 1024) || '—', inline: false }
      )
      .setFooter({ text: '✦ Cárgalas desde /hz → ✨ Más Opciones → Cargar una Plantilla' })
      .setTimestamp();

    await interaction.reply({ embeds: [embed], ...ephemeral });
    return true;
  }

  if (sub === 'guardar') {
    const nombre = interaction.options.getString('nombre', true).trim();
    const titulo = interaction.options.getString('titulo');
    const mensaje = interaction.options.getString('mensaje');
    const estilo = interaction.options.getString('estilo');
    const footer = interaction.options.getString('footer');
    const reaccionesRaw = interaction.options.getString('reacciones');
    const asistencia = interaction.options.getBoolean('asistencia');

    let payload;
    if (titulo !== null || mensaje !== null) {
      if (!titulo || !mensaje) {
        await interaction.reply({
          content: '❌ Si indicas `titulo` o `mensaje`, indica ambos — o deja los dos vacíos para guardar tu borrador actual de `/hz`.',
          ...ephemeral
        });
        return true;
      }
      const preset = (estilo && stylePresets[estilo]) || stylePresets.promo || {};
      payload = {
        title: titulo,
        description: mensaje.replace(/\\n/g, '\n'),
        type: preset.type || 'promotional',
        color: preset.color || config.colors.stellar,
        themeName: preset.themeName || '✦ Violeta Estelar',
        footer: footer ? footer.trim() : null,
        fields: [],
        buttons: [],
        reactions: reaccionesRaw !== null ? parseReactionsInput(reaccionesRaw) : [],
        rsvpEnabled: Boolean(asistencia),
        threadName: null,
        updatedBy: interaction.user.id
      };
    } else {
      const state = getUserState(interaction.user.id, guildId);
      if (!state?.title || !state?.description) {
        await interaction.reply({
          content: '❌ No tienes un borrador activo en `/hz`. Escribe uno primero o pasa `titulo` y `mensaje` en este comando.',
          ...ephemeral
        });
        return true;
      }
      const preset = estilo && stylePresets[estilo];
      payload = {
        title: state.title,
        description: state.description,
        type: preset?.type || state.type,
        color: preset?.color || state.color,
        themeName: preset?.themeName || state.themeName,
        footer: footer !== null ? footer.trim() || null : state.footer,
        fields: state.fields || [],
        buttons: state.buttons || [],
        reactions: reaccionesRaw !== null ? parseReactionsInput(reaccionesRaw) : (state.reactions || []),
        rsvpEnabled: asistencia !== null ? Boolean(asistencia) : Boolean(state.rsvpEnabled),
        threadName: state.threadName || null,
        updatedBy: interaction.user.id
      };
    }

    const res = saveGuildTemplate(guildId, nombre, payload);
    if (!res.ok) {
      await interaction.reply({ content: `❌ ${res.error}`, ...ephemeral });
      return true;
    }

    await interaction.reply({
      content: res.updated
        ? `✅ Plantilla **${res.template.name}** actualizada. Ya está disponible en \`/hz → ✨ Más Opciones\`.`
        : `✅ Plantilla **${res.template.name}** creada (\`${res.template.slug}\`). Ya puedes cargarla desde \`/hz → ✨ Más Opciones\`.`,
      ...ephemeral
    });
    return true;
  }

  if (sub === 'eliminar') {
    const nombre = interaction.options.getString('nombre', true).trim();
    const removed = deleteGuildTemplate(guildId, nombre);
    if (!removed) {
      await interaction.reply({ content: `❌ No encontré ninguna plantilla llamada **${nombre}**. Usa \`/plantillas ver\`.`, ...ephemeral });
      return true;
    }
    await interaction.reply({ content: `🗑️ Plantilla **${removed.name}** eliminada.`, ...ephemeral });
    return true;
  }

  return false;
}

module.exports = {
  handleTemplatesInteraction
};
