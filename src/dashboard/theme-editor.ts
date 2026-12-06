/**
 * Editor visual de temas (Fase 7, etapa C — seções 10.3 e 10.4).
 *
 * Controles em abas, montados a partir da lista única de campos (engines/themes/fields.ts).
 * Cada controle escreve no texto do tema (o rascunho); o texto continua sendo a fonte da verdade e
 * passa pela mesma validação. O telão só muda quando o operador clica em "Aplicar no telão".
 */
import { findBackground, normalizeLook, type BackgroundDef } from '../engines/graphics/backgrounds.ts';
import {
  deletePath,
  formatValue,
  getPath,
  isLookField,
  roundToStep,
  setPath,
  TABS,
  THEME_FIELDS,
  type TabId,
  type ThemeField,
} from '../engines/themes/fields.ts';
import type { ThemeDefinition } from '../engines/themes/schema.ts';

type Raw = Record<string, unknown>;

export interface ThemeEditorHost {
  /** Texto atual do tema como objeto; null se o JSON estiver quebrado. */
  readRaw(): Raw | null;
  /** Grava o rascunho (texto do tema) e valida de novo. */
  writeRaw(raw: Raw): void;
  backgrounds(): BackgroundDef[];
  /** Mensagem curta para o operador. */
  say(text: string): void;
}

interface Control {
  field: ThemeField;
  row: HTMLElement;
  input: HTMLInputElement | HTMLSelectElement;
  value: HTMLElement | null;
  reset: HTMLButtonElement | null;
}

const tag = <K extends keyof HTMLElementTagNameMap>(name: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const el = document.createElement(name);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
};

export class ThemeEditor {
  private readonly host: ThemeEditorHost;
  private readonly controls: Control[] = [];
  private readonly tabs = new Map<TabId, { button: HTMLButtonElement; panel: HTMLElement }>();
  private backgroundsKey = '';
  private active: TabId = 'cores';

  constructor(root: HTMLElement, host: ThemeEditorHost) {
    this.host = host;
    const bar = tag('div', 'te-tabs');
    bar.setAttribute('role', 'tablist');
    const panels = tag('div', 'te-panels');
    for (const t of TABS) {
      const button = tag('button', 'te-tab', t.label);
      button.type = 'button';
      button.id = `te-tab-${t.id}`;
      button.setAttribute('role', 'tab');
      button.addEventListener('click', () => this.show(t.id));
      const panel = tag('div', 'te-panel');
      panel.id = `te-panel-${t.id}`;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', button.id);
      bar.append(button);
      panels.append(panel);
      this.tabs.set(t.id, { button, panel });
    }
    let lastGroup = '';
    let lastTab: TabId | null = null;
    for (const field of THEME_FIELDS) {
      const panel = this.tabs.get(field.tab)!.panel;
      if (field.tab !== lastTab) lastGroup = '';
      lastTab = field.tab;
      if (field.group && field.group !== lastGroup) panel.append(tag('h4', 'te-group', field.group));
      lastGroup = field.group ?? lastGroup;
      const control = this.build(field);
      this.controls.push(control);
      panel.append(control.row);
    }
    root.replaceChildren(bar, panels);
    this.show(this.active);
  }

  show(id: TabId): void {
    this.active = id;
    for (const [tid, t] of this.tabs) {
      const on = tid === id;
      t.button.setAttribute('aria-selected', String(on));
      t.button.tabIndex = on ? 0 : -1;
      t.panel.hidden = !on;
    }
  }

  /** Mostra nos controles os valores efetivos do tema válido (ajustes por cima do fundo de partida). */
  sync(theme: ThemeDefinition): void {
    const fundos = this.host.backgrounds();
    this.fillBackgrounds(fundos);
    const look = normalizeLook(theme.graphics.look, findBackground(fundos, theme.graphics.background));
    const raw = this.host.readRaw();
    for (const c of this.controls) {
      const f = c.field;
      const v = isLookField(f) ? getPath(look, f.path.slice(2)) : getPath(theme, f.path);
      const editing = document.activeElement === c.input;
      if (!editing) {
        if (f.kind === 'toggle') (c.input as HTMLInputElement).checked = v === true;
        else if (f.kind === 'flag') (c.input as HTMLInputElement).checked = Array.isArray(v) && v.includes(f.item);
        else if (v !== undefined) c.input.value = String(v);
      }
      if (f.kind === 'range' && c.value && typeof v === 'number') c.value.textContent = formatValue(f, v);
      // "↺" só faz sentido se o tema tiver o campo escrito (ajuste próprio).
      if (c.reset) {
        const own = raw ? getPath(raw, f.path) !== undefined : false;
        c.reset.disabled = !own;
        c.row.classList.toggle('te-row--own', own && isLookField(f));
      }
    }
  }

  private fillBackgrounds(fundos: BackgroundDef[]): void {
    const key = fundos.map((b) => `${b.id}:${b.name}`).join('|');
    if (key === this.backgroundsKey) return;
    this.backgroundsKey = key;
    for (const c of this.controls) {
      if (c.field.kind !== 'select' || c.field.options !== 'backgrounds') continue;
      const select = c.input as HTMLSelectElement;
      select.replaceChildren(
        ...fundos.map((b) => {
          const o = tag('option', undefined, b.name);
          o.value = b.id;
          return o;
        }),
      );
    }
  }

  private build(field: ThemeField): Control {
    const row = tag('div', `te-row te-row--${field.kind}`);
    const id = `te-${field.path.join('-')}${field.kind === 'flag' ? `-${field.item}` : ''}`;
    const label = tag('label', 'te-label', field.label);
    label.htmlFor = id;
    let input: HTMLInputElement | HTMLSelectElement;
    let value: HTMLElement | null = null;
    switch (field.kind) {
      case 'range': {
        const r = tag('input');
        r.type = 'range';
        r.min = String(field.min);
        r.max = String(field.max);
        r.step = String(field.step);
        input = r;
        value = tag('span', 'te-value');
        break;
      }
      case 'color': {
        const c = tag('input');
        c.type = 'color';
        input = c;
        break;
      }
      case 'select': {
        const s = tag('select');
        if (field.options !== 'backgrounds') {
          for (const o of field.options) {
            const opt = tag('option', undefined, o.label);
            opt.value = o.value;
            s.append(opt);
          }
        }
        input = s;
        break;
      }
      default: {
        const t = tag('input');
        t.type = 'checkbox';
        input = t;
      }
    }
    input.id = id;
    const reset = field.kind === 'flag' ? null : tag('button', 'te-reset');
    if (reset) {
      reset.type = 'button';
      reset.title = isLookField(field) ? 'Voltar ao valor do fundo de partida' : 'Voltar ao padrão';
      reset.setAttribute('aria-label', `${field.label}: ${reset.title}`);
      reset.addEventListener('click', () => this.write(field, undefined));
    }
    const handler = () => this.write(field, this.read(field, input));
    input.addEventListener(field.kind === 'range' || field.kind === 'color' ? 'input' : 'change', handler);
    if (field.kind === 'toggle' || field.kind === 'flag') row.append(input, label);
    else row.append(label, input);
    if (value) row.append(value);
    if (reset) row.append(reset);
    if (field.hint) row.append(tag('p', 'te-hint', field.hint));
    return { field, row, input, value, reset };
  }

  private read(field: ThemeField, input: HTMLInputElement | HTMLSelectElement): unknown {
    switch (field.kind) {
      case 'range':
        return roundToStep(Number(input.value), field.step);
      case 'toggle':
        return (input as HTMLInputElement).checked;
      case 'flag': {
        const raw = this.host.readRaw();
        const list = raw ? getPath(raw, field.path) : undefined;
        const set = new Set(Array.isArray(list) ? (list as string[]) : []);
        if ((input as HTMLInputElement).checked) set.add(field.item);
        else set.delete(field.item);
        return [...set];
      }
      default:
        return input.value;
    }
  }

  /** Grava no rascunho; `undefined` = "↺" (apaga o campo). */
  private write(field: ThemeField, value: unknown): void {
    const raw = this.host.readRaw();
    if (!raw) {
      this.host.say('Corrija o texto do tema (Avançado) antes de usar os controles.');
      return;
    }
    this.host.writeRaw(value === undefined ? deletePath(raw, field.path) : setPath(raw, field.path, value));
  }
}
