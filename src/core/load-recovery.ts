// Reload an outdated page once after puzzle startup fails, keeping its selected puzzle URL.
const RELOADED = 'puzzle-practice:load-recovery';

export async function reloadUpdatedPage(signal: AbortSignal): Promise<boolean> {
  try {
    const current = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src;
    if (!current || signal.aborted || sessionStorage.getItem(RELOADED)) return false;
    const url = new URL(location.href);
    url.hash = '';
    const response = await fetch(url, {
      cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
    });
    if (!response.ok) return false;
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const next = page.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src');
    if (!next || signal.aborted || new URL(next, response.url).href === current) return false;
    // Persist before navigating. If the new build also fails, show Retry instead of looping.
    sessionStorage.setItem(RELOADED, '1');
    location.reload();
    return true;
  } catch {
    // Offline, aborted checks and unavailable session storage fall back to the Retry button.
    return false;
  }
}

export function clearLoadRecovery(): void {
  try { sessionStorage.removeItem(RELOADED); } catch { /* Session storage is optional. */ }
}
