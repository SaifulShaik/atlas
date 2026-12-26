/** Readers for what Claude sends back. Claude Code checks the shape, but not that every value makes sense. */
type Loose = Record<string, unknown>;

export const objects = (value: unknown, most: number): Loose[] =>
  (Array.isArray(value) ? value : []).filter((item): item is Loose => !!item && typeof item === 'object' && !Array.isArray(item)).slice(0, most);

export const texts = (value: unknown, most: number): string[] => (Array.isArray(value) ? value : []).map((item) => oneLine(item)).filter(Boolean).slice(0, most);

/** One line without marks at its start that would make it a heading, a list item or a task. */
export const oneLine = (value: unknown, most = 400): string => {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().replace(/^(?:#{1,6}\s+|(?:[-*+>]|\d+[.)])\s+|\[[ xX]\]\s+)+/, '') : '';
  return text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text;
};

export const manyLines = (value: unknown, most = 20_000): string => (typeof value === 'string' ? value.replaceAll('\r\n', '\n').trim().slice(0, most) : '');
