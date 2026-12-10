// The home scene's first screen: the hero in the scene's slot (components/home/Scene.astro),
// under the stage motion/interlock.ts drives. The interlock says how strong the hero is and how
// far the scene's scroll has run; this holds the hero where it stands while it fades, so the
// mark grows over a still picture, and hands it back when the page returns to the top.
import type { MarkFrom } from "./scene-mark";

export function sceneHero(
  scene: HTMLElement,
  heroEl: HTMLElement,
  stage: HTMLElement,
  /** Whose mark the scene takes (motion/scene-mark.ts). */
  from: MarkFrom,
) {
  // The hero stands a mark of its own (First light, Dusk) and has a lead of the scroll.
  const monument = from === "monument";
  // Held: a hero with a monument for its lead, today's (Hero.astro) while the mark takes the
  // screen. An empty slot holds nothing.
  const held = monument || heroEl.childElementCount > 0;
  let on = false;
  let alpha = "";
  let hold = "";
  let cut = "";
  let out = false;
  let leadPx = 0;
  let barH = 0;

  /** A hero taller than the screen (a phone) is scrolled through first: the scene starts when
   *  its foot reaches the screen's, which is where the stage sticks. In px. */
  const lead = () => Math.max(0, heroEl.offsetHeight - stage.offsetHeight);

  // The app on the hero's screen has lent its mark: the canvas draws it on the same pixels, so
  // the screen's own copies step out (every frame carries one).
  const lend = (lent: boolean) => {
    if (out === (from === "app" && lent)) return;
    out = !out;
    heroEl.classList.toggle("is-lent", out);
  };

  return {
    lead,
    /** With the layout: the lead, and the header bar's height. */
    measure(bar: number) {
      leadPx = lead();
      barH = bar;
    },
    /** a: the hero's strength (1 → 0); scrolled: the scene's scroll so far, in px; lent: the
     *  scene has the mark (the page has moved). */
    apply(a: number, scrolled: number, lent: boolean) {
      const next = a.toFixed(3);
      if (next !== alpha) {
        alpha = next;
        heroEl.style.setProperty("--a", next);
        heroEl.style.visibility = a < 0.01 ? "hidden" : "";
      }
      if (held) {
        const y = `0 ${(a > 0 ? scrolled : 0).toFixed(1)}px`;
        if (y !== hold) {
          hold = y;
          heroEl.style.translate = y;
        }
        // A hero scrolled through first has run under the bar by now, and the bar turns clear
        // to lend its mark: the hero is cut at the bar's foot, where the solid bar hid it.
        const c =
          from === "header" && lent && leadPx > 0 && a > 0
            ? `inset(${Math.round(leadPx + barH)}px 0 0 0)`
            : "";
        if (c !== cut) {
          cut = c;
          heroEl.style.clipPath = c;
        }
      }
      lend(lent);
      if (on !== a >= 0.01) {
        on = a >= 0.01;
        // Over the header's mark the stage inverts the hero it crosses; over the monument it
        // doesn't (the hero has turned its own mark to Paper, which an inversion would blacken).
        scene.classList.toggle("is-hero", on && !monument);
      }
    },
    reset() {
      scene.classList.remove("is-hero");
      heroEl.classList.remove("is-lent");
      for (const prop of ["--a", "translate", "clip-path", "visibility"])
        heroEl.style.removeProperty(prop);
    },
  };
}
