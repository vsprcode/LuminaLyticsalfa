/**
 * Campos editáveis do tema no editor visual (Fase 7, etapa C — seção 10.3).
 *
 * Lista única: o editor monta os controles a partir dela e os testes conferem cada faixa contra a
 * validação do tema (schema.ts) e a normalização do fundo (backgrounds.ts, lighting.ts...). Assim um
 * controle nunca deixa escolher um valor que o tema recusa ou que o motor cortaria.
 *
 * `path` é o caminho no JSON do tema. Campos dentro de `graphics.look` são ajustes por cima do fundo
 * de partida: "↺" apaga o ajuste e volta ao valor do fundo. Os demais voltam ao padrão do tema.
 */
import { BASS_STYLES } from '../audio/settings.ts';
import { ENTRY_PRESET_NAMES, EXIT_PRESET_NAMES } from '../motion/presets.ts';
import { FONT_KEYS, FONT_NAMES } from './fonts.ts';

export type TabId = 'cores' | 'letra' | 'fundo' | 'luz' | 'particulas' | 'animacao' | 'audio';

export const TABS: { id: TabId; label: string }[] = [
  { id: 'cores', label: 'Cores' },
  { id: 'letra', label: 'Letra' },
  { id: 'fundo', label: 'Fundo' },
  { id: 'luz', label: 'Luz' },
  { id: 'particulas', label: 'Partículas' },
  { id: 'animacao', label: 'Animação' },
  { id: 'audio', label: 'Áudio' },
];

export type FieldFormat = 'pct' | 'num' | 'deg' | 's' | 'x' | 'int';

interface Base {
  tab: TabId;
  /** Subtítulo dentro da aba (agrupa controles). */
  group?: string;
  path: string[];
  label: string;
  hint?: string;
}
export interface RangeField extends Base {
  kind: 'range';
  min: number;
  max: number;
  step: number;
  format: FieldFormat;
}
export interface ColorField extends Base {
  kind: 'color';
}
export interface SelectField extends Base {
  kind: 'select';
  /** 'backgrounds' = opções vêm do catálogo de fundos (themes/fundos.json). */
  options: { value: string; label: string }[] | 'backgrounds';
}
export interface ToggleField extends Base {
  kind: 'toggle';
}
/** Item de uma lista (ex.: typography.layouts contém "blocks"). */
export interface FlagField extends Base {
  kind: 'flag';
  item: string;
}
export type ThemeField = RangeField | ColorField | SelectField | ToggleField | FlagField;

const opt = (group?: string, hint?: string) => ({ ...(group ? { group } : {}), ...(hint ? { hint } : {}) });
const range = (tab: TabId, path: string, label: string, min: number, max: number, step: number, format: FieldFormat, group?: string, hint?: string): RangeField => ({
  tab,
  path: path.split('.'),
  label,
  kind: 'range',
  min,
  max,
  step,
  format,
  ...opt(group, hint),
});
const color = (tab: TabId, path: string, label: string, group?: string): ColorField => ({ tab, path: path.split('.'), label, kind: 'color', ...opt(group) });
const select = (tab: TabId, path: string, label: string, options: SelectField['options'], group?: string, hint?: string): SelectField => ({
  tab,
  path: path.split('.'),
  label,
  kind: 'select',
  options,
  ...opt(group, hint),
});
const toggle = (tab: TabId, path: string, label: string, group?: string): ToggleField => ({ tab, path: path.split('.'), label, kind: 'toggle', ...opt(group) });

const L = 'graphics.look';

/** Nomes em português das animações prontas (escolher entre prontas, nunca montar quadro a quadro). */
export const ENTRY_LABELS: Record<string, string> = {
  auto: 'Automática (varia a cada verso)',
  'slide-up': 'Subindo',
  'slide-down': 'Descendo',
  'slide-left': 'Vindo da direita',
  'slide-right': 'Vindo da esquerda',
  fade: 'Aparecendo (esmaecer)',
  'scale-in': 'Crescendo',
  'zoom-in': 'Aproximando',
  'mask-reveal': 'Revelando por máscara',
  'tracking-in': 'Letras se juntando',
  'blur-reveal': 'Saindo do desfoque',
};
export const EXIT_LABELS: Record<string, string> = {
  match: 'Acompanha a entrada',
  'fade-out': 'Esmaecendo',
  'slide-out': 'Subindo',
  'slide-out-down': 'Descendo',
  'slide-out-left': 'Para a esquerda',
  'slide-out-right': 'Para a direita',
  'scale-out': 'Encolhendo',
  'blur-out': 'Desfocando',
  dissolve: 'Dissolvendo',
};
const BASS_LABELS: Record<string, string> = { linha: 'Linha', ondas: 'Ondas', equalizador: 'Equalizador', gravitacional: 'Gravitacional', cardiaco: 'Cardíaco' };

export const THEME_FIELDS: ThemeField[] = [
  // ---------- Cores ----------
  color('cores', 'colors.background', 'Fundo (base)', 'Paleta do fundo'),
  color('cores', 'colors.primary', 'Primária', 'Paleta do fundo'),
  color('cores', 'colors.secondary', 'Secundária', 'Paleta do fundo'),
  color('cores', 'colors.text', 'Letra', 'Letra e destaque'),
  color('cores', 'colors.accent', 'Destaque', 'Letra e destaque'),
  color('cores', `${L}.highlight.color`, 'Brilho das palavras de destaque', 'Letra e destaque'),
  range('cores', `${L}.highlight.glow`, 'Força do brilho do destaque', 0, 1, 0.05, 'pct', 'Letra e destaque', 'Precisa do botão "Destaque" ligado no painel.'),

  // ---------- Letra ----------
  select('letra', 'typography.fontFamily', 'Fonte', FONT_KEYS.map((k) => ({ value: k, label: FONT_NAMES[k] }))),
  color('letra', 'colors.text', 'Cor da letra'),
  range('letra', 'typography.fontWeight', 'Peso', 300, 900, 100, 'int'),
  range('letra', 'typography.fontScale', 'Tamanho', 0.8, 1.3, 0.05, 'x'),
  range('letra', 'typography.letterSpacing', 'Espaço entre letras', -0.02, 0.15, 0.01, 'num'),
  select('letra', 'typography.lineBreaks', 'Quebra de linha', [
    { value: 'auto', label: 'Automática (equilibra as linhas)' },
    { value: 'keep', label: 'Como veio do Holyrics' },
  ]),
  range('letra', 'typography.texture.grain', 'Grão', 0, 1, 0.05, 'pct', 'Textura', 'Tira o aspecto de branco puro, dando grão à letra.'),
  range('letra', 'typography.texture.rough', 'Borda gasta', 0, 1, 0.05, 'pct', 'Textura', 'Deixa a borda irregular (ar de giz/grunge).'),
  select('letra', 'typography.texture.blend', 'Mistura do grão', [
    { value: 'soft-light', label: 'Suave (recomendado)' },
    { value: 'overlay', label: 'Média' },
    { value: 'multiply', label: 'Forte (escurece a letra)' },
  ], 'Textura'),
  { tab: 'letra', path: ['typography', 'layouts'], label: 'Assimétrico (linhas alternando os lados)', kind: 'flag', item: 'asymmetric', group: 'Layouts' },
  { tab: 'letra', path: ['typography', 'layouts'], label: 'Em blocos (linhas da mesma largura)', kind: 'flag', item: 'blocks', group: 'Layouts' },

  // ---------- Fundo ----------
  select('fundo', 'graphics.background', 'Fundo de partida', 'backgrounds', undefined, 'O tema ajusta por cima dele; "↺" nos controles volta ao valor deste fundo.'),
  range('fundo', 'graphics.intensity', 'Intensidade geral', 0, 1.5, 0.05, 'pct', undefined, 'Escala luz, partículas, brilho e textura de uma vez.'),
  range('fundo', `${L}.aurora`, 'Gradiente animado', 0, 1, 0.05, 'pct'),
  select('fundo', `${L}.surface.texture`, 'Textura', [
    { value: 'none', label: 'Nenhuma' },
    { value: 'grain', label: 'Granulado (filme)' },
    { value: 'nevoa', label: 'Névoa' },
  ], 'Superfície'),
  range('fundo', `${L}.surface.textureAmount`, 'Quantidade de textura', 0, 1, 0.05, 'pct', 'Superfície'),
  range('fundo', `${L}.surface.camera`, 'Movimento de câmera', 0, 1, 0.05, 'pct', 'Superfície'),
  range('fundo', `${L}.surface.blur`, 'Desfoque', 0, 1, 0.05, 'pct', 'Superfície'),
  select('fundo', `${L}.transition`, 'Troca de fundo', [
    { value: 'mascara', label: 'Revela do centro (máscara)' },
    { value: 'esmaecer', label: 'Esmaecer' },
  ]),

  // ---------- Luz ----------
  toggle('luz', `${L}.layers.iluminacao`, 'Iluminação ligada'),
  color('luz', `${L}.lighting.ambientColor`, 'Cor', 'Luz ambiente'),
  range('luz', `${L}.lighting.ambient`, 'Força', 0, 0.2, 0.01, 'pct', 'Luz ambiente'),
  color('luz', `${L}.lighting.radialColor`, 'Cor', 'Luz radial'),
  range('luz', `${L}.lighting.radial`, 'Força', 0, 0.35, 0.01, 'pct', 'Luz radial'),
  range('luz', `${L}.lighting.radialX`, 'Posição horizontal', -0.5, 1.5, 0.05, 'num', 'Luz radial'),
  range('luz', `${L}.lighting.radialY`, 'Posição vertical', -0.5, 1.5, 0.05, 'num', 'Luz radial'),
  range('luz', `${L}.lighting.radialRadius`, 'Tamanho', 0.05, 1.5, 0.05, 'num', 'Luz radial'),
  color('luz', `${L}.lighting.raysColor`, 'Cor', 'Raios de cima'),
  range('luz', `${L}.lighting.rays`, 'Força', 0, 0.35, 0.01, 'pct', 'Raios de cima'),
  range('luz', `${L}.lighting.raysAngle`, 'Ângulo', -60, 60, 1, 'deg', 'Raios de cima'),
  range('luz', `${L}.lighting.pulse`, 'Pulsação', 0, 0.5, 0.01, 'pct', 'Movimento'),
  range('luz', `${L}.lighting.pulsePeriod`, 'Tempo de cada pulso', 1, 60, 1, 's', 'Movimento'),
  range('luz', `${L}.lighting.reactive`, 'Reação aos versos', 0, 1, 0.05, 'pct', 'Movimento', 'Acende de leve com verso novo; acalma com a letra saindo.'),
  range('luz', `${L}.lighting.bloom`, 'Brilho (bloom)', 0, 1.5, 0.05, 'pct', 'Brilho', 'Só aparece em qualidade alta ou média.'),
  range('luz', `${L}.lighting.bloomThreshold`, 'A partir de que claridade', 0.2, 0.95, 0.05, 'pct', 'Brilho'),

  // ---------- Partículas ----------
  toggle('particulas', `${L}.particles.enabled`, 'Partículas ligadas'),
  color('particulas', `${L}.particles.color`, 'Cor'),
  range('particulas', `${L}.particles.density`, 'Quantidade', 0, 3, 0.1, 'x'),
  range('particulas', `${L}.particles.size`, 'Tamanho', 0.5, 2, 0.05, 'x'),
  range('particulas', `${L}.particles.speed`, 'Velocidade', 0.2, 3, 0.1, 'x'),
  range('particulas', `${L}.particles.opacity`, 'Opacidade', 0, 1, 0.05, 'pct'),
  range('particulas', `${L}.particles.direction`, 'Direção (90° = para cima)', 0, 180, 5, 'deg'),
  range('particulas', `${L}.particles.depthBlur`, 'Profundidade (desfoque)', 0, 1, 0.05, 'pct'),
  range('particulas', `${L}.particles.lineY`, 'Altura da linha de origem', 0, 0.8, 0.02, 'pct', 'Onde nascem'),
  range('particulas', `${L}.particles.maxHeight`, 'Até onde sobem', 0.2, 1, 0.02, 'pct', 'Onde nascem'),
  range('particulas', `${L}.particles.spread`, 'Espalhamento', 0.1, 1, 0.05, 'pct', 'Onde nascem'),
  range('particulas', `${L}.particles.downShare`, 'Parte que desce', 0, 0.5, 0.05, 'pct', 'Onde nascem'),
  range('particulas', `${L}.particles.floorGlow`, 'Brilho da linha', 0, 1, 0.05, 'pct', 'Onde nascem'),

  // ---------- Animação (escolher entre prontas) ----------
  select('animacao', 'motion.entry', 'Entrada da letra', ['auto', ...ENTRY_PRESET_NAMES].map((v) => ({ value: v, label: ENTRY_LABELS[v] ?? v }))),
  select('animacao', 'motion.granularity', 'Anima', [
    { value: 'word', label: 'Palavra por palavra' },
    { value: 'line', label: 'Linha por linha' },
    { value: 'char', label: 'Letra por letra' },
  ]),
  select('animacao', 'motion.exit', 'Saída da letra', ['match', ...EXIT_PRESET_NAMES].map((v) => ({ value: v, label: EXIT_LABELS[v] ?? v }))),
  select('animacao', 'motion.transition', 'Troca de verso', [
    { value: 'overlap', label: 'Junto (o novo entra enquanto o antigo sai)' },
    { value: 'sequential', label: 'Em sequência (espera o antigo sair)' },
  ]),
  range('animacao', 'motion.intensity', 'Intensidade dos efeitos', 0, 2, 0.05, 'pct', undefined, '0 = só aparece, sem movimento.'),
  range('animacao', 'motion.speed', 'Velocidade', 0.5, 2, 0.05, 'x'),

  // ---------- Áudio ----------
  select('audio', 'audio.focus', 'Foco', [
    { value: 'bateria', label: 'Bateria (bumbo)' },
    { value: 'baixo', label: 'Baixo (contrabaixo)' },
    { value: 'guitarra', label: 'Guitarra (médios)' },
  ]),
  range('audio', 'audio.intensity', 'Intensidade da reação', 0, 2, 0.05, 'pct'),
  select('audio', 'audio.bass.style', 'Estilo do bass', BASS_STYLES.map((s) => ({ value: s, label: BASS_LABELS[s] ?? s })), 'Bass'),
  color('audio', 'audio.bass.color', 'Cor do bass', 'Bass'),
  range('audio', 'audio.bass.y', 'Altura do bass', 0.05, 0.95, 0.01, 'pct', 'Bass'),
];

/** Campo é um ajuste por cima do fundo de partida? ("↺" volta ao valor do fundo.) */
export function isLookField(f: ThemeField): boolean {
  return f.path[0] === 'graphics' && f.path[1] === 'look';
}

/** Lê o valor no caminho (undefined se faltar algum nível). */
export function getPath(obj: unknown, path: readonly string[]): unknown {
  let cur: unknown = obj;
  for (const k of path) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** Grava no caminho criando os níveis que faltam (não altera o original). */
export function setPath(obj: Obj, path: readonly string[], value: unknown): Obj {
  const [head, ...rest] = path;
  if (head === undefined) return obj;
  const child = obj[head];
  return { ...obj, [head]: rest.length === 0 ? value : setPath(isObj(child) ? child : {}, rest, value) };
}

/**
 * Apaga o campo ("↺"). Níveis que ficarem vazios somem também, menos `graphics` e `graphics.look`
 * (o tema continua com o fundo de partida). Não altera o original.
 */
export function deletePath(obj: Obj, path: readonly string[], depth = 0): Obj {
  const [head, ...rest] = path;
  if (head === undefined || !(head in obj)) return obj;
  const { [head]: child, ...others } = obj;
  if (rest.length === 0) return others;
  if (!isObj(child)) return obj;
  const updated = deletePath(child, rest, depth + 1);
  const keep = depth === 0 && head === 'graphics' ? true : depth === 1 && head === 'look';
  if (Object.keys(updated).length === 0 && !keep) return others;
  return { ...obj, [head]: updated };
}

/** Texto do valor para mostrar ao lado do controle. */
export function formatValue(f: RangeField, v: number): string {
  switch (f.format) {
    case 'pct':
      return `${Math.round(v * 100)}%`;
    case 'deg':
      return `${Math.round(v)}°`;
    case 's':
      return `${Math.round(v)} s`;
    case 'x':
      return `${Number(v.toFixed(2))}×`;
    case 'int':
      return String(Math.round(v));
    default:
      return String(Number(v.toFixed(2)));
  }
}

/** Arredonda ao passo do controle (evita 0.30000000000000004 no JSON). */
export function roundToStep(v: number, step: number): number {
  const decimals = Math.max(0, Math.ceil(-Math.log10(step)) + 1);
  return Number((Math.round(v / step) * step).toFixed(decimals));
}
