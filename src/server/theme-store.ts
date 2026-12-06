/**
 * Gestão dos temas (Fase 6, seção 9.4): criar, editar, duplicar, excluir, importar, exportar,
 * restaurar o original.
 *
 * - Temas de fábrica: themes/temas/*.json — nunca são alterados.
 * - Temas do operador: config/temas/*.json. Editar um tema de fábrica grava uma cópia com o mesmo id
 *   ("modificado"), que vale no lugar do original; "Restaurar original" apaga essa cópia.
 * - Tudo passa pela validação (schema.ts) antes de ser gravado; gravação atômica (arquivo temporário
 *   + renomear). O id vira o nome do arquivo e só aceita letras minúsculas, números e hífen.
 */
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateTheme, type ThemeDefinition } from '../engines/themes/schema.ts';
import { loadThemeDir, type ThemeLibrary, type ThemeProblem } from './themes.ts';

export type ThemeOrigin = 'fabrica' | 'usuario' | 'modificado';

export interface ThemeEntry {
  theme: ThemeDefinition;
  origin: ThemeOrigin;
}

export class ThemeStoreError extends Error {}

export const MAX_USER_THEMES = 60;

export class ThemeStore {
  private factory: ThemeDefinition[] = [];
  private user: ThemeDefinition[] = [];
  private problems: ThemeProblem[] = [];
  private readonly factoryDir: string | null;
  private readonly userDir: string | null;

  constructor(factoryDir: string | null, userDir: string | null) {
    this.factoryDir = factoryDir;
    this.userDir = userDir;
    this.reload();
  }

  /** Biblioteca pronta (para quem só precisa ler), já com os temas do operador por cima. */
  static fromLibrary(lib: ThemeLibrary): ThemeStore {
    const s = new ThemeStore(null, null);
    s.factory = [...lib.themes];
    s.problems = [...lib.problems];
    return s;
  }

  reload(): void {
    const f = this.factoryDir ? loadThemeDir(this.factoryDir) : { themes: this.factory, problems: [] };
    const u = this.userDir ? loadThemeDir(this.userDir) : { themes: [], problems: [] };
    this.factory = f.themes;
    this.user = u.themes;
    this.problems = [...f.problems, ...u.problems.map((p) => ({ ...p, file: `config/temas/${p.file}` }))];
  }

  get entries(): ThemeEntry[] {
    const userById = new Map(this.user.map((t) => [t.id, t]));
    const out: ThemeEntry[] = this.factory.map((t) =>
      userById.has(t.id) ? { theme: userById.get(t.id)!, origin: 'modificado' as const } : { theme: t, origin: 'fabrica' as const },
    );
    const factoryIds = new Set(this.factory.map((t) => t.id));
    for (const t of this.user) if (!factoryIds.has(t.id)) out.push({ theme: t, origin: 'usuario' });
    return out;
  }

  get library(): ThemeLibrary {
    return { themes: this.entries.map((e) => e.theme), problems: this.problems };
  }

  find(id: string): ThemeEntry | null {
    return this.entries.find((e) => e.theme.id === id) ?? null;
  }

  /** Original de fábrica (para "Restaurar original" e para saber se existe). */
  factoryTheme(id: string): ThemeDefinition | null {
    return this.factory.find((t) => t.id === id) ?? null;
  }

  /** Grava (cria ou edita). A revisão sobe sozinha quando o tema já existia. */
  save(raw: unknown): ThemeEntry {
    const r = validateTheme(raw);
    if (!r.ok || !r.theme) throw new ThemeStoreError(r.errors.join('\n'));
    const current = this.find(r.theme.id);
    const theme = { ...r.theme, version: current ? Math.max(r.theme.version, current.theme.version + 1) : r.theme.version };
    if (!current && this.user.length >= MAX_USER_THEMES) throw new ThemeStoreError(`limite de ${MAX_USER_THEMES} temas próprios`);
    this.write(theme);
    return this.find(theme.id)!;
  }

  duplicate(id: string): ThemeEntry {
    const src = this.find(id);
    if (!src) throw new ThemeStoreError('tema não encontrado');
    const newId = this.uniqueId(`${src.theme.id}-copia`);
    const name = `${src.theme.name} (cópia)`.slice(0, 40);
    return this.save({ ...src.theme, id: newId, name, version: 1 });
  }

  /** Importa um tema de arquivo. Se o id já existir, ganha um id novo (nunca sobrescreve sem querer). */
  importTheme(raw: unknown): ThemeEntry {
    const r = validateTheme(raw);
    if (!r.ok || !r.theme) throw new ThemeStoreError(r.errors.join('\n'));
    const id = this.find(r.theme.id) ? this.uniqueId(`${r.theme.id}-importado`) : r.theme.id;
    return this.save({ ...r.theme, id });
  }

  /** Exclui um tema do operador. Temas de fábrica não podem ser excluídos (só restaurados). */
  remove(id: string): void {
    const e = this.find(id);
    if (!e) throw new ThemeStoreError('tema não encontrado');
    if (e.origin === 'fabrica') throw new ThemeStoreError('temas de fábrica não podem ser excluídos');
    if (e.origin === 'modificado') throw new ThemeStoreError('este é um tema de fábrica modificado: use "Restaurar original"');
    this.unlink(id);
  }

  /** Apaga a cópia modificada e volta ao tema de fábrica. */
  restore(id: string): ThemeEntry {
    const e = this.find(id);
    if (!e) throw new ThemeStoreError('tema não encontrado');
    if (e.origin !== 'modificado') throw new ThemeStoreError('este tema não foi modificado');
    this.unlink(id);
    return this.find(id)!;
  }

  private uniqueId(base: string): string {
    const stem = base.slice(0, 34).replace(/-+$/, '');
    if (!this.find(stem)) return stem;
    for (let i = 2; i < 1000; i++) {
      const id = `${stem}-${i}`;
      if (!this.find(id)) return id;
    }
    throw new ThemeStoreError('não foi possível criar um id novo');
  }

  private write(theme: ThemeDefinition): void {
    if (!this.userDir) {
      // Sem pasta (testes de leitura): só em memória.
      this.user = [...this.user.filter((t) => t.id !== theme.id), theme];
      return;
    }
    mkdirSync(this.userDir, { recursive: true });
    const path = join(this.userDir, `${theme.id}.json`);
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(theme, null, 2)}\n`, 'utf8');
    renameSync(tmp, path);
    this.reload();
  }

  private unlink(id: string): void {
    if (!this.userDir) {
      this.user = this.user.filter((t) => t.id !== id);
      return;
    }
    unlinkSync(join(this.userDir, `${id}.json`));
    this.reload();
  }
}
