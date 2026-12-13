/** Substituído pelo esbuild (scripts/build-config.mjs) com a versão do package.json. */
declare const __APP_VERSION__: string;

/** SHA-256 de cada script em resources/scripts, calculado no build (scripts/script-hashes.mjs). */
declare const __SCRIPT_HASHES__: Readonly<Record<string, string>>;

/** Acesso de administrador embutido no build (scripts/admin-credential.mjs); null quando o dono não definiu. */
declare const __ADMIN_CREDENTIAL__: { v: 1; user: string; password: string; owner?: boolean } | null;
