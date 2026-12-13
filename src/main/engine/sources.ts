import type { SourceRef } from '@shared/recommendations';

/**
 * Catálogo de fontes oficiais. Regra do projeto: toda recomendação cita ao menos uma daqui, e
 * `verifiedAt` só é atualizado depois que uma pessoa conferiu que a página sustenta o que o app afirma.
 * `npm run check-sources` confirma que as URLs ainda respondem.
 */
const VERIFIED = '2026-10-11';

/** Fontes cujo texto foi relido por inteiro em 2026-10-12, para os tutoriais da Fase 5 e os perfis da Fase 7. */
const REREAD = new Set([
  'msPerfTips', 'riotValorantSpecs', 'epicFortniteSpecs', 'epicFortniteTpm', 'fortniteAntiCheat', 'activisionTpm',
  'activisionWarzoneSpecs', 'steamCs2', 'steamArcRaiders', 'steamGtaV', 'fivemRequirements', 'nvidiaReflexGames',
  'msStartup', 'msStorageSense', 'msFirewall', 'msWindowsSecurity', 'msUac', 'msGameMode', 'msWin10Eol', 'msWin10Esu',
  'msGetPhysicalDisk', 'nvidiaReflex', 'nvidiaDrivers', 'nvidiaRebar', 'nvidiaPowerMode', 'amdChipsetInstall',
  'amdAntiLag', 'amdDrivers', 'amdSam', 'amdExpo', 'intelXmp', 'intelDrivers', 'intelVmin',
  'msCpuUtilization', 'msGpuTaskManager', 'msWin32Fan', 'msStorageReliability', 'msWin32OperatingSystem', 'nvidiaSmi',
  'riotValorantPatchNotes', 'epicFortniteNews', 'activisionCodPatchNotes', 'steamNewsCs2', 'steamNewsArcRaiders', 'steamNewsGtaV',
  'cfxReleaseNotes', 'steamNewsApiDocs', 'steamWebApiTerms', 'riotTerms',
  'msWingetUpgrade', 'msWingetSource', 'msWuaSearch', 'msWuaDriverUpdate', 'msWuSettings', 'msLaunchSettings', 'msWindowsUpdateFaq', 'msWin32QuickFix'
]);

const src = (id: string, publisher: string, title: string, url: string, verifiedAt?: string): SourceRef => ({
  id,
  publisher,
  title,
  url,
  verifiedAt: verifiedAt ?? (REREAD.has(id) ? '2026-10-12' : VERIFIED)
});

export const SOURCES = {
  msStartup: src(
    'msStartup',
    'Microsoft',
    'Configurar aplicativos de inicialização no Windows',
    'https://support.microsoft.com/en-us/windows/experience/startup-boot/configure-startup-applications-in-windows'
  ),
  msWin10Eol: src(
    'msWin10Eol',
    'Microsoft',
    'O suporte ao Windows 10 terminou em 14 de outubro de 2025',
    'https://support.microsoft.com/en-us/windows/deployment/updates-lifecycle/windows-10-support-has-ended-on-october-14-2025'
  ),
  msWin10Esu: src(
    'msWin10Esu',
    'Microsoft',
    'Atualizações de Segurança Estendidas (ESU) do Windows 10 para consumidores',
    'https://www.microsoft.com/en-us/windows/extended-security-updates'
  ),
  msFsutil: src(
    'msFsutil',
    'Microsoft',
    'fsutil behavior (referência de comandos)',
    'https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/fsutil-behavior',
    // Relida por inteiro em 2026-10-12 para a Fase 3: confere sintaxe, "NTFS e ReFS v1" e a ausência de reinício.
    '2026-10-12'
  ),
  msStorageSense: src(
    'msStorageSense',
    'Microsoft',
    'Gerenciar o espaço da unidade com o Sensor de Armazenamento',
    'https://support.microsoft.com/en-us/windows/experience/storage-filemanagement/manage-drive-space-with-storage-sense'
  ),
  msUac: src(
    'msUac',
    'Microsoft',
    'Como o Controle de Conta de Usuário (UAC) funciona',
    'https://learn.microsoft.com/en-us/windows/security/application-security/application-control/user-account-control/how-it-works'
  ),
  msFirewall: src(
    'msFirewall',
    'Microsoft',
    'Firewall e proteção de rede no aplicativo Segurança do Windows',
    'https://support.microsoft.com/en-us/windows/firewall-and-network-protection-in-the-windows-security-app-ec0844f7-aebd-0583-67fe-601ecf5d774f'
  ),
  msMemoryIntegrity: src(
    'msMemoryIntegrity',
    'Microsoft',
    'Habilitar a integridade de memória',
    'https://learn.microsoft.com/en-us/windows/security/hardware-security/enable-virtualization-based-protection-of-code-integrity'
  ),
  msMaxPerformance: src(
    'msMaxPerformance',
    'Microsoft',
    'MaxPerformance: estado máximo do processador',
    'https://learn.microsoft.com/en-us/windows-hardware/customize/power-settings/options-for-perf-state-engine-maxperformance'
  ),
  msPowercfg: src(
    'msPowercfg',
    'Microsoft',
    'Powercfg: opções de linha de comando',
    'https://learn.microsoft.com/en-us/windows-hardware/design/device-experiences/powercfg-command-line-options',
    '2026-10-12'
  ),
  msPowerPlans: src(
    'msPowerPlans',
    'Microsoft',
    'Planos de energia: Equilibrado (padrão), Alto desempenho e Economia de energia (documentação do Windows Server)',
    'https://learn.microsoft.com/en-us/windows-server/administration/performance-tuning/hardware/power/power-performance-tuning',
    '2026-10-12'
  ),
  amdRyzenMaster: src(
    'amdRyzenMaster',
    'AMD',
    'AMD Ryzen Master (PBO, Curve Optimizer e o aviso de garantia da AMD)',
    'https://www.amd.com/en/products/software/ryzen-master.html',
    '2026-10-12'
  ),
  intelXtu: src(
    'intelXtu',
    'Intel',
    'Intel Extreme Tuning Utility (XTU): processadores desbloqueados e chipset',
    'https://www.intel.com/content/www/us/en/download/17881/intel-extreme-tuning-utility-intel-xtu.html',
    '2026-10-12'
  ),
  intelXtuWarranty: src(
    'intelXtuWarranty',
    'Intel',
    'Controles de ajuste avançado do Intel XTU em cinza (aviso: alterar frequência ou tensão pode anular garantias)',
    'https://www.intel.com/content/www/us/en/support/articles/000090690/processors/processor-utilities-and-programs.html',
    '2026-10-12'
  ),
  msUacSettings: src(
    'msUacSettings',
    'Microsoft',
    'Configurações do Controle de Conta de Usuário (como alterar o nível de aviso)',
    'https://support.microsoft.com/en-US/Windows/security/user-account-control-settings',
    '2026-10-12'
  ),
  msWindowsBackup: src(
    'msWindowsBackup',
    'Microsoft',
    'Backup e restauração com o Backup do Windows',
    'https://support.microsoft.com/en-gb/help/17128',
    '2026-10-12'
  ),
  msChkdsk: src(
    'msChkdsk',
    'Microsoft',
    'chkdsk (referência de comandos)',
    'https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/chkdsk',
    '2026-10-12'
  ),
  asusExpoFaq: src(
    'asusExpoFaq',
    'ASUS',
    'FAQ ASUS (placas-mãe): ajustar a memória com XMP, EXPO ou DOCP na BIOS',
    'https://www.asus.com/global/support/faq/1042256/',
    '2026-10-12'
  ),
  asusResizeBarFaq: src(
    'asusResizeBarFaq',
    'ASUS',
    'FAQ ASUS (placas-mãe): como ativar o Resize BAR (Resizable BAR)',
    'https://www.asus.com/support/faq/1046107/',
    '2026-10-12'
  ),
  asusEzFlash3: src(
    'asusEzFlash3',
    'ASUS',
    'FAQ ASUS (placas-mãe desktop): EZ Flash 3, para atualizar a BIOS',
    'https://www.asus.com/support/faq/1012815/',
    '2026-10-12'
  ),
  intelRebar: src(
    'intelRebar',
    'Intel',
    'O que é o Resizable BAR e como ativá-lo (BIOS/UEFI)',
    'https://www.intel.com/content/www/us/en/support/articles/000090831/graphics.html',
    '2026-10-12'
  ),
  msCheckpointComputer: src(
    'msCheckpointComputer',
    'Microsoft',
    'Checkpoint-Computer (cria um ponto de restauração; no máximo um por dia)',
    'https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/checkpoint-computer?view=powershell-5.1',
    '2026-10-12'
  ),
  msSystemRestore: src(
    'msSystemRestore',
    'Microsoft',
    'Restauração do Sistema (desfaz alterações sem afetar arquivos pessoais)',
    'https://support.microsoft.com/en-us/windows/experience/backup-recovery/system-restore',
    '2026-10-12'
  ),
  msGameMode: src(
    'msGameMode',
    'Microsoft',
    'Windows 11 para jogos (o Modo de Jogo fica em Configurações > Jogos)',
    'https://www.microsoft.com/windows/windows-11-pc-gaming'
  ),
  msWin11Requirements: src(
    'msWin11Requirements',
    'Microsoft',
    'Requisitos do Windows 11',
    'https://learn.microsoft.com/en-us/windows/whats-new/windows-11-requirements'
  ),
  msWindowsSecurity: src(
    'msWindowsSecurity',
    'Microsoft',
    'Mantenha-se protegido com o aplicativo Segurança do Windows',
    'https://support.microsoft.com/en-us/windows/security/windows-security/stay-protected-with-the-windows-security-app'
  ),
  msGetPhysicalDisk: src(
    'msGetPhysicalDisk',
    'Microsoft',
    'Get-PhysicalDisk (módulo Storage): valores de HealthStatus',
    'https://learn.microsoft.com/en-us/powershell/module/storage/get-physicaldisk'
  ),
  intelVmin: src(
    'intelVmin',
    'Intel',
    'Instabilidade por Vmin Shift em processadores desktop Intel Core de 13ª e 14ª geração (artigo de suporte)',
    'https://www.intel.com/content/www/us/en/support/articles/000102331/processors.html'
  ),
  intelXmp: src(
    'intelXmp',
    'Intel',
    'Intel XMP (Extreme Memory Profile)',
    'https://www.intel.com/content/www/us/en/gaming/extreme-memory-profile-xmp.html'
  ),
  amdExpo: src(
    'amdExpo',
    'AMD',
    'Tecnologia AMD EXPO para processadores Ryzen com soquete AM5',
    'https://www.amd.com/en/products/processors/technologies/expo.html'
  ),
  amdChipsetInstall: src(
    'amdChipsetInstall',
    'AMD',
    'Como instalar os drivers de chipset AMD Ryzen em um sistema Windows',
    'https://www.amd.com/en/resources/support-articles/faqs/CHIPSET-INSTALL.html'
  ),
  amdChipsetNotes: src(
    'amdChipsetNotes',
    'AMD',
    'Notas de versão do driver de chipset AMD Ryzen (inclui o suporte de gerenciamento de energia)',
    'https://www.amd.com/en/resources/support-articles/release-notes/RN-RYZEN-CHIPSET-8-07-16-1035.html'
  ),
  amdSam: src(
    'amdSam',
    'AMD',
    'AMD Smart Technologies (Smart Access Memory)',
    'https://www.amd.com/en/gaming/technologies/smart-technologies.html'
  ),
  amdAntiLag: src(
    'amdAntiLag',
    'AMD',
    'Tecnologia AMD Radeon Anti-Lag',
    'https://www.amd.com/en/products/software/adrenalin/radeon-software-anti-lag.html'
  ),
  nvidiaRebar: src(
    'nvidiaRebar',
    'NVIDIA',
    'Resizable BAR nas GeForce RTX série 30',
    'https://www.nvidia.com/en-us/geforce/news/geforce-rtx-30-series-resizable-bar-support/'
  ),
  nvidiaReflex: src(
    'nvidiaReflex',
    'NVIDIA',
    'Guia de latência do sistema (NVIDIA Reflex)',
    'https://www.nvidia.com/en-us/geforce/guides/gfecnt/202010/system-latency-optimization-guide/'
  ),
  nvidiaPowerMode: src(
    'nvidiaPowerMode',
    'NVIDIA',
    'Gerenciar configurações 3D (referência do Painel de Controle NVIDIA): modo de gerenciamento de energia',
    'https://www.nvidia.com/content/Control-Panel-Help/vLatest/en-us/mergedProjects/nv3d/Manage_3D_Settings_(reference).htm'
  ),
  nvidiaDrivers: src(
    'nvidiaDrivers',
    'NVIDIA',
    'Central de drivers NVIDIA',
    'https://www.nvidia.com/en-us/drivers/'
  ),
  amdDrivers: src(
    'amdDrivers',
    'AMD',
    'Central de drivers e suporte AMD',
    'https://www.amd.com/en/support/download/drivers.html'
  ),
  intelDrivers: src(
    'intelDrivers',
    'Intel',
    'Central de downloads Intel',
    'https://www.intel.com/content/www/us/en/download-center/home.html'
  ),

  /* ───────── Fase 7: modo Trabalho e perfis de jogo ───────── */
  msPerfTips: src(
    'msPerfTips',
    'Microsoft',
    'Dicas para melhorar o desempenho do PC no Windows',
    'https://support.microsoft.com/en-us/windows/tips-to-improve-pc-performance-in-windows-b3b3ef5b-5953-fb6a-2528-4bbed82fba96'
  ),
  nvidiaReflexGames: src(
    'nvidiaReflexGames',
    'NVIDIA',
    'Jogos e produtos compatíveis com o NVIDIA Reflex (lista oficial)',
    'https://www.nvidia.com/en-us/geforce/technologies/reflex/supported-products/'
  ),
  riotValorantSpecs: src(
    'riotValorantSpecs',
    'Riot Games',
    'Especificações mínimas e recomendadas de PC para o VALORANT',
    'https://support.riotgames.com/en-us/valorant/support-tools/minimum-recommended-pc-specs'
  ),
  epicFortniteSpecs: src(
    'epicFortniteSpecs',
    'Epic Games',
    'Requisitos de sistema do Fortnite no PC',
    'https://www.epicgames.com/help/fortnite-battle-royale-c-34254770/technical-support-c-38015632/what-are-the-system-requirements-for-fortnite-on-pc-a16548002'
  ),
  epicFortniteTpm: src(
    'epicFortniteTpm',
    'Epic Games',
    'Por que ativar o TPM e a inicialização segura no PC (Fortnite)',
    'https://www.epicgames.com/help/c-202300000001636/c-202300000001722/why-do-i-need-to-enable-tpm-and-secure-boot-on-a-windows-pc-a202300000014544'
  ),
  fortniteAntiCheat: src(
    'fortniteAntiCheat',
    'Epic Games',
    'Novos requisitos antitrapaça para PC no Fortnite',
    'https://www.fortnite.com/competitive/rules-guidelines/rules-library/new-fortnite-anti-cheat-pc-requirements-and-latest-legal-action?region=NAC'
  ),
  activisionTpm: src(
    'activisionTpm',
    'Activision',
    'TPM 2.0 e Secure Boot para Call of Duty',
    'https://support.activision.com/articles/trusted-platform-module-and-secure-boot'
  ),
  activisionWarzoneSpecs: src(
    'activisionWarzoneSpecs',
    'Activision',
    'Requisitos de sistema do Call of Duty: Warzone no PC',
    'https://support.activision.com/warzone-2/articles/pc-system-requirements-for-warzone-2'
  ),
  steamCs2: src(
    'steamCs2',
    'Valve (Steam)',
    'Counter-Strike 2: requisitos de sistema na loja Steam',
    'https://store.steampowered.com/app/730/CounterStrike_2/'
  ),
  steamArcRaiders: src(
    'steamArcRaiders',
    'Valve (Steam)',
    'ARC Raiders: requisitos de sistema na loja Steam',
    'https://store.steampowered.com/app/1808500/ARC_Raiders/'
  ),
  steamGtaV: src(
    'steamGtaV',
    'Valve (Steam)',
    'Grand Theft Auto V: requisitos de sistema na loja Steam',
    'https://store.steampowered.com/app/271590/Grand_Theft_Auto_V_Legacy/'
  ),
  fivemRequirements: src(
    'fivemRequirements',
    'Cfx.re (FiveM)',
    'Requisitos de sistema do FiveM (central de suporte da Cfx.re)',
    // O endereço antigo (docs.fivem.net/docs/client-manual/system-requirements/) passou a redirecionar para esta página; relida em 2026-11-17.
    'https://support.cfx.re/hc/en-us/articles/8017221737244-FiveM-system-requirements',
    '2026-11-17'
  ),
  msCpuUtilization: src(
    'msCpuUtilization',
    'Microsoft',
    'Interpretando o uso de CPU na análise de desempenho (equipe de desempenho do Windows Server)',
    'https://learn.microsoft.com/en-us/archive/blogs/winserverperformance/interpreting-cpu-utilization-for-performance-analysis'
  ),
  msGpuTaskManager: src(
    'msGpuTaskManager',
    'Microsoft',
    'GPUs no Gerenciador de Tarefas (blog de desenvolvedores do DirectX)',
    'https://devblogs.microsoft.com/directx/gpus-in-the-task-manager/'
  ),
  msWin32Fan: src(
    'msWin32Fan',
    'Microsoft',
    'Classe WMI Win32_Fan',
    'https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-fan'
  ),
  msStorageReliability: src(
    'msStorageReliability',
    'Microsoft',
    'Classe MSFT_StorageReliabilityCounter (temperatura do dispositivo de armazenamento)',
    'https://learn.microsoft.com/en-us/windows-hardware/drivers/storage/msft-storagereliabilitycounter'
  ),
  msWin32OperatingSystem: src(
    'msWin32OperatingSystem',
    'Microsoft',
    'Classe WMI Win32_OperatingSystem (memória física e virtual)',
    'https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-operatingsystem'
  ),
  nvidiaSmi: src(
    'nvidiaSmi',
    'NVIDIA',
    'Documentação do nvidia-smi (consulta de temperatura, uso, clocks, consumo e ventoinha)',
    'https://docs.nvidia.com/deploy/nvidia-smi/index.html'
  ),
  riotValorantPatchNotes: src(
    'riotValorantPatchNotes',
    'Riot Games',
    'Notas de atualização do VALORANT',
    'https://playvalorant.com/en-us/news/tags/patch-notes/'
  ),
  epicFortniteNews: src(
    'epicFortniteNews',
    'Epic Games',
    'Notícias oficiais do Fortnite',
    'https://www.fortnite.com/news'
  ),
  activisionCodPatchNotes: src(
    'activisionCodPatchNotes',
    'Activision',
    'Notas de atualização do Call of Duty (inclui o Warzone)',
    'https://www.callofduty.com/patchnotes'
  ),
  steamNewsCs2: src(
    'steamNewsCs2',
    'Valve (Steam)',
    'Notícias do Counter-Strike 2 na Steam',
    'https://store.steampowered.com/news/app/730'
  ),
  steamNewsArcRaiders: src(
    'steamNewsArcRaiders',
    'Valve (Steam)',
    'Notícias do ARC Raiders na Steam',
    'https://store.steampowered.com/news/app/1808500'
  ),
  steamNewsGtaV: src(
    'steamNewsGtaV',
    'Valve (Steam)',
    'Notícias do Grand Theft Auto V na Steam',
    'https://store.steampowered.com/news/app/271590'
  ),
  cfxReleaseNotes: src(
    'cfxReleaseNotes',
    'Cfx.re (FiveM)',
    'Release Notes dos clientes de jogo (FiveM), no fórum oficial da Cfx.re',
    'https://forum.cfx.re/c/cfxre-announcements/releases-notes/18'
  ),
  steamNewsApiDocs: src(
    'steamNewsApiDocs',
    'Valve (Steam)',
    'Steam Web API: ISteamNews (GetNewsForApp)',
    'https://partner.steamgames.com/doc/webapi/ISteamNews'
  ),
  steamWebApiTerms: src(
    'steamWebApiTerms',
    'Valve (Steam)',
    'Termos de uso da Steam Web API',
    'https://steamcommunity.com/dev/apiterms'
  ),
  riotTerms: src(
    'riotTerms',
    'Riot Games',
    'Termos de serviço da Riot Games',
    'https://www.riotgames.com/en/terms-of-service'
  ),
  msWingetUpgrade: src(
    'msWingetUpgrade',
    'Microsoft',
    'Comando winget upgrade',
    'https://learn.microsoft.com/en-us/windows/package-manager/winget/upgrade'
  ),
  msWingetSource: src(
    'msWingetSource',
    'Microsoft',
    'Comando winget source (fontes msstore e winget, termos das fontes)',
    'https://learn.microsoft.com/en-us/windows/package-manager/winget/source'
  ),
  msWuaSearch: src(
    'msWuaSearch',
    'Microsoft',
    'Windows Update Agent: IUpdateSearcher::Search',
    'https://learn.microsoft.com/en-us/windows/win32/api/wuapi/nf-wuapi-iupdatesearcher-search'
  ),
  msWuaDriverUpdate: src(
    'msWuaDriverUpdate',
    'Microsoft',
    'Windows Update Agent: IWindowsDriverUpdate (dados de um driver oferecido pelo Windows Update)',
    'https://learn.microsoft.com/en-us/windows/win32/api/wuapi/nn-wuapi-iwindowsdriverupdate'
  ),
  msWuSettings: src(
    'msWuSettings',
    'Microsoft',
    'Gerenciar configurações adicionais do Windows Update (políticas)',
    'https://learn.microsoft.com/en-us/windows/deployment/update/waas-wu-settings'
  ),
  msLaunchSettings: src(
    'msLaunchSettings',
    'Microsoft',
    'Abrir o aplicativo Configurações do Windows (ms-settings:)',
    'https://learn.microsoft.com/en-us/windows/apps/develop/launch/launch-settings'
  ),
  msWindowsUpdateFaq: src(
    'msWindowsUpdateFaq',
    'Microsoft',
    'Windows Update: perguntas frequentes',
    'https://support.microsoft.com/help/12373/windows-update-faq'
  ),
  msWin32QuickFix: src(
    'msWin32QuickFix',
    'Microsoft',
    'Classe WMI Win32_QuickFixEngineering',
    'https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-quickfixengineering'
  ),
  // Fase 11 (aba Cuidados com o PC): páginas lidas por inteiro em 2026-10-13.
  msRegistryAdvanced: src(
    'msRegistryAdvanced',
    'Microsoft',
    'O registro do Windows para usuários avançados (como editar e fazer backup)',
    'https://learn.microsoft.com/en-us/troubleshoot/windows-server/performance/windows-registry-advanced-users',
    '2026-10-13'
  ),
  msMemoryPageLists: src(
    'msMemoryPageLists',
    'Microsoft',
    'Mistérios do gerenciamento de memória do Windows, parte 2 (artigo arquivado, de 2010)',
    'https://learn.microsoft.com/en-us/archive/blogs/tims/pdc10-mysteries-of-windows-memory-management-revealed-part-two',
    '2026-10-13'
  ),
  msReliabilityMonitor: src(
    'msReliabilityMonitor',
    'Microsoft',
    'Iniciar o Monitor de Confiabilidade (documentação arquivada do Windows Vista e do Server 2008)',
    'https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-server-2008-r2-and-2008/cc748864(v=ws.10)',
    '2026-10-13'
  ),
  intelTemperature: src(
    'intelTemperature',
    'Intel',
    'Informações sobre a temperatura dos processadores Intel',
    'https://www.intel.com/content/www/us/en/support/articles/000005597/processors.html',
    '2026-10-13'
  ),
  msSettingsRefWin11: src(
    'msSettingsRefWin11',
    'Microsoft',
    'Referência das configurações do Windows 11 (o valor do registro de cada opção, como o Modo de Jogo)',
    'https://learn.microsoft.com/en-us/windows/apps/develop/settings/settings-windows-11',
    '2026-10-13'
  ),
  msClearRecycleBin: src(
    'msClearRecycleBin',
    'Microsoft',
    'Clear-RecycleBin (Windows PowerShell 5.1): esvaziar a Lixeira do usuário',
    'https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/clear-recyclebin?view=powershell-5.1',
    '2026-10-13'
  ),
  msShellSpecialFolders: src(
    'msShellSpecialFolders',
    'Microsoft',
    'ShellSpecialFolderConstants: a pasta virtual da Lixeira (ssfBITBUCKET)',
    'https://learn.microsoft.com/en-us/windows/win32/api/shldisp/ne-shldisp-shellspecialfolderconstants',
    '2026-10-13'
  ),
  msIotServices: src(
    'msIotServices',
    'Microsoft',
    'Orientação para configurar serviços do sistema (Windows IoT Enterprise): quais serviços podem ou não ser desativados',
    'https://learn.microsoft.com/en-us/windows/iot/iot-enterprise/optimize/services',
    '2026-10-13'
  ),
  msSetService: src(
    'msSetService',
    'Microsoft',
    'Set-Service (Windows PowerShell 5.1): mudar o tipo de início de um serviço',
    'https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/set-service?view=powershell-5.1',
    '2026-10-13'
  ),
  msStopService: src(
    'msStopService',
    'Microsoft',
    'Stop-Service (Windows PowerShell 5.1): parar um serviço',
    'https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/stop-service?view=powershell-5.1',
    '2026-10-13'
  ),
  msUsbSelectiveSuspend: src(
    'msUsbSelectiveSuspend',
    'Microsoft',
    'O status de suspensão seletiva de USB de um dispositivo Teams Rooms está "Unhealthy" (traz o comando powercfg e os identificadores)',
    'https://learn.microsoft.com/en-us/troubleshoot/microsoftteams/teams-rooms-and-devices/usb-selective-suspend-status-unhealthy',
    '2026-10-14'
  ),
  msSystemParametersInfo: src(
    'msSystemParametersInfo',
    'Microsoft',
    'SystemParametersInfo: SPI_GETMOUSE e SPI_SETMOUSE (limiares e aceleração do mouse) e SPIF_UPDATEINIFILE',
    'https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-systemparametersinfoa',
    '2026-10-14'
  ),
  msMouseEvent: src(
    'msMouseEvent',
    'Microsoft',
    'mouse_event: o que os limiares e o nível de aceleração do mouse fazem com o movimento',
    'https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-mouse_event',
    '2026-10-14'
  ),
  msRawInput: src(
    'msRawInput',
    'Microsoft',
    'Raw Input Overview: a API de entrada bruta, que entrega ao programa os dados do mouse e do teclado',
    'https://learn.microsoft.com/en-us/windows/win32/inputdev/about-raw-input',
    '2026-10-14'
  ),
  msHagsBlog: src(
    'msHagsBlog',
    'Microsoft',
    'Hardware Accelerated GPU Scheduling (blog do DirectX, 2020): o que é, onde fica a opção e quais GPUs a suportam',
    'https://devblogs.microsoft.com/directx/hardware-accelerated-gpu-scheduling/',
    '2026-10-14'
  ),
  msFullscreenOptimizations: src(
    'msFullscreenOptimizations',
    'Microsoft',
    'Demystifying Fullscreen Optimizations (blog do DirectX, 2019): o que são e como desligá-las por jogo',
    'https://devblogs.microsoft.com/directx/demystifying-full-screen-optimizations/',
    '2026-10-14'
  ),
  msAnimationInfo: src(
    'msAnimationInfo',
    'Microsoft',
    'Estrutura ANIMATIONINFO: o campo iMinAnimate liga ou desliga a animação de minimizar e restaurar',
    'https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-animationinfo',
    '2026-10-14'
  ),
  msSystemInformation: src(
    'msSystemInformation',
    'Microsoft',
    'Classe SystemInformation do .NET (System.Windows.Forms): as propriedades que informam os efeitos visuais ligados',
    'https://learn.microsoft.com/en-us/dotnet/api/system.windows.forms.systeminformation',
    '2026-10-14'
  ),
  msAllowGameDVR: src(
    'msAllowGameDVR',
    'Microsoft',
    'Política AllowGameDVR (ApplicationManagement CSP): liga ou desliga a gravação e a transmissão de jogos do Windows',
    'https://learn.microsoft.com/en-us/windows/client-management/mdm/policy-csp-applicationmanagement',
    '2026-10-14'
  ),
  msDesktopWallpaper: src(
    'msDesktopWallpaper',
    'Microsoft',
    'Interface IDesktopWallpaper: define e lê o papel de parede e a posição de cada monitor',
    'https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nn-shobjidl_core-idesktopwallpaper',
    '2026-11-29'
  ),
  nvidiaGpuSpecs: src(
    'nvidiaGpuSpecs',
    'NVIDIA',
    'Especificações da família GeForce RTX 5060 (lista a temperatura máxima da GPU)',
    'https://www.nvidia.com/en-us/geforce/graphics-cards/50-series/rtx-5060-family/',
    '2026-10-13'
  )
} as const satisfies Record<string, SourceRef>;

export type SourceId = keyof typeof SOURCES;

export function sourcesFor(...ids: SourceId[]): SourceRef[] {
  return ids.map((id) => SOURCES[id]);
}

/** Só as páginas do catálogo podem ser abertas pelo aplicativo: nenhum endereço vem de fora dele. */
export function isKnownSourceUrl(url: string): boolean {
  return Object.values(SOURCES).some((source) => source.url === url);
}
