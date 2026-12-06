const crypto = require("crypto");
const readline = require("readline");

// Doi chuoi bi mat nay thanh cua rieng ban (giu kin tuyet doi)
const SECRET = "CHUOI_BI_MAT_CUA_BAN_2026";

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

const ask = (q) => new Promise((res) => rl.question(q, (ans) => res(ans.trim())));

function calcExpiry(unit, amount) {
  const now = new Date();
  if (unit === "d" || unit === "ngay") {
    const exp = new Date(now.getTime() + amount * 86400000);
    return Math.floor(exp.getTime() / 1000);
  }
  if (unit === "m" || unit === "thang") {
    const exp = new Date(now);
    exp.setMonth(exp.getMonth() + amount);
    return Math.floor(exp.getTime() / 1000);
  }
  return 0; // 0 = khong gioi han thoi gian
}

async function main() {
  console.log("=== TAO KEY TUY CHINH ===");

  const labelRaw = await ask("1. Ten / nhan key (vd: USER1, VIP): ");
  const label = (labelRaw || "USER").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 12) || "USER";

  const timeType = (await ask("2. Kieu thoi han? Nhap [d = ngay], [m = thang], [0 = vinh vien]: ")).toLowerCase();
  let expUnix = 0;
  let durationLabel = "Vinh vien";

  if (timeType === "d" || timeType === "ngay" || timeType === "m" || timeType === "thang") {
    const numStr = await ask("   Nhap so luong (vd: 7, 30, 1, 3): ");
    const num = parseInt(numStr, 10);
    if (!Number.isFinite(num) || num <= 0) {
      console.error("So ngay/thang khong hop le.");
      rl.close();
      process.exit(1);
    }
    expUnix = calcExpiry(timeType, num);
    durationLabel = `${num} ${timeType.startsWith("m") ? "thang" : "ngay"}`;
  }

  const quotaStr = await ask("3. Han muc (vd: so lan chay / luot su dung, nhap 0 neu khong gioi han): ");
  const quota = parseInt(quotaStr || "0", 10);
  if (!Number.isFinite(quota) || quota < 0) {
    console.error("Han muc khong hop le.");
    rl.close();
    process.exit(1);
  }

  rl.close();

  const nonce = crypto.randomBytes(2).toString("hex").toUpperCase();
  // Dinh dang payload: NHAN-NONCE-EXPUNIX-QUOTA (base36 cho gon)
  const expPart = expUnix > 0 ? expUnix.toString(36).toUpperCase() : "0";
  const quotaPart = quota > 0 ? quota.toString(36).toUpperCase() : "0";
  const payload = `${label}-${nonce}-${expPart}-${quotaPart}`;

  const sig = crypto
    .createHmac("sha256", SECRET)
    .update(payload)
    .digest("hex")
    .slice(0, 10)
    .toUpperCase();

  const key = `${payload}.${sig}`;
  const expText = expUnix > 0 ? new Date(expUnix * 1000).toLocaleString("vi-VN") : "Khong gioi han";

  console.log("\n=== KET QUA ===");
  console.log("Key         :", key);
  console.log("Thoi han    :", durationLabel, `(Het han: ${expText})`);
  console.log("Han muc     :", quota > 0 ? `${quota} luot` : "Khong gioi han");
}

main();
