/**
 * Controle do simulador a partir do painel: ações de operador e roteiros (troca rápida, reprodução automática).
 */
import type { SimulatorFaults } from '../../shared/protocol.ts';
import { MockHolyrics } from './mock-holyrics.ts';

export type SimAction =
  | { action: 'next' }
  | { action: 'previous' }
  | { action: 'nextSong' }
  | { action: 'present'; song: number; slide?: number }
  | { action: 'close' }
  | { action: 'toggle'; key: 'f8' | 'f9' | 'f10' }
  | { action: 'slideType'; value: string | null }
  | { action: 'burst'; count?: number; intervalMs?: number }
  | { action: 'autoplay'; intervalMs: number }
  | { action: 'faults'; faults: Partial<SimulatorFaults> };

export class SimulatorController {
  readonly mock = new MockHolyrics();
  private burstTimer: ReturnType<typeof setInterval> | null = null;
  private autoplayTimer: ReturnType<typeof setInterval> | null = null;

  get running(): boolean {
    return this.mock.port !== null;
  }

  async start(port: number): Promise<number> {
    return this.mock.start(port);
  }

  async stop(): Promise<void> {
    this.stopTimers();
    await this.mock.stop();
  }

  stopTimers(): void {
    if (this.burstTimer) clearInterval(this.burstTimer);
    if (this.autoplayTimer) clearInterval(this.autoplayTimer);
    this.burstTimer = null;
    this.autoplayTimer = null;
  }

  /** Avança circularmente: no fim da música, passa para a próxima. */
  advanceLooping(): void {
    const m = this.mock;
    const song = m.position ? m.songs[m.position.songIndex] : undefined;
    if (!m.position || !song || m.position.slideIndex >= song.slides.length - 1) m.nextSong();
    else m.next();
  }

  run(input: SimAction): string {
    const m = this.mock;
    switch (input.action) {
      case 'next':
        m.next();
        return 'Próximo slide';
      case 'previous':
        m.previous();
        return 'Slide anterior';
      case 'nextSong':
        m.nextSong();
        return 'Próxima música';
      case 'present':
        m.present(input.song, input.slide ?? 0);
        return `Apresentando música ${input.song}`;
      case 'close':
        m.close();
        return 'Apresentação encerrada';
      case 'toggle':
        m.setModifier(input.key, !m.modifiers[input.key]);
        return `${input.key.toUpperCase()} = ${m.modifiers[input.key]}`;
      case 'slideType':
        m.setSlideType(input.value);
        return `slide_type = ${input.value ?? 'default'}`;
      case 'burst': {
        const count = Math.min(200, Math.max(1, input.count ?? 12));
        const interval = Math.min(2000, Math.max(5, input.intervalMs ?? 40));
        if (this.burstTimer) clearInterval(this.burstTimer);
        let left = count;
        this.burstTimer = setInterval(() => {
          this.advanceLooping();
          if (--left <= 0 && this.burstTimer) {
            clearInterval(this.burstTimer);
            this.burstTimer = null;
          }
        }, interval);
        return `Troca rápida: ${count} slides a cada ${interval} ms`;
      }
      case 'autoplay': {
        if (this.autoplayTimer) clearInterval(this.autoplayTimer);
        this.autoplayTimer = null;
        if (input.intervalMs > 0) {
          const interval = Math.max(100, input.intervalMs);
          this.autoplayTimer = setInterval(() => this.advanceLooping(), interval);
          return `Reprodução automática a cada ${interval} ms`;
        }
        return 'Reprodução automática desligada';
      }
      case 'faults':
        m.setFaults(input.faults);
        return `Falhas: ${JSON.stringify(m.faults)}`;
    }
  }
}
