/**
 * QUAL WINDOWS instalar neste PC (edição, versão, idioma, arquitetura), a partir da análise. Puro e testável.
 *
 * Fatos usados (todos de fontes oficiais da Microsoft, conferidas em 2026-12-13):
 *  - A versão mais nova é o Windows 11 26H2 (build 26300, lançado em 29/09/2026), e é a única ISO que a Microsoft distribui
 *    hoje. Home e Pro recebem atualizações até 10/10/2028.
 *  - O Windows 10 saiu do suporte em 14/10/2025; em casa, só recebe atualizações de segurança pelo programa ESU da Microsoft,
 *    que termina em 12/10/2027 (microsoft.com/windows/extended-security-updates).
 *  - Requisitos do Windows 11: UEFI com Secure Boot, TPM 2.0 e um processador da lista da Microsoft (na prática, Intel Core de
 *    8ª geração em diante e AMD Ryzen 2000 em diante, com exceções). O Mago estima pelo nome do processador e diz quando não
 *    tem certeza.
 *  - Home e Pro têm o MESMO desempenho em jogos. O Pro só acrescenta BitLocker, Área de Trabalho Remota (como servidor),
 *    Hyper-V e políticas de grupo. A ISO oficial traz as duas; o instalador ativa a edição da licença do PC.
 */

export interface WindowsAdviceInput {
  osName: string | null;
  edition: string | null;
  language: string | null;
  tpm: string | null;
  firmware: string | null;
  secureBoot: boolean | null;
  cpuName: string | null;
  cpuVendor: string | null;
  arm: boolean;
  /** Perfil de uso escolhido no Mago ("work" = Trabalho). */
  goal: string | null;
}

export interface WindowsAdvice {
  /** Ex.: "Windows 11 Pro 26H2". */
  title: string;
  edition: 'Pro' | 'Home' | 'mesma de hoje';
  version: '26H2';
  arch: 'x64' | 'ARM64';
  /** O PC atende aos requisitos do Windows 11: sim, não, ou o Mago não tem certeza. */
  meetsRequirements: boolean | null;
  /** Por que esta escolha, item a item. */
  reasons: string[];
  /** O que pede atenção (requisitos, licença). */
  warnings: string[];
  /** O ReviOS que o Modo Extremo vai usar nesta versão. */
  reviosVersion: '26.10';
}

/** Processador na lista do Windows 11? Pelo nome: true, false ou null (não dá para afirmar). */
export function cpuSupportsWindows11(name: string | null): boolean | null {
  if (!name) return null;
  if (/core\s*\(?tm\)?\s*ultra|core ultra/i.test(name)) return true;
  const intel = /\bi[3579]-(\d{4,5})/i.exec(name);
  if (intel) {
    const n = intel[1]!;
    const gen = n.length === 5 ? Number(n.slice(0, 2)) : Number(n[0]);
    return gen >= 8;
  }
  const ryzen = /ryzen\s+(?:threadripper\s+)?(?:\d\s+)?(\d)(\d)\d{2}/i.exec(name);
  if (ryzen) {
    const series = Number(ryzen[1]);
    if (series >= 3) return true;
    if (series === 1) return false;
    // Ryzen 2000: os de desktop sim; os 2200G/2400G (primeira geração) não. Na dúvida, o Mago não afirma.
    return /\b2[2-4]00G/i.test(name) ? false : true;
  }
  return null;
}

export function adviseWindows(input: WindowsAdviceInput): WindowsAdvice {
  const reasons: string[] = [];
  const warnings: string[] = [];

  // Edição: manter a da licença (a ativação volta sozinha); o Pro não dá desempenho.
  const ed = `${input.edition ?? ''} ${input.osName ?? ''}`;
  let edition: WindowsAdvice['edition'];
  if (/professional|\bpro\b/i.test(ed)) {
    edition = 'Pro';
    reasons.push('Pro, a mesma edição de hoje: a licença deste PC é Pro e volta sozinha depois de instalar, sem digitar chave.');
  } else if (/core|home/i.test(ed)) {
    edition = 'Home';
    reasons.push('Home, a mesma edição de hoje: tem o mesmo desempenho em jogos que o Pro, e a licença volta sozinha. O Pro exigiria comprar outra licença.');
    if (input.goal === 'work') reasons.push('Se você precisar de BitLocker ou de acessar este PC pela Área de Trabalho Remota no trabalho, aí sim o Pro faz diferença.');
  } else {
    edition = 'mesma de hoje';
    reasons.push('A mesma edição de hoje: o instalador usa a licença deste PC para escolher e ativar.');
  }

  // Requisitos do Windows 11.
  const tpm2 = input.tpm ? /2\.0/.test(input.tpm) : null;
  const uefi = input.firmware ? /uefi/i.test(input.firmware) : null;
  const cpu = cpuSupportsWindows11(input.cpuName);
  const checks = [tpm2, uefi, cpu];
  const meetsRequirements = checks.includes(false) ? false : checks.includes(null) ? null : true;
  if (meetsRequirements === true) {
    reasons.push('Este PC atende aos requisitos do Windows 11 (UEFI, TPM 2.0 e um processador da lista da Microsoft).');
  } else if (meetsRequirements === false) {
    const miss = [tpm2 === false ? 'TPM 2.0' : null, uefi === false ? 'UEFI' : null, cpu === false ? 'processador da lista da Microsoft' : null].filter(Boolean).join(', ');
    warnings.push(
      `Este PC não atende a todos os requisitos do Windows 11 (falta: ${miss}). Dá para instalar marcando no Rufus a opção de remover a exigência de TPM e Secure Boot, mas a Microsoft não dá suporte a instalações assim.`
    );
    warnings.push(
      'A outra saída é o Windows 10 22H2, mas ele saiu do suporte: em casa, só recebe atualizações de segurança pelo programa ESU da Microsoft, até 12/10/2027.'
    );
  } else {
    warnings.push('O Mago não conseguiu confirmar todos os requisitos do Windows 11 neste PC. Confira com o app Verificação de Integridade do PC, da Microsoft.');
  }
  if (input.secureBoot === false && uefi === true) {
    warnings.push('O Secure Boot está desligado. Ligue na BIOS antes de instalar (alguns jogos com anti-cheat exigem).');
  }

  reasons.push('Versão 26H2, a mais nova: é a única que a Microsoft distribui hoje e recebe atualizações até outubro de 2028. O Modo Extremo usa com ela o ReviOS 26.10.');
  const arch: WindowsAdvice['arch'] = input.arm ? 'ARM64' : 'x64';
  if (input.arm) reasons.push('ARM64, porque o processador deste PC é ARM.');
  reasons.push('Evite ISOs "modificadas" de sites de terceiros e as edições N, LTSC e Enterprise: o Mago baixa a ISO oficial da Microsoft e confere o hash.');

  const editionName = edition === 'mesma de hoje' ? '' : ` ${edition}`;
  return { title: `Windows 11${editionName} 26H2`, edition, version: '26H2', arch, meetsRequirements, reasons, warnings, reviosVersion: '26.10' };
}
