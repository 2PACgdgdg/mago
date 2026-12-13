// Gera build/icon.ico (7 tamanhos, PNG dentro do ICO) e build/icon.png (512 px) a partir de build/icon.svg.
// Até 32 px usa build/icon-small.svg (só a cabeça do mago, com traço mais grosso): o desenho inteiro some nesses tamanhos.
// Usa o próprio Electron para desenhar o SVG (nenhuma dependência nova). Uso: npm run icon
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const buildDir = path.resolve(__dirname, '..', 'build');
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const SMALL_MAX = 32;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const svgFor = (size) => pathToFileURL(path.join(buildDir, size <= SMALL_MAX ? 'icon-small.svg' : 'icon.svg')).href;

/** Pixels BGRA do SVG com `size` px de lado sobre o fundo dado (a janela é a mesma para todas as capturas). */
async function capture(win, size, background) {
  await win.webContents.executeJavaScript(
    '(() => { document.body.style.background=' +
      JSON.stringify(background) +
      ';const i=document.images[0];i.src=' +
      JSON.stringify(svgFor(size)) +
      ';i.style.width=i.style.height=' +
      JSON.stringify(size + 'px') +
      ';return i.decode(); })()'
  );
  await sleep(250);
  let image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  // Em telas com escala de 125%/150% a captura sai maior que o pedido: reduz para o tamanho exato.
  const got = image.getSize();
  if (got.width !== size || got.height !== size) image = image.resize({ width: size, height: size, quality: 'best' });
  return image.toBitmap();
}

/**
 * Janelas transparentes e fora da tela não funcionam em todo Windows, então o SVG é desenhado sobre preto e sobre branco e a
 * transparência vem da diferença: com cor C e opacidade a, sobre preto = a*C e sobre branco = a*C + (1-a)*255.
 */
async function render(win, size) {
  const onBlack = await capture(win, size, '#000000');
  const onWhite = await capture(win, size, '#ffffff');
  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size * 4; i += 4) {
    const diff = (onWhite[i] - onBlack[i] + (onWhite[i + 1] - onBlack[i + 1]) + (onWhite[i + 2] - onBlack[i + 2])) / (3 * 255);
    const alpha = Math.min(1, Math.max(0, 1 - diff));
    if (alpha < 0.004) continue; // totalmente transparente
    for (let c = 0; c < 3; c++) out[i + c] = Math.min(255, Math.round(onBlack[i + c] / alpha));
    out[i + 3] = Math.round(alpha * 255);
  }
  return nativeImage.createFromBitmap(out, { width: size, height: size }).toPNG();
}

function buildIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reservado
  header.writeUInt16LE(1, 2); // tipo: ícone
  header.writeUInt16LE(pngs.length, 4);
  const entries = [];
  let offset = 6 + 16 * pngs.length;
  for (const { size, data } of pngs) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0); // largura (0 = 256)
    e.writeUInt8(size >= 256 ? 0 : size, 1); // altura
    e.writeUInt8(0, 2); // paleta
    e.writeUInt8(0, 3); // reservado
    e.writeUInt16LE(1, 4); // planos
    e.writeUInt16LE(32, 6); // bits por pixel
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

app.whenReady().then(async () => {
  const page = path.join(os.tmpdir(), 'mago-icon-' + process.pid + '.html');
  try {
    const svg = path.join(buildDir, 'icon.svg');
    // Uma única janela para todos os tamanhos (criar uma segunda janela depois de destruir a primeira falha em alguns Windows).
    const win = new BrowserWindow({ width: 600, height: 600, useContentSize: true, show: false, webPreferences: { sandbox: true } });
    fs.writeFileSync(
      page,
      '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;overflow:hidden}img{position:absolute;left:0;top:0;display:block}</style><img src="' +
        pathToFileURL(svg).href +
        '">'
    );
    await win.loadFile(page);
    const pngs = [];
    for (const size of ICO_SIZES) pngs.push({ size, data: await render(win, size) });
    fs.writeFileSync(path.join(buildDir, 'icon.ico'), buildIco(pngs));
    fs.writeFileSync(path.join(buildDir, 'icon.png'), await render(win, 512));
    console.log('icon.ico: ' + pngs.map((p) => p.size + 'px/' + p.data.length + 'B').join(', '));
    console.log('icon.png: 512px');
    fs.rmSync(page, { force: true });
    app.exit(0);
  } catch (error) {
    fs.rmSync(page, { force: true });
    console.error('Falha ao gerar o ícone:', error);
    app.exit(1);
  }
});
