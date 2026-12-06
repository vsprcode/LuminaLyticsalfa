import type { Meta, StoryObj } from '@storybook/html-vite';
import template from '../index.html?raw';
import { styleButton } from './button.ts';

const meta = { title: 'Painel/Componentes', parameters: { layout: 'padded' } } satisfies Meta;
export default meta;
type Story = StoryObj;

// Os exemplos clonam o HTML do painel para acompanhar mudanças de marcação e acessibilidade.
function example<T extends HTMLElement>(selector: string): T {
  const source = new DOMParser().parseFromString(template, 'text/html');
  const element = source.querySelector<T>(selector);
  if (!element) throw new Error('Componente ausente no painel: ' + selector);
  return document.importNode(element, true);
}

export const Botao: Story = {
  name: 'Botão',
  args: { texto: 'Abrir telão', variante: 'default', desabilitado: false },
  argTypes: { variante: { control: 'select', options: ['default', 'outline'] } },
  render: ({ texto, variante, desabilitado }) => {
    const button = example<HTMLButtonElement>('#open-projection');
    button.textContent = texto;
    button.dataset.action = variante === 'default' ? 'primary' : 'secondary';
    styleButton(button, variante);
    button.disabled = desabilitado;
    return button;
  },
};

export const ControlesAoVivo: Story = {
  render: () => {
    const group = example('.live-deck');
    for (const button of group.querySelectorAll('button')) {
      styleButton(button, 'outline');
      button.addEventListener('click', () => {
        if (button.hasAttribute('aria-pressed')) {
          const pressed = button.getAttribute('aria-pressed') !== 'true';
          button.setAttribute('aria-pressed', String(pressed));
          if (button.id === 'live-holyrics') {
            button.querySelector('#live-holyrics-label')!.textContent = pressed ? 'Voltar ao motor' : 'Voltar ao Holyrics';
          }
        }
      });
    }
    return group;
  },
};

export const EstadoDaConexao: Story = {
  args: { estado: 'PRESENTING' },
  argTypes: { estado: { control: 'select', options: ['DISCONNECTED', 'CONNECTING', 'PRESENTING', 'ERROR'] } },
  render: ({ estado }) => {
    const badge = example('#state-badge');
    badge.dataset.state = estado;
    badge.textContent = ({ DISCONNECTED: 'Desconectado', CONNECTING: 'Conectando', PRESENTING: 'Em apresentação', ERROR: 'Erro' } as Record<string, string>)[estado] ?? estado;
    return badge;
  },
};

export const OpcoesDaPrevia: Story = {
  render: () => {
    const details = example<HTMLDetailsElement>('.preview-opts');
    const toggle = details.querySelector('button')!;
    toggle.onclick = () => {
      const active = toggle.getAttribute('aria-pressed') !== 'true';
      toggle.setAttribute('aria-pressed', String(active));
      toggle.textContent = active ? 'Prévia leve: ligada' : 'Prévia leve: desligada';
    };
    return details;
  },
};

export const CampoDeConexao: Story = { render: () => example('label:has(#host)') };
export const Sensibilidade: Story = { render: () => example('label:has(#a-sensitivity)') };

export const AvisoAoVivo: Story = {
  args: { mensagem: 'A letra está oculta no telão.' },
  render: ({ mensagem }) => {
    const banner = example('#live-banner');
    banner.hidden = false;
    banner.textContent = mensagem;
    return banner;
  },
};

export const NavegacaoDeSlides: Story = {
  args: { total: 7 },
  argTypes: { total: { control: { type: 'range', min: 1, max: 20 } } },
  render: ({ total }) => {
    const footer = example('.stage-meta');
    footer.querySelector('#now-song')!.textContent = 'Aurora';
    const controls = footer.querySelector<HTMLElement>('.transport')!;
    controls.hidden = false;
    const buttons = controls.querySelectorAll('button');
    let slide = 1;
    function update(): void {
      footer.querySelector('#now-slide')!.textContent = 'Slide ' + slide + ' de ' + total;
      buttons[0]!.disabled = slide === 1;
      buttons[1]!.disabled = slide === total;
    }
    buttons.forEach((button, index) => {
      styleButton(button, 'outline');
      button.onclick = () => { slide += index === 0 ? -1 : 1; update(); };
    });
    update();
    return footer;
  },
};
