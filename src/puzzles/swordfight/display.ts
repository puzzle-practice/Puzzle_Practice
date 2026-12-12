import type { Screen } from '../../core/screen';
import type { PuzzleSize } from '../../core/display-preferences';

/** Only the SF page opts into this layout; explicit sizes may scroll vertically. */
export function sfDisplay(screen: Screen, initial: PuzzleSize) {
  const canvas = screen.canvas;
  const app = canvas?.closest?.<HTMLElement>('#app');
  // A larger canvas backing store must not enlarge the grid's intrinsic width.
  app?.classList.add('sf-puzzle');
  let size = initial;
  const layout = () => {
    if (!app) return;
    app.classList.toggle('sf-display', size !== 'current');
    if (size === 'current') return;
    const width = size === 'fit'
      ? Math.min(900, Math.max(1, (window.innerHeight - 120) * 0.75))
      : 450 * Number(size);
    app.style.setProperty('--sf-puzzle-width', `${width}px`);
    app.style.setProperty('--sf-page-width', `${Math.max(1120, width + 372)}px`);
  };
  layout();
  if (app) window.addEventListener('resize', layout);
  return {
    setSize(value: PuzzleSize) { size = value; layout(); },
    setUpscaled(on: boolean) { if (canvas) screen.setResolution(on ? 2 : 1); },
    dispose() {
      if (!app) return;
      window.removeEventListener('resize', layout);
      app.classList.remove('sf-display');
      app.classList.remove('sf-puzzle');
      app.style.removeProperty('--sf-puzzle-width');
      app.style.removeProperty('--sf-page-width');
    },
  };
}
