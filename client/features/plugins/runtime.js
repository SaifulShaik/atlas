// Runs in the worker, before the plugin, and builds the `atlas` object for it.
// Nothing here protects anything: the plugin shares this room and could change all of it.
// The walls are in server/plugins/frame.ts, and calls.ts checks each call on the other side.
onmessage = async ({ data: code, ports: [port] }) => {
  onmessage = null;
  const waiting = new Map();
  const listeners = [];
  // Functions cannot leave the room. Atlas gets a number for each and sends it back to run one.
  const runs = new Map();
  let last = 0;
  let shown = [[], []];

  const pack = (value, made) => {
    if (typeof value === 'function') {
      runs.set(++last, value);
      made?.push(last);
      return { $run: last };
    }
    if (Array.isArray(value)) return value.map((item) => pack(item, made));
    if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, pack(item, made)]));
    return value;
  };
  const call = (name, ...args) =>
    new Promise((resolve, reject) => {
      const id = ++last;
      port.postMessage({ id, call: name, args: pack(args) });
      waiting.set(id, { resolve, reject });
    });
  const words = (error) => String((error && error.message) || error);
  const trouble = (error) => port.postMessage({ trouble: words(error) });
  addEventListener('error', (event) => trouble(event.error || event.message));
  addEventListener('unhandledrejection', (event) => trouble(event.reason));

  port.onmessage = async ({ data }) => {
    if (data.changed) {
      for (const listener of listeners) Promise.resolve().then(listener).catch(trouble);
      return;
    }
    if (data.ask === undefined) {
      const asked = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) asked?.reject(Object.assign(new Error(data.error.message), { code: data.error.code }));
      else asked?.resolve(data.value);
      return;
    }
    try {
      const made = [];
      const value = data.run === undefined ? undefined : await runs.get(data.run)?.(...data.args);
      port.postMessage({ answer: data.ask, value: data.show ? pack(value, made) : undefined });
      if (!data.show) return;
      // Buttons of the page before this one may still be on their way.
      for (const old of shown[0]) runs.delete(old);
      shown = [shown[1], made];
    } catch (error) {
      port.postMessage({ answer: data.ask, error: words(error) });
    }
  };

  const text = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
  const add = (day, count) => {
    const [y, m, d] = day.split('-').map(Number);
    return text(new Date(y, m - 1, d + count));
  };
  const weekday = (day) => (new Date(`${day}T12:00`).getDay() + 6) % 7;

  const atlas = {
    commands: { add: (command) => call('commands.add', command) },
    page: (page) => call('page', page),
    refresh: () => call('refresh'),
    notes: {
      list: () => call('notes.list'),
      current: () => call('notes.current'),
      read: (path) => call('notes.read', path),
      links: (path) => call('notes.links', path),
      open: (path, line) => call('notes.open', path, line),
      create: (folder, title, content) => call('notes.create', folder, title, content),
      save: (path, content, rev) => call('notes.save', path, content, rev),
      onChange: (callback) => void listeners.push(callback),
    },
    areas: () => call('areas'),
    ui: {
      toast: (message) => call('ui.toast', message),
      confirm: (question) => call('ui.confirm', question),
      ask: (question) => call('ui.ask', question),
    },
    store: {
      get: async (key, fallback) => (await call('store.get', key)) ?? fallback,
      set: (key, value) => call('store.set', key, value),
    },
    day: { today: () => text(new Date()), add, monday: (day) => add(day, -weekday(day)) },
  };

  try {
    const { default: start } = await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    if (typeof start !== 'function') throw new Error('main.js must start with "export default function start(atlas) {".');
    await start(atlas);
  } catch (error) {
    port.postMessage({ failed: words(error) });
  }
};
