import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';

/** Reads orders only. The calendar itself is never opened, so macOS asks nobody. */
const CHECK = `
import WebKit
enum Bridge { static func isFromHome(_ message: WKScriptMessage, _ isHome: (URL) -> Bool) -> Bool { false } }
@main enum Check {
  static func main() {
    let day: [String: Any] = ["title": "Midterm", "day": "2027-03-03", "start": 840, "minutes": 9000, "place": NSNull()]
    if case .add(let wishes)? = CalendarOrder.read(["do": "add", "events": [day]]) { print(wishes[0].title, wishes[0].at.month!, wishes[0].at.hour!, wishes[0].minutes!, wishes[0].place ?? "nowhere") }
    if case .add(let wishes)? = CalendarOrder.read(["do": "add", "events": [["title": "Essay", "day": "2027-02-12", "start": NSNull()]]]) { print("whole day", wishes[0].at.hour == nil) }
    let bad: [[String: Any]] = [["do": "add", "events": [["title": "", "day": "2027-02-12"]]], ["do": "add", "events": [["title": "a", "day": "soon"]]], ["do": "add", "events": [["title": "a", "day": "2027-02-12", "start": 2000]]], ["do": "add", "events": []], ["do": "read", "days": 9999], ["do": "delete all"]]
    print("refused", bad.filter { CalendarOrder.read($0) == nil }.count)
  }
}`;

it.skipIf(process.platform !== 'darwin')('the calendar of the Mac takes only orders that make sense', { timeout: 120_000 }, async () => {
  const dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-calendar-'));
  try {
    await fs.writeFile(nodePath.join(dir, 'Check.swift'), CHECK);
    execFileSync('swiftc', ['-swift-version', '5', '-parse-as-library', nodePath.join(PROJECT, 'desktop/mac/MacCalendar.swift'), nodePath.join(dir, 'Check.swift'), '-o', nodePath.join(dir, 'check')], { stdio: 'pipe' });
    expect(execFileSync(nodePath.join(dir, 'check'), { encoding: 'utf8' }).trim().split('\n')).toEqual(['Midterm 3 14 1440 nowhere', 'whole day true', 'refused 6']);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
