// Lê o acesso de administrador definido pelo dono (admin-credential.local.json, gerado por `npm run admin:definir`).
// O arquivo fica FORA do git (.gitignore) e tem só hashes: o SHA-256 do usuário e o scrypt da senha. Sem ele, o build
// sai sem acesso de administrador (nenhuma conta consegue liberar a receita exata).
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ADMIN_CREDENTIAL_FILE = fileURLToPath(new URL('../admin-credential.local.json', import.meta.url));

export function readAdminCredential(file = process.env.MAGO_ADMIN_CREDENTIAL_FILE || ADMIN_CREDENTIAL_FILE) {
  if (!existsSync(file)) return null;
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  const ok =
    parsed &&
    parsed.v === 1 &&
    typeof parsed.user === 'string' &&
    /^[0-9a-f]{64}$/.test(parsed.user) &&
    typeof parsed.password === 'string' &&
    /^scrypt\$\d+\$\d+\$\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/.test(parsed.password) &&
    (parsed.owner === undefined || typeof parsed.owner === 'boolean');
  if (!ok) throw new Error(`${file} está num formato inesperado. Rode "npm run admin:definir" de novo.`);
  // owner: instalador PESSOAL do dono (a primeira conta criada nele já é administradora, sem senha)
  return { v: 1, user: parsed.user, password: parsed.password, ...(parsed.owner ? { owner: true } : {}) };
}
