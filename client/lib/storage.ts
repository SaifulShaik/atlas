/** Small per-window preferences. Works, without remembering, when storage is blocked. */
export function load<T>(key: string, fallback: T): T {
  try {
    const saved = localStorage.getItem(`atlas:${key}`);
    return saved === null ? fallback : (JSON.parse(saved) as T);
  } catch {
    return fallback;
  }
}

export function store(key: string, value: unknown): void {
  try {
    localStorage.setItem(`atlas:${key}`, JSON.stringify(value));
  } catch {
    // Nothing to do: the preference just is not remembered.
  }
}
