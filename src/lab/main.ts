import gsap from 'gsap';
import '@fontsource-variable/dm-sans/wght.css';
import '@fontsource-variable/orbitron/wght.css';
import '@fontsource-variable/space-grotesk/wght.css';
import '@fontsource/barlow-condensed/700.css';
import './style.css';

const effects = {
  spectrum: 'Barras de frequência', pulse: 'Pulso de escala', float: 'Deslocamento vertical',
  glow: 'Brilho', fade: 'Revelar por opacidade', none: 'Sem reação',
} as const;
type Effect = keyof typeof effects;
type Layer = 'visualizer' | 'decoration' | 'lyric';
type Reaction = { effect: Effect; low: number; high: number; strength: number };
const layers: Layer[] = ['visualizer', 'decoration', 'lyric'];
const storageKey = 'lumina-lab-v1';
const defaults = {
  layout: 'wide', font: 'Space Grotesk', lyric: 'Há luz em cada nota', accent: '#81aaff', image: '',
  reactions: {
    visualizer: { effect: 'spectrum', low: 40, high: 4500, strength: 75 },
    decoration: { effect: 'pulse', low: 45, high: 130, strength: 55 },
    lyric: { effect: 'glow', low: 400, high: 2500, strength: 35 },
  } satisfies Record<Layer, Reaction>,
};
type Scene = Omit<typeof defaults, 'reactions'> & { reactions: Record<Layer, Reaction> };
function loadScene(): Scene {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (saved?.reactions) return saved;
  } catch { /* A fresh composition is available without storage. */ }
  return structuredClone(defaults);
}

const select = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = select('stage');
const nodes = Object.fromEntries(layers.map(layer => [layer, select(layer)])) as Record<Layer, HTMLElement>;
const bars = Array.from({ length: 30 }, () => document.createElement('i'));
const query = new URLSearchParams(location.search);
const projector = query.get('palco');
const channelId = projector || crypto.randomUUID();
const channel = new BroadcastChannel('lumina-lab-' + channelId);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let scene = loadScene();
let frame = { levels: [0, 0, 0], bins: bars.map(() => 0) };

function renderScene() {
  stage.dataset.layout = scene.layout;
  stage.style.setProperty('--accent', scene.accent);
  nodes.lyric.style.fontFamily = scene.font === 'Barlow Condensed' ? '"Barlow Condensed", sans-serif' : '"' + scene.font + ' Variable", sans-serif';
  nodes.lyric.textContent = scene.lyric;
  const current = nodes.decoration.querySelector('img');
  if (scene.image && current?.getAttribute('src') !== scene.image) {
    const image = new Image();
    image.alt = '';
    image.src = scene.image;
    nodes.decoration.replaceChildren(image);
  } else if (!scene.image) current?.remove();
}

function paint() {
  for (const [index, layer] of layers.entries()) {
    const node = nodes[layer];
    const { effect, strength } = scene.reactions[layer];
    const energy = frame.levels[index]! * strength / 100;
    const motion = reducedMotion.matches ? 0 : energy;
    node.style.transform = effect === 'pulse' ? 'scale(' + (1 + motion * .19) + ')'
      : effect === 'float' ? 'translateY(' + (-motion * 18) + '%)' : '';
    node.style.filter = effect === 'glow' ? 'drop-shadow(0 0 ' + (energy * 24) + 'px ' + scene.accent + ')' : '';
    node.style.opacity = effect === 'fade' ? String(.55 + .45 * energy) : '';
  }
  const graph = scene.reactions.visualizer;
  for (const [index, bar] of bars.entries()) {
    const level = reducedMotion.matches || graph.effect !== 'spectrum' ? .18 + .2 * Math.sin(index / 10)
      : frame.bins[index]! * graph.strength / 100;
    bar.style.transform = 'scaleY(' + (.08 + .92 * level) + ')';
  }
}

nodes.visualizer.append(...bars);
renderScene();
paint();
if (!reducedMotion.matches) gsap.from(stage, { opacity: 0, y: 8, duration: .45, ease: 'power2.out', clearProps: 'opacity,transform' });

if (projector) {
  document.body.classList.add('projector');
  channel.onmessage = ({ data }) => {
    if (data.scene) { scene = data.scene; renderScene(); }
    if (data.frame) frame = data.frame;
    paint();
  };
  channel.postMessage('ready');
} else {
  initEditor();
}

function initEditor() {
  const form = select<HTMLFormElement>('scene');
  const layerField = select<HTMLSelectElement>('layer');
  const effectField = select<HTMLSelectElement>('effect');
  const low = select<HTMLInputElement>('low');
  const high = select<HTMLInputElement>('high');
  const strength = select<HTMLInputElement>('strength');
  const status = select('editor-status');
  const meter = select<HTMLMeterElement>('energy');
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  for (const name of ['layout', 'font', 'lyric', 'accent'] as const) field(name).value = scene[name];
  function syncInspector() {
    const layer = layerField.value as Layer;
    const current = scene.reactions[layer];
    effectField.replaceChildren(...Object.entries(effects)
      .filter(([effect]) => layer === 'visualizer' || effect !== 'spectrum')
      .map(([effect, label]) => new Option(label, effect)));
    effectField.value = current.effect;
    low.value = String(current.low);
    high.value = String(current.high);
    strength.value = String(current.strength);
    high.setCustomValidity('');
  }
  function save() {
    renderScene();
    paint();
    channel.postMessage({ scene });
    try { localStorage.setItem(storageKey, JSON.stringify(scene)); }
    catch { status.textContent = 'A prévia foi atualizada. O navegador não conseguiu salvar a composição.'; }
  }
  layerField.addEventListener('change', syncInspector);
  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('input', event => {
    if (event.target === layerField || event.target === select('image')) return;
    status.textContent = '';
    for (const name of ['layout', 'font', 'lyric', 'accent'] as const) scene[name] = field(name).value;
    high.setCustomValidity(high.valueAsNumber > low.valueAsNumber ? '' : 'O limite superior deve superar o inferior.');
    if (!low.validity.valid || !high.validity.valid) status.textContent = 'Defina uma faixa entre 20 e 16.000 Hz, com o segundo valor maior.';
    else scene.reactions[layerField.value as Layer] = {
      effect: effectField.value as Effect, low: low.valueAsNumber, high: high.valueAsNumber,
      strength: strength.valueAsNumber,
    };
    save();
  });
  select<HTMLInputElement>('image').addEventListener('change', event => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/avif'].includes(file.type) || file.size > 2_000_000) {
      status.textContent = 'Escolha PNG, JPEG, WebP ou AVIF de até 2 MB.';
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => { scene.image = String(reader.result); status.textContent = ''; save(); };
    reader.readAsDataURL(file);
    input.value = '';
  });
  select('remove-image').addEventListener('click', () => { scene.image = ''; status.textContent = ''; save(); });
  select('project').addEventListener('click', () => window.open('?palco=' + channelId, 'lumina-lab-' + channelId));
  channel.onmessage = ({ data }) => { if (data === 'ready') channel.postMessage({ scene, frame }); };
  syncInspector();
  setupAudio(() => { meter.value = frame.levels[layers.indexOf(layerField.value as Layer)]!; });
}

function setupAudio(updateMeter: () => void) {
  const source = select<HTMLSelectElement>('source');
  const fileInput = select<HTMLInputElement>('audio-file');
  const play = select<HTMLButtonElement>('play');
  const status = select('status');
  let context: AudioContext | undefined;
  let mediaStream: MediaStream | undefined;
  let audio: AudioBufferSourceNode | undefined;
  let animation = 0;

  function stop() {
    cancelAnimationFrame(animation);
    mediaStream?.getTracks().forEach(track => track.stop());
    mediaStream = undefined;
    if (audio) {
      audio.onended = null;
      audio.stop();
      audio = undefined;
    }
    if (context) void context.close();
    context = undefined;
    play.textContent = 'Iniciar';
    frame = { levels: [0, 0, 0], bins: bars.map(() => 0) };
    paint();
    updateMeter();
    channel.postMessage({ frame });
  }

  source.onchange = () => {
    stop();
    select('audio-picker').hidden = source.value !== 'file';
    status.textContent = '';
  };
  fileInput.onchange = () => { stop(); status.textContent = ''; };

  play.onclick = async () => {
    if (play.textContent === 'Parar') {
      stop();
      status.textContent = 'Reação pausada.';
      return;
    }
    const mode = source.value;
    const file = fileInput.files?.[0];
    if (mode === 'file' && !file) { status.textContent = 'Escolha um arquivo de áudio.'; return; }
    if (mode === 'file' && file!.size > 32_000_000) { status.textContent = 'Escolha um arquivo de áudio de até 32 MB.'; return; }
    play.disabled = source.disabled = fileInput.disabled = true;
    try {
      let analyser: AnalyserNode | undefined;
      if (mode !== 'demo') {
        context = new AudioContext();
        await context.resume();
        analyser = context.createAnalyser();
        analyser.fftSize = 4096;
        analyser.smoothingTimeConstant = .45;
        if (mode === 'mic') {
          mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          context.createMediaStreamSource(mediaStream).connect(analyser);
        } else {
          const buffer = await context.decodeAudioData(await file!.arrayBuffer());
          audio = context.createBufferSource();
          audio.buffer = buffer;
          audio.connect(analyser);
          analyser.connect(context.destination);
          audio.onended = () => { stop(); status.textContent = 'Fim do áudio.'; };
          audio.start();
        }
      }
      const spectrum = new Uint8Array(analyser?.frequencyBinCount ?? 0);
      const hzPerBin = context && analyser ? context.sampleRate / analyser.fftSize : 0;
      const start = performance.now();
      let lastUpdate = -Infinity;
      function readBand(low: number, high: number, time: number) {
        if (!analyser) {
          return [
            [65, 1.3, .91], [250, .8, .69], [850, 1.8, .66], [3200, 2.4, .52], [9000, 1.1, .41],
          ].reduce((peak, [hz, speed, amplitude]) => (
            hz! >= low && hz! <= high ? Math.max(peak, amplitude! * (.5 + .5 * Math.sin(time * speed! * 6)) ** 2) : peak
          ), 0);
        }
        const first = Math.ceil(low / hzPerBin);
        const last = Math.min(spectrum.length - 1, Math.floor(high / hzPerBin));
        if (first > last) return (spectrum[Math.round((low + high) / (2 * hzPerBin))] ?? 0) / 255;
        let peak = 0;
        for (let bin = first; bin <= last; bin++) peak = Math.max(peak, spectrum[bin]!);
        return peak / 255;
      }
      function tick(now: number) {
        animation = requestAnimationFrame(tick);
        if (now - lastUpdate < 1000 / 30) return;
        lastUpdate = now;
        analyser?.getByteFrequencyData(spectrum);
        const time = (now - start) / 1000;
        const graph = scene.reactions.visualizer;
        const ratio = graph.high / graph.low;
        frame.levels = layers.map((layer, index) => {
          const { low, high } = scene.reactions[layer];
          return frame.levels[index]! * .64 + readBand(low, high, time) * .36;
        });
        frame.bins = bars.map((_, index) => {
          const low = graph.low * ratio ** (index / bars.length);
          const high = graph.low * ratio ** ((index + 1) / bars.length);
          return frame.bins[index]! * .58 + readBand(low, high, time) * .42;
        });
        paint();
        updateMeter();
        channel.postMessage({ frame });
      }
      animation = requestAnimationFrame(tick);
      play.textContent = 'Parar';
      status.textContent = mode === 'demo' ? 'Sinal sintético. Experimente 45–130 Hz ou 400–2.500 Hz.'
        : mode === 'mic' ? 'Microfone ativo.' : 'Arquivo em reprodução.';
    } catch {
      stop();
      status.textContent = mode === 'mic' ? 'Não foi possível abrir o microfone. Verifique as permissões e use HTTPS ou localhost.'
        : 'Não foi possível reproduzir o áudio.';
    } finally {
      play.disabled = source.disabled = fileInput.disabled = false;
    }
  };
  window.addEventListener('pagehide', stop);
}
