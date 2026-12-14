import { useEffect, useLayoutEffect, useState } from "react";

/**
 * Whole seconds left until `deadline` (ms since the epoch), ticking once a
 * second and stopping at zero; 0 when there's no deadline. The resend link and
 * S7's button (AO-2) count down with it.
 */
export function useCountdown(deadline: number | null): number {
  const [now, setNow] = useState(() => Date.now());

  // A new deadline reads the clock before paint, so the first frame is right.
  useLayoutEffect(() => {
    if (deadline !== null) setNow(Date.now());
  }, [deadline]);

  useEffect(() => {
    if (deadline === null || deadline <= Date.now()) return;
    const timer = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= deadline) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);

  return deadline === null ? 0 : Math.max(0, Math.ceil((deadline - now) / 1000));
}
