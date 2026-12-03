const { EmbedBuilder } = require('discord.js');
const config = require('../config');

// Textos bilingües
const texts = {
  es: {
    panelTitle: '📢 Panel de Anuncios',
    panelDescription: 'Sistema de creación profesional de anuncios\n\nSelecciona el tipo de anuncio que deseas crear:',
    promotional: { name: '🎯 Promocional', desc: 'Anuncios promocionales con visuales llamativos' },
    event: { name: '🎪 Evento', desc: 'Anuncia próximos eventos con todos los detalles' },
    news: { name: '📰 Noticias', desc: 'Comparte noticias y actualizaciones profesionalmente' },
    special: { name: '💎 Especial', desc: 'Anuncios especiales premium' },
    footer: 'Haz clic en el menú abajo para comenzar',
    confirmTitle: '✅ Anuncio Listo',
    confirmDesc: 'Vista previa de tu anuncio antes de enviar:',
    title: 'Título',
    type: 'Tipo',
    channel: 'Canal',
    notSet: 'No establecido',
    promoFooter: '🚀 Anuncio Promocional',
    eventFooter: '🎉 Anuncio de Evento',
    newsFooter: '📰 Noticias y Actualizaciones',
    specialFooter: '💎 Anuncio Especial',
    defaultFooter: '✨ Anuncio Profesional',
    selectType: 'Selecciona tipo de anuncio...',
    modalTitle: 'Crear Anuncio {type}',
    inputTitle: 'Título',
    inputTitlePlaceholder: 'Ingresa el título del anuncio...',
    inputDescription: 'Descripción',
    inputDescriptionPlaceholder: 'Ingresa la descripción del anuncio...',
    inputImage: 'URL de Imagen (opcional)',
    inputImagePlaceholder: 'https://ejemplo.com/imagen.png',
    inputThumbnail: 'URL de Miniatura (opcional)',
    inputThumbnailPlaceholder: 'https://ejemplo.com/miniatura.png',
    inputFooter: 'Footer Personalizado (opcional)',
    inputFooterPlaceholder: 'Texto personalizado del footer...',
    inputMention: 'Mención (opcional)',
    inputMentionPlaceholder: '@everyone o @here o none',
    confirmButton: '📤 Enviar Anuncio',
    editButton: '✏️ Editar',
    cancelButton: '❌ Cancelar',
    sentMessage: '✅ ¡Anuncio enviado exitosamente!',
    cancelledMessage: '❌ Anuncio cancelado.',
    noPending: '❌ No hay anuncio pendiente.',
    channelNotFound: '❌ Canal de anuncios no encontrado.',
    wrongChannel: '❌ Usa este comando en <#{channel}>',
    langSpanish: '🇪🇸 Español',
    langEnglish: '🇬🇧 English',
    langSelect: 'Selecciona idioma del anuncio...',
    selectChannel: 'Selecciona el canal de destino...',
    channelHoshizora: '🌌 Anuncios Hoshizora',
    channelHoshizoraDesc: 'Publicar en el canal de Hoshizora',
    channelGeneral: '📢 Anuncios Generales',
    channelGeneralDesc: 'Publicar en el canal de Anuncios Generales'
  },
  en: {
    panelTitle: '📢 Announcement Panel',
    panelDescription: 'Professional Announcement Creation System\n\nSelect the type of announcement you want to create:',
    promotional: { name: '🎯 Promotional', desc: 'Eye-catching promotional announcements' },
    event: { name: '🎪 Event', desc: 'Announce upcoming events with all details' },
    news: { name: '📰 News', desc: 'Share news and updates professionally' },
    special: { name: '💎 Special', desc: 'Premium special announcements' },
    footer: 'Click the menu below to start',
    confirmTitle: '✅ Announcement Ready',
    confirmDesc: 'Preview your announcement before sending:',
    title: 'Title',
    type: 'Type',
    channel: 'Channel',
    notSet: 'Not set',
    promoFooter: '🚀 Promotional Announcement',
    eventFooter: '🎉 Event Announcement',
    newsFooter: '📰 News & Updates',
    specialFooter: '💎 Special Announcement',
    defaultFooter: '✨ Professional Announcement',
    selectType: 'Select announcement type...',
    modalTitle: 'Create {type} Announcement',
    inputTitle: 'Title',
    inputTitlePlaceholder: 'Enter announcement title...',
    inputDescription: 'Description',
    inputDescriptionPlaceholder: 'Enter announcement description...',
    inputImage: 'Image URL (optional)',
    inputImagePlaceholder: 'https://example.com/image.png',
    inputThumbnail: 'Thumbnail URL (optional)',
    inputThumbnailPlaceholder: 'https://example.com/thumbnail.png',
    inputFooter: 'Custom Footer (optional)',
    inputFooterPlaceholder: 'Custom footer text...',
    inputMention: 'Mention (optional)',
    inputMentionPlaceholder: '@everyone or @here or none',
    confirmButton: '📤 Send Announcement',
    editButton: '✏️ Edit',
    cancelButton: '❌ Cancel',
    sentMessage: '✅ Announcement sent successfully!',
    cancelledMessage: '❌ Announcement cancelled.',
    noPending: '❌ No pending announcement found.',
    channelNotFound: '❌ Announcement channel not found.',
    wrongChannel: '❌ Use this command in <#{channel}>',
    langSpanish: '🇪🇸 Español',
    langEnglish: '🇬🇧 English',
    langSelect: 'Select announcement language...',
    selectChannel: 'Select target channel...',
    channelHoshizora: '🌌 Hoshizora Announcements',
    channelHoshizoraDesc: 'Post in the Hoshizora channel',
    channelGeneral: '📢 General Announcements',
    channelGeneralDesc: 'Post in the General Announcements channel'
  }
};

function isValidUrl(string) {
  if (!string) return false;
  try {
    const url = new URL(string);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch (_) {
    return false;
  }
}

class AnnouncementEmbedBuilder {
  constructor() {
    this.announcementCount = 0;
  }

  getText(lang = 'es') {
    return texts[lang] || texts.es;
  }

  /**
   * Create a professional announcement embed
   */
  createAnnouncement(options) {
    const {
      title,
      description,
      image,
      thumbnail,
      author,
      authorAvatar,
      color = config.colors.primary,
      fields = [],
      footer = '✨ Professional Announcement',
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

    const embed = new EmbedBuilder()
      .setColor(color || config.colors.primary)
      .setTitle(safeTitle)
      .setDescription(safeDescription);

    if (isValidUrl(url)) embed.setURL(url);
    if (isValidUrl(image)) embed.setImage(image);
    if (isValidUrl(thumbnail)) embed.setThumbnail(thumbnail);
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
          iconURL: isValidUrl(authorAvatar) ? authorAvatar : undefined
        });
      } else if (typeof author === 'object' && author.name) {
        embed.setAuthor({
          name: String(author.name).slice(0, 256),
          iconURL: isValidUrl(author.icon) ? author.icon : (isValidUrl(authorAvatar) ? authorAvatar : undefined),
          url: isValidUrl(author.url) ? author.url : undefined
        });
      }
    }

    embed.setFooter({
      text: safeFooter,
      iconURL: 'https://cdn-icons-png.flaticon.com/512/3135/3135783.png'
    });

    this.announcementCount++;
    return embed;
  }

  /**
   * Create a promotional announcement
   */
  createPromotional(options) {
    const t = this.getText(options.lang);
    const authorName = '🎯 ' + (options.lang === 'en' ? 'PROMOTION' : 'PROMOCIÓN');
    return this.createAnnouncement({
      ...options,
      color: options.color || config.colors.secondary,
      footer: options.footer || t.promoFooter,
      author: {
        name: authorName,
        icon: 'https://cdn-icons-png.flaticon.com/512/3135/3135783.png'
      }
    });
  }

  /**
   * Create an event announcement
   */
  createEvent(options) {
    const t = this.getText(options.lang);
    const authorName = '🎪 ' + (options.lang === 'en' ? 'EVENT' : 'EVENTO');
    return this.createAnnouncement({
      ...options,
      color: options.color || config.colors.premium,
      footer: options.footer || t.eventFooter,
      author: {
        name: authorName,
        icon: 'https://cdn-icons-png.flaticon.com/512/3135/3135783.png'
      }
    });
  }

  /**
   * Create a news/update announcement
   */
  createNews(options) {
    const t = this.getText(options.lang);
    const authorName = '📋 ' + (options.lang === 'en' ? 'NEWS' : 'NOTICIAS');
    return this.createAnnouncement({
      ...options,
      color: options.color || config.colors.primary,
      footer: options.footer || t.newsFooter,
      author: {
        name: authorName,
        icon: 'https://cdn-icons-png.flaticon.com/512/3135/3135783.png'
      }
    });
  }

  /**
   * Create a special announcement with premium styling
   */
  createSpecial(options) {
    const t = this.getText(options.lang);
    const authorName = '⭐ ' + (options.lang === 'en' ? 'SPECIAL' : 'ESPECIAL');
    return this.createAnnouncement({
      ...options,
      color: options.color || config.colors.premium,
      footer: options.footer || t.specialFooter,
      author: {
        name: authorName,
        icon: 'https://cdn-icons-png.flaticon.com/512/3135/3135783.png'
      }
    });
  }

  /**
   * Create interactive dashboard embed V2
   */
  createDashboard(settings = {}, lang = 'es') {
    const typeNames = {
      es: { promotional: '🎯 Promocional', event: '🎪 Evento', news: '📋 Noticias', special: '⭐ Especial' },
      en: { promotional: '🎯 Promotional', event: '🎪 Event', news: '📋 News', special: '⭐ Special' }
    };
    const typeText = (typeNames[lang] || typeNames.es)[settings.type] || '🎯 Promocional';
    const channelName = settings.targetChannel ? `<#${settings.targetChannel}>` : `<#${config.channels.announcements.hoshizora}>`;
    const mentionText = settings.mention || '❌ Sin Mención';
    const themeName = settings.themeName || '🔵 Azul';
    const fieldsCount = (settings.fields || []).length;
    const templateName = settings.templateName || 'Ninguna';

    return new EmbedBuilder()
      .setColor(settings.color || config.colors.primary)
      .setTitle('🚀 Panel de Control de Anuncios Hoshizora')
      .setDescription('**Centro de Creación de Anuncios.**\nPersonaliza el tipo, canal, mención y color de tu anuncio:')
      .addFields(
        { name: '📌 Tipo de Anuncio', value: typeText, inline: true },
        { name: '📢 Canal Destino', value: channelName, inline: true },
        { name: '🔔 Mención', value: mentionText, inline: true },
        { name: '🎨 Color', value: themeName, inline: true },
        { name: '📌 Campos Extra', value: `${fieldsCount} de 2`, inline: true },
        { name: '💾 Plantilla', value: templateName, inline: true }
      )
      .setFooter({
        text: '✨ Selecciona las opciones en los menús de abajo para personalizar tu anuncio',
        iconURL: 'https://cdn-icons-png.flaticon.com/512/3135/3135783.png'
      })
      .setTimestamp();
  }

  /**
   * Create announcement panel embed
   */
  createPanel(lang = 'es') {
    const t = this.getText(lang);

    return new EmbedBuilder()
      .setColor(config.colors.primary)
      .setTitle(t.panelTitle)
      .setDescription(t.panelDescription)
      .addFields(
        {
          name: t.promotional.name,
          value: t.promotional.desc,
          inline: true
        },
        {
          name: t.event.name,
          value: t.event.desc,
          inline: true
        },
        {
          name: t.news.name,
          value: t.news.desc,
          inline: true
        },
        {
          name: t.special.name,
          value: t.special.desc,
          inline: true
        }
      )
      .setFooter({
        text: t.footer,
        iconURL: 'https://cdn-icons-png.flaticon.com/512/3135/3135783.png'
      })
      .setTimestamp();
  }

  /**
   * Create confirmation embed
   */
  createConfirmation(announcementData, lang = 'es') {
    const t = this.getText(lang);
    const typeNames = {
      es: { promotional: 'Promocional', event: 'Evento', news: 'Noticias', special: 'Especial' },
      en: { promotional: 'Promotional', event: 'Event', news: 'News', special: 'Special' }
    };

    const embed = new EmbedBuilder()
      .setColor(announcementData.color || config.colors.success)
      .setTitle(t.confirmTitle)
      .setDescription(t.confirmDesc)
      .addFields(
        { name: t.title, value: announcementData.title || t.notSet, inline: true },
        { name: t.type, value: (typeNames[lang] || typeNames.es)[announcementData.type] || announcementData.type, inline: true },
        { name: t.channel, value: `<#${announcementData.targetChannel || config.channels.announcements.hoshizora}>`, inline: true },
        { name: t.mention || 'Mención', value: announcementData.mention || 'Sin mención', inline: true },
        { name: '🎨 Tema', value: announcementData.themeName || 'Predeterminado', inline: true }
      );

    if ((announcementData.fields || []).length > 0) {
      embed.addFields({
        name: '📌 Campos Adicionales',
        value: announcementData.fields.map(f => `• **${f.name}**: ${f.value}`).join('\n'),
        inline: false
      });
    }

    embed.setTimestamp();
    return embed;
  }
}

module.exports = new AnnouncementEmbedBuilder();
module.exports.texts = texts;