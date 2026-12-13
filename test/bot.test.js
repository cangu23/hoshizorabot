const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const {
  buildContentModal,
  buildFieldsModal,
  buildEditMessageModal,
  buildDashboardComponents,
  buildEmbed,
  getDefaultState
} = require('../index');
const embedBuilder = require('../utils/embedBuilder');
const {
  isValidHttpUrl,
  parseToDiscordTimestamp,
  parseScheduleTime,
  autoFormatMarkdown,
  parseUrlOrButton
} = require('../utils/formatting');
const scheduler = require('../utils/scheduler');
const { commands } = require('../deploy-commands');
const {
  getDefaultInstagramState,
  loadInstagramState,
  parseInstagramFeedXml,
  normalizeWebhookPost,
  buildInstagramAnnouncement,
  handleInstagramWebhook
} = require('../modules/instagramWatcher');
const config = require('../config');
const { EventEmitter } = require('events');

test('Discord modals never exceed 5 ActionRows', () => {
  const state = {
    ...getDefaultState(),
    title: 'A'.repeat(300),
    description: 'B'.repeat(4200),
    image: 'https://example.com/img.png',
    thumbnail: 'https://example.com/thumb.png',
    footer: 'F'.repeat(2100),
    url: 'https://gremioestelar.com',
    buttonText: 'Ir al Gremio',
    buttonUrl: 'https://gremioestelar.com',
    fields: [
      { name: 'Fecha', value: 'Hoy' },
      { name: 'Lugar', value: 'Voz' }
    ]
  };

  const cModal = buildContentModal(state).toJSON();
  assert.equal(cModal.components.length, 5);

  const fModal = buildFieldsModal(state).toJSON();
  assert.equal(fModal.components.length, 5);

  const eModal = buildEditMessageModal('123', '456', {
    title: 'Hola',
    description: 'Mundo',
    image: { url: 'https://example.com/1.png' },
    thumbnail: { url: 'https://example.com/2.png' },
    footer: { text: 'Pie' }
  }).toJSON();
  assert.equal(eModal.components.length, 5);
});

test('Dashboard components stay simplified to 4 ActionRows', () => {
  const state = getDefaultState();
  const rows = buildDashboardComponents(state, 'es', null);
  assert.equal(rows.length, 4);
  const channelRow = rows[0].toJSON();
  assert.equal(channelRow.components[0].type, 8); // ChannelSelect
  const mentionRow = rows[1].toJSON();
  assert.equal(mentionRow.components[0].custom_id, 'db_mention');
  const styleRow = rows[2].toJSON();
  assert.equal(styleRow.components[0].type, 3); // StringSelect
  assert.equal(styleRow.components[0].custom_id, 'db_style');
  const buttonRow = rows[3].toJSON();
  assert.equal(buttonRow.components.length, 5);
});

test('EmbedBuilder handles null footer and oversized content safely', () => {
  const e = embedBuilder.createAnnouncement({
    title: 'T'.repeat(300),
    description: 'D'.repeat(4200),
    footer: null,
    image: 'not-a-url',
    thumbnail: 'https://example.com/logo.png',
    fields: [{ name: 'N'.repeat(300), value: 'V'.repeat(1100) }]
  }).toJSON();

  assert.equal(e.title.length, 256);
  assert.equal(e.description.length, 4096);
  assert.equal(typeof e.footer.text, 'string');
  assert.ok(e.footer.text.length > 0);
  assert.equal(e.image, undefined);
  assert.equal(e.thumbnail.url, 'https://example.com/logo.png');
  assert.equal(e.fields[0].name.length, 256);
  assert.equal(e.fields[0].value.length, 1024);

  const promo = buildEmbed({ ...getDefaultState(), title: 'Ok', description: 'Body', type: 'promotional' }).toJSON();
  assert.ok(promo.author.name.includes('PROMOCIÓN'));
});

test('Link button row only builds for valid button text + URL', () => {
  assert.equal(embedBuilder.buildLinkButtonRow({ buttonText: 'Click', buttonUrl: 'invalid' }), null);
  const row = embedBuilder.buildLinkButtonRow({ buttonText: 'Ir a la web', buttonUrl: 'https://gremioestelar.com' }).toJSON();
  assert.equal(row.components[0].style, 5); // Link button
  assert.equal(row.components[0].url, 'https://gremioestelar.com');
});

test('Formatting: timestamps respect UTC-5 offset and autoFormat avoids double bold', () => {
  // 2026-12-05 20:00 UTC-5 == 2026-12-06 01:00:00 UTC -> 1796518800
  const ts = parseToDiscordTimestamp('05/12/2026 20:00', -5);
  assert.equal(ts, '<t:1796518800:F> • <t:1796518800:R>');

  const formatted = autoFormatMarkdown('Atención: **Fecha** mañana en Lugar principal');
  assert.equal(formatted, '**Atención**: **Fecha** mañana en **Lugar** principal');

  assert.equal(isValidHttpUrl('https://gremioestelar.com'), true);
  assert.equal(isValidHttpUrl('javascript:alert(1)'), false);

  const btnOnlyUrl = parseUrlOrButton('https://gremioestelar.com');
  assert.equal(btnOnlyUrl.url, 'https://gremioestelar.com');
  assert.equal(btnOnlyUrl.buttonUrl, null);

  const btnWithLabel = parseUrlOrButton('☕ Entrar | https://gremioestelar.com');
  assert.equal(btnWithLabel.buttonText, '☕ Entrar');
  assert.equal(btnWithLabel.buttonUrl, 'https://gremioestelar.com');
});

test('Schedule time parser handles relative delays, dates, and rejections', () => {
  const now = Date.UTC(2026, 11, 3, 1, 0, 0); // 2026-12-02 20:00 UTC-5
  const r1 = parseScheduleTime('15m', now, -5);
  assert.equal(r1.ok, true);
  assert.equal(r1.runAtMs, now + 15 * 60 * 1000);

  const r2 = parseScheduleTime('1h30m', now, -5);
  assert.equal(r2.ok, true);
  assert.equal(r2.runAtMs, now + 90 * 60 * 1000);

  const r3 = parseScheduleTime('21:00', now, -5);
  assert.equal(r3.ok, true);
  assert.equal(r3.runAtMs, now + 60 * 60 * 1000);

  const rBad = parseScheduleTime('5s', now, -5);
  assert.equal(rBad.ok, false);

  const rPast = parseScheduleTime('01/01/2020 12:00', now, -5);
  assert.equal(rPast.ok, false);
});

test('Scheduler persists and executes due jobs', async () => {
  const tmpFile = path.join(os.tmpdir(), `hz-test-sch-${Date.now()}.json`);
  try {
    scheduler.loadScheduled(tmpFile);
    const job = scheduler.addScheduled({
      guildId: 'g1',
      channelId: 'c1',
      authorId: 'u1',
      runAtMs: 1000,
      state: { title: 'Test' }
    }, tmpFile);
    assert.equal(scheduler.listScheduled('g1').length, 1);

    let executed = null;
    const count = await scheduler.processDueJobs(async (j) => {
      executed = j.id;
    }, 2000, tmpFile);

    assert.equal(count, 1);
    assert.equal(executed, job.id);
    assert.equal(scheduler.listScheduled('g1').length, 0);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

function assertOptionsOrdering(options, ctx) {
  if (!Array.isArray(options)) return;
  let seenOptional = false;
  for (const opt of options) {
    if (opt.required) {
      assert.equal(seenOptional, false, `Required option ${opt.name} in ${ctx} came after optional`);
    } else if (opt.type !== 1 && opt.type !== 2) {
      seenOptional = true;
    }
    if (Array.isArray(opt.options)) {
      assertOptionsOrdering(opt.options, `${ctx} ${opt.name}`);
    }
  }
}

test('Slash commands schema places required options before optional options and registers /instagram', () => {
  const names = commands.map(c => c.name);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.includes('instagram'));

  const igCmd = commands.find(c => c.name === 'instagram');
  const igSubs = igCmd.options.map(o => o.name);
  assert.deepEqual(igSubs, ['configurar', 'estado', 'probar', 'comprobar', 'publicar', 'activar', 'pausar']);

  for (const cmd of commands) {
    assertOptionsOrdering(cmd.options, `/${cmd.name}`);
  }
});

test('Instagram parser supports RSS 2.0 and Atom with Reel detection', () => {
  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
    <channel>
      <item>
        <guid>ig_post_1</guid>
        <link>https://www.instagram.com/p/ABC123/</link>
        <description><![CDATA[Hola &amp; bienvenidos<br/>al Gremio!]]></description>
        <media:content url="https://cdn.example.com/photo.jpg" medium="image" />
        <pubDate>Sun, 13 Dec 2026 12:00:00 GMT</pubDate>
      </item>
    </channel>
  </rss>`;

  const rssPosts = parseInstagramFeedXml(rssXml, 'gremioestelar');
  assert.equal(rssPosts.length, 1);
  assert.equal(rssPosts[0].id, 'ig_post_1');
  assert.equal(rssPosts[0].url, 'https://www.instagram.com/p/ABC123/');
  assert.equal(rssPosts[0].caption, 'Hola & bienvenidos\nal Gremio!');
  assert.equal(rssPosts[0].imageUrl, 'https://cdn.example.com/photo.jpg');
  assert.equal(rssPosts[0].mediaType, 'IMAGE');
  assert.equal(rssPosts[0].username, 'gremioestelar');

  const atomXml = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <id>ig_reel_9</id>
      <link href="https://www.instagram.com/reel/XYZ999/" />
      <author><name>@hoshizora_maid</name></author>
      <content type="html">&lt;p&gt;Nuevo reel del cafe&lt;/p&gt;&lt;img src="https://cdn.example.com/reel-thumb.jpg" /&gt;</content>
      <updated>2026-12-13T14:00:00Z</updated>
    </entry>
  </feed>`;

  const atomPosts = parseInstagramFeedXml(atomXml);
  assert.equal(atomPosts.length, 1);
  assert.equal(atomPosts[0].mediaType, 'REEL');
  assert.equal(atomPosts[0].username, 'hoshizora_maid');
  assert.equal(atomPosts[0].imageUrl, 'https://cdn.example.com/reel-thumb.jpg');
  assert.equal(atomPosts[0].caption, 'Nuevo reel del cafe');
});

test('Instagram webhook normalizer and embed builder produce expected card + button', () => {
  const post = normalizeWebhookPost({
    post_url: 'https://www.instagram.com/reel/R123/',
    photo_url: 'https://cdn.example.com/cover.png',
    handle: '@gremioestelar',
    text: '¡No te pierdas este reel!'
  });

  assert.equal(post.username, 'gremioestelar');
  assert.equal(post.mediaType, 'REEL');
  assert.equal(post.imageUrl, 'https://cdn.example.com/cover.png');

  const { embed, components } = buildInstagramAnnouncement(post, { header: '📸 ¡Nueva publicación en Instagram!' });
  const json = embed.toJSON();
  assert.equal(json.color, 0xe1306c);
  assert.equal(json.title, '🎬 ¡Nuevo Reel en Instagram!');
  assert.equal(json.author.url, 'https://www.instagram.com/gremioestelar/');
  assert.equal(json.image.url, 'https://cdn.example.com/cover.png');
  assert.equal(components.length, 1);
  const btn = components[0].toJSON().components[0];
  assert.equal(btn.style, 5);
  assert.equal(btn.label, '🎬 Ver Reel en Instagram');
  assert.equal(btn.url, 'https://www.instagram.com/reel/R123/');
});

test('Instagram webhook handler authenticates secret, publishes, and deduplicates', async () => {
  const tmpFile = path.join(os.tmpdir(), `hz-ig-test-${Date.now()}.json`);
  try {
    const state = loadInstagramState(tmpFile);
    state.channelId = 'chan_ig_1';
    state.webhookSecret = 'super-secret-token';
    state.enabled = true;
    state.mention = '@everyone';
    require('../modules/instagramWatcher').saveInstagramState(state, tmpFile);

    let sentCount = 0;
    const mockChannel = {
      id: 'chan_ig_1',
      isTextBased: () => true,
      send: async () => {
        sentCount++;
        return { url: `https://discord.com/channels/1/chan_ig_1/${sentCount}` };
      }
    };
    const mockClient = {
      user: { displayAvatarURL: () => 'https://cdn.example.com/bot.png' },
      channels: { cache: new Map([['chan_ig_1', mockChannel]]) }
    };

    const invokeWebhook = async ({ headers = {}, url = '/webhook/instagram', payload }) => {
      const req = new EventEmitter();
      req.method = 'POST';
      req.url = url;
      req.headers = headers;

      let statusCode = 0;
      let rawOut = '';
      const res = {
        writableEnded: false,
        writeHead(code) { statusCode = code; },
        end(chunk) { rawOut += chunk || ''; this.writableEnded = true; }
      };

      const promise = handleInstagramWebhook(req, res, mockClient, { filePath: tmpFile });
      req.emit('data', Buffer.from(JSON.stringify(payload)));
      req.emit('end');
      await promise;
      return { statusCode, json: JSON.parse(rawOut) };
    };

    const payload = {
      id: 'post_dedupe_1',
      url: 'https://www.instagram.com/p/Test1/',
      caption: 'Hola Instagram',
      image_url: 'https://cdn.example.com/1.jpg'
    };

    const unauthorized = await invokeWebhook({
      headers: { 'x-webhook-secret': 'wrong' },
      payload
    });
    assert.equal(unauthorized.statusCode, 401);
    assert.equal(sentCount, 0);

    const first = await invokeWebhook({
      headers: { 'x-webhook-secret': 'super-secret-token' },
      payload
    });
    assert.equal(first.statusCode, 200);
    assert.equal(first.json.ok, true);
    assert.equal(first.json.duplicate, false);
    assert.equal(sentCount, 1);

    const second = await invokeWebhook({
      url: '/webhook/instagram?secret=super-secret-token',
      payload
    });
    assert.equal(second.statusCode, 200);
    assert.equal(second.json.ok, true);
    assert.equal(second.json.duplicate, true);
    assert.equal(sentCount, 1);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('Instagram defaults target @hoshizoramaid and Hoshizora channel', () => {
  const def = getDefaultInstagramState();
  assert.equal(def.username, 'hoshizoramaid');
  assert.equal(def.channelId, config.channels.announcements.hoshizora);
});
