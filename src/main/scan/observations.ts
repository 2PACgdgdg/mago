import type { Fact, Observation, ScanResult, SectionStatus } from '@shared/scan';

type Measured = Pick<
  ScanResult,
  'board' | 'cpu' | 'gpus' | 'memory' | 'storage' | 'os' | 'power' | 'security' | 'sensors' | 'startup' | 'drivers'
>;

const DAY_MS = 86_400_000;

function text(fact: Fact<unknown>): string {
  return fact.value === null ? 'indisponível' : String(fact.value);
}

/**
 * Observações são FATOS sobre o estado atual do computador, em linguagem neutra.
 * "attention" marca um estado objetivamente notável; nenhuma observação é uma recomendação
 * de alteração (as recomendações, com justificativa e compatibilidade, são da Fase 2).
 */
export function buildObservations(scan: Measured, sections: readonly SectionStatus[], now: number): Observation[] {
  const out: Observation[] = [];
  const add = (o: Observation) => out.push(o);

  // ── Análise ──
  for (const s of sections) {
    if (s.status === 'failed' || s.status === 'partial') {
      add({
        id: `analise.${s.id}`,
        area: 'analise',
        severity: 'attention',
        title: `A coleta de "${s.label}" ficou ${s.status === 'failed' ? 'sem resultado' : 'incompleta'}`,
        detail: `${s.message ?? 'Alguns dados não puderam ser lidos.'} Os campos afetados aparecem como indisponíveis, e o Mago não recomenda alterações baseadas em dados que não conseguiu verificar.`,
        evidence: s.errors
      });
    }
  }

  // ── Placa-mãe ──
  if (scan.board.secureBoot.value === false) {
    add({
      id: 'placa-mae.secure-boot-off',
      area: 'placa-mae',
      severity: 'info',
      title: 'Secure Boot está desativado',
      detail: 'O Windows informa que o Secure Boot não está ativo neste computador.',
      evidence: [`Secure Boot: ${text(scan.board.secureBoot)}`]
    });
  }

  // ── CPU ──
  if (scan.cpu.name.value !== null && scan.cpu.architecture.value === null) {
    add({
      id: 'cpu.arquitetura-nao-catalogada',
      area: 'cpu',
      severity: 'info',
      title: 'Arquitetura do processador não catalogada',
      detail: 'O Mago leu o processador, mas ele não está na tabela interna de microarquiteturas. Por isso não aplica regras específicas de arquitetura, em vez de adivinhar.',
      evidence: [`Modelo: ${text(scan.cpu.name)}`, `Família/modelo: ${text(scan.cpu.family)}/${text(scan.cpu.model)}`]
    });
  }

  // ── GPU ──
  if (scan.gpus.length > 1) {
    add({
      id: 'gpu.multiplas',
      area: 'gpu',
      severity: 'info',
      title: `${scan.gpus.length} adaptadores de vídeo detectados`,
      detail: 'Com mais de uma GPU, o Windows pode escolher qual usar em cada aplicativo. Regras de GPU devem considerar cada uma separadamente.',
      evidence: scan.gpus.map((g) => `${text(g.name)} (${text(g.kind)})`)
    });
  }
  for (const gpu of scan.gpus) {
    if (gpu.resizableBar.value === false) {
      add({
        id: `gpu.rebar-inativo.${gpu.id}`,
        area: 'gpu',
        severity: 'attention',
        title: `Resizable BAR parece desativado em ${text(gpu.name)}`,
        detail: 'A janela BAR1 da GPU tem o tamanho padrão, menor que a VRAM. Esta é uma dedução a partir do nvidia-smi.',
        evidence: [gpu.resizableBar.note ?? '']
      });
    } else if (gpu.resizableBar.value === true) {
      add({
        id: `gpu.rebar-ativo.${gpu.id}`,
        area: 'gpu',
        severity: 'info',
        title: `Resizable BAR parece ativo em ${text(gpu.name)}`,
        detail: 'A janela BAR1 cobre a VRAM. Esta é uma dedução a partir do nvidia-smi.',
        evidence: [gpu.resizableBar.note ?? '']
      });
    }
    const date = gpu.driverDate.value;
    if (typeof date === 'string') {
      const age = Math.floor((now - Date.parse(date)) / DAY_MS);
      if (Number.isFinite(age) && age > 365) {
        add({
          id: `gpu.driver-antigo.${gpu.id}`,
          area: 'gpu',
          severity: 'info',
          title: `Driver de ${text(gpu.name)} tem mais de um ano`,
          detail: 'Esta é a idade do pacote instalado. O Mago não consulta a internet, então não sabe se existe uma versão mais nova; confira no site do fabricante.',
          evidence: [`Data do driver: ${date}`, `Versão: ${text(gpu.driverVersion)}`]
        });
      }
    }
  }

  // ── Memória ──
  if (scan.memory.profileHint.value === 'provavelmente inativo') {
    add({
      id: 'memoria.perfil-inativo',
      area: 'memoria',
      severity: 'attention',
      title: 'A memória parece rodar abaixo da velocidade informada pelo módulo',
      detail: 'Pode ser a velocidade padrão (JEDEC) do módulo. Dedução a partir das velocidades que o Windows informa.',
      evidence: [`Configurada: ${text(scan.memory.configuredSpeedMHz)}`, `Informada pelo módulo: ${text(scan.memory.ratedSpeedMHz)}`]
    });
  } else if (scan.memory.profileHint.value === 'provavelmente ativo') {
    add({
      id: 'memoria.perfil-ativo',
      area: 'memoria',
      severity: 'info',
      title: 'Perfil de memória (XMP/EXPO) provavelmente ativo',
      detail: 'A velocidade configurada é maior que a informada pelo módulo. Dedução, não leitura direta do perfil.',
      evidence: [`Configurada: ${text(scan.memory.configuredSpeedMHz)}`, `Informada pelo módulo: ${text(scan.memory.ratedSpeedMHz)}`]
    });
  }
  const slotsTotal = scan.memory.slotsTotal.value;
  if (typeof scan.memory.channels.value === 'string' && scan.memory.channels.value.startsWith('canal único') && typeof slotsTotal === 'number' && slotsTotal >= 2) {
    add({
      id: 'memoria.canal-unico',
      area: 'memoria',
      severity: 'info',
      title: 'Apenas um módulo de memória instalado',
      detail: 'Com um único módulo, a memória opera em canal único.',
      evidence: [`Slots em uso: ${text(scan.memory.slotsUsed)} de ${text(scan.memory.slotsTotal)}`]
    });
  }

  // ── Armazenamento ──
  for (const disk of scan.storage.disks) {
    if (disk.health.value !== null && disk.health.value !== 'Saudável') {
      add({
        id: `armazenamento.saude.${disk.id}`,
        area: 'armazenamento',
        severity: 'attention',
        title: `O Windows reporta ${text(disk.name)} como "${text(disk.health)}"`,
        detail: 'O estado de saúde de um disco fora de "Saudável" merece atenção; faça backup dos dados importantes.',
        evidence: [`Saúde: ${text(disk.health)}`]
      });
    }
    if (typeof disk.temperatureC.value === 'number' && disk.temperatureC.value >= 70) {
      add({
        id: `armazenamento.temperatura.${disk.id}`,
        area: 'armazenamento',
        severity: 'attention',
        title: `${text(disk.name)} está a ${disk.temperatureC.value} °C`,
        detail: 'Temperatura alta para um disco. Verifique a ventilação do gabinete.',
        evidence: [`Temperatura: ${disk.temperatureC.value} °C`]
      });
    }
    if (typeof disk.wearPct.value === 'number' && disk.wearPct.value >= 80) {
      add({
        id: `armazenamento.desgaste.${disk.id}`,
        area: 'armazenamento',
        severity: 'attention',
        title: `${text(disk.name)} tem ${disk.wearPct.value}% de desgaste`,
        detail: 'O contador de desgaste do SSD está alto.',
        evidence: [`Desgaste: ${disk.wearPct.value}%`]
      });
    }
  }
  for (const v of scan.storage.volumes) {
    // Pouco espaço = menos de 10% livres, ou menos de 20 GB livres E menos de 20% (um volume pequeno
    // com metade livre não é um problema).
    if (v.sizeGB > 0 && (v.freePct < 10 || (v.freeGB < 20 && v.freePct < 20))) {
      add({
        id: `armazenamento.espaco.${v.letter}`,
        area: 'armazenamento',
        severity: 'attention',
        title: `Pouco espaço livre em ${v.letter}:`,
        detail: 'Volumes quase cheios reduzem o desempenho e dificultam atualizações.',
        evidence: [`Livre: ${v.freeGB} GB de ${v.sizeGB} GB (${v.freePct}%)`]
      });
    }
  }
  const hasSsd = scan.storage.disks.some((d) => d.mediaType.value === 'SSD');
  if (hasSsd && scan.storage.trim.value === false) {
    add({
      id: 'armazenamento.trim-off',
      area: 'armazenamento',
      severity: 'attention',
      title: 'O TRIM está desativado e há SSD instalado',
      detail: 'Sem TRIM, o SSD não é avisado dos blocos liberados, o que pode afetar o desempenho e a durabilidade a longo prazo.',
      evidence: ['TRIM (NTFS): desativado']
    });
  }

  // ── Windows e energia ──
  if (scan.os.fastStartup.value !== null) {
    add({
      id: 'windows.inicializacao-rapida',
      area: 'windows',
      severity: 'info',
      title: `Inicialização rápida está ${scan.os.fastStartup.value ? 'ativada' : 'desativada'}`,
      detail: scan.os.fastStartup.value
        ? 'Com ela, "Desligar" não reinicia o Windows por completo; isso influencia o tempo desde a última inicialização.'
        : 'Ao desligar, o Windows encerra por completo; a próxima inicialização começa do zero.',
      evidence: [`Tempo desde a última inicialização: ${text(scan.os.uptimeDays)} dias`]
    });
  }
  if (typeof scan.os.uptimeDays.value === 'number' && scan.os.uptimeDays.value >= 14) {
    add({
      id: 'windows.uptime-longo',
      area: 'windows',
      severity: 'info',
      title: `O Windows está ligado há ${scan.os.uptimeDays.value} dias sem reiniciar`,
      detail: 'Muito tempo sem reiniciar pode acumular uso de memória e deixar atualizações pendentes.',
      evidence: [`Última inicialização: ${text(scan.os.lastBoot)}`]
    });
  }
  if (scan.power.planName.value !== null) {
    add({
      id: 'energia.plano',
      area: 'energia',
      severity: 'info',
      title: `Plano de energia ativo: ${text(scan.power.planName)}`,
      detail:
        scan.power.planKind.value === 'personalizado'
          ? 'É um plano personalizado (não é um dos quatro padrão do Windows); suas configurações precisam ser lidas, não presumidas.'
          : `Tipo do plano: ${text(scan.power.planKind)}.`,
      evidence: [`Estado mín./máx. do processador na tomada: ${text(scan.power.cpuMinPctAC)}% / ${text(scan.power.cpuMaxPctAC)}%`]
    });
  }
  if (typeof scan.power.cpuMaxPctAC.value === 'number' && scan.power.cpuMaxPctAC.value < 100) {
    add({
      id: 'energia.cpu-max-limitado',
      area: 'energia',
      severity: 'attention',
      title: `Estado máximo do processador limitado a ${scan.power.cpuMaxPctAC.value}% na tomada`,
      detail: 'O plano de energia impede o processador de usar toda a sua capacidade quando ligado na tomada.',
      evidence: [`Plano: ${text(scan.power.planName)}`]
    });
  }

  // ── Segurança ──
  const secOff: Array<[string, Fact<boolean>, string]> = [
    ['seguranca.defender-off', scan.security.defender, 'O antivírus do Windows (Defender) está desativado'],
    ['seguranca.firewall-off', scan.security.firewall, 'O Firewall do Windows está desativado em algum perfil'],
    ['seguranca.uac-off', scan.security.uac, 'O Controle de Conta de Usuário (UAC) está desativado']
  ];
  for (const [id, fact, title] of secOff) {
    if (fact.value === false) {
      add({
        id,
        area: 'seguranca',
        severity: 'attention',
        title,
        detail: 'Estado informado pelo Windows. O Mago não desativa recursos de segurança e não os reativa sem a sua aprovação.',
        evidence: [`Fonte: ${fact.source}`]
      });
    }
  }
  if (scan.security.hvci.value === true) {
    add({
      id: 'seguranca.hvci-ativo',
      area: 'seguranca',
      severity: 'info',
      title: 'Integridade de memória (HVCI) está ativa',
      detail: 'É um recurso de segurança que pode ter custo de desempenho em alguns cenários. O Mago não recomenda desativá-lo sem justificativa técnica sólida.',
      evidence: [`Fonte: ${scan.security.hvci.source}`]
    });
  }

  // ── Inicialização ──
  const enabled = scan.startup.filter((s) => s.enabled);
  if (enabled.length >= 10) {
    add({
      id: 'inicializacao.muitos',
      area: 'inicializacao',
      severity: 'info',
      title: `${enabled.length} programas habilitados para iniciar com o Windows`,
      detail: 'Lista de programas de inicialização do registro e das pastas de inicialização.',
      evidence: enabled.slice(0, 6).map((s) => s.name)
    });
  }

  // ── Condições da medição ──
  const load = scan.sensors.cpuLoadPct.value;
  if (typeof load === 'number' && load >= 50) {
    const top = scan.sensors.topCpu[0];
    add({
      id: 'analise.carga-alta',
      area: 'analise',
      severity: 'info',
      title: `A CPU estava em ${load}% durante a medição`,
      detail: 'Medições feitas com o computador ocupado não são comparáveis com as de um computador ocioso. Para comparar antes e depois, use condições semelhantes.',
      evidence: top ? [`Maior consumidor: ${top.name} (${top.cpuPct}%)`] : []
    });
  }
  if (typeof scan.sensors.memoryUsedPct.value === 'number' && scan.sensors.memoryUsedPct.value >= 90) {
    add({
      id: 'memoria.uso-alto',
      area: 'memoria',
      severity: 'attention',
      title: `${scan.sensors.memoryUsedPct.value}% da memória estava em uso durante a medição`,
      detail: 'Uso muito alto de memória pode causar paginação em disco e travamentos.',
      evidence: [`Disponível: ${text(scan.sensors.memoryAvailableMB)} MB`]
    });
  }

  return out;
}
