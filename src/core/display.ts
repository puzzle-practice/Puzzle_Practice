import type { Screen } from './screen';
import { getPuzzleSize, subscribeDisplay, upscaledPieces } from './display-preferences';
import { refreshArtworkPreference } from './artwork';

/** Shared page sizing; canvas/input coordinates remain logical for every puzzle. */
export function puzzleDisplay(screen: Screen) {
  const app = screen.canvas.closest<HTMLElement>('#app');
  app?.classList.add('puzzle-display');
  const update = () => {
    refreshArtworkPreference();
    screen.setResolution(upscaledPieces() ? 2 : 1);
    if (!app || screen.canvas.closest('#app') !== app) return;
    const size = getPuzzleSize();
    app.classList.toggle('puzzle-display-sized', size !== 'current');
    const width = size === 'fit'
      ? Math.min(screen.width * 2, Math.max(1, (window.innerHeight - 120) * screen.width / screen.height))
      : screen.width * (size === 'current' ? 1 : Number(size));
    app.style.setProperty('--puzzle-native-width', `${screen.width}px`);
    app.style.setProperty('--puzzle-width', `${width}px`);
    app.style.setProperty('--puzzle-page-width', `${Math.max(1120, width + 372)}px`);
  };
  update();
  const unsubscribe = subscribeDisplay(update);
  window.addEventListener('resize', update);
  return () => {
    unsubscribe();
    window.removeEventListener('resize', update);
    if (screen.canvas.closest('#app') !== app) return;
    app?.classList.remove('puzzle-display', 'puzzle-display-sized');
    for (const key of ['--puzzle-native-width', '--puzzle-width', '--puzzle-page-width']) app?.style.removeProperty(key);
  };
}
