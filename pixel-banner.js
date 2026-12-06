'use strict';

const FONT_3X5 = {
  A: [' # ', '# #', '###', '# #', '# #'],
  B: ['## ', '# #', '## ', '# #', '## '],
  C: [' ##', '#  ', '#  ', '#  ', ' ##'],
  D: ['## ', '# #', '# #', '# #', '## '],
  E: ['###', '#  ', '###', '#  ', '###'],
  F: ['###', '#  ', '###', '#  ', '#  '],
  G: [' ##', '#  ', '# #', '# #', ' ##'],
  H: ['# #', '# #', '###', '# #', '# #'],
  I: ['###', ' # ', ' # ', ' # ', '###'],
  J: [' ##', '  #', '  #', '# #', ' # '],
  K: ['# #', '# #', '## ', '# #', '# #'],
  L: ['#  ', '#  ', '#  ', '#  ', '###'],
  M: ['# #', '###', '###', '# #', '# #'],
  N: ['# #', '###', '###', '###', '# #'],
  O: [' # ', '# #', '# #', '# #', ' # '],
  P: ['## ', '# #', '## ', '#  ', '#  '],
  Q: [' # ', '# #', '# #', ' ##', '  #'],
  R: ['## ', '# #', '## ', '# #', '# #'],
  S: [' ##', '#  ', ' # ', '  #', '## '],
  T: ['###', ' # ', ' # ', ' # ', ' # '],
  U: ['# #', '# #', '# #', '# #', '###'],
  V: ['# #', '# #', '# #', '# #', ' # '],
  W: ['# #', '# #', '###', '###', '# #'],
  X: ['# #', '# #', ' # ', '# #', '# #'],
  Y: ['# #', '# #', ' # ', ' # ', ' # '],
  Z: ['###', '  #', ' # ', '#  ', '###'],
  '0': [' # ', '# #', '# #', '# #', ' # '],
  '1': [' # ', '## ', ' # ', ' # ', '###'],
  '2': ['## ', '  #', ' # ', '#  ', '###'],
  '3': ['## ', '  #', ' # ', '  #', '## '],
  '4': ['# #', '# #', '###', '  #', '  #'],
  '5': ['###', '#  ', '## ', '  #', '## '],
  '6': [' ##', '#  ', '###', '# #', ' # '],
  '7': ['###', '  #', ' # ', ' # ', ' # '],
  '8': [' # ', '# #', ' # ', '# #', ' # '],
  '9': [' # ', '# #', '###', '  #', '## '],
  ' ': ['  ', '  ', '  ', '  ', '  '],
  '-': ['   ', '   ', '###', '   ', '   '],
};

function fg(r, g, b) {
  return `\x1b[38;2;${r};${g};${b}m`;
}
function bg(r, g, b) {
  return `\x1b[48;2;${r};${g};${b}m`;
}
const RESET = '\x1b[0m';

function buildGrid(text) {
  const upper = String(text || '').toUpperCase();
  const glyphs = upper.split('').map((ch) => FONT_3X5[ch] || FONT_3X5[' ']);
  const rowsCount = 5;
  const grid = [];

  for (let r = 0; r < rowsCount + 1; r++) {
    let rowStr = '';
    for (let gIdx = 0; gIdx < glyphs.length; gIdx++) {
      const glyph = glyphs[gIdx];
      const w = glyph[0].length;
      for (let c = 0; c < w; c++) {
        const isMain = r < rowsCount && glyph[r][c] === '#';
        const isShadow =
          !isMain &&
          r > 0 &&
          c > 0 &&
          r - 1 < rowsCount &&
          glyph[r - 1][c - 1] === '#';
        rowStr += isMain ? 'M' : isShadow ? 'S' : '.';
      }
      if (gIdx < glyphs.length - 1) rowStr += '.';
    }
    grid.push(rowStr);
  }
  return grid;
}

function getSafeWidth() {
  const cols = process.stdout && process.stdout.columns ? process.stdout.columns : 48;
  return Math.max(20, cols - 2);
}

function renderCenteredBlock(text, boxWidth, opts = {}) {
  const mainCol = opts.color || [110, 231, 212];
  const shadowCol = opts.shadow || [22, 78, 99];
  const backCol = opts.bg || [10, 14, 24];

  const rawGrid = buildGrid(text);
  const contentW = rawGrid[0].length;
  const totalW = Math.min(boxWidth, Math.max(contentW + 2, 20));

  let fittedGrid = rawGrid;
  if (contentW > totalW) {
    fittedGrid = rawGrid.map((row) => row.slice(0, totalW));
  }

  const curW = fittedGrid[0].length;
  const padLeft = Math.max(0, Math.floor((totalW - curW) / 2));
  const padRight = Math.max(0, totalW - curW - padLeft);

  const grid = fittedGrid.map((row) => '.'.repeat(padLeft) + row + '.'.repeat(padRight));

  function cellRgb(ch) {
    if (ch === 'M') return mainCol;
    if (ch === 'S') return shadowCol;
    return backCol;
  }

  const lines = [];
  for (let y = 0; y < grid.length; y += 2) {
    const topLine = grid[y];
    const botLine = grid[y + 1] || '.'.repeat(totalW);
    let outLine = '';
    for (let x = 0; x < totalW; x++) {
      const tRgb = cellRgb(topLine[x]);
      const bRgb = cellRgb(botLine[x]);
      outLine += `${fg(tRgb[0], tRgb[1], tRgb[2])}${bg(bRgb[0], bRgb[1], bRgb[2])}▀`;
    }
    outLine += RESET;
    lines.push(outLine);
  }
  return lines.join('\n');
}

function renderPixelWordArt(linesOrText = ['TOOL AFK', 'LIEMVN'], opts = {}) {
  const boxW = getSafeWidth();
  const parts = Array.isArray(linesOrText) ? linesOrText : [String(linesOrText)];
  const spacer = `${fg(10, 14, 24)}${bg(10, 14, 24)}${' '.repeat(boxW)}${RESET}`;
  const blocks = parts.map((p) => renderCenteredBlock(p, boxW, opts));
  return [spacer, blocks.join('\n' + spacer + '\n'), spacer].join('\n');
}

function showMenuBanner(lines = ['TOOL AFK', 'LIEMVN'], subtitle = 'MENU') {
  const w = getSafeWidth();
  const head = `=== ${subtitle} ===`.slice(0, w);
  const foot = '='.repeat(Math.min(w, head.length));
  console.log(`\x1b[1;36m${head}${RESET}`);
  console.log(renderPixelWordArt(lines));
  console.log(`\x1b[1;36m${foot}${RESET}`);
}

function showRunBanner(titleText = 'TOOL TREO AFK LIEMVN', statusLine = 'DANG CHAY') {
  const w = getSafeWidth();
  const line = `[${statusLine}] ${titleText}`.slice(0, w);
  console.log(`\x1b[1;32m${line}\x1b[0m`);
}

module.exports = {
  renderPixelWordArt,
  showMenuBanner,
  showRunBanner,
};
