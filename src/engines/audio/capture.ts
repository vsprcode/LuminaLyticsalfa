/**
 * Captura de áudio (Fase 5, seção 8.1) — só no navegador.
 *
 * Fontes (o operador escolhe no painel):
 * - **dispositivo**: entrada de linha, microfone, interface de áudio e, se a placa tiver,
 *   "Mixagem estéreo" (Stereo Mix = tudo o que o PC toca). getUserMedia; a escolha é lembrada.
 * - **som do sistema**: o que o PC toca (YouTube/media player) pelo compartilhamento de tela com
 *   áudio (getDisplayMedia). O navegador exige um clique a cada abertura da janela; o vídeo da tela
 *   é descartado na hora. Sem clique, só no aplicativo desktop (Fase 8).
 * Nem todo método funciona igual no Windows (o prompt pede para não assumir): cada falha volta
 * com uma mensagem clara para o painel.
 *
 * NÃO interfere no áudio (regra da Fase 5): o som capturado vai só para o analisador — nunca para
 * a saída de som (`destination`) — e o processamento de voz do navegador (cancelamento de eco,
 * supressão de ruído, ganho automático) fica desligado para não alterar a leitura.
 * Precisa de conexão segura (o 127.0.0.1 do PC é; o endereço da rede no celular não é).
 */
import { analyzeSpectrum, bandEdges, BASS_BANDS, logBands, type AudioFrame, type BandEdges } from './analysis.ts';
import type { AudioSource } from './settings.ts';

export interface AudioDeviceInfo {
  id: string;
  label: string;
}

export const FFT_SIZE = 1024;

const RAW: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

export function captureSupported(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
}

export async function listAudioInputs(): Promise<AudioDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  let inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
  // O Chrome esconde nomes e ids das entradas até a página abrir o microfone pelo menos uma vez
  // (mesmo com a permissão já concedida). Com a permissão concedida, abre e fecha na hora — sem
  // pergunta ao operador — só para poder listar (ex.: fonte "som do PC" esperando o clique).
  if (inputs.length > 0 && inputs.every((d) => !d.label) && (await microphoneGranted())) {
    try {
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      for (const t of probe.getTracks()) t.stop();
      inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
    } catch {
      /* segue com a lista sem nomes */
    }
  }
  return inputs.map((d, i) => ({ id: d.deviceId || `entrada-${i + 1}`, label: d.label || `Entrada de áudio ${i + 1}` }));
}

/**
 * Nome da entrada sem o que o Windows muda quando a placa troca de porta USB:
 * "Microfone (2- USB Audio Device) (0d8c:0014)" e "Microfone (USB Audio Device)" viram o mesmo.
 */
export function deviceNameKey(label: string): string {
  return label
    .toLowerCase()
    .replace(/^(padrão|default|comunicação|communications)\s*-\s*/, '')
    .replace(/\([0-9a-f]{4}:[0-9a-f]{4}\)/g, '')
    .replace(/(^|[\s(])\d+-\s*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export type DeviceMatch = { deviceId: string; by: 'default' | 'id' | 'name' } | { deviceId: null; by: 'missing' };

/**
 * Qual entrada abrir para a fonte salva. Primeiro pelo código; se o Windows trocou o código
 * (outra porta USB), pelo nome — mas só se UM único dispositivo tiver esse nome: na dúvida não
 * escolhe, para o motor nunca passar a escutar o microfone errado sem o operador saber.
 */
export function resolveDevice(saved: { deviceId: string; label: string }, inputs: AudioDeviceInfo[]): DeviceMatch {
  if (!saved.deviceId || saved.deviceId === 'default') return { deviceId: 'default', by: 'default' };
  if (inputs.some((d) => d.id === saved.deviceId)) return { deviceId: saved.deviceId, by: 'id' };
  const key = deviceNameKey(saved.label);
  if (!key) return { deviceId: null, by: 'missing' };
  const same = inputs.filter((d) => d.id !== 'default' && d.id !== 'communications' && deviceNameKey(d.label) === key);
  return same.length === 1 ? { deviceId: same[0]!.id, by: 'name' } : { deviceId: null, by: 'missing' };
}

async function microphoneGranted(): Promise<boolean> {
  try {
    const st = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    return st.state === 'granted';
  } catch {
    return false;
  }
}

/** Traduz os erros do navegador para o painel. */
export function describeCaptureError(error: unknown): string {
  const name = (error as { name?: string })?.name ?? '';
  const friendly = friendlyCaptureError(name, error);
  // Detalhe técnico entre colchetes (para diagnóstico no histórico): nome e mensagem do navegador.
  const raw = ((error as Error)?.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return name && raw && !friendly.includes(raw) ? `${friendly} [${name}: ${raw}]` : friendly;
}

function friendlyCaptureError(name: string, error: unknown): string {
  switch (name) {
    case 'NotAllowedError':
      return 'permissão negada (clique no cadeado da janela de projeção e permita o microfone)';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'dispositivo não encontrado (escolha outra fonte no painel)';
    case 'NotReadableError':
      return 'o Windows não liberou o dispositivo (outro programa pode estar usando com exclusividade)';
    case 'AbortError':
      return 'captura cancelada';
    default:
      return (error as Error)?.message?.slice(0, 160) || 'falha desconhecida';
  }
}

export class AudioCapture {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private data = new Uint8Array(FFT_SIZE / 2);
  private prev = new Float32Array(FFT_SIZE / 2);
  private edges: BandEdges | null = null;
  private edgesKey = '';
  /** Espectro em 32 faixas do último quadro lido (desenho do bass). */
  readonly bands = new Float32Array(BASS_BANDS);
  /** Chamado quando a fonte acaba sozinha (ex.: o operador parou o compartilhamento). */
  onEnded: (() => void) | null = null;
  /** Entrada aberta na última captura (null = som do PC) e se foi achada pelo nome. */
  deviceId: string | null = null;
  foundByName = false;

  get running(): boolean {
    return !!this.analyser && this.ctx?.state === 'running';
  }

  /** O navegador às vezes cria o contexto pausado até um clique na página. */
  get needsClick(): boolean {
    return this.ctx?.state === 'suspended';
  }

  async start(source: AudioSource): Promise<void> {
    this.stop();
    let stream: MediaStream;
    if (source.kind === 'system') {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('este navegador não captura o som do sistema');
      const ask = (audio: boolean | MediaTrackConstraints) =>
        navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio,
          // Chrome: oferece "Compartilhar áudio do sistema" na janela de escolha.
          ...({ systemAudio: 'include' } as object),
        } as DisplayMediaStreamOptions);
      try {
        stream = await ask(RAW);
      } catch (error) {
        // Som do sistema no Windows (app Lumina Lyrics): as exigências de "sem processamento de voz"
        // podem impedir o dispositivo de abrir. Tenta uma vez sem elas (o som do sistema já vem sem
        // esse processamento).
        if ((error as { name?: string })?.name !== 'NotReadableError') throw error;
        stream = await ask(true);
      }
      for (const v of stream.getVideoTracks()) v.stop(); // só o áudio interessa
      if (stream.getAudioTracks().length === 0) throw new Error('sem áudio: na janela de compartilhamento, escolha "Tela inteira" e marque "Compartilhar áudio do sistema"');
    } else {
      // O código salvo pode ter mudado (placa USB em outra porta): procura pelo nome também.
      let match: DeviceMatch = { deviceId: source.deviceId, by: 'id' };
      if (source.deviceId && source.deviceId !== 'default') {
        const inputs = await listAudioInputs().catch(() => [] as AudioDeviceInfo[]);
        // Lista sem nomes (permissão ainda não dada): tenta o código salvo como está.
        if (inputs.length > 0 && inputs.some((d) => d.label && !d.label.startsWith('Entrada de áudio '))) match = resolveDevice(source, inputs);
      }
      const id = match.deviceId ?? source.deviceId; // não achou: tenta o salvo (dá o erro "não encontrado")
      const deviceId = id && id !== 'default' ? { exact: id } : undefined;
      stream = await navigator.mediaDevices.getUserMedia({ audio: { ...RAW, ...(deviceId ? { deviceId } : {}) }, video: false });
      this.attach(stream);
      this.deviceId = id || 'default';
      this.foundByName = match.by === 'name';
      return;
    }
    this.attach(stream);
    this.deviceId = null;
    this.foundByName = false;
  }

  private attach(stream: MediaStream): void {
    this.stream = stream;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = 0; // a suavização é nossa (beats.ts)
    analyser.minDecibels = -90;
    analyser.maxDecibels = -10;
    src.connect(analyser); // só escuta: o analisador NÃO é ligado à saída de som
    this.ctx = ctx;
    this.analyser = analyser;
    this.prev.fill(0);
    for (const track of stream.getAudioTracks()) track.addEventListener('ended', () => this.onEnded?.());
    void ctx.resume().catch(() => {});
  }

  /** Tenta retomar o contexto (chamar dentro de um clique). */
  async resume(): Promise<void> {
    await this.ctx?.resume();
  }

  read(bassMaxHz: number, trebleMinHz: number, focus: { fromHz: number; toHz: number }): AudioFrame | null {
    if (!this.analyser || !this.ctx || this.ctx.state !== 'running') return null;
    const key = `${this.ctx.sampleRate}:${bassMaxHz}:${trebleMinHz}:${focus.fromHz}:${focus.toHz}`;
    if (key !== this.edgesKey) {
      this.edges = bandEdges(this.ctx.sampleRate, FFT_SIZE, bassMaxHz, trebleMinHz, focus);
      this.edgesKey = key;
    }
    this.analyser.getByteFrequencyData(this.data);
    logBands(this.data, this.ctx.sampleRate, FFT_SIZE, this.bands);
    return analyzeSpectrum(this.data, this.edges!, this.prev);
  }

  stop(): void {
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    void this.ctx?.close().catch(() => {});
    this.stream = null;
    this.ctx = null;
    this.analyser = null;
  }
}
