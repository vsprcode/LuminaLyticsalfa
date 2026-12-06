/**
 * Biblioteca de temas (Fase 6): lê os temas de fábrica (themes/temas/*.json) e valida cada um.
 * Tema inválido não entra; o motivo vai para o log e para o painel.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateTheme, type ThemeDefinition } from '../engines/themes/schema.ts';

export interface ThemeProblem {
  file: string;
  errors: string[];
}

export interface ThemeLibrary {
  themes: ThemeDefinition[];
  problems: ThemeProblem[];
}

export function loadThemeDir(dir: string): ThemeLibrary {
  const themes: ThemeDefinition[] = [];
  const problems: ThemeProblem[] = [];
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  } catch {
    return { themes, problems };
  }
  const seen = new Set<string>();
  for (const file of files.slice(0, 100)) {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    } catch (e) {
      problems.push({ file, errors: [`JSON inválido: ${(e as Error).message}`] });
      continue;
    }
    const r = validateTheme(raw);
    if (!r.ok || !r.theme) problems.push({ file, errors: r.errors });
    else if (seen.has(r.theme.id)) problems.push({ file, errors: [`id "${r.theme.id}" repetido`] });
    else {
      seen.add(r.theme.id);
      themes.push(r.theme);
    }
  }
  return { themes, problems };
}
