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

test('Dashboard components stay within 5 ActionRows', () => {
  const state = getDefaultState();
  const rows = buildDashboardComponents(state, 'es', null);
  assert.equal(rows.length, 5);
  const channelRow = rows[1].toJSON();
  assert.equal(channelRow.components[0].type, 8); // ChannelSelect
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

test('Slash commands schema places required options before optional options', () => {
  const names = commands.map(c => c.name);
  assert.equal(new Set(names).size, names.length);

  for (const cmd of commands) {
    if (!cmd.options) continue;
    let seenOptional = false;
    for (const opt of cmd.options) {
      if (opt.required) {
        assert.equal(seenOptional, false, `Required option ${opt.name} in /${cmd.name} came after optional`);
      } else if (opt.type !== 1) {
        seenOptional = true;
      }
    }
  }
});
