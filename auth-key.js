const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const readline = require("readline");

// Phai giong het SECRET trong make-key.js
const SECRET = "CHUOI_BI_MAT_CUA_BAN_2026";
const KEY_FILE = path.join(__dirname, ".license.key");
const USAGE_FILE = path.join(__dirname, ".usage.json");

function parseAndVerifyKey(key) {
  const parts = String(key || "").trim().split(".");
  if (parts.length !== 2) return { ok: false, reason: "Dinh dang key sai." };

  const [payload, sig] = parts;
  const segs = payload.split("-");
  if (segs.length < 4) return { ok: false, reason: "Thieu thong tin trong key." };

  const quotaPart = segs.pop();
  const expPart = segs.pop();
  const nonce = segs.pop();
  const label = segs.join("-");
  if (!label || !nonce) return { ok: false, reason: "Key thieu nhan." };

  const expectedSig = crypto
    .createHmac("sha256", SECRET)
    .update(payload)
    .digest("hex")
    .slice(0, 10)
    .toUpperCase();

  if (sig.toUpperCase() !== expectedSig) {
    return { ok: false, reason: "Key khong hop le (sai chu ky)." };
  }

  const expUnix = expPart === "0" ? 0 : parseInt(expPart, 36);
  const quota = quotaPart === "0" ? 0 : parseInt(quotaPart, 36);

  if (!Number.isFinite(expUnix) || !Number.isFinite(quota)) {
    return { ok: false, reason: "Du lieu han dung/han muc loi." };
  }

  if (expUnix > 0 && Math.floor(Date.now() / 1000) > expUnix) {
    return { ok: false, reason: "Key da het han su dung." };
  }

  return { ok: true, label, expUnix, quota };
}

function consumeQuota(key, quota) {
  if (!quota || quota <= 0) return { ok: true };

  let usage = {};
  if (fs.existsSync(USAGE_FILE)) {
    try {
      usage = JSON.parse(fs.readFileSync(USAGE_FILE, "utf8"));
    } catch (_) {
      usage = {};
    }
  }

  const used = usage[key] || 0;
  if (used >= quota) {
    return { ok: false, reason: `Da het han muc su dung (${used}/${quota} luot).` };
  }

  usage[key] = used + 1;
  fs.writeFileSync(USAGE_FILE, JSON.stringify(usage, null, 2), "utf8");
  return { ok: true, used: usage[key], quota };
}

function askKey(promptText) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(promptText, (ans) => {
      rl.close();
      resolve(ans.trim());
    });
  });
}

async function requireValidKey() {
  let key = process.env.TOOL_KEY || "";
  if (!key && fs.existsSync(KEY_FILE)) {
    key = fs.readFileSync(KEY_FILE, "utf8").trim();
  }
  if (!key) {
    key = await askKey("Nhap key kich hoat tool: ");
  }

  const check = parseAndVerifyKey(key);
  if (!check.ok) {
    console.error("Tu choi truy cap:", check.reason);
    if (fs.existsSync(KEY_FILE)) fs.unlinkSync(KEY_FILE);
    process.exit(1);
  }

  const qCheck = consumeQuota(key, check.quota);
  if (!qCheck.ok) {
    console.error("Tu choi truy cap:", qCheck.reason);
    process.exit(1);
  }

  fs.writeFileSync(KEY_FILE, key, "utf8");
  if (check.quota > 0) {
    console.log(`Key hop le (${check.label}) - Da dung ${qCheck.used}/${check.quota} luot.`);
  } else {
    console.log(`Key hop le (${check.label}) - Khong gioi han han muc.`);
  }
}

module.exports = { requireValidKey };
