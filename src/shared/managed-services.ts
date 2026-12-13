/**
 * Os ÚNICOS serviços do Windows que o Mago aceita desativar (lista fixa, em três grupos). A lista é repetida, de propósito, dentro dos
 * scripts `collect-system.ps1` e `action-services.ps1` (eles não importam nada daqui); um teste confere que as três cópias são iguais.
 *
 * Fora desta lista, por decisão do usuário e pela documentação da Microsoft, ficam: SysMain e Remote Registry (a Microsoft os classifica
 * como "Don't disable"), além de qualquer serviço de segurança, atualização, rede, áudio ou impressão.
 *
 * Fonte dos nomes e das classificações: "Guidance on configuring system services" (Windows IoT Enterprise), em
 * https://learn.microsoft.com/en-us/windows/iot/iot-enterprise/optimize/services. Essa página é do Windows IoT Enterprise (dispositivos de
 * função fixa), não do Windows 11 comum: o Mago a usa como a referência oficial mais próxima e diz isso na tela.
 */

export type ServiceGroupId = 'telemetry' | 'fax' | 'xbox';

export interface ManagedServiceDef {
  /** Nome interno do serviço (o que o `Set-Service` recebe). */
  name: string;
  /** Nome de exibição em inglês, como na tabela da Microsoft (o nome em português varia com o idioma do Windows). */
  display: string;
  /** O que o serviço faz, em uma frase (descrição da Microsoft, traduzida). */
  does: string;
  group: ServiceGroupId;
}

export const MANAGED_SERVICES: readonly ManagedServiceDef[] = [
  {
    name: 'DiagTrack',
    display: 'Connected User Experiences and Telemetry',
    does: 'Coleta e envia à Microsoft dados de diagnóstico e de uso do Windows, quando a opção de diagnóstico está ligada.',
    group: 'telemetry'
  },
  {
    name: 'Fax',
    display: 'Fax',
    does: 'Envia e recebe faxes pelo computador, com um modem ou um servidor de fax. Quase ninguém usa.',
    group: 'fax'
  },
  {
    name: 'XblAuthManager',
    display: 'Xbox Live Auth Manager',
    does: 'Faz a autenticação e a autorização para usar o Xbox Live. Se o serviço estiver parado, alguns aplicativos não funcionam direito.',
    group: 'xbox'
  },
  {
    name: 'XblGameSave',
    display: 'Xbox Live Game Save',
    does: 'Sincroniza os jogos salvos com o Xbox Live. Parado, os saves não sobem nem descem da nuvem do Xbox.',
    group: 'xbox'
  },
  {
    name: 'XboxNetApiSvc',
    display: 'Xbox Live Networking Service',
    does: 'Dá suporte à interface de rede do Xbox Live (Windows.Networking.XboxLive).',
    group: 'xbox'
  },
  {
    name: 'XboxGipSvc',
    display: 'Xbox Accessory Management Service',
    does: 'Gerencia os acessórios Xbox conectados ao computador.',
    group: 'xbox'
  }
];

export const SERVICE_GROUP_IDS: readonly ServiceGroupId[] = ['telemetry', 'fax', 'xbox'];

export const MANAGED_SERVICE_NAMES: readonly string[] = MANAGED_SERVICES.map((s) => s.name);

export const servicesOf = (group: ServiceGroupId): ManagedServiceDef[] => MANAGED_SERVICES.filter((s) => s.group === group);

/** Tipos de início que a leitura pode devolver. Só `Auto` e `Manual` são desativados (e restaurados) pelo Mago. */
export const SERVICE_START_TYPES = ['Auto', 'AutoDelayed', 'Manual', 'Disabled', 'Boot', 'System', 'Unknown'] as const;
export type ServiceStartType = (typeof SERVICE_START_TYPES)[number];
