const welcome = document.querySelector<HTMLDialogElement>('#welcome')!;
const start = document.querySelector<HTMLButtonElement>('#welcome-start')!;
const sessionKey = 'lumina-welcome-entered';

function openWelcome() {
  let entered = false;
  welcome.showModal();
  let release: (() => void) | undefined;
  void import('../components/ui/lining-waves-shader.tsx').then(({ mountWaves }) => {
    if (!entered) release = mountWaves(welcome.querySelector('.welcome-waves')!);
  }).catch(() => { /* The static wave background is already visible. */ });

  start.addEventListener('click', () => {
    entered = true;
    sessionStorage.setItem(sessionKey, '1');
    const url = new URL(location.href);
    if (url.searchParams.has('iniciar')) {
      url.searchParams.delete('iniciar');
      history.replaceState(history.state, '', url);
    }
    welcome.close();
    release?.();
    document.getElementById('view-title')?.focus({ preventScroll: true });
  }, { once: true });
}

welcome.addEventListener('cancel', event => event.preventDefault());
document.getElementById('panel-exit')!.addEventListener('click', () => {
  sessionStorage.removeItem(sessionKey);
  openWelcome();
});

if (new URL(location.href).searchParams.has('iniciar') || !sessionStorage.getItem(sessionKey)) {
  openWelcome();
}
