'use strict';

// Bảng màu phong cách anime đêm (đậm nhạt 24-bit RGB)
const PALETTE = {
  bg: [13, 19, 38],       // Xanh đêm sâu
  sky2: [24, 38, 72],     // Xanh chàm
  moon: [254, 240, 138],  // Trăng / ánh sáng vàng nhạt
  hair: [49, 46, 129],    // Tóc tím than anime
  hairHi: [129, 140, 248],// Ánh sáng trên tóc
  skin: [254, 215, 170],  // Da sáng
  eye: [56, 189, 248],    // Mắt xanh ngọc
  scarf: [250, 204, 21],  // Khăn choàng vàng nổi bật
  coat: [30, 41, 59],     // Áo khoác tối
  lantern: [251, 146, 60],// Đèn lồng cam ấm
  star: [248, 250, 252],  // Sao nhỏ
};

// Lưới bit 28x16 (mỗi ô là 1 bit màu)
const GRID = [
  '..*........._...............',
  '.......*........_....*......',
  '....*......__.........__....',
  '........._HHHHH_............',
  '........HHHHHHHHH.....*.....',
  '.......HHHEEHHEEHH..........',
  '.......HHHSSSSSHHH..........',
  '........HSSSSSSH............',
  '......._YYYYYYYY_.....L.....',
  '......YYYYYYYYYYYY...LLL....',
  '.....CCYYYYYYYYYYCC...L.....',
  '.....CCCCCCCCCCCCCC.........',
  '....CCCCCCCCCCCCCCCC........',
  '....CCCCCCCCCCCCCCCC........',
  '.....CCCCCCCCCCCCCC.........',
  '......____....____..........',
];

const CHAR_MAP = {
  '.': PALETTE.bg,
  '_': PALETTE.sky2,
  '*': PALETTE.star,
  '_': PALETTE.sky2,
  'H': PALETTE.hair,
  'E': PALETTE.hairHi,
  'S': PALETTE.skin,
  'Y': PALETTE.scarf,
  'C': PALETTE.coat,
  'L': PALETTE.lantern,
};

function fg(rgb) {
  return `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m`;
}

function bg(rgb) {
  return `\x1b[48;2;${rgb[0]};${rgb[1]};${rgb[2]}m`;
}

const RESET = '\x1b[0m';

/**
 * Render ảnh bit anime dạng nửa ô (▀) để tỷ lệ vuông vắn trên font monospace Termux
 * @param {{ compact?: boolean, title?: string }} opts
 */
function renderAnimeBitArt(opts = {}) {
  const compact = Boolean(opts.compact);
  const title = opts.title || 'AFK ANIME BIT VIEW';
  const lines = [];

  lines.push(`\x1b[1;36m=== ${title} ===${RESET}`);

  for (let y = 0; y < GRID.length; y += 2) {
    const rowTop = GRID[y] || '';
    const rowBot = GRID[y + 1] || rowTop;
    let line = '';

    for (let x = 0; x < rowTop.length; x++) {
      const cTop = CHAR_MAP[rowTop[x]] || PALETTE.bg;
      const cBot = CHAR_MAP[rowBot[x]] || PALETTE.bg;

      if (compact) {
        // Chế độ gọn cho thanh trạng thái khi đang chạy
        line += `${fg(cTop)}▀${RESET}`;
      } else {
        // Nửa trên màu cTop, nửa dưới màu cBot -> nét bit sắc và cao gấp đôi
        line += `${fg(cTop)}${bg(cBot)}▀${RESET}`;
      }
    }
    lines.push(line);
  }

  return lines.join('\n');
}

function printAnimeMenuBanner() {
  console.log(renderAnimeBitArt({ compact: false, title: 'MENU DIEU KHIEN' }));
}

function printAnimeRunHeader(infoText = '') {
  console.log(renderAnimeBitArt({ compact: true, title: 'BOT RUNNING' }));
  if (infoText) {
    console.log(`\x1b[33m${infoText}${RESET}`);
  }
}

module.exports = {
  renderAnimeBitArt,
  printAnimeMenuBanner,
  printAnimeRunHeader,
};
