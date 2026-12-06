/**
 * Consulta inicial, somente leitura e tolerante a falhas: versão e permissões do token.
 * GetTokenInfo existe a partir da v2.25.0; em versões anteriores a falha é apenas informativa.
 */
import { REQUIRED_PERMISSIONS, type ApiCaller } from './api-client.ts';

export interface TokenProbe {
  version: string | null;
  permissions: string[] | null;
  missing: string[] | null;
  error: string | null;
}

export async function probeToken(caller: ApiCaller, timeoutMs: number): Promise<TokenProbe> {
  try {
    const { data } = await caller('GetTokenInfo', {}, timeoutMs);
    const record = (data ?? {}) as Record<string, unknown>;
    const version = typeof record.version === 'string' ? record.version : null;
    const permissions =
      typeof record.permissions === 'string'
        ? record.permissions
            .split(',')
            .map((p) => p.trim())
            .filter(Boolean)
        : null;
    const missing = permissions ? REQUIRED_PERMISSIONS.filter((p) => !permissions.includes(p)) : null;
    return { version, permissions, missing, error: null };
  } catch (error) {
    return { version: null, permissions: null, missing: null, error: (error as Error).message };
  }
}
