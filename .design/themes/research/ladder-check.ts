// Luminance / contrast ladder for Moduo vs measured competitor dark themes.
// Run: bun .design/themes/research/ladder-check.ts
type RGB = [number, number, number];
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLin = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export function hexToRgb(h: string): RGB {
  const s = h.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) / 255) as RGB;
}
export function rgbToHex(rgb: RGB) {
  return "#" + rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0")).join("");
}
export function oklchToRgb(L: number, C = 0, h = 0): RGB {
  const a = C * Math.cos((h * Math.PI) / 180), b = C * Math.sin((h * Math.PI) / 180);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  return [
    fromLin(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLin(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLin(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}
export function rgbToOkL(rgb: RGB) {
  const [r, g, b] = rgb.map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363288012 * g + 0.0514969 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
}
export const Y = (rgb: RGB) => { const [r, g, b] = rgb.map(toLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const cr = (a: RGB, b: RGB) => { const [x, y] = [Y(a), Y(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export const over = (fg: RGB, alpha: number, bg: RGB): RGB => fg.map((c, i) => c * alpha + bg[i] * (1 - alpha)) as RGB;

type Ladder = { name: string; canvas: string; panel: string; raised: string; border: string; text: string; muted: string; tertiary?: string; note?: string };
const ok = (L: number, C = 0, h = 0) => rgbToHex(oklchToRgb(L, C, h));

export const ladders: Ladder[] = [
  { name: "Moduo Black (today)", canvas: ok(0), panel: ok(0.14), raised: ok(0.18), border: ok(0.22), text: ok(0.985), muted: ok(0.72) },
  { name: "Moduo Slate shade (today)", canvas: ok(0.13, 0.01, 260), panel: ok(0.185, 0.013, 260), raised: ok(0.225, 0.015, 260), border: ok(0.27, 0.016, 260), text: ok(0.985), muted: ok(0.72, 0.014, 260) },
  { name: "Discord Onyx/Midnight", canvas: "#000000", panel: "#0a0a0c", raised: "#121214", border: "#2a2a2d", text: "#d4d5d8", muted: "#81828a", note: "border = rgba(150,150,160,.20) over panel" },
  { name: "Linear Dark (live)", canvas: "#09090a", panel: "#121213", raised: "#1a1a1b", border: "#232426", text: "#e3e4e6", muted: "#959597", tertiary: "#565759" },
  { name: "Slack Dark (live)", canvas: "#0d0f0e", panel: "#1a1d21", raised: "#222529", border: "#35373b", text: "#d1d2d3", muted: "#ababad", note: "border = rgba(123,123,129,.3) over panel" },
  { name: "GitHub Dark (live)", canvas: "#010409", panel: "#0d1117", raised: "#151b23", border: "#3d444d", text: "#f0f6fc", muted: "#9198a1" },
  { name: "Discord Dark (live)", canvas: "#121214", panel: "#1a1a1e", raised: "#242429", border: "#29292e", text: "#efeff1", muted: "#96979e" },
  { name: "Notion Dark (live)", canvas: "#202020", panel: "#191919", raised: "#252525", border: "#383836", text: "#f0efed", muted: "#bcbab6", tertiary: "#7d7a75", note: "sidebar is LIGHTER than the page" },
  { name: "Discord Ash (live)", canvas: "#2c2d32", panel: "#323339", raised: "#393a41", border: "#3c3d44", text: "#f3f3f4", muted: "#abacb2" },
];

if (import.meta.main) {
  const rows = ladders.map((l) => {
    const c = hexToRgb(l.canvas), p = hexToRgb(l.panel), r = hexToRgb(l.raised), b = hexToRgb(l.border), t = hexToRgb(l.text), m = hexToRgb(l.muted);
    return {
      name: l.name,
      canvas: `${l.canvas} L${rgbToOkL(c).toFixed(3)}`,
      panel: `${l.panel} L${rgbToOkL(p).toFixed(3)}`,
      raised: `${l.raised} L${rgbToOkL(r).toFixed(3)}`,
      border: `${l.border} L${rgbToOkL(b).toFixed(3)}`,
      "ΔL canvas→panel": (rgbToOkL(p) - rgbToOkL(c)).toFixed(3),
      "ΔL panel→border": (rgbToOkL(b) - rgbToOkL(p)).toFixed(3),
      "text/panel": cr(t, p).toFixed(1),
      "muted/panel": cr(m, p).toFixed(1),
    };
  });
  console.table(rows);
}

// ---- candidate checks (DS-1 invariants) ----
// OKLab for ΔE
const lab=(rgb:number[])=>{const [r,g,b]=rgb.map(toLin);const l=Math.cbrt(0.4122214708*r+0.5363288012*g+0.0514969*b),m=Math.cbrt(0.2119034982*r+0.6806995451*g+0.1073969566*b),s=Math.cbrt(0.0883024619*r+0.2817188376*g+0.6299787005*b);return [0.2104542553*l+0.793617785*m-0.0040720468*s,1.9779984951*l-2.428592205*m+0.4505937099*s,0.0259040371*l+0.7827717662*m-0.808675766*s]};
const dE=(a:number[],b:number[])=>{const x=lab(a),y=lab(b);return Math.hypot(x[0]-y[0],x[1]-y[1],x[2]-y[2])};
type C={name:string;bg:number;card:number;pop:number;border:number;fg:number;muted:number;C?:number;h?:number;mutedC?:number};
const cands:C[]=[
 {name:"Black (today)",bg:0,card:0.14,pop:0.18,border:0.22,fg:0.985,muted:0.72},
 {name:"Dark −  (Linear level = today's tint lightness)",bg:0.13,card:0.185,pop:0.225,border:0.27,fg:0.985,muted:0.72},
 {name:"Dark  (card = brand Reading black 0.20)",bg:0.15,card:0.20,pop:0.24,border:0.285,fg:0.985,muted:0.73},
 {name:"Dim   (Notion/Figma/macOS level)",bg:0.20,card:0.245,pop:0.28,border:0.325,fg:0.975,muted:0.75},
 {name:"Dark high-contrast",bg:0.15,card:0.20,pop:0.24,border:0.36,fg:1,muted:0.80},
 {name:"Dark + warm tint",bg:0.15,card:0.20,pop:0.24,border:0.285,fg:0.985,muted:0.73,C:0.024,h:60,mutedC:0.03},
 {name:"Dark + slate tint",bg:0.15,card:0.20,pop:0.24,border:0.285,fg:0.985,muted:0.73,C:0.013,h:260,mutedC:0.014},
];
const accents:{[k:string]:number[]}={mono:oklchToRgb(0.95),blue:oklchToRgb(0.66,0.18,245)};
const green=oklchToRgb(0.74,0.16,145);
for(const c of cands){
  const s=(L:number,k=1)=>oklchToRgb(L,(c.C??0)*k,c.h??0);
  const surf={bg:s(c.bg,0.8),card:s(c.card),pop:s(c.pop),muted:s(c.pop)};
  const fg=oklchToRgb(c.fg), mu=oklchToRgb(c.muted,c.mutedC??0,c.h??0), border=s(c.border);
  let minDE=9, where="";
  for(const [sn,S] of Object.entries(surf)) for(const [an,A] of Object.entries(accents)){
    const st={rest:S,hover:over(fg,.05,S),active:over(fg,.09,S),activeHover:over(fg,.14,S),selected:over(A,.13,S)};
    const pairs:[string,string][]= [["rest","hover"],["hover","active"],["active","activeHover"],["active","selected"],["hover","selected"]];
    for(const [a,b] of pairs){const d=dE(st[a as keyof typeof st],st[b as keyof typeof st]); if(d<minDE){minDE=d;where=`${sn}/${an} ${a}↔${b}`}}
  }
  const subtleMin=Math.min(...Object.values(surf).map(S=>cr(over(mu,.86,S),S)));
  console.log(`${c.name}\n  hex bg ${rgbToHex(surf.bg)} card ${rgbToHex(surf.card)} pop ${rgbToHex(surf.pop)} border ${rgbToHex(border)} fg ${rgbToHex(fg)} muted ${rgbToHex(mu)}`+
   `\n  text/card ${cr(fg,surf.card).toFixed(1)}  muted/card ${cr(mu,surf.card).toFixed(1)}  subtle min ${subtleMin.toFixed(2)} ${subtleMin>=4.5?"ok":"FAIL"}  presence/card ${cr(green,surf.card).toFixed(1)}  border/card ΔL ${(c.border-c.card).toFixed(3)}  minΔE ${minDE.toFixed(4)} (${where}) ${minDE>=0.024?"ok":"FAIL"}`);
}
