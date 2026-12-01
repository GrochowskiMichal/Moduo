// The home hero's driver (components/home/Hero.astro, DESIGN.md §24). The screen steps through
// the modules in the app's tab order, one every few seconds; the list drives it too (hover,
// focus, click), and a touch holds the auto-advance for a while. The marker, one stroke of the
// mark, glides to the module. Behind the laptop, a slow smoke in the tile's own greys: a small
// fragment shader, at most ~30 frames a second, paused off screen and in a hidden tab, one still
// frame under reduced motion; without WebGL the tile's CSS gradient is the picture.
import { onPage, prefersReducedMotion } from "../engine";

const STEP_MS = 4200;
const HOLD_MS = 7000;

export function startShowcase() {
  onPage(() => {
    const root = document.querySelector<HTMLElement>("[data-showcase]");
    if (!root) return;
    const reduce = prefersReducedMotion();
    const shots = [...root.querySelectorAll<HTMLElement>("[data-hx-shot]")];
    const btns = [...root.querySelectorAll<HTMLButtonElement>("[data-hx-go]")];
    const mk = root.querySelector<SVGSVGElement>("[data-hx-mk]");
    const offs: (() => void)[] = [];
    const on = <K extends keyof HTMLElementEventMap>(
      el: HTMLElement | Window,
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
    ) => {
      el.addEventListener(type, fn as EventListener);
      offs.push(() => el.removeEventListener(type, fn as EventListener));
    };

    let active = Math.max(
      0,
      shots.findIndex((s) => s.classList.contains("is-on")),
    );
    let hold = 0;

    function place(still = false) {
      const b = btns[active];
      if (!mk || !b) return;
      if (still) mk.classList.add("is-still");
      const li = b.parentElement!;
      const y = li.offsetTop + (b.offsetHeight - mk.getBoundingClientRect().height) / 2;
      mk.style.setProperty("--y", `${y.toFixed(1)}px`);
      mk.classList.add("is-set");
      if (still)
        requestAnimationFrame(() => requestAnimationFrame(() => mk.classList.remove("is-still")));
    }
    function pick(i: number, byHand = false) {
      if (byHand) hold = performance.now() + HOLD_MS;
      if (i === active) return;
      active = i;
      shots.forEach((s, k) => s.classList.toggle("is-on", k === i));
      btns.forEach((b, k) => b.setAttribute("aria-pressed", k === i ? "true" : "false"));
      place();
    }

    btns.forEach((b, i) => {
      const go = () => pick(i, true);
      on(b, "mouseenter", go);
      on(b, "focus", go);
      on(b, "click", go);
    });
    place(true);
    on(window, "resize", () => place(true));
    void document.fonts?.ready.then(() => place(true));

    const timer = reduce
      ? 0
      : window.setInterval(() => {
          if (performance.now() > hold && !document.hidden) pick((active + 1) % shots.length);
        }, STEP_MS);

    const stopGl = startSmoke(root, reduce);

    return () => {
      if (timer) clearInterval(timer);
      offs.forEach((off) => off());
      stopGl();
    };
  });
}

// The smoke: two slow warps of a noise field, then the field itself, lit by the tile's own
// gradient (#2a2a2b at the left, through #151516 and #080808, to #050505), with a breath of light
// near the top left. A whisper of grain keeps the dark steps from banding.
const FRAG = `precision highp float;
uniform vec2 u_res;uniform float u_time;
float h12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h12(i),h12(i+vec2(1.,0.)),f.x),mix(h12(i+vec2(0.,1.)),h12(i+vec2(1.,1.)),f.x),f.y);}
const mat2 R=mat2(.8,.6,-.6,.8);
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vn(p);p=R*p*2.03+11.7;a*=.46;}return s/.8845;}
void main(){
  vec2 uv=gl_FragCoord.xy/u_res;
  vec2 p=(gl_FragCoord.xy-.5*u_res)/u_res.y;
  float t=u_time*.015;
  vec2 q=vec2(fbm(p*1.05+vec2(0.,t)),fbm(p*1.05+vec2(5.2,1.3)-vec2(t*.7,0.)));
  vec2 r=vec2(fbm(p*.9+1.6*q+vec2(1.7,9.2)+t*.55),fbm(p*.9+1.6*q+vec2(8.3,2.8)-t*.45));
  float f=fbm(p*.75+1.9*r);
  float s=uv.x+(1.-uv.y)*.12;
  float b=mix(.165,.083,smoothstep(0.,.26,s));b=mix(b,.031,smoothstep(.26,.56,s));b=mix(b,.02,smoothstep(.56,1.,s));
  float veil=smoothstep(.34,.8,f);veil*=veil;
  float v=b*(.62+.76*f)+b*.32*veil+.02*veil*(1.-.45*smoothstep(0.,1.,s))+.004*f;
  v+=.026*(.5+.5*sin(u_time*.11))*exp(-3.2*length(uv-vec2(.06,.92)));
  vec3 col=vec3(v,v,v*1.012);
  col+=(h12(gl_FragCoord.xy)-.5)*(1.5/255.);
  gl_FragColor=vec4(max(col,0.),1.);
}`;

/** Soft content: one canvas pixel per CSS pixel at most, fewer on big tiles. */
const MAX_PX = 640_000;

function startSmoke(root: HTMLElement, reduce: boolean): () => void {
  const cv = root.querySelector<HTMLCanvasElement>("[data-hx-gl]");
  const tile = cv?.parentElement;
  if (!cv || !tile) return () => {};
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = cv.getContext("webgl", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: "low-power",
    });
  } catch {
    gl = null;
  }
  if (!gl) return () => {};
  const g = gl;

  const shader = (type: number, src: string) => {
    const s = g.createShader(type)!;
    g.shaderSource(s, src);
    g.compileShader(s);
    return g.getShaderParameter(s, g.COMPILE_STATUS) ? s : null;
  };
  const vs = shader(g.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}");
  const fs = shader(g.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return () => {};
  const pr = g.createProgram()!;
  g.attachShader(pr, vs);
  g.attachShader(pr, fs);
  g.linkProgram(pr);
  if (!g.getProgramParameter(pr, g.LINK_STATUS)) return () => {};
  g.useProgram(pr);
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  const loc = g.getAttribLocation(pr, "p");
  g.enableVertexAttribArray(loc);
  g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
  const uRes = g.getUniformLocation(pr, "u_res");
  const uTime = g.getUniformLocation(pr, "u_time");

  let lost = false;
  let shown = false;
  let visible = true;
  let raf = 0;
  let t = 14;
  let last = 0;

  const fit = () => {
    const w = tile.clientWidth;
    const h = tile.clientHeight;
    if (!w || !h) return false;
    const k = Math.min(1, Math.sqrt(MAX_PX / (w * h)));
    const W = Math.max(2, Math.round(w * k));
    const H = Math.max(2, Math.round(h * k));
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    g.viewport(0, 0, W, H);
    return true;
  };
  const draw = () => {
    if (lost || !fit()) return;
    g.uniform2f(uRes, cv.width, cv.height);
    g.uniform1f(uTime, t);
    g.drawArrays(g.TRIANGLES, 0, 3);
    if (!shown) {
      shown = true;
      cv.classList.add("is-on");
    }
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    cv.classList.remove("is-on");
  };
  cv.addEventListener("webglcontextlost", onLost);

  const ro = new ResizeObserver(() => draw());
  ro.observe(tile);
  const io = new IntersectionObserver((es) => {
    visible = es[0]?.isIntersecting ?? true;
  });
  io.observe(tile);

  if (reduce) draw();
  else {
    const frame = (now: number) => {
      if (lost) return;
      if (visible && !document.hidden) {
        // ~30 a second is plenty for smoke; the clock only runs while it is seen.
        if (now - last >= 32) {
          t += Math.min(0.1, (now - last) / 1000);
          last = now;
          draw();
        }
      } else last = now;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    io.disconnect();
    cv.removeEventListener("webglcontextlost", onLost);
    g.getExtension("WEBGL_lose_context")?.loseContext();
  };
}
