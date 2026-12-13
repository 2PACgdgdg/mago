// npm run admin:definir
// Define o usuário e a senha de ADMINISTRADOR do Mago (o acesso que libera a receita exata do Mago Tweaks).
// Você digita aqui, no seu terminal; a senha não aparece na tela e não é gravada: só o hash (scrypt, o mesmo das contas)
// vai para admin-credential.local.json, que fica fora do git e é embutido no próximo build.
// Depois, se você quiser, o script gera o instalador novo e o instala por cima (só para o seu usuário do Windows).
import { createHash, randomBytes, scrypt } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { ADMIN_CREDENTIAL_FILE } from './admin-credential.mjs';

const N = 2 ** 17;
const R = 8;
const P = 1;
const KEYLEN = 32;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => {
        // mostra a pergunta e a quebra de linha, mas não o que é digitado
        if (s.includes(question) || s === '\r\n' || s === '\n') rl.output.write(s);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

function problem(user, password) {
  if (password.length < 12) return 'Use pelo menos 12 caracteres.';
  if (password.length > 128) return 'Use no máximo 128 caracteres.';
  if (new Set(password).size < 6) return 'Use mais variedade de caracteres.';
  if (password.toLowerCase().includes(user)) return 'A senha não pode conter o usuário.';
  if (/^(.)\1+$/.test(password) || /^(0123456789|1234567890|qwertyuiop)/i.test(password)) return 'Essa senha é fácil demais de adivinhar.';
  return null;
}

const hashPassword = (password) =>
  new Promise((resolve, reject) => {
    const salt = randomBytes(16);
    scrypt(password.normalize('NFKC'), salt, KEYLEN, { N, r: R, p: P, maxmem: 128 * N * R + 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$'))
    );
  });

async function main() {
  console.log('\nAcesso de administrador do Mago');
  console.log('Este usuário e esta senha liberam, em Configurações, a receita EXATA do Mago Tweaks no Modo Extremo.');
  console.log('Use uma senha que você não usa em nenhum outro lugar: o hash dela vai dentro do instalador.\n');
  if (existsSync(ADMIN_CREDENTIAL_FILE)) console.log('Já existe um acesso definido. Continuar vai TROCAR o usuário e a senha (quem já tinha liberado precisa liberar de novo).\n');

  let user = '';
  for (;;) {
    user = (await ask('Usuário de administrador, por exemplo dono (aparece na tela; NÃO é a senha): ')).trim().toLowerCase();
    if (/^[a-z0-9][a-z0-9._-]{2,31}$/.test(user) && !user.includes('@')) break;
    console.log('Usuário inválido: use de 3 a 32 letras minúsculas, números, ponto, hífen ou _ (ex.: dono). Não use o seu e-mail nem a senha.');
  }
  let password = '';
  for (;;) {
    password = await ask('Senha de administrador (não aparece enquanto você digita): ', { hidden: true });
    const p = problem(user, password);
    if (p) {
      console.log(p);
      continue;
    }
    const again = await ask('Digite a senha de novo: ', { hidden: true });
    if (again === password) break;
    console.log('As duas senhas não são iguais. Vamos de novo.');
  }

  const credential = {
    v: 1,
    user: createHash('sha256').update(`mago-admin:${user}`, 'utf8').digest('hex'),
    password: await hashPassword(password),
    // instalador PESSOAL: a primeira conta criada nele já nasce com todos os privilégios, sem senha
    owner: true
  };
  password = '';
  writeFileSync(ADMIN_CREDENTIAL_FILE, JSON.stringify(credential, null, 2) + '\n', 'utf8');
  console.log(`\nPronto: o acesso foi gravado (só os hashes) em ${path.basename(ADMIN_CREDENTIAL_FILE)}.`);

  const build = (await ask('\nGerar o instalador novo e instalar agora por cima do Mago atual? (s/N) ')).trim().toLowerCase();
  if (build !== 's' && build !== 'sim') {
    console.log('Ok. O acesso entra no próximo "npm run dist".');
    return;
  }
  // um comando só (sem lista de argumentos): o Node não avisa de argumentos concatenados no shell
  const dist = spawnSync('npm run dist', { cwd: root, stdio: 'inherit', shell: true });
  if (dist.status !== 0) {
    console.log('O build falhou; nada foi instalado.');
    process.exit(1);
  }
  // o instalador DESTA versão (a pasta release pode ter instaladores de versões anteriores)
  const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const setup = `Mago-Setup-${version}.exe`;
  if (!existsSync(path.join(root, 'release', setup))) {
    console.log('Não achei o instalador em release\\.');
    process.exit(1);
  }
  console.log(`\nInstalando ${setup} (só para o seu usuário)…`);
  const inst = spawnSync(path.join(root, 'release', setup), ['/S', '/currentuser'], { stdio: 'inherit' });
  console.log(inst.status === 0 ? 'Instalado. Abra o Mago: a sua conta (a primeira deste PC) já tem todos os privilégios. Veja na aba Privilégios.' : 'O instalador terminou com erro.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
