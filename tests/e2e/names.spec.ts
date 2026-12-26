import { expect, test } from './fixtures.ts';

const VIEWS = ['/', '/company', '/today', '/tidy', '/skills', '/review', '/search?q=clock', '/settings', '/settings/plugins', '/note/Strategy/Price%20per%20town.md'];

test.use({ vault: 'demo', viewport: { width: 390, height: 800 } });

test('every control has a name on a phone, where some lose their text, and nothing runs off the side', async ({ page }) => {
  for (const view of VIEWS) {
    await page.goto(view);
    await expect(page.getByRole('main')).toBeVisible();
    await page.waitForLoadState('networkidle');
    const found = await page.evaluate(() => {
      const controls = [...document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [role=button], [role=tab]')].filter((control) => control.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }));
      const nameless = controls.filter((control) => {
        const labels = 'labels' in control ? (control.labels as NodeList | null) : null;
        return !(control.ariaLabel || control.getAttribute('aria-labelledby') || control.title || control.innerText.trim() || labels?.length);
      });
      return { controls: controls.length, nameless: nameless.map((control) => control.outerHTML.slice(0, 200)), wide: document.documentElement.scrollWidth - innerWidth };
    });
    expect(found.controls, view).toBeGreaterThan(2);
    expect(found.nameless, view).toEqual([]);
    expect(found.wide, view).toBeLessThanOrEqual(0);
  }
});
