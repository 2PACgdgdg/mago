import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { log } from '../log';

/** SHA-256 de um arquivo (em fluxo, sem carregar tudo na memória); null se ele não existe ou não pôde ser lido. */
export function sha256OfFile(file: string): Promise<string | null> {
  return new Promise((resolve) => {
    if (!existsSync(file)) return resolve(null);
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', () => resolve(null));
  });
}

/** Onde fica a arte que acompanha o app (resources/brand no pacote; a pasta do projeto em desenvolvimento). */
export function brandDir(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'brand') : path.join(app.getAppPath(), 'resources', 'brand');
}

/**
 * Deixa uma cópia ESTÁVEL do papel de parede na pasta de dados do app (o Windows guarda o caminho do papel de parede: se ele
 * apontasse para a pasta do programa, uma atualização ou desinstalação o quebraria) e informa o caminho ao script da ação pela
 * variável de ambiente MAGO_WALLPAPER (o script confere nome, caminho absoluto e conteúdo JPEG antes de usar).
 */
export function prepareWallpaper(dataDir: string): string | null {
  try {
    const source = path.join(brandDir(), 'mago-wallpaper.jpg');
    const target = path.join(dataDir, 'wallpaper', 'mago-wallpaper.jpg');
    if (!existsSync(source)) {
      log.warn('A arte do papel de parede não está nesta instalação; a ação do papel de parede fica indisponível.');
      return null;
    }
    mkdirSync(path.dirname(target), { recursive: true });
    if (!existsSync(target) || statSync(target).size !== statSync(source).size) copyFileSync(source, target);
    process.env['MAGO_WALLPAPER'] = target;
    return target;
  } catch (error) {
    log.warn('Não foi possível preparar o papel de parede do Mago', error);
    return null;
  }
}
