'use strict';

const fs = require('fs');
const os = require('os');

function readProcMemInfo() {
  try {
    const raw = fs.readFileSync('/proc/meminfo', 'utf8');
    const map = {};
    for (const line of raw.split('\n')) {
      const m = line.match(/^([A-Za-z0-9_()]+):\s+(\d+)\s*kB/i);
      if (m) map[m[1]] = Number(m[2]) * 1024; // chuyển sang bytes
    }
    if (map.MemTotal) {
      const total = map.MemTotal;
      const avail = map.MemAvailable != null ? map.MemAvailable : (map.MemFree || 0);
      const used = Math.max(0, total - avail);
      return { total, used, free: avail };
    }
  } catch (_) {}

  const total = os.totalmem();
  const free = os.freemem();
  return { total, used: Math.max(0, total - free), free };
}

function toMB(bytes) {
  return Number((bytes / (1024 * 1024)).toFixed(1));
}

function toGB(bytes) {
  return Number((bytes / (1024 * 1024 * 1024)).toFixed(2));
}

function getRamStats(botCount = null) {
  const sys = readProcMemInfo();
  const proc = process.memoryUsage();
  const botRssBytes = proc.rss || 0;
  const botHeapBytes = proc.heapUsed || 0;

  const sysUsedPct = sys.total > 0 ? Number(((sys.used / sys.total) * 100).toFixed(1)) : 0;
  const botShareOfSysPct = sys.total > 0 ? Number(((botRssBytes / sys.total) * 100).toFixed(2)) : 0;

  return {
    updatedAt: new Date().toISOString(),
    bots: Number.isInteger(botCount) ? botCount : undefined,
    system: {
      usedMB: toMB(sys.used),
      totalMB: toMB(sys.total),
      freeMB: toMB(sys.free),
      usedGB: toGB(sys.used),
      totalGB: toGB(sys.total),
      usedPercent: sysUsedPct,
    },
    botProcess: {
      rssMB: toMB(botRssBytes),
      heapUsedMB: toMB(botHeapBytes),
      percentOfSystem: botShareOfSysPct,
    },
    // Chuỗi hiển thị nhanh cho web
    label: `RAM Bot: ${toMB(botRssBytes)} MB (${botShareOfSysPct}%) | Máy dùng: ${toMB(sys.used)}/${toMB(sys.total)} MB (${sysUsedPct}%)`,
  };
}

module.exports = { getRamStats };
