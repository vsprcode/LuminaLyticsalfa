/**
 * Lumina Lyrics (Fase 8, etapa B — 11.4): os dados do operador moram na pasta de dados do app no
 * Windows (%APPDATA%\Lumina Lyrics), como em qualquer programa instalado.
 *
 * Na primeira abertura, o app traz o que já existe na pasta do projeto: configuração (local.json),
 * temas próprios, escolha do monitor e histórico. Só copia o que ainda não existe no destino
 * (nunca sobrescreve) e nunca apaga a pasta do projeto.
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ITEMS = [
  { from: ['config', 'local.json'], kind: 'file' },
  { from: ['config', 'desktop.json'], kind: 'file' },
  { from: ['config', 'temas'], kind: 'dir' },
  { from: ['logs'], kind: 'dir' },
] as const;

/** Copia da pasta do projeto para a pasta de dados o que ainda não existe lá. Devolve o que copiou. */
export function migrateProjectData(projectDir: string, dataDir: string): string[] {
  if (projectDir === dataDir) return [];
  const copied: string[] = [];
  for (const item of ITEMS) {
    const src = join(projectDir, ...item.from);
    const dst = join(dataDir, ...item.from);
    if (!existsSync(src) || existsSync(dst)) continue;
    mkdirSync(join(dst, '..'), { recursive: true });
    if (item.kind === 'file') copyFileSync(src, dst);
    else cpSync(src, dst, { recursive: true, errorOnExist: false, force: false });
    copied.push(item.from.join('/'));
  }
  return copied;
}

/**
 * Depois que o app guardou o token criptografado, tira o token em texto do local.json do projeto
 * (11.4: nada de credencial em texto aberto). Mexe só nesse campo; o resto do arquivo fica igual.
 * Devolve true se havia token para tirar.
 */
export function scrubPlainToken(localJsonPath: string): boolean {
  if (!existsSync(localJsonPath)) return false;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(readFileSync(localJsonPath, 'utf8')) as Record<string, unknown>;
  } catch {
    return false;
  }
  const h = data.holyrics;
  if (!h || typeof h !== 'object' || typeof (h as Record<string, unknown>).token !== 'string' || !(h as Record<string, unknown>).token) return false;
  (h as Record<string, unknown>).token = '';
  const tmp = `${localJsonPath}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, localJsonPath);
  return true;
}

/** O local.json da pasta de dados já guarda o token só criptografado? (condição para limpar o projeto) */
export function hasSealedTokenOnly(localJsonPath: string): boolean {
  try {
    const h = (JSON.parse(readFileSync(localJsonPath, 'utf8')) as { holyrics?: Record<string, unknown> }).holyrics ?? {};
    return typeof h.tokenEnc === 'string' && h.tokenEnc.length > 0 && !h.token;
  } catch {
    return false;
  }
}
