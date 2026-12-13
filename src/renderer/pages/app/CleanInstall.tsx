import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { bootMenuKey, type MediaLinkId, type MediaState } from '@shared/install-media';
import { adviseWindows } from '@shared/windows-advice';
import type { Result } from '@shared/result';
import type { Fact } from '@shared/scan';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { PlayButton } from '../../components/PlayButton';
import { Segmented } from '../../components/motion';
import { call } from '../../lib/api';
import { formatBytes } from '../../lib/format';
import { usePrefs } from '../../engine/hooks';
import { useScan } from '../../scan/ScanContext';

const val = <T,>(f: Fact<T> | undefined): T | null => (f && f.value !== null && f.value !== undefined ? f.value : null);

type Phase = 'before' | 'after';

function Progress({ label, bytes, total }: { label: string; bytes: number; total: number }) {
  const pct = total > 0 ? Math.min(1, bytes / total) : 0;
  return (
    <div>
      <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)}>
        <motion.span initial={false} animate={{ scaleX: pct }} transition={{ duration: 0.2 }} />
      </div>
      <p className="muted num">{total > 0 ? `${formatBytes(bytes)} de ${formatBytes(total)}` : formatBytes(bytes)}</p>
    </div>
  );
}

/**
 * Instalação limpa, em duas partes: ANTES de formatar (o Windows certo para este PC, backup, o Mago baixa o Rufus e a ISO oficial
 * conferida, e abre o Rufus com a ISO escolhida) e DEPOIS de instalar o Windows (atualizações, o Mago de novo, Modo Extremo,
 * drivers e a otimização). Cada passo usa o que a análise leu deste PC.
 */
export function CleanInstall() {
  const { scan } = useScan();
  const { prefs } = usePrefs();
  const [phase, setPhase] = useState<Phase>('before');
  const [media, setMedia] = useState<MediaState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void call('media:state').then((r) => {
      if (alive && r.ok) setMedia(r.data);
    });
    const off = window.mago?.on('media:progress', (next) => setMedia(next));
    return () => {
      alive = false;
      off?.();
    };
  }, []);

  async function run<T>(p: Promise<Result<T>>): Promise<Result<T>> {
    setError(null);
    const r = await p;
    if (!r.ok) setError(r.error.message);
    return r;
  }
  const open = (link: MediaLinkId) => void run(call('media:open-link', { link }));

  // O que a análise leu (ou null, sem inventar)
  const osName = val(scan?.os.name);
  const edition = val(scan?.os.edition);
  const tpm = val(scan?.security.tpm);
  const secureBoot = val(scan?.board.secureBoot);
  const firmware = val(scan?.board.firmware);
  const boardMaker = val(scan?.board.manufacturer);
  const boardModel = val(scan?.board.model);
  const cpuName = val(scan?.cpu.name);
  const cpuVendor = val(scan?.cpu.vendor);
  const gpuVendors = [...new Set((scan?.gpus ?? []).map((g) => val(g.vendor)).filter((v): v is string => !!v))];
  const isUefi = firmware ? /uefi/i.test(firmware) : null;
  const key = bootMenuKey(boardMaker);
  const advice = adviseWindows({
    osName,
    edition,
    language: val(scan?.os.language),
    tpm,
    firmware,
    secureBoot,
    cpuName,
    cpuVendor,
    arm: media?.arch === 'arm64',
    goal: prefs.goal
  });
  const rufus = media?.rufus;
  const iso = media?.iso;
  const rufusDone = rufus?.status === 'done';
  const isoDone = iso?.status === 'done';
  const isoBusy = iso?.status === 'resolving' || iso?.status === 'downloading' || iso?.status === 'verifying';

  async function downloadAll() {
    if (!rufusDone) {
      const r = await run(call('media:download-rufus'));
      if (!r.ok) return;
    }
    if (!isoDone) await run(call('media:download-iso'));
  }

  return (
    <div className="page tool-page" data-testid="clean-install-page">
      <PageHeader
        title="Instalação limpa"
        subtitle="Formatar o PC do jeito certo: o que fazer antes e depois. O Mago baixa o Rufus e a ISO oficial da Microsoft e confere cada arquivo."
      />
      {error ? <Alert variant="danger">{error}</Alert> : null}

      <section className="tool-group" aria-labelledby="ci-advice" data-testid="ci-advice">
        <header className="tool-group-head">
          <h2 id="ci-advice">O Windows certo para este PC</h2>
          {!scan ? <p className="muted">Faça a análise do PC para a recomendação usar a sua licença e o seu hardware.</p> : null}
        </header>
        <p className="ci-advice-title" data-testid="ci-advice-title">
          {advice.title} <span className="muted">({advice.arch}, {iso?.language.label ?? 'no idioma do seu Windows'})</span>
        </p>
        <ul className="ci-reasons">
          {advice.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        {advice.warnings.map((w) => (
          <Alert key={w} variant="warn">
            {w}
          </Alert>
        ))}
        <dl className="pc-facts">
          <div>
            <dt>Windows hoje</dt>
            <dd>{osName ?? '—'}</dd>
          </div>
          <div>
            <dt>Firmware</dt>
            <dd>{firmware ?? '—'}</dd>
          </div>
          <div>
            <dt>TPM</dt>
            <dd>{tpm ?? '—'}</dd>
          </div>
          <div>
            <dt>Secure Boot</dt>
            <dd>{secureBoot === null ? '—' : secureBoot ? 'Ligado' : 'Desligado'}</dd>
          </div>
          <div>
            <dt>Placa-mãe</dt>
            <dd>{[boardMaker, boardModel].filter(Boolean).join(' ') || '—'}</dd>
          </div>
        </dl>
      </section>

      <Segmented<Phase>
        id="ci-phase"
        label="Parte da instalação"
        value={phase}
        onChange={setPhase}
        options={[
          { id: 'before', label: 'Antes de formatar' },
          { id: 'after', label: 'Depois de instalar o Windows' }
        ]}
      />

      {phase === 'before' ? (
        <ol className="steps" data-testid="ci-before">
          <li className="step">
            <h2>Faça backup</h2>
            <div className="step-body">
              <p>A instalação limpa apaga o disco onde o Windows está. Copie para um HD externo ou para a nuvem:</p>
              <ul>
                <li>Documentos, fotos, vídeos e a Área de Trabalho.</li>
                <li>Saves de jogos que não ficam na nuvem (confira na pasta Documentos e em Jogos Salvos).</li>
                <li>Senhas e favoritos do navegador: entre na conta do navegador para sincronizar.</li>
                <li>
                  O seu FPS de hoje: meça no <Link to="/app/placar">Placar de FPS</Link> e salve o placar num arquivo, junto com o backup. Depois da formatação, você
                  abre o arquivo e compara.
                </li>
              </ul>
            </div>
          </li>

          <li className="step" data-done={rufusDone && isoDone}>
            <h2>Baixar o Rufus e o Windows</h2>
            <div className="step-body">
              <p>
                O Mago baixa o Rufus {rufus?.version ?? '4.16'} do GitHub oficial e a ISO do {advice.title.replace(/ (Pro|Home)/, '')} direto da Microsoft, e confere o SHA-256
                de cada um. A ISO tem cerca de 7 GB e fica em Downloads\Mago.
              </p>
              <div className="ci-files">
                <div className="ci-file" data-state={rufus?.status ?? 'pending'} data-testid="ci-rufus">
                  <span>Rufus {rufus?.version ?? ''}</span>
                  {rufus?.status === 'done' ? <Pill tone="ok">conferido</Pill> : rufus?.status === 'failed' ? <Pill tone="warn">falhou</Pill> : rufus?.status === 'downloading' ? <Pill tone="accent">baixando</Pill> : <Pill tone="muted">a baixar</Pill>}
                </div>
                {rufus?.status === 'downloading' ? <Progress label="Download do Rufus" bytes={rufus.bytes} total={rufus.totalBytes} /> : null}
                {rufus?.status === 'failed' ? <Alert variant="warn">{rufus.detail}</Alert> : null}
                <div className="ci-file" data-state={iso?.status ?? 'pending'} data-testid="ci-iso">
                  <span>{iso?.fileName ?? `Windows 11 (${iso?.language.label ?? 'idioma do Windows'})`}</span>
                  {isoDone ? (
                    <Pill tone="ok">{iso?.verified ? 'conferida com a Microsoft' : 'baixada'}</Pill>
                  ) : iso?.status === 'failed' ? (
                    <Pill tone="warn">falhou</Pill>
                  ) : isoBusy ? (
                    <Pill tone="accent">{iso?.status === 'verifying' ? 'conferindo' : iso?.status === 'resolving' ? 'pedindo o link' : 'baixando'}</Pill>
                  ) : (
                    <Pill tone="muted">a baixar</Pill>
                  )}
                </div>
                {iso?.status === 'downloading' ? <Progress label="Download da ISO do Windows" bytes={iso.bytes} total={iso.totalBytes} /> : null}
                {iso?.detail ? (
                  <p className={iso.status === 'failed' ? 'ci-detail-warn' : 'muted'} role="status">
                    {iso.detail}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="row">
              <PlayButton
                label={rufusDone && isoDone ? 'Tudo baixado e conferido' : isoBusy || rufus?.status === 'downloading' ? 'Baixando…' : 'Baixar tudo'}
                onClick={() => void downloadAll()}
                disabled={!media || (rufusDone && isoDone) || isoBusy || rufus?.status === 'downloading'}
                data-testid="ci-download-all"
              />
              {isoBusy && iso?.status === 'downloading' ? (
                <button type="button" className="btn btn-ghost" onClick={() => void run(call('media:cancel-iso'))}>
                  Cancelar
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost" onClick={() => void run(call('media:open-folder'))}>
                Abrir a pasta
              </button>
            </div>
            {iso?.status === 'failed' ? (
              <p className="muted">
                Se a Microsoft continuar recusando, baixe pela{' '}
                <button type="button" className="link-btn" onClick={() => open('win11')}>
                  página oficial do Windows 11
                </button>{' '}
                e salve em Downloads\Mago. O Mago confere o hash de novo.
              </p>
            ) : null}
          </li>

          <li className="step">
            <h2>Criar o pen drive</h2>
            <div className="step-body">
              <p>Use um pen drive de 8 GB ou mais. Tudo o que estiver nele será apagado.</p>
              <ol>
                <li>{isoDone ? 'Clique em Abrir o Rufus: ele já abre com a ISO escolhida.' : 'Abra o Rufus e, em Seleção de Boot, escolha a ISO que está em Downloads\\Mago.'}</li>
                <li>
                  Em <strong>Dispositivo</strong>, escolha o pen drive. Em <strong>Esquema de partição</strong>, deixe <strong>{isUefi === false ? 'MBR' : 'GPT'}</strong>
                  {isUefi === null ? ' (o comum nos PCs atuais, com UEFI)' : isUefi ? ' (este PC usa UEFI)' : ' (este PC usa BIOS legado)'}.
                </li>
                <li>
                  Clique em <strong>Iniciar</strong>. Na janela de personalização do Windows, você pode marcar a criação de uma conta local sem conta Microsoft
                  {advice.meetsRequirements === false ? ' e a remoção da exigência de TPM e Secure Boot' : ''}. Confirme que o pen drive será apagado.
                </li>
              </ol>
            </div>
            <div className="row">
              <PlayButton label={isoDone ? 'Abrir o Rufus com a ISO' : 'Abrir o Rufus'} onClick={() => void run(call('media:open-rufus'))} disabled={!rufusDone} data-testid="ci-open-rufus" />
            </div>
          </li>

          <li className="step">
            <h2>Antes de reiniciar</h2>
            <div className="step-body">
              <ul>
                <li>
                  O Mago não vai junto no pen drive. Depois de instalar o Windows, baixe o Mago de novo no{' '}
                  <button type="button" className="link-btn" onClick={() => open('mago')}>
                    GitHub do projeto
                  </button>
                  .
                </li>
                <li>
                  A tecla do menu de inicialização deste PC:{' '}
                  {key ? (
                    <>
                      <kbd>{key.key}</kbd> nas placas {key.vendor} (confira no manual)
                    </>
                  ) : (
                    'em geral F8, F11 ou F12 (confira no manual da placa-mãe)'
                  )}
                  .
                </li>
                <li>Se o PC tiver mais de um disco, anote qual é o do Windows (o tamanho ajuda a reconhecer na hora de instalar).</li>
              </ul>
            </div>
            <div className="row">
              <button type="button" className="btn btn-secondary" onClick={() => setPhase('after')} data-testid="ci-go-after">
                Ver o que fazer depois
              </button>
            </div>
          </li>
        </ol>
      ) : (
        <ol className="steps" data-testid="ci-after">
          <li className="step">
            <h2>Instalar o Windows</h2>
            <div className="step-body">
              <ol>
                <li>
                  Com o pen drive conectado, reinicie e aperte várias vezes {key ? <kbd>{key.key}</kbd> : 'a tecla do menu de inicialização'}. Escolha o pen drive
                  {isUefi === false ? '' : ' (a opção que começa com "UEFI")'}.
                </li>
                <li>
                  Quando pedir a chave do produto, escolha a opção de que você não tem a chave: o Windows se ativa sozinho se este PC já tinha licença.
                  {advice.edition !== 'mesma de hoje' ? ` Escolha a edição ${advice.edition}.` : ''}
                </li>
                <li>Escolha a instalação personalizada. Apague só as partições do disco do Windows e instale nele. Não mexa nos outros discos.</li>
              </ol>
            </div>
          </li>

          <li className="step">
            <h2>Primeiro acesso e atualizações</h2>
            <div className="step-body">
              <p>
                Conecte à internet (o cabo de rede funciona sem driver) e rode o Windows Update até não aparecer mais nada para instalar, reiniciando quando ele
                pedir. O Modo Extremo só começa sem atualização pendente.
              </p>
            </div>
          </li>

          <li className="step">
            <h2>Instalar o Mago</h2>
            <div className="step-body">
              <p>Baixe a versão mais nova no GitHub do projeto, instale, entre na sua conta e rode a análise do PC.</p>
            </div>
            <div className="row">
              <button type="button" className="btn btn-secondary" onClick={() => open('mago')}>
                Abrir o GitHub do Mago
              </button>
            </div>
          </li>

          <li className="step">
            <h2>Modo Extremo: o ReviOS</h2>
            <div className="step-body">
              <p>
                No Modo Extremo, a parte 1 baixa e aplica o ReviOS ({advice.reviosVersion} no Windows {advice.version}). O PC reinicia sozinho uma ou mais vezes.
              </p>
            </div>
            <div className="row">
              <Link className="btn btn-secondary" to="/app/extremo">
                Abrir o Modo Extremo
              </Link>
            </div>
          </li>

          <li className="step">
            <h2>Drivers</h2>
            <div className="step-body">
              <p>Instale pelos sites oficiais (o ReviOS desliga a instalação de drivers pelo Windows Update):</p>
              <ul>
                <li>{cpuVendor && /intel/i.test(cpuVendor) ? 'Chipset da Intel.' : cpuVendor && /amd/i.test(cpuVendor) ? 'Chipset da AMD.' : 'Chipset da placa-mãe.'}</li>
                {gpuVendors.map((v) => (
                  <li key={v}>Placa de vídeo {v}.</li>
                ))}
              </ul>
            </div>
            <div className="row">
              {cpuVendor && /intel/i.test(cpuVendor) ? (
                <button type="button" className="btn btn-ghost" onClick={() => open('intelChipset')}>
                  Drivers da Intel
                </button>
              ) : (
                <button type="button" className="btn btn-ghost" onClick={() => open('amdChipset')}>
                  Chipset da AMD
                </button>
              )}
              {gpuVendors.some((v) => /nvidia/i.test(v)) ? (
                <button type="button" className="btn btn-ghost" onClick={() => open('nvidia')}>
                  Driver da NVIDIA
                </button>
              ) : null}
              {gpuVendors.some((v) => /amd|radeon/i.test(v)) && !(cpuVendor && /amd/i.test(cpuVendor)) ? (
                <button type="button" className="btn btn-ghost" onClick={() => open('amdGpu')}>
                  Driver da AMD
                </button>
              ) : null}
            </div>
          </li>

          <li className="step">
            <h2>Modo Extremo: os ajustes extras</h2>
            <div className="step-body">
              <p>Com os drivers instalados, volte ao Modo Extremo e aplique a parte 2 (os ajustes de registro). Alguns dependem do driver da placa de vídeo.</p>
            </div>
          </li>

          <li className="step">
            <h2>Otimizar</h2>
            <div className="step-body">
              <p>Na tela inicial, use Otimizar agora. Ele aplica o que faltar e, por último, o papel de parede do Mago.</p>
              <p>Para ver a diferença: no Placar de FPS, abra o placar que você salvou antes de formatar e meça de novo, no mesmo jogo e na mesma cena.</p>
            </div>
            <div className="row">
              <Link className="btn btn-secondary" to="/app">
                Ir para a tela inicial
              </Link>
              <Link className="btn btn-ghost" to="/app/placar">
                Abrir o Placar de FPS
              </Link>
            </div>
          </li>
        </ol>
      )}
    </div>
  );
}
