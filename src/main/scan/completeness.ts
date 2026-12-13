import {
  BOARD_FIELDS,
  CPU_FIELDS,
  DISK_FIELDS,
  GPU_FIELDS,
  GPU_SENSOR_FIELDS,
  MEMORY_FIELDS,
  OS_FIELDS,
  PLATFORM_FIELDS,
  POWER_FIELDS,
  SECURITY_FIELDS,
  SENSOR_FIELDS,
  SOFTWARE_FIELDS,
  TEMP_FIELDS,
  isFact,
  type Completeness,
  type FieldSpec,
  type ScanResult,
  type UnavailableItem
} from '@shared/scan';
import { VISUAL_EFFECTS } from '@shared/visual-effects';

type Measured = Pick<
  ScanResult,
  'board' | 'platform' | 'software' | 'cpu' | 'gpus' | 'memory' | 'storage' | 'os' | 'power' | 'security' | 'sensors'
>;

/** Conta quantos dados foram verificados, estimados ou indisponíveis, e lista o motivo de cada indisponível. */
export function computeCompleteness(scan: Measured): Completeness {
  const result: Completeness = { verified: 0, estimated: 0, unavailable: 0, unavailableItems: [] };

  const tally = (area: string, source: object, specs: readonly FieldSpec[]): void => {
    const record = source as Record<string, unknown>;
    for (const spec of specs) {
      const fact = record[spec.key];
      if (!isFact(fact)) continue;
      result[fact.confidence] += 1;
      if (fact.confidence === 'unavailable') {
        const item: UnavailableItem = { area, field: spec.label, reason: fact.note ?? 'Sem detalhe.' };
        result.unavailableItems.push(item);
      }
    }
  };

  tally('Placa-mãe e BIOS', scan.board, BOARD_FIELDS);
  tally('Tipo de equipamento', scan.platform, PLATFORM_FIELDS);
  tally('Processador', scan.cpu, CPU_FIELDS);
  for (const gpu of scan.gpus) tally(`Placa de vídeo (${gpu.name.value ?? gpu.id})`, gpu, GPU_FIELDS);
  tally('Memória RAM', scan.memory, MEMORY_FIELDS);
  for (const disk of scan.storage.disks) tally(`Armazenamento (${disk.name.value ?? disk.id})`, disk, DISK_FIELDS);
  tally('Armazenamento', { trim: scan.storage.trim }, [{ key: 'trim', label: 'TRIM' }]);
  tally('Arquivos temporários', scan.storage.temp, TEMP_FIELDS);
  tally('Software de plataforma', scan.software, SOFTWARE_FIELDS);
  tally('Windows', scan.os, OS_FIELDS);
  tally('Energia e jogos', scan.power, POWER_FIELDS);
  tally('Efeitos visuais', scan.power.effects, VISUAL_EFFECTS.map((e) => ({ key: e.id, label: e.label })));
  tally('Segurança', scan.security, SECURITY_FIELDS);
  tally('Uso e sensores', scan.sensors, SENSOR_FIELDS);
  const gpuNames = new Map(scan.gpus.map((g) => [g.id, g.name.value ?? g.id]));
  for (const s of scan.sensors.gpus) tally(`Sensores da GPU (${gpuNames.get(s.gpuId) ?? s.gpuId})`, s, GPU_SENSOR_FIELDS);

  return result;
}
