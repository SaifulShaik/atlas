/**
 * The few words a phone gets before it is connected, or while its workspace is not open. They come from here and not
 * from the app, so that a stranger in the same network gets nothing of Atlas but this.
 */

const shell = (title: string, body: string): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="dark light" />
    <title>${title}</title>
    <link rel="icon" href="/icon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/icon-192.png" />
    <link rel="stylesheet" href="/door.css" />
  </head>
  <body>
    <main>
${body}
    </main>
    <script src="/door.js"></script>
  </body>
</html>
`;

export const CONNECT = shell(
  'Connect to Atlas',
  `      <h1>Connect this phone</h1>
      <form id="connect" novalidate>
        <p id="how">On your computer, open Atlas, go to Settings, Phone, and choose Connect a phone. Scan the code there with the camera of this phone.</p>
        <label for="name">Name of this phone</label>
        <input id="name" name="name" maxlength="40" autocomplete="off" />
        <div id="byhand">
          <label for="code">Link or code from your computer</label>
          <input id="code" name="code" maxlength="200" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" />
        </div>
        <p id="problem" role="alert"></p>
        <button type="submit">Connect</button>
      </form>`,
);

export const WAIT = shell(
  'Atlas',
  `      <h1>Another workspace is open</h1>
      <p>This phone sees only the workspace it was connected to. Open that one on your computer, then try again.</p>
      <p><a href="/">Try again</a></p>`,
);

export const DOOR_CSS = `:root {
  color-scheme: dark light;
  --bg: light-dark(#fafaf7, #08090a);
  --text: light-dark(#17181a, #ecedee);
  --text-2: light-dark(#4d5056, #adb1b8);
  --line: light-dark(#7c7c73, #6b707b);
  --accent: light-dark(#cf3a0c, #ff5a2b);
  --on-accent: light-dark(#ffffff, #140602);
  --danger: light-dark(#b4233a, #ff7a85);
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 400 1rem/1.5 system-ui, sans-serif; -webkit-text-size-adjust: 100%; }
main { max-width: 26rem; margin: 0 auto; padding: max(3rem, env(safe-area-inset-top)) max(1.5rem, env(safe-area-inset-right)) max(2rem, env(safe-area-inset-bottom)) max(1.5rem, env(safe-area-inset-left)); }
h1 { margin: 0 0 1rem; font-size: 1.4375rem; line-height: 1.25; letter-spacing: -0.012em; }
p { margin: 0 0 1.5rem; color: var(--text-2); }
label { display: block; margin-bottom: 0.25rem; font-weight: 500; }
input { width: 100%; min-height: 2.75rem; margin-bottom: 1rem; padding: 0 0.75rem; border: 1px solid var(--line); border-radius: 6px; background: transparent; color: inherit; font: inherit; }
button, a { display: inline-grid; place-items: center; min-height: 2.75rem; padding: 0 1.25rem; border: 0; border-radius: 6px; background: var(--accent); color: var(--on-accent); font: inherit; font-weight: 500; text-decoration: none; }
button:disabled { opacity: 0.6; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
[hidden], #problem:empty { display: none; }
#problem { color: var(--danger); }
`;

/** The code comes behind the #, which no browser sends to a server and no log writes down. It leaves the address bar at once. */
export const DOOR_JS = `(() => {
  const read = (text) => (/#([\\w-]{20,})\\s*$/.exec(text) || /^\\s*([\\w-]{20,})\\s*$/.exec(text) || [])[1] || '';
  let code = read(location.hash);
  if (location.hash) history.replaceState(null, '', '/pair');
  const form = document.getElementById('connect');
  if (!form) return;

  // Whoever comes from a link in another app is not recognised on the first load. Asking once more from here helps.
  try {
    if (!code && location.pathname !== '/pair' && !sessionStorage.getItem('atlas:asked')) {
      sessionStorage.setItem('atlas:asked', '1');
      location.replace(location.pathname);
      return;
    }
  } catch {
    // Without storage the page just stays.
  }

  const { name, code: field } = form.elements;
  const problem = document.getElementById('problem');
  const button = form.querySelector('button');
  name.value = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Phone';
  const show = () => {
    document.getElementById('byhand').hidden = !!code;
    document.getElementById('how').hidden = !!code;
  };
  show();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const sent = code || read(field.value);
    if (!sent) {
      problem.textContent = 'Paste the link or the code from your computer.';
      field.focus();
      return;
    }
    problem.textContent = '';
    button.disabled = true;
    try {
      const response = await fetch('/api/pair', { method: 'POST', headers: { 'x-atlas': '1', 'content-type': 'application/json' }, body: JSON.stringify({ code: sent, name: name.value }) });
      if (response.ok) {
        location.replace('/');
        return;
      }
      const answer = await response.json().catch(() => null);
      problem.textContent = (answer && answer.error && answer.error.message) || 'That did not work. Try again.';
      // This one is spent. The next one can be scanned or pasted.
      code = '';
      field.value = '';
      show();
    } catch {
      problem.textContent = 'Atlas does not answer. It must run on your computer, and both must be in the same Wi-Fi.';
    }
    button.disabled = false;
  });
})();
`;
