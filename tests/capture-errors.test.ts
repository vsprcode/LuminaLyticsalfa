import { describe, expect, it } from 'vitest';
import { describeCaptureError } from '../src/engines/audio/capture.ts';

const err = (name: string, message: string) => Object.assign(new Error(message), { name });

describe('mensagens da captura de áudio', () => {
  it('mensagem clara + detalhe técnico entre colchetes (diagnóstico no histórico)', () => {
    expect(describeCaptureError(err('NotReadableError', 'Could not start audio source'))).toBe(
      'o Windows não liberou o dispositivo (outro programa pode estar usando com exclusividade) [NotReadableError: Could not start audio source]',
    );
  });

  it('sem nome técnico, só a mensagem; detalhe longo é cortado', () => {
    expect(describeCaptureError(new Error('falhou'))).toBe('falhou');
    const long = describeCaptureError(err('AbortError', 'x'.repeat(300)));
    expect(long.length).toBeLessThan(200);
  });

  it('a captura do som do sistema tenta de novo sem exigências quando o Windows recusa', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/engines/audio/capture.ts', import.meta.url), 'utf8');
    expect(src).toContain("if ((error as { name?: string })?.name !== 'NotReadableError') throw error;");
    expect(src).toContain('stream = await ask(true);');
  });
});
