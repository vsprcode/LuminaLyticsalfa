import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderer } from 'three';

const fragmentShader = `
  uniform float iTime;
  uniform vec2 iResolution;
  varying vec2 vUv;
      // Simple hash-based noise
      float hash(float n) {
        return fract(sin(n) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f*f*(3.0-2.0*f);
        float a = hash(i.x + i.y*57.0);
        float b = hash(i.x+1.0 + i.y*57.0);
        float c = hash(i.x + (i.y+1.0)*57.0);
        float d = hash(i.x+1.0 + (i.y+1.0)*57.0);
        return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
      }

      // Fractal Brownian Motion
      float fbm(vec2 p) {
        float sum = 0.0, amp = 0.5, freq = 1.0;
        for(int i=0;i<6;i++){
          sum += amp * noise(p*freq);
          amp *= 0.5;
          freq *= 2.0;
        }
        return sum;
      }

      // Generate wavy lines pattern
      float lines(vec2 uv, float thickness, float distortion) {
        float y = uv.y + distortion * fbm(uv*2.0 + iTime*0.1);
        float pattern = fract(y * 20.0);
        return smoothstep(0.5-thickness, 0.5, pattern)
             - smoothstep(0.5,       0.5+thickness, pattern);
      }


  void main() {
    vec2 uv = vec2(vUv.x * iResolution.x / iResolution.y, vUv.y);
    float wave = lines(uv, max(0.047, 16.0 / iResolution.y), 0.1);
    float distanceToLogo = length((vUv - 0.5) * iResolution) / min(iResolution.x, iResolution.y);
    float contrast = mix(0.14, 0.94, smoothstep(0.12, 0.45, distanceToLogo));
    gl_FragColor = vec4(mix(vec3(0.0, 0.412, 0.863), vec3(1.0), wave * contrast), 1.0);
  }
`;

export default function LiningWavesShader() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const surface = canvas.current!;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas: surface, alpha: true });
    } catch {
      return; // The CSS wave pattern also works without a WebGL context.
    }
    const resolution = new Vector2();
    const uniforms = { iTime: { value: 0 }, iResolution: { value: resolution } };
    const material = new ShaderMaterial({
      uniforms, fragmentShader,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    });
    const scene = new Scene();
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geometry = new PlaneGeometry(2, 2);
    scene.add(new Mesh(geometry, material));
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    function draw(time: number) {
      uniforms.iTime.value = time / 1000;
      renderer.render(scene, camera);
    }
    function refresh() {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      renderer.setSize(surface.clientWidth || 1, surface.clientHeight || 1, false);
      renderer.getDrawingBufferSize(resolution);
      renderer.setAnimationLoop(null);
      if (document.hidden) return;
      if (preference.matches) draw(0);
      else renderer.setAnimationLoop(draw);
    }
    const observer = new ResizeObserver(refresh);
    observer.observe(surface);
    preference.addEventListener('change', refresh);
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return () => {
      observer.disconnect();
      preference.removeEventListener('change', refresh);
      document.removeEventListener('visibilitychange', refresh);
      renderer.setAnimationLoop(null);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
  }, []);
  return <canvas ref={canvas} />;
}

export function mountWaves(container: HTMLElement) {
  const root = createRoot(container);
  root.render(<LiningWavesShader />);
  return () => root.unmount();
}
