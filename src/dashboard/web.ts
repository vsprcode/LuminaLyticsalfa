import { logBands } from '../engines/audio/analysis.ts';
import { sendProjectionAudio } from './web-projection.ts';
export { controlProjection } from './web-projection.ts';
import './web.css';

const audioView = document.querySelector<HTMLElement>('#audio')!;
const banner = document.createElement('p');
banner.className = 'live-banner';
banner.textContent = 'Painel web. Use o Simulador para testar letras, efeitos e controles no telão. A conexão com o Holyrics usa o aplicativo local.';
document.querySelector('#conexao')!.before(banner);
const syncNotice = () => { banner.hidden = location.hash !== '#conexao'; };
syncNotice();
window.addEventListener('hashchange', syncNotice);

audioView.insertAdjacentHTML('afterbegin', `
  <section class="card web-audio" aria-labelledby="spectrum-title">
    <h2 id="spectrum-title">Espectrograma de áudio</h2>
    <p class="hint">Veja as frequências do microfone ou de um arquivo ao longo do tempo. O áudio é processado neste navegador.</p>
    <div class="web-audio-controls">
      <button type="button" id="spectrum-mic" class="primary">Usar microfone</button>
      <label>Arquivo de áudio <input type="file" id="spectrum-file" accept="audio/*"></label>
      <button type="button" id="spectrum-stop" disabled>Parar</button>
    </div>
    <p class="hint" id="spectrum-status" role="status">Escolha uma fonte para iniciar.</p>
    <figure id="spectrum-figure">
      <div class="spectrum-frequencies" aria-hidden="true"><span>12 kHz</span><span>700 Hz</span><span>40 Hz</span></div>
      <canvas id="spectrum" width="720" height="144" aria-label="Espectrograma de 40 Hz a 12 kHz. As frequências graves ficam embaixo e o áudio mais recente à direita."></canvas>
      <figcaption>Tempo →</figcaption>
    </figure>
  </section>
`);

const mic = document.querySelector<HTMLButtonElement>('#spectrum-mic')!;
const file = document.querySelector<HTMLInputElement>('#spectrum-file')!;
const stop = document.querySelector<HTMLButtonElement>('#spectrum-stop')!;
const status = document.querySelector<HTMLElement>('#spectrum-status')!;
const figure = document.querySelector<HTMLElement>('#spectrum-figure')!;
const canvas = document.querySelector<HTMLCanvasElement>('#spectrum')!;
const painter = canvas.getContext('2d')!;
const column = painter.createImageData(1, canvas.height);
const bands = new Float32Array(canvas.height);
let context: AudioContext | undefined;
let stream: MediaStream | undefined;
let player: AudioBufferSourceNode | undefined;
let frame = 0;

function clear() {
  painter.fillStyle = '#0b1020';
  painter.fillRect(0, 0, canvas.width, canvas.height);
}

function release() {
  cancelAnimationFrame(frame);
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
  if (player) {
    player.onended = null;
    player.stop();
    player = undefined;
  }
  const previous = context;
  context = undefined;
  if (previous) void previous.close();
  stop.disabled = true;
  sendProjectionAudio(null);
}

async function start(input: File | null) {
  release();
  clear();
  mic.disabled = file.disabled = true;
  status.textContent = input ? 'Preparando arquivo…' : 'Aguardando permissão do microfone…';
  try {
    const session = new AudioContext();
    context = session;
    await session.resume();
    if (context !== session) return;
    const analyser = session.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = .4;
    if (input) {
      const data = await session.decodeAudioData(await input.arrayBuffer());
      if (context !== session) return;
      player = session.createBufferSource();
      player.buffer = data;
      player.connect(analyser);
      analyser.connect(session.destination);
      player.onended = () => { release(); status.textContent = 'Fim do arquivo.'; };
      player.start();
    } else {
      const capture = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (context !== session) {
        capture.getTracks().forEach(track => track.stop());
        return;
      }
      stream = capture;
      session.createMediaStreamSource(stream).connect(analyser);
    }
    const spectrum = new Uint8Array(analyser.frequencyBinCount);
    let next = 0;
    function draw(now: number) {
      frame = requestAnimationFrame(draw);
      if (now < next) return;
      next = now + 30;
      analyser.getByteFrequencyData(spectrum);
      logBands(spectrum, session.sampleRate, analyser.fftSize, bands);
      sendProjectionAudio(bands);
      painter.drawImage(canvas, -1, 0);
      for (let row = 0; row < canvas.height; row++) {
        const level = bands[canvas.height - row - 1]!;
        const index = row * 4;
        column.data[index] = 11 + 244 * level ** 2;
        column.data[index + 1] = 16 + 204 * level;
        column.data[index + 2] = 32 + 223 * level;
        column.data[index + 3] = 255;
      }
      painter.putImageData(column, canvas.width - 1, 0);
    }
    frame = requestAnimationFrame(draw);
    stop.disabled = false;
    status.textContent = input ? 'Arquivo em reprodução.' : 'Microfone ativo.';
  } catch {
    if (context) {
      release();
      status.textContent = input ? 'Não foi possível decodificar o arquivo. Experimente WAV ou MP3.'
        : 'Não foi possível acessar o microfone. Confira a permissão no navegador.';
    } else {
      status.textContent = 'O navegador não conseguiu iniciar o áudio.';
    }
  } finally {
    mic.disabled = file.disabled = false;
  }
}

clear();
mic.onclick = () => void start(null);
file.onchange = () => {
  const selected = file.files?.[0];
  file.value = '';
  if (!selected) return;
  if (selected.size > 32_000_000) {
    status.textContent = 'Escolha um arquivo de até 32 MB.';
    return;
  }
  void start(selected);
};
stop.onclick = () => { release(); status.textContent = 'Captura interrompida.'; };
const fullButton = document.createElement('button');
fullButton.type = 'button';
fullButton.textContent = 'Tela cheia';
figure.before(fullButton);
fullButton.onclick = () => {
  if (!figure.requestFullscreen) { status.textContent = 'Tela cheia indisponível neste navegador.'; return; }
  void figure.requestFullscreen().catch(() => { status.textContent = 'Tela cheia indisponível neste navegador.'; });
};
window.addEventListener('pagehide', release);
document.querySelector('#panel-exit')?.addEventListener('click', () => {
  release();
  status.textContent = 'Escolha uma fonte para iniciar.';
});

document.querySelector<HTMLElement>('#join-projection')!.hidden = false;
document.querySelector('#join-form')!.addEventListener('submit', event => {
  event.preventDefault();
  const input = document.querySelector<HTMLInputElement>('#join-code')!;
  window.open('/renderer/?ponte=1#codigo=' + input.value.toLowerCase(), '_blank', 'noopener');
});
