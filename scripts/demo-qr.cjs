// Use the QR encoder shipped with npm inside the Node Docker image.
const QRCode = require('/usr/local/lib/node_modules/npm/node_modules/qrcode-terminal/vendor/QRCode');
const levels = require('/usr/local/lib/node_modules/npm/node_modules/qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');
const code = new QRCode(-1, levels.M);
code.addData(process.argv[2]);
code.make();
const size = code.getModuleCount() + 8;
let path = '';
const rows = [];
for (let y = 0; y < size; y++) {
  let row = '';
  for (let x = 0; x < size; x++) {
    const inside = x >= 4 && y >= 4 && x < size - 4 && y < size - 4;
    const dark = inside && code.isDark(y - 4, x - 4);
    row += dark ? '1' : '0';
    if (dark) path += `M${x},${y}h1v1h-1z`;
  }
  rows.push(row);
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="600" height="600" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="${path}"/></svg>`;
console.log(JSON.stringify({rows, svg}));
