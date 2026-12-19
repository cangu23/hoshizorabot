// modules/rsvpHandler.js
// Botones interactivos de asistencia (RSVP) en anuncios publicados.

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags
} = require('discord.js');
const config = require('../config');
const { CHOICES, getRsvp, toggleRsvp } = require('../utils/rsvp');

const RSVP_PREFIX = 'rsvp:';

function isRsvpRow(row) {
  const comps = row?.components || [];
  return comps.some(c => {
    const id = c?.customId || c?.custom_id || c?.data?.custom_id || '';
    return typeof id === 'string' && id.startsWith(RSVP_PREFIX);
  });
}

function buildRsvpRow(entry = null) {
  const yesCount = Array.isArray(entry?.yes) ? entry.yes.length : 0;
  const maybeCount = Array.isArray(entry?.maybe) ? entry.maybe.length : 0;
  const noCount = Array.isArray(entry?.no) ? entry.no.length : 0;

  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${RSVP_PREFIX}yes`)
      .setLabel(`✅ Asistiré (${yesCount})`)
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`${RSVP_PREFIX}maybe`)
      .setLabel(`🤔 Tal vez (${maybeCount})`)
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`${RSVP_PREFIX}no`)
      .setLabel(`❌ No puedo (${noCount})`)
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${RSVP_PREFIX}list`)
      .setLabel('👥 Ver lista')
      .setStyle(ButtonStyle.Secondary)
  );
}

function formatMentionList(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return '— *Nadie aún*';
  const lines = [];
  let len = 0;
  for (let i = 0; i < ids.length; i++) {
    const mention = `<@${ids[i]}>`;
    const reserve = 24;
    if (len + mention.length + 1 > 1024 - reserve) {
      lines.push(`…y **+${ids.length - i}** más`);
      break;
    }
    lines.push(mention);
    len += mention.length + 1;
  }
  return lines.join('\n');
}

/**
 * Maneja pulsaciones en botones rsvp:yes | rsvp:maybe | rsvp:no | rsvp:list.
 * Devuelve true si la interacción pertenecía al sistema RSVP.
 */
async function handleRsvpInteraction(interaction, store = null) {
  if (!interaction.isButton?.() || !interaction.customId?.startsWith(RSVP_PREFIX)) {
    return false;
  }

  const action = interaction.customId.slice(RSVP_PREFIX.length);
  const message = interaction.message;
  const msgId = message?.id;
  const getFn = store ? id => store.get(id) : getRsvp;
  const toggleFn = store ? (id, uid, choice, meta) => store.toggle(id, uid, choice, meta) : toggleRsvp;

  if (action === 'list') {
    const entry = getFn(msgId) || { title: message?.embeds?.[0]?.title || 'Anuncio', yes: [], maybe: [], no: [] };
    const embed = new EmbedBuilder()
      .setColor(config.colors.stellar)
      .setTitle('🎟️ Lista de Asistencia')
      .setDescription(`**${entry.title || message?.embeds?.[0]?.title || 'Anuncio'}**`)
      .addFields(
        { name: `✅ Asistirán (${entry.yes.length})`, value: formatMentionList(entry.yes), inline: true },
        { name: `🤔 Tal vez (${entry.maybe.length})`, value: formatMentionList(entry.maybe), inline: true },
        { name: `❌ No pueden (${entry.no.length})`, value: formatMentionList(entry.no), inline: true }
      )
      .setFooter({ text: '✦ Hoshizora Maid · Pulsa los botones del anuncio para cambiar tu respuesta' })
      .setTimestamp();

    await interaction.reply({
      embeds: [embed],
      allowedMentions: { parse: [] },
      flags: [MessageFlags.Ephemeral]
    });
    return true;
  }

  if (!CHOICES.includes(action)) {
    return false;
  }

  const { entry } = toggleFn(msgId, interaction.user.id, action, {
    guildId: interaction.guildId,
    channelId: interaction.channelId,
    title: message?.embeds?.[0]?.title || 'Anuncio'
  });

  const existingRows = Array.isArray(message?.components) ? message.components : [];
  let replaced = false;
  const newRows = existingRows.map(row => {
    if (isRsvpRow(row)) {
      replaced = true;
      return buildRsvpRow(entry);
    }
    return ActionRowBuilder.from(row);
  });
  if (!replaced) {
    newRows.push(buildRsvpRow(entry));
  }

  await interaction.update({ components: newRows });
  return true;
}

module.exports = {
  RSVP_PREFIX,
  isRsvpRow,
  buildRsvpRow,
  handleRsvpInteraction
};
