const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config');
const { isValidHttpUrl } = require('./formatting');

const texts = {
  es: {
    panelTitle: '📢 Panel de Anuncios Hoshizora',
    panelDescription: 'Centro profesional de anuncios del Gremio Estelar:',
    promotional: { name: '🎯 Promocional', desc: 'Anuncios promocionales con visuales llamativos' },
    event: { name: '🎪 Evento', desc: 'Anuncia próximos eventos con todos los detalles' },
    news: { name: '📋 Noticias', desc: 'Comparte noticias y comunicados oficiales' },
    special: { name: '⭐ Especial', desc: 'Anuncios especiales de alta importancia' },
    footer: '✦ Selecciona las opciones de abajo para personalizar tu anuncio',
    promoFooter: '✦ Anuncio Promocional · Gremio Estelar',
    eventFooter: '✦ Evento Oficial · Gremio Estelar',
    newsFooter: '✦ Noticias del Gremio · Hoshizora',
    specialFooter: '✦ Comunicado Especial · Hoshizora Maid',
    defaultFooter: '✦ Hoshizora Maid · Gremio Estelar'
  },
  en: {
    panelTitle: '📢 Hoshizora Announcement Panel',
    panelDescription: 'Professional Announcement Center:',
    promotional: { name: '🎯 Promotional', desc: 'Eye-catching promotional announcements' },
    event: { name: '🎪 Event', desc: 'Announce upcoming events with all details' },
    news: { name: '📋 News', desc: 'Share news and updates professionally' },
    special: { name: '⭐ Special', desc: 'Premium special announcements' },
    footer: '✦ Click the menus below to customize your announcement',
    promoFooter: '✦ Promotional Announcement',
    eventFooter: '✦ Official Event',
    newsFooter: '✦ Guild News',
    specialFooter: '✦ Special Announcement',
    defaultFooter: '✦ Hoshizora Maid · Gremio Estelar'
  }
};

class AnnouncementEmbedBuilder {
  constructor() {
    this.announcementCount = 0;
  }

  getText(lang = 'es') {
    return texts[lang] || texts.es;
  }

  createAnnouncement(options = {}) {
    const {
      title,
      description,
      image,
      thumbnail,
      author,
      authorAvatar,
      botIcon,
      color = config.colors.primary,
      fields = [],
      footer,
      timestamp = true,
      url,
      lang = 'es'
    } = options;

    const t = this.getText(lang);
    const safeTitle = String(title || t.defaultFooter).slice(0, 256);
    const safeDescription = String(description || '').slice(0, 4096);
    const safeFooter = footer && String(footer).trim()
      ? String(footer).trim().slice(0, 2048)
      : t.defaultFooter;
    const resolvedIcon = isValidHttpUrl(botIcon) ? botIcon : undefined;

    const embed = new EmbedBuilder()
      .setColor(color || config.colors.primary)
      .setTitle(safeTitle)
      .setDescription(safeDescription || '\u200b');

    if (isValidHttpUrl(url)) embed.setURL(url.trim());
    if (isValidHttpUrl(image)) embed.setImage(image.trim());
    if (isValidHttpUrl(thumbnail)) embed.setThumbnail(thumbnail.trim());

    if (Array.isArray(fields) && fields.length > 0) {
      const formattedFields = fields.slice(0, 25).map(f => {
        const name = String(f.name || 'Campo').slice(0, 256) || 'Campo';
        const value = String(f.value || '—').slice(0, 1024) || '—';
        const isLongOrTimestamp = value.includes('<t:') || value.length > 25;
        return {
          name,
          value,
          inline: isLongOrTimestamp ? false : (f.inline !== undefined ? f.inline : true)
        };
      });
      embed.addFields(formattedFields);
    }

    if (timestamp) embed.setTimestamp();

    if (author) {
      if (typeof author === 'string') {
        embed.setAuthor({
          name: author.slice(0, 256),
          iconURL: isValidHttpUrl(authorAvatar) ? authorAvatar : resolvedIcon
        });
      } else if (typeof author === 'object' && author.name) {
        embed.setAuthor({
          name: String(author.name).slice(0, 256),
          iconURL: isValidHttpUrl(author.icon) ? author.icon : (isValidHttpUrl(authorAvatar) ? authorAvatar : resolvedIcon),
          url: isValidHttpUrl(author.url) ? author.url : undefined
        });
      }
    }

    embed.setFooter({
      text: safeFooter,
      ...(resolvedIcon ? { iconURL: resolvedIcon } : {})
    });

    this.announcementCount++;
    return embed;
  }

  createPromotional(options = {}) {
    const t = this.getText(options.lang);
    const authorName = '🎯 ' + (options.lang === 'en' ? 'PROMOTION' : 'PROMOCIÓN');
    return this.createAnnouncement({
      ...options,
      color: options.color || config.colors.secondary,
      footer: options.footer || t.promoFooter,
      author: { name: authorName, icon: options.botIcon }
    });
  }

  createEvent(options = {}) {
    const t = this.getText(options.lang);
    const authorName = '🎪 ' + (options.lang === 'en' ? 'EVENT' : 'EVENTO');
    return this.createAnnouncement({
      ...options,
      color: options.color || config.colors.premium,
      footer: options.footer || t.eventFooter,
      author: { name: authorName, icon: options.botIcon }
    });
  }

  createNews(options = {}) {
    const t = this.getText(options.lang);
    const authorName = '📋 ' + (options.lang === 'en' ? 'NEWS' : 'NOTICIAS');
    return this.createAnnouncement({
      ...options,
      color: options.color || config.colors.primary,
      footer: options.footer || t.newsFooter,
      author: { name: authorName, icon: options.botIcon }
    });
  }

  createSpecial(options = {}) {
    const t = this.getText(options.lang);
    const authorName = '⭐ ' + (options.lang === 'en' ? 'SPECIAL' : 'ESPECIAL');
    return this.createAnnouncement({
      ...options,
      color: options.color || config.colors.premium,
      footer: options.footer || t.specialFooter,
      author: { name: authorName, icon: options.botIcon }
    });
  }

  createDashboard(settings = {}, lang = 'es', botIcon = null) {
    const typeNames = {
      es: { promotional: '🎯 Promocional', event: '🎪 Evento', news: '📋 Noticias', special: '⭐ Especial' },
      en: { promotional: '🎯 Promotional', event: '🎪 Event', news: '📋 News', special: '⭐ Special' }
    };
    const typeText = (typeNames[lang] || typeNames.es)[settings.type] || '🎯 Promocional';
    const channelName = settings.targetChannel
      ? `<#${settings.targetChannel}>`
      : `<#${config.channels.announcements.hoshizora}>`;
    const mentionText = settings.mention || '❌ Sin Mención';
    const themeName = settings.themeName || '✦ Violeta Estelar';
    const fieldsCount = (settings.fields || []).length;
    const extras = [];
    if (fieldsCount > 0) extras.push(`${fieldsCount} campo(s)`);
    if (settings.buttonUrl && settings.buttonText) extras.push(`Botón: ${settings.buttonText}`);
    if (settings.image) extras.push('🖼️ Imagen');

    const statusLine = settings.title && settings.description
      ? '✅ **Vista previa lista abajo** — Pulsa **📤 Publicar** o sigue editando.'
      : '📝 Pulsa **Redactar** (o carga una plantilla en **🎨 Formato / Plantillas**).';

    const resolvedIcon = isValidHttpUrl(botIcon) ? botIcon : undefined;

    const embed = new EmbedBuilder()
      .setColor(settings.color || config.colors.stellar || config.colors.primary)
      .setTitle('✦ Panel de Anuncios · Hoshizora Maid')
      .setDescription(`${statusLine}`)
      .addFields(
        { name: '📌 Tipo', value: typeText, inline: true },
        { name: '📢 Canal Destino', value: channelName, inline: true },
        { name: '🔔 Mención', value: mentionText, inline: true },
        { name: '🎨 Color', value: themeName, inline: true },
        { name: '💾 Plantilla', value: settings.templateName || 'Ninguna', inline: true },
        { name: '🧩 Extras', value: extras.length ? extras.join(' · ') : 'Ninguno', inline: true }
      )
      .setFooter({
        text: '✦ Usa los menús de abajo o /anuncio para publicar en 1 paso',
        ...(resolvedIcon ? { iconURL: resolvedIcon } : {})
      })
      .setTimestamp();

    return embed;
  }

  buildLinkButtonRow(settings = {}) {
    if (!settings.buttonText || !isValidHttpUrl(settings.buttonUrl)) {
      return null;
    }
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel(String(settings.buttonText).slice(0, 80))
        .setURL(settings.buttonUrl.trim())
    );
  }
}

module.exports = new AnnouncementEmbedBuilder();
module.exports.texts = texts;
