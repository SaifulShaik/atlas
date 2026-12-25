import { useEffect } from 'react';
import { create } from 'zustand';
import { useVault } from '../store/vault.ts';

/** The theme on screen right now. "system" is already worked out. */
export const useResolvedTheme = create<{ theme: 'dark' | 'light' }>()(() => ({ theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark' }));

/** Applies the theme from the settings and follows the computer when asked to. */
export function useTheme(): void {
  const wanted = useVault((state) => (state.status === 'ready' ? state.settings.theme : null));
  useEffect(() => {
    if (!wanted) return;
    const light = matchMedia('(prefers-color-scheme: light)');
    const apply = (): void => {
      const theme = wanted === 'system' ? (light.matches ? 'light' : 'dark') : wanted;
      document.documentElement.dataset.theme = theme;
      document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = theme === 'light' ? '#fafaf7' : '#08090a';
      useResolvedTheme.setState({ theme });
    };
    apply();
    try {
      // public/theme.js reads this before the first paint. It is plain text, not JSON.
      localStorage.setItem('atlas:theme', wanted);
    } catch {
      // The theme still works, it just may flash on the next start.
    }
    light.addEventListener('change', apply);
    return () => light.removeEventListener('change', apply);
  }, [wanted]);
}
