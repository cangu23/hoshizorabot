const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits
} = require('discord.js');
const config = require('../config');
const { isValidHttpUrl } = require('../utils/formatting');

const DATA_FILE = path.join(__dirname, '..', 'data', 'instagram.json');
const DEFAULT_HEADER = '📸 ¡Nueva publicación en Instagram!';
const INSTAGRAM_COLOR = '#E1306C';
const MAX_SEEN_IDS = 200;
const MAX_WEBHOOK_BYTES = 256 * 1024;

let cachedState = null;
let pollTimer = null;
let initialTimer = null;
let isChecking = false;

function cleanUsername(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let str = raw.trim();
  str = str.replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, '');
  str = str.split(/[/?#]/)[0];
  str = str.replace(/^@+/, '').replace(/\s+/g, '');
  return str.slice(0, 60);
}

function getDefaultInstagramState() {
  const envMention = process.env.INSTAGRAM_MENTION;
  let mention = '@everyone';
  if (envMention !== undefined) {
    mention = envMention.trim().toLowerCase() === 'none' || envMention.trim() === ''
      ? null
      : envMention.trim();
  }

  return {
    enabled: true,
    channelId: process.env.INSTAGRAM_CHANNEL_ID || config.instagram?.channelId || config.channels.announcements.hoshizora,
    username: cleanUsername(process.env.INSTAGRAM_USERNAME || config.instagram?.username || 'hoshizoramaid'),
    mention,
    header: (process.env.INSTAGRAM_HEADER || DEFAULT_HEADER).trim() || DEFAULT_HEADER,
    rssUrl: (process.env.INSTAGRAM_RSS_URL || config.instagram?.rssUrl || '').trim(),
    webhookSecret: (process.env.INSTAGRAM_WEBHOOK_SECRET || '').trim() || crypto.randomBytes(16).toString('hex'),
    pollMinutes: Math.max(2, Number(process.env.INSTAGRAM_POLL_MINUTES) || 5),
    seenIds: [],
    seededFeeds: {},
    totalPublished: 0,
    lastPostUrl: null,
    lastPostAt: null,
    lastCheckAt: null,
    lastError: null
  };
}

function loadInstagramState(filePath = DATA_FILE) {
  const defaults = getDefaultInstagramState();
  let merged = { ...defaults };

  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        merged = {
          ...defaults,
          ...parsed,
          seenIds: Array.isArray(parsed.seenIds) ? parsed.seenIds.slice(-MAX_SEEN_IDS) : [],
          seededFeeds: parsed.seededFeeds && typeof parsed.seededFeeds === 'object' ? parsed.seededFeeds : {}
        };
      }
    }
  } catch (err) {
    console.error('[InstagramWatcher] Error cargando estado:', err.message);
  }

  // Env var overrides / fallbacks so Render restarts preserve critical settings
  if (process.env.INSTAGRAM_WEBHOOK_SECRET && process.env.INSTAGRAM_WEBHOOK_SECRET.trim()) {
    merged.webhookSecret = process.env.INSTAGRAM_WEBHOOK_SECRET.trim();
  }
  if (!merged.channelId) {
    merged.channelId = process.env.INSTAGRAM_CHANNEL_ID || config.instagram?.channelId || config.channels.announcements.hoshizora;
  }
  if (process.env.INSTAGRAM_USERNAME && process.env.INSTAGRAM_USERNAME.trim()) {
    merged.username = cleanUsername(process.env.INSTAGRAM_USERNAME);
  } else {
    merged.username = cleanUsername(merged.username || config.instagram?.username || 'hoshizoramaid');
  }
  if (!merged.rssUrl && (process.env.INSTAGRAM_RSS_URL || config.instagram?.rssUrl)) {
    merged.rssUrl = (process.env.INSTAGRAM_RSS_URL || config.instagram?.rssUrl || '').trim();
  }
  merged.pollMinutes = Math.max(2, Number(merged.pollMinutes) || 5);

  if (filePath === DATA_FILE) {
    cachedState = merged;
  }
  return merged;
}

function saveInstagramState(state, filePath = DATA_FILE) {
  const toSave = {
    ...state,
    seenIds: Array.isArray(state.seenIds) ? state.seenIds.slice(-MAX_SEEN_IDS) : []
  };
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const serialized = JSON.stringify(toSave, null, 2);
    const tmpPath = `${filePath}.tmp`;
    try {
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch {
      fs.writeFileSync(filePath, serialized, 'utf8');
    }
  } catch (err) {
    console.error('[InstagramWatcher] Error guardando estado:', err.message);
  }
  if (filePath === DATA_FILE) {
    cachedState = toSave;
  }
  return toSave;
}

function getInstagramState(filePath = DATA_FILE) {
  if (filePath === DATA_FILE && cachedState) return cachedState;
  return loadInstagramState(filePath);
}

function updateInstagramConfig(patch = {}, filePath = DATA_FILE) {
  const state = getInstagramState(filePath);
  const next = { ...state, ...patch };
  if (patch.username !== undefined) {
    next.username = cleanUsername(patch.username);
  }
  if (patch.rssUrl !== undefined) {
    next.rssUrl = String(patch.rssUrl || '').trim();
  }
  if (patch.header !== undefined) {
    next.header = String(patch.header || '').trim() || DEFAULT_HEADER;
  }
  return saveInstagramState(next, filePath);
}

function getWebhookEndpointUrl(state = getInstagramState()) {
  const baseUrl = (process.env.RENDER_EXTERNAL_URL || 'https://hoshizorabot.onrender.com').replace(/\/+$/, '');
  return `${baseUrl}/webhook/instagram?secret=${encodeURIComponent(state.webhookSecret || '')}`;
}

function decodeXmlEntities(str) {
  if (!str) return '';
  let out = String(str);
  // Strip CDATA wrappers if present
  out = out.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  // Unescape named and numeric XML/HTML entities
  out = out
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
    })
    .replace(/&amp;/gi, '&');
  return out;
}

function stripHtmlToText(html) {
  if (!html) return '';
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractTagRaw(block, tagNames) {
  for (const tag of tagNames) {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`<${escaped}(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
    const match = block.match(regex);
    if (match && match[1] !== undefined) {
      return match[1];
    }
  }
  return '';
}

function extractAttr(tagString, attrName) {
  if (!tagString) return '';
  const regex = new RegExp(`${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = tagString.match(regex);
  return match ? (match[1] ?? match[2] ?? '') : '';
}

function parseInstagramFeedXml(xml, fallbackUsername = '') {
  if (!xml || typeof xml !== 'string') return [];
  const posts = [];
  const cleanFallback = cleanUsername(fallbackUsername);

  const itemRegex = /<item(?:\s+[^>]*)?>([\s\S]*?)<\/item>/gi;
  const entryRegex = /<entry(?:\s+[^>]*)?>([\s\S]*?)<\/entry>/gi;

  const rawBlocks = [];
  let m;
  while ((m = itemRegex.exec(xml)) !== null) {
    rawBlocks.push({ type: 'rss', body: m[1] });
  }
  if (rawBlocks.length === 0) {
    while ((m = entryRegex.exec(xml)) !== null) {
      rawBlocks.push({ type: 'atom', body: m[1] });
    }
  }

  for (const { body } of rawBlocks) {
    // Link URL
    let url = '';
    const atomLinkMatch = body.match(/<link\b([^>]*?)\/?>/i);
    if (atomLinkMatch) {
      const href = extractAttr(atomLinkMatch[1], 'href');
      if (href) url = decodeXmlEntities(href).trim();
    }
    if (!url) {
      const linkText = decodeXmlEntities(extractTagRaw(body, ['link'])).trim();
      if (linkText) url = linkText;
    }

    // ID / GUID
    const rawGuid = decodeXmlEntities(extractTagRaw(body, ['guid', 'id'])).trim();
    const id = rawGuid || url;

    // Caption / Title / Description
    const rawContent = extractTagRaw(body, ['content:encoded', 'content', 'description', 'summary']);
    const rawTitle = extractTagRaw(body, ['title']);
    const decodedContent = decodeXmlEntities(rawContent);
    const decodedTitle = decodeXmlEntities(rawTitle);

    let caption = stripHtmlToText(decodedContent);
    if (!caption) {
      caption = stripHtmlToText(decodedTitle);
    }

    // Image / Media URL extraction
    let imageUrl = '';
    let isVideoMedium = false;

    const mediaMatches = body.match(/<(?:media:content|media:thumbnail|enclosure)\b[^>]*>/gi) || [];
    for (const tag of mediaMatches) {
      const medium = extractAttr(tag, 'medium').toLowerCase();
      const type = extractAttr(tag, 'type').toLowerCase();
      const candidateUrl = decodeXmlEntities(extractAttr(tag, 'url')).trim();

      if (medium === 'video' || type.startsWith('video/')) {
        isVideoMedium = true;
      }
      if (!candidateUrl || !isValidHttpUrl(candidateUrl)) continue;

      if (tag.toLowerCase().startsWith('<media:thumbnail') || medium === 'image' || type.startsWith('image/')) {
        imageUrl = candidateUrl;
        break;
      }
      if (!imageUrl && !type.startsWith('video/')) {
        imageUrl = candidateUrl;
      }
    }

    if (!imageUrl) {
      const imgTagMatch = decodedContent.match(/<img\b[^>]*>/i);
      if (imgTagMatch) {
        const src = decodeXmlEntities(extractAttr(imgTagMatch[0], 'src')).trim();
        if (isValidHttpUrl(src)) imageUrl = src;
      }
    }

    // Author / Username
    const authorTag = extractTagRaw(body, ['dc:creator', 'author']);
    let authorName = stripHtmlToText(decodeXmlEntities(extractTagRaw(authorTag, ['name']) || authorTag));
    const username = cleanUsername(authorName) || cleanFallback;

    // Media type
    const isReelUrl = /\/reel\//i.test(url);
    const mediaType = isReelUrl ? 'REEL' : (isVideoMedium ? 'VIDEO' : 'IMAGE');

    // Published date
    const rawDate = decodeXmlEntities(extractTagRaw(body, ['pubDate', 'published', 'updated', 'dc:date'])).trim();
    const publishedAt = rawDate && !Number.isNaN(Date.parse(rawDate))
      ? new Date(rawDate).toISOString()
      : new Date().toISOString();

    if (!id && !url && !caption && !imageUrl) continue;

    posts.push({
      id: id || crypto.createHash('sha1').update(`${url}|${caption}|${imageUrl}`).digest('hex'),
      url: isValidHttpUrl(url) ? url : '',
      caption,
      imageUrl: isValidHttpUrl(imageUrl) ? imageUrl : '',
      username,
      mediaType,
      publishedAt
    });
  }

  return posts;
}

async function fetchInstagramGraphPosts(state = getInstagramState()) {
  const token = (process.env.INSTAGRAM_ACCESS_TOKEN || '').trim();
  if (!token) return [];
  const userId = (process.env.INSTAGRAM_USER_ID || 'me').trim();
  const endpoint =
    `https://graph.instagram.com/v21.0/${encodeURIComponent(userId)}/media` +
    `?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,username` +
    `&limit=10&access_token=${encodeURIComponent(token)}`;

  const res = await fetch(endpoint, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Instagram Graph API HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  const json = await res.json();
  const items = Array.isArray(json?.data) ? json.data : [];

  return items.map(item => {
    const permalink = item.permalink || '';
    const isReel = /\/reel\//i.test(permalink) || String(item.media_type).toUpperCase() === 'REELS';
    const mediaType = isReel ? 'REEL' : String(item.media_type || 'IMAGE').toUpperCase();
    const img = mediaType === 'VIDEO' || mediaType === 'REEL'
      ? (item.thumbnail_url || item.media_url || '')
      : (item.media_url || item.thumbnail_url || '');

    return {
      id: String(item.id || permalink),
      url: isValidHttpUrl(permalink) ? permalink : '',
      caption: item.caption || '',
      imageUrl: isValidHttpUrl(img) ? img : '',
      username: cleanUsername(item.username || state.username || ''),
      mediaType,
      publishedAt: item.timestamp || new Date().toISOString()
    };
  });
}

function normalizeWebhookPost(body, fallbackUsername = '') {
  if (!body || typeof body !== 'object') {
    return { id: '', url: '', caption: '', imageUrl: '', username: cleanUsername(fallbackUsername), mediaType: 'IMAGE', publishedAt: new Date().toISOString() };
  }

  const src = (body.post && typeof body.post === 'object')
    ? body.post
    : ((body.data && typeof body.data === 'object') ? body.data : body);

  const rawUrl = String(src.url || src.permalink || src.link || src.post_url || src.postUrl || '').trim();
  const url = isValidHttpUrl(rawUrl) ? rawUrl : '';

  const caption = stripHtmlToText(decodeXmlEntities(
    src.caption ?? src.text ?? src.description ?? src.message ?? src.title ?? ''
  ));

  const rawImage = String(
    src.image_url || src.imageUrl || src.image || src.media_url || src.mediaUrl ||
    src.thumbnail_url || src.thumbnailUrl || src.photo || src.photo_url || ''
  ).trim();
  const imageUrl = isValidHttpUrl(rawImage) ? rawImage : '';

  const username = cleanUsername(src.username || src.author || src.handle || src.account || fallbackUsername || '');

  const rawType = String(src.media_type || src.mediaType || src.type || '').toUpperCase();
  let mediaType = 'IMAGE';
  if (/\/reel\//i.test(url) || rawType.includes('REEL')) {
    mediaType = 'REEL';
  } else if (rawType.includes('VIDEO')) {
    mediaType = 'VIDEO';
  } else if (rawType.includes('CAROUSEL')) {
    mediaType = 'CAROUSEL_ALBUM';
  } else if (rawType) {
    mediaType = rawType;
  }

  const rawId = src.id || src.post_id || src.postId || src.shortcode || url;
  const id = rawId
    ? String(rawId).trim()
    : (caption || imageUrl ? crypto.createHash('sha1').update(`${caption}|${imageUrl}`).digest('hex') : '');

  const rawDate = src.timestamp || src.published_at || src.publishedAt || src.created_at || '';
  const publishedAt = rawDate && !Number.isNaN(Date.parse(rawDate))
    ? new Date(rawDate).toISOString()
    : new Date().toISOString();

  return { id, url, caption, imageUrl, username, mediaType, publishedAt };
}

function buildInstagramAnnouncement(post, state = getInstagramState(), botIcon = null) {
  const handle = cleanUsername(post.username || state.username || '');
  const isVideoOrReel = post.mediaType === 'REEL' || post.mediaType === 'VIDEO';

  const hasCustomHeader = Boolean(state.header && state.header.trim() && state.header.trim() !== DEFAULT_HEADER);
  const title = hasCustomHeader
    ? state.header.trim().slice(0, 256)
    : (isVideoOrReel ? '🎬 ¡Nuevo Reel en Instagram!' : DEFAULT_HEADER);

  let description = (post.caption || '').trim();
  if (description.length > 1800) {
    description = `${description.slice(0, 1799).trimEnd()}…`;
  }
  if (!description) {
    description = '✨ ¡Acabamos de subir nuevo contenido a Instagram! Haz clic abajo para verlo.';
  }

  const resolvedIcon = isValidHttpUrl(botIcon) ? botIcon : undefined;
  const embed = new EmbedBuilder()
    .setColor(INSTAGRAM_COLOR)
    .setTitle(title)
    .setDescription(description);

  if (handle) {
    embed.setAuthor({
      name: `@${handle} · Instagram`,
      url: `https://www.instagram.com/${handle}/`,
      ...(resolvedIcon ? { iconURL: resolvedIcon } : {})
    });
  } else {
    embed.setAuthor({
      name: 'Instagram · Hoshizora Maid',
      ...(resolvedIcon ? { iconURL: resolvedIcon } : {})
    });
  }

  if (isValidHttpUrl(post.url)) {
    embed.setURL(post.url.trim());
  }
  if (isValidHttpUrl(post.imageUrl)) {
    embed.setImage(post.imageUrl.trim());
  }

  const parsedTs = post.publishedAt ? Date.parse(post.publishedAt) : NaN;
  embed.setTimestamp(Number.isNaN(parsedTs) ? new Date() : new Date(parsedTs));
  embed.setFooter({
    text: '✦ Instagram · Hoshizora Maid',
    ...(resolvedIcon ? { iconURL: resolvedIcon } : {})
  });

  const components = [];
  if (isValidHttpUrl(post.url)) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setLabel(isVideoOrReel ? '🎬 Ver Reel en Instagram' : '📸 Ver en Instagram')
          .setURL(post.url.trim())
      )
    );
  }

  return { embed, components };
}

async function publishInstagramPost(client, post, options = {}) {
  const filePath = options.filePath || DATA_FILE;
  const state = options.state || getInstagramState(filePath);
  const dedupeKey = String(post.id || post.url || '').trim();

  if (!options.skipDedupe && dedupeKey && Array.isArray(state.seenIds) && state.seenIds.includes(dedupeKey)) {
    return { ok: true, duplicate: true };
  }

  const channelId = options.channelId || state.channelId;
  if (!channelId) {
    return { ok: false, error: '❌ No hay un canal configurado para Instagram. Usa `/instagram configurar`.' };
  }

  let channel = client?.channels?.cache?.get(channelId);
  if (!channel && client?.channels?.fetch) {
    channel = await client.channels.fetch(channelId).catch(() => null);
  }
  if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
    return { ok: false, error: `❌ No se encontró el canal destino <#${channelId}> o no es de texto.` };
  }

  const targetGuild = channel.guild || null;
  if (targetGuild && typeof channel.permissionsFor === 'function') {
    const me = targetGuild.members?.me || await targetGuild.members?.fetchMe?.().catch(() => null);
    if (me) {
      const perms = channel.permissionsFor(me);
      const missing = [];
      if (!perms?.has(PermissionFlagsBits.ViewChannel)) missing.push('Ver canal');
      if (!perms?.has(PermissionFlagsBits.SendMessages)) missing.push('Enviar mensajes');
      if (!perms?.has(PermissionFlagsBits.EmbedLinks)) missing.push('Insertar enlaces (Embeds)');
      if (missing.length > 0) {
        return { ok: false, error: `❌ Faltan permisos en <#${channel.id}>: **${missing.join(', ')}**.` };
      }
    }
  }

  let botIcon = null;
  try {
    botIcon = client?.user?.displayAvatarURL?.() || null;
  } catch {
    botIcon = null;
  }

  const { embed, components } = buildInstagramAnnouncement(post, state, botIcon);
  const mention = options.mention !== undefined ? options.mention : state.mention;

  let targetRole = null;
  let toggledMentionable = false;
  if (mention && mention.startsWith('<@&') && targetGuild?.roles) {
    const roleId = mention.replace(/[<@&>]/g, '');
    try {
      targetRole = targetGuild.roles.cache?.get(roleId) || await targetGuild.roles.fetch?.(roleId);
    } catch {}
    if (targetRole && !targetRole.mentionable && typeof targetRole.setMentionable === 'function') {
      try {
        await targetRole.setMentionable(true);
        toggledMentionable = true;
      } catch {}
    }
  }

  const sendOptions = {
    embeds: [embed],
    components,
    allowedMentions: { parse: ['everyone', 'roles', 'users'] }
  };
  if (mention) {
    sendOptions.content = mention;
  }

  try {
    const sentMessage = await channel.send(sendOptions);
    if (!options.isTest) {
      if (dedupeKey && !state.seenIds.includes(dedupeKey)) {
        state.seenIds.push(dedupeKey);
        if (state.seenIds.length > MAX_SEEN_IDS) {
          state.seenIds = state.seenIds.slice(-MAX_SEEN_IDS);
        }
      }
      state.totalPublished = (state.totalPublished || 0) + 1;
      state.lastPostUrl = post.url || state.lastPostUrl;
      state.lastPostAt = new Date().toISOString();
      state.lastError = null;
      saveInstagramState(state, filePath);
    }
    return { ok: true, duplicate: false, channel, sentMessage };
  } catch (err) {
    state.lastError = err.message;
    saveInstagramState(state, filePath);
    return { ok: false, error: `❌ Error enviando a <#${channel.id}>: ${err.message}` };
  } finally {
    if (targetRole && toggledMentionable) {
      try {
        await targetRole.setMentionable(false);
      } catch {}
    }
  }
}

async function checkInstagramUpdates(client, options = {}) {
  const filePath = options.filePath || DATA_FILE;
  const state = getInstagramState(filePath);

  if (!options.force && !state.enabled) {
    return { ok: true, paused: true, published: 0 };
  }

  const hasGraph = Boolean((process.env.INSTAGRAM_ACCESS_TOKEN || '').trim());
  const hasRss = isValidHttpUrl(state.rssUrl);

  if (!hasGraph && !hasRss) {
    return { ok: false, reason: 'no_source', published: 0 };
  }

  if (isChecking) {
    return { ok: false, reason: 'busy', published: 0 };
  }
  isChecking = true;

  try {
    let posts = [];
    let sourceKey = '';

    if (hasGraph) {
      sourceKey = `graph:${process.env.INSTAGRAM_USER_ID || 'me'}`;
      posts = await fetchInstagramGraphPosts(state);
    } else if (hasRss) {
      sourceKey = `rss:${state.rssUrl}`;
      const res = await fetch(state.rssUrl, {
        headers: { 'User-Agent': 'HoshizoraMaidBot/1.0' },
        signal: AbortSignal.timeout(12000)
      });
      if (!res.ok) {
        throw new Error(`Feed RSS HTTP ${res.status}`);
      }
      const xml = await res.text();
      posts = parseInstagramFeedXml(xml, state.username);
    }

    state.lastCheckAt = new Date().toISOString();
    state.lastError = null;

    if (!state.seededFeeds || typeof state.seededFeeds !== 'object') {
      state.seededFeeds = {};
    }

    // First-time seed to avoid spamming historical posts
    if (!state.seededFeeds[sourceKey]) {
      for (const p of posts) {
        if (p.id && !state.seenIds.includes(p.id)) {
          state.seenIds.push(p.id);
        }
      }
      state.seenIds = state.seenIds.slice(-MAX_SEEN_IDS);
      state.seededFeeds[sourceKey] = true;
      saveInstagramState(state, filePath);

      let published = 0;
      if (options.publishLatest && posts.length > 0) {
        const res = await publishInstagramPost(client, posts[0], { state, filePath, skipDedupe: true });
        if (res.ok && !res.duplicate) published = 1;
      }
      return { ok: true, seeded: true, fetched: posts.length, published };
    }

    const unseen = posts.filter(p => p.id && !state.seenIds.includes(p.id));
    const batch = unseen.slice(0, 3).reverse(); // chronological oldest-first within batch

    let published = 0;
    for (const post of batch) {
      const res = await publishInstagramPost(client, post, { state, filePath });
      if (res.ok && !res.duplicate) published++;
    }

    saveInstagramState(state, filePath);
    return { ok: true, seeded: false, fetched: posts.length, published };
  } catch (err) {
    state.lastCheckAt = new Date().toISOString();
    state.lastError = err.message;
    saveInstagramState(state, filePath);
    console.error('[InstagramWatcher] Error en revisión:', err.message);
    return { ok: false, reason: 'error', error: err.message, published: 0 };
  } finally {
    isChecking = false;
  }
}

function constantTimeSecretEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sendJson(res, statusCode, payload) {
  if (res.writableEnded) return;
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readRequestBody(req, maxBytes = MAX_WEBHOOK_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', chunk => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        const err = new Error('Payload too large');
        err.code = 'PAYLOAD_TOO_LARGE';
        reject(err);
        req.destroy?.();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', err => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

async function handleInstagramWebhook(req, res, client, options = {}) {
  const filePath = options.filePath || DATA_FILE;
  const state = getInstagramState(filePath);

  let rawBody = '';
  try {
    rawBody = await readRequestBody(req);
  } catch (err) {
    if (err.code === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, { ok: false, error: 'Payload excede el límite de 256 KB' });
    }
    return sendJson(res, 400, { ok: false, error: 'Error leyendo el cuerpo de la petición' });
  }

  let body = {};
  if (rawBody.trim()) {
    try {
      body = JSON.parse(rawBody);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'JSON inválido en webhook' });
    }
  }

  const urlObj = new URL(req.url || '/webhook/instagram', 'http://localhost');
  const querySecret = urlObj.searchParams.get('secret') || '';
  const headerSecret = String(req.headers['x-webhook-secret'] || '');
  const authHeader = String(req.headers.authorization || '');
  const bearerSecret = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const bodySecret = typeof body.secret === 'string' ? body.secret : '';

  const providedSecret = headerSecret || bearerSecret || querySecret || bodySecret;
  if (!constantTimeSecretEqual(providedSecret, state.webhookSecret)) {
    return sendJson(res, 401, { ok: false, error: 'Unauthorized: secret inválido' });
  }

  if (!state.enabled && body.force !== true) {
    return sendJson(res, 200, { ok: true, paused: true, duplicate: false });
  }

  const post = normalizeWebhookPost(body, state.username);
  if (!post.url && !post.caption && !post.imageUrl) {
    return sendJson(res, 400, { ok: false, error: 'Faltan datos del post (url, caption o image_url)' });
  }

  const result = await publishInstagramPost(client, post, { state, filePath });
  if (!result.ok) {
    return sendJson(res, 500, { ok: false, error: result.error });
  }

  return sendJson(res, 200, {
    ok: true,
    duplicate: Boolean(result.duplicate),
    messageUrl: result.sentMessage?.url || null
  });
}

function startInstagramWatcher(client) {
  const state = loadInstagramState();
  const hasGraph = Boolean((process.env.INSTAGRAM_ACCESS_TOKEN || '').trim());
  const hasRss = isValidHttpUrl(state.rssUrl);

  if (initialTimer) clearTimeout(initialTimer);
  if (pollTimer) clearInterval(pollTimer);

  if (hasGraph || hasRss) {
    initialTimer = setTimeout(() => {
      checkInstagramUpdates(client).catch(err => {
        console.error('[InstagramWatcher] Error en revisión inicial:', err.message);
      });
    }, 15_000);
    if (typeof initialTimer.unref === 'function') initialTimer.unref();
  }

  const intervalMs = Math.max(2, state.pollMinutes) * 60 * 1000;
  pollTimer = setInterval(() => {
    const current = getInstagramState();
    if (Boolean((process.env.INSTAGRAM_ACCESS_TOKEN || '').trim()) || isValidHttpUrl(current.rssUrl)) {
      checkInstagramUpdates(client).catch(err => {
        console.error('[InstagramWatcher] Error en ciclo periódico:', err.message);
      });
    }
  }, intervalMs);
  if (typeof pollTimer.unref === 'function') pollTimer.unref();

  console.log(`📸 Instagram Watcher iniciado (Webhook activo · Poll cada ${state.pollMinutes} min)`);
  return state;
}

module.exports = {
  DATA_FILE,
  DEFAULT_HEADER,
  INSTAGRAM_COLOR,
  cleanUsername,
  getDefaultInstagramState,
  loadInstagramState,
  saveInstagramState,
  getInstagramState,
  updateInstagramConfig,
  getWebhookEndpointUrl,
  parseInstagramFeedXml,
  fetchInstagramGraphPosts,
  normalizeWebhookPost,
  buildInstagramAnnouncement,
  publishInstagramPost,
  checkInstagramUpdates,
  handleInstagramWebhook,
  startInstagramWatcher
};
