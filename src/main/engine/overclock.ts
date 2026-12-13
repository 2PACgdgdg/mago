import type { CompatCheck } from '@shared/recommendations';
import { type OcSection, type OcVerdict, type OverclockGuide } from '@shared/overclock';
import type { ScanResult } from '@shared/scan';
import { boolOf, cpuVendorOf, ev, fail, intelChipsetClass, numberOf, pass, ryzenSeries, show, stringOf, unknown } from './helpers';
import { sourcesFor } from './sources';

/** Intel Core de 13ª/14ª geração desktop (Raptor Lake-S), o mesmo recorte do artigo de instabilidade da Intel. */
function isRaptorDesktop(scan: ScanResult): boolean {
  if (cpuVendorOf(scan) !== 'Intel') return false;
  if (numberOf(scan.cpu.family) !== 6 || numberOf(scan.cpu.model) !== 183) return false;
  return /\bi[579]-1[34]\d{3}/i.test(stringOf(scan.cpu.name) ?? '');
}

/** Sufixos de processador desbloqueado que a Intel cita (K e X). Dedução pelo nome do modelo. */
const INTEL_UNLOCKED = /\b(?:i[3579]-\d{4,5}|Ultra\s+[3579]\s+\d{3})(?:K|KF|KS|X|XE)\b/i;

const INTEL_WARNING =
  'Segundo a Intel, alterar a frequência ou a tensão pode anular as garantias do produto e reduzir a estabilidade, a segurança, o desempenho e a vida útil do processador e de outros componentes.';
const AMD_WARNING_1 = 'A garantia da AMD não cobre danos causados por overclocking, mesmo quando ele é habilitado por hardware ou software da AMD.';
const AMD_WARNING_2 = 'Segundo a AMD, o uso do Precision Boost Overdrive invalida a garantia da AMD e pode anular as garantias do fabricante do sistema ou do varejista.';

function cpuSection(scan: ScanResult): OcSection {
  const vendor = cpuVendorOf(scan);
  const portable = boolOf(scan.platform.portable);
  const name = stringOf(scan.cpu.name) ?? 'Processador não identificado';
  const facts = [
    ev('Processador', scan.cpu.name),
    ev('Geração ou série', scan.cpu.generation),
    ev('Chipset da placa', scan.board.chipset),
    ev('Equipamento portátil', scan.platform.portable),
    ev('Temperatura da CPU (sensor)', scan.sensors.cpuTemperatureC, '°C')
  ];
  const base = { id: 'cpu' as const, title: 'Processador (overclock e undervolt)', component: name, facts };

  /* Notebook: política do produto, sem alegação técnica. */
  if (portable === true) {
    return {
      ...base,
      verdict: 'not-applicable',
      summary:
        'Este computador parece ser um notebook. O Mago não orienta overclock nem undervolt em notebook: ele não controla a refrigeração e, neste computador, não consegue acompanhar a temperatura. Isso é uma regra do Mago, e não uma afirmação de um fabricante.',
      checks: [],
      warnings: [],
      tools: [],
      sources: []
    };
  }

  /* ───── Intel ───── */
  if (vendor === 'Intel') {
    const unlocked = INTEL_UNLOCKED.test(name);
    const chipset = intelChipsetClass(stringOf(scan.board.chipset));
    const raptor = isRaptorDesktop(scan);
    const checks: CompatCheck[] = [
      unlocked
        ? pass('Processador desbloqueado (sufixo K ou X)', 'Dedução pelo nome do modelo. A Intel diz que o XTU funciona só com processadores desbloqueados (K e X).')
        : fail('Processador desbloqueado (sufixo K ou X)', 'O nome do modelo não tem sufixo K ou X. A Intel diz que o XTU funciona só com processadores desbloqueados (K e X).'),
      chipset === 'Z'
        ? pass('Chipset que suporta overclock completo (a Intel cita o "Z")', 'Chipset deduzido pelo nome da placa-mãe.')
        : chipset === null
          ? unknown('Chipset que suporta overclock completo (a Intel cita o "Z")', 'Não foi possível identificar o chipset da placa.')
          : unknown('Chipset que suporta overclock completo (a Intel cita o "Z")', 'A Intel cita chipsets "como o Z"; o chipset deduzido é ' + (stringOf(scan.board.chipset) ?? chipset) + ' e a página não lista os demais.'),
      unknown('A BIOS da placa permite alterar valores da CPU ou da RAM', 'O Windows não expõe isso; a Intel diz que costuma valer para chipsets Z ou X.')
    ];
    if (raptor) {
      checks.push(
        fail(
          'Orientação oficial da Intel para este processador',
          'Para os Core de 13ª e 14ª geração desktop, a Intel orienta usar uma BIOS com microcódigo 0x12F ou mais novo e seguir as configurações "Intel Default Settings". O artigo não fala de overclock, mas a orientação é manter as configurações padrão.'
        )
      );
    }
    const verdict: OcVerdict = raptor ? 'not-recommended' : !unlocked ? 'not-applicable' : chipset === 'Z' ? 'possible' : 'unknown';
    const summary = raptor
      ? 'Para este processador (Core de 13ª ou 14ª geração desktop), a orientação oficial da Intel é usar a BIOS com microcódigo 0x12F ou mais novo e as configurações Intel Default Settings. Por isso o Mago não orienta alterar frequência ou tensão nele. A atualização da BIOS aparece em Recomendações.'
      : !unlocked
        ? 'A ferramenta oficial de ajuste da Intel (XTU) funciona só com processadores desbloqueados (K e X), e o nome deste processador não indica um deles. Nada a avaliar aqui.'
        : chipset === 'Z'
          ? 'O processador parece desbloqueado e o chipset é da família Z, que a Intel cita como compatível com overclock completo. Isso significa só que o hardware é compatível com a ferramenta oficial: não é uma recomendação de fazê-lo.'
          : 'O processador parece desbloqueado, mas não foi possível confirmar que a placa suporta overclock completo (a Intel cita chipsets como o Z). Confirme na documentação do fabricante da placa.';
    return {
      ...base,
      verdict,
      summary,
      checks,
      warnings: [INTEL_WARNING],
      tools: unlocked && !raptor ? ['Intel Extreme Tuning Utility (XTU)', 'BIOS/UEFI da placa-mãe (o Mago não traz passo a passo de overclock: consulte o manual da placa)'] : [],
      sources: sourcesFor('intelXtu', 'intelXtuWarranty', ...(raptor ? (['intelVmin'] as const) : []))
    };
  }

  /* ───── AMD ───── */
  if (vendor === 'AMD') {
    const series = ryzenSeries(scan);
    const checks: CompatCheck[] = [];
    let verdict: OcVerdict;
    let summary: string;
    if (series === null) {
      checks.push(unknown('Série do Ryzen citada pela AMD para o PBO', 'Não foi possível identificar a série do Ryzen.'));
      verdict = 'unknown';
      summary = 'Não foi possível identificar a série do Ryzen, então não há como confirmar a compatibilidade com a fonte da AMD.';
    } else if (series < 3000) {
      checks.push(fail('Série do Ryzen citada pela AMD para o PBO', 'A AMD diz que processadores Ryzen de 2ª geração (incluindo o 3200G) não são compatíveis com o Precision Boost Overdrive.'));
      verdict = 'not-applicable';
      summary = 'A AMD informa que o Precision Boost Overdrive não é compatível com Ryzen de 2ª geração, e esta série é anterior à 3000.';
    } else if (series <= 4000) {
      checks.push(pass('Série do Ryzen citada pela AMD para o PBO', 'A página da AMD cita Ryzen de 3ª geração (série 3000) e oferece o Ryzen Master para as séries 3000 e 4000.'));
      verdict = 'possible';
      summary =
        'A série deste Ryzen é citada pela AMD como compatível com o Precision Boost Overdrive e com o Ryzen Master. Isso significa só que o hardware é compatível com a ferramenta oficial: não é uma recomendação de fazê-lo.';
    } else {
      checks.push(
        unknown(
          'Série do Ryzen citada pela AMD para o PBO',
          'A página da AMD usada pelo Mago cita as séries 3000 e 4000 e não menciona a série ' + series + '. O Mago não afirma compatibilidade sem fonte: confirme no site da AMD.'
        )
      );
      verdict = 'unknown';
      summary =
        'A página oficial da AMD que o Mago usa não menciona a série deste processador (' + series + '), então ele não confirma a compatibilidade. Consulte a página do Ryzen Master no site da AMD e o manual da sua placa.';
    }
    checks.push(unknown('Placa-mãe compatível', 'A AMD exige "uma placa-mãe compatível"; o Mago não consegue confirmar isso pela lista de placas.'));
    return {
      ...base,
      verdict,
      summary,
      checks,
      warnings: [AMD_WARNING_1, AMD_WARNING_2],
      tools: verdict === 'not-applicable' ? [] : ['AMD Ryzen Master (os ajustes de PBO e de Curve Optimizer podem ser feitos na hora ou pela BIOS, para valerem após reiniciar)'],
      sources: sourcesFor('amdRyzenMaster')
    };
  }

  return {
    ...base,
    verdict: 'unknown',
    summary: 'Não foi possível identificar o fabricante do processador, então não há como avaliar.',
    checks: [],
    warnings: [],
    tools: [],
    sources: []
  };
}

function memorySection(scan: ScanResult): OcSection {
  return {
    id: 'memory',
    title: 'Memória RAM',
    component: show(scan.memory.type) + ' · ' + show(scan.memory.totalGB, 'GB'),
    verdict: 'no-guidance',
    summary:
      'O perfil XMP ou EXPO é tratado como uma recomendação manual separada (veja Recomendações), com fonte do fabricante. Ajustes manuais de frequência, de tempos (timings) ou de tensão da memória não são orientados pelo Mago: ele não tem fonte oficial catalogada para isso.',
    facts: [ev('Tipo', scan.memory.type), ev('Velocidade configurada', scan.memory.configuredSpeedMHz, 'MT/s'), ev('Perfil XMP/EXPO', scan.memory.profileHint)],
    checks: [],
    warnings: [],
    tools: [],
    sources: []
  };
}

function gpuSection(scan: ScanResult): OcSection {
  const names = scan.gpus.map((g) => show(g.name)).join(', ') || 'Nenhuma placa de vídeo identificada';
  return {
    id: 'gpu',
    title: 'Placa de vídeo',
    component: names,
    verdict: 'no-guidance',
    summary:
      'O Mago não tem fonte oficial catalogada para orientar overclock ou undervolt de placa de vídeo e, por isso, não orienta. Ele só explica configurações de GPU que têm fonte do fabricante, em Recomendações.',
    facts: scan.gpus.map((g) => ev('Placa de vídeo', g.name)),
    checks: [],
    warnings: [],
    tools: [],
    sources: []
  };
}

/**
 * Avalia, para este computador, o que os fabricantes dizem sobre overclock e undervolt. Função pura e SOMENTE leitura:
 * não devolve ações, não sugere valores e não é usada pela execução.
 */
export function buildOverclockGuide(scan: ScanResult, generatedAt = Date.now()): OverclockGuide {
  const limitations: string[] = [];
  if (scan.sensors.cpuTemperatureC.value === null) {
    limitations.push(
      'O Mago não consegue ler a temperatura da CPU neste computador (o Windows não a expõe sem um driver de sensor). Sem a temperatura, ele não tem como ajudar a acompanhar o risco: esse acompanhamento teria que ser feito por outra ferramenta.'
    );
  }
  limitations.push('O Mago não consegue ler da BIOS se o overclock está liberado nem quais valores estão configurados lá.');
  return {
    scanId: scan.id,
    scanAt: scan.finishedAt,
    generatedAt,
    sections: [cpuSection(scan), memorySection(scan), gpuSection(scan)],
    limitations
  };
}
