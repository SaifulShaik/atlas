/** Splits a list from a spreadsheet, a CSV file or a Markdown table into cells. */
export function readCells(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() && !/^[\s|:-]+$/.test(line));
  const table = lines.length > 0 && lines.every((line) => /^\s*\|.*\|\s*$/.test(line));
  const mark = table ? '|' : (['\t', ';', ','].find((one) => lines.some((line) => line.includes(one))) ?? ',');
  return lines.map((line) => splitLine(table ? line.trim().slice(1, -1) : line, mark));
}

/** One line. A cell in quotes may hold the mark itself, and "" is one quote. */
function splitLine(line: string, mark: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const letter = line[i]!;
    if (letter === '"' && quoted && line[i + 1] === '"') cell += line[++i]!;
    else if (letter === '"' && (quoted || !cell.trim())) quoted = !quoted;
    else if (letter === mark && !quoted) {
      cells.push(cell.trim());
      cell = '';
    } else cell += letter;
  }
  return [...cells, cell.trim()];
}
