import { setSum } from './system-status.ts';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { animate } from 'motion/mini';
import { styleButton } from './ui/button.ts';

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-action], .live-grid button, .transport button')) {
  const variant = button.dataset.action === 'primary' ? 'default' : 'outline';
  styleButton(button, variant);
}

for (const card of document.querySelectorAll<HTMLElement>('.signal-bank .sum')) {
  setSum(card.id, 'off', card.textContent.trim());
}

const themeButton = document.querySelector<HTMLButtonElement>('#panel-dark')!;
const themeKey = 'lumina-panel-theme';

function setDarkMode(active: boolean) {
  document.documentElement.toggleAttribute('data-dark', active);
  themeButton.setAttribute('aria-pressed', String(active));
}

setDarkMode(localStorage.getItem(themeKey) === 'dark');
themeButton.addEventListener('click', () => {
  const active = !document.documentElement.hasAttribute('data-dark');
  setDarkMode(active);
  localStorage.setItem(themeKey, active ? 'dark' : 'light');
});

const links = document.querySelectorAll<HTMLAnchorElement>('.rail nav a');
const pages = document.querySelectorAll<HTMLElement>('.workspace-view');
const title = document.getElementById('view-title')!;

const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
let scroll: Lenis | undefined;
let entrance: ReturnType<typeof animate> | undefined;

function syncMotion(): void {
  entrance?.cancel();
  scroll?.destroy();
  scroll = motionPreference.matches ? undefined : new Lenis({
    autoRaf: true,
    lerp: 0.18,
    allowNestedScroll: true,
    prevent: element => element.matches('dialog, select, textarea, input, .rail'),
  });
}

syncMotion();
motionPreference.addEventListener('change', syncMotion);

function showPage(focus: boolean): void {
  const active = Array.from(links).find(link => link.hash === location.hash) ?? links[0]!;
  for (const link of links) {
    if (link === active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  for (const page of pages) page.hidden = '#' + page.id !== active.hash;
  title.textContent = active.textContent;
  if (focus) {
    title.focus({ preventScroll: true });
    if (scroll) scroll.scrollTo(0, { immediate: true, force: true });
    else window.scrollTo(0, 0);
    entrance?.cancel();
    const page = document.getElementById(active.hash.slice(1));
    if (page && !motionPreference.matches) {
      entrance = animate(page, { opacity: [0.84, 1], transform: ['translateY(5px)', 'none'] },
        { duration: 0.18, ease: 'easeOut' });
    }
  }
}

const rail = document.querySelector<HTMLElement>('.rail')!;
const menu = document.querySelector<HTMLDialogElement>('#mobile-menu')!;
const trigger = rail.querySelector<HTMLButtonElement>('.menu-trigger')!;
const navigation = rail.querySelector('nav')!;
const footer = rail.querySelector<HTMLElement>('.rail-footer')!;
const narrowScreen = matchMedia('(max-width: 900px)');

function closeMenu() {
  menu.close();
  trigger.setAttribute('aria-expanded', 'false');
}

function positionNavigation() {
  if (menu.open) closeMenu();
  const container = narrowScreen.matches ? menu : rail;
  container.append(navigation, footer);
}

positionNavigation();
narrowScreen.addEventListener('change', positionNavigation);
trigger.addEventListener('click', () => {
  menu.showModal();
  menu.scrollTop = 0;
  trigger.setAttribute('aria-expanded', 'true');
});
menu.querySelector('.menu-close')!.addEventListener('click', closeMenu);
menu.addEventListener('cancel', event => {
  event.preventDefault();
  closeMenu();
});
navigation.addEventListener('click', event => {
  if (menu.open && event.target instanceof Element && event.target.closest('a')) {
    closeMenu();
    title.focus({ preventScroll: true });
  }
});
footer.addEventListener('click', event => {
  if (menu.open && event.target instanceof Element && event.target.closest('#panel-exit')) closeMenu();
}, true);

showPage(false);
const onNavigation = () => showPage(true);
window.addEventListener('hashchange', onNavigation);

if (import.meta.hot) import.meta.hot.dispose(() => {
  entrance?.cancel();
  scroll?.destroy();
  motionPreference.removeEventListener('change', syncMotion);
  window.removeEventListener('hashchange', onNavigation);
});
