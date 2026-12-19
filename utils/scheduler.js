const fs = require('fs');
const path = require('path');

const SCHEDULE_FILE = path.join(__dirname, '..', 'scheduled.json');

let scheduledJobs = [];
let intervalHandle = null;
let ticking = false;

function loadScheduled(filePath = SCHEDULE_FILE) {
  try {
    if (!fs.existsSync(filePath)) {
      scheduledJobs = [];
      return scheduledJobs;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    scheduledJobs = Array.isArray(parsed) ? parsed : [];
    return scheduledJobs;
  } catch (err) {
    console.error('Error cargando anuncios programados:', err.message);
    scheduledJobs = [];
    return scheduledJobs;
  }
}

function saveScheduled(filePath = SCHEDULE_FILE) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(scheduledJobs, null, 2), 'utf8');
  } catch (err) {
    console.error('Error guardando anuncios programados:', err.message);
  }
}

function addScheduled(job, filePath = SCHEDULE_FILE) {
  const id = job.id || `sch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const entry = {
    id,
    guildId: job.guildId,
    channelId: job.channelId,
    authorId: job.authorId,
    runAtMs: job.runAtMs,
    state: job.state
  };
  scheduledJobs.push(entry);
  saveScheduled(filePath);
  return entry;
}

function listScheduled(guildId = null) {
  const list = guildId ? scheduledJobs.filter(j => j.guildId === guildId) : [...scheduledJobs];
  return list.sort((a, b) => a.runAtMs - b.runAtMs);
}

function getScheduled(id, guildId = null) {
  return scheduledJobs.find(j => j.id === id && (!guildId || j.guildId === guildId)) || null;
}

function rescheduleJob(id, newRunAtMs, guildId = null, filePath = SCHEDULE_FILE) {
  const job = scheduledJobs.find(j => j.id === id && (!guildId || j.guildId === guildId));
  if (!job) return null;
  job.runAtMs = newRunAtMs;
  saveScheduled(filePath);
  return job;
}

function removeScheduled(id, guildId = null, filePath = SCHEDULE_FILE) {
  const idx = scheduledJobs.findIndex(j => j.id === id && (!guildId || j.guildId === guildId));
  if (idx === -1) return null;
  const [removed] = scheduledJobs.splice(idx, 1);
  saveScheduled(filePath);
  return removed;
}

async function processDueJobs(publishFn, nowMs = Date.now(), filePath = SCHEDULE_FILE) {
  if (ticking) return 0;
  ticking = true;
  let processed = 0;
  try {
    const due = scheduledJobs.filter(j => j.runAtMs <= nowMs);
    if (due.length === 0) return 0;

    for (const job of due) {
      // Remove before awaiting so a crash doesn't infinitely loop the same ping
      scheduledJobs = scheduledJobs.filter(j => j.id !== job.id);
      saveScheduled(filePath);
      try {
        await publishFn(job);
        processed++;
      } catch (err) {
        console.error(`Error ejecutando anuncio programado ${job.id}:`, err.message);
      }
    }
    return processed;
  } finally {
    ticking = false;
  }
}

function startScheduler(publishFn, intervalMs = 15_000) {
  loadScheduled();
  if (intervalHandle) clearInterval(intervalHandle);
  intervalHandle = setInterval(() => {
    void processDueJobs(publishFn);
  }, intervalMs);
  void processDueJobs(publishFn);
  return () => {
    if (intervalHandle) {
      clearInterval(intervalHandle);
      intervalHandle = null;
    }
  };
}

module.exports = {
  loadScheduled,
  saveScheduled,
  addScheduled,
  listScheduled,
  getScheduled,
  rescheduleJob,
  removeScheduled,
  processDueJobs,
  startScheduler
};
