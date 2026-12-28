import { readFile } from 'node:fs/promises';
import nodePath from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROJECT } from '../../server/project.ts';
import { appNamed, readSearch, siteNamed, SITES } from '../../shared/talk/apps.ts';
import { understand, type Known } from '../../shared/talk/fast.ts';

const apps = ['Calendar', 'Google Chrome', 'Visual Studio Code', 'Visual Studio', 'Microsoft Word', 'Microsoft Excel', 'Microsoft Teams', 'zoom.us', 'Spotify', 'Messages', 'Mail', 'Notes', 'Notion', 'Notion Calendar', 'FindMy', 'VoiceMemos', 'System Settings', 'DaVinci Resolve', 'GitHub Desktop'];
const known = (more: Partial<Known> = {}): Known => ({ today: '2026-12-28', areas: [], steps: [], apps, noteNamed: (words) => (words.toLowerCase() === 'spotify' ? { title: 'Spotify', path: 'Spotify.md' } : null), ...more });
const targets = (text: string, more?: Partial<Known>) => understand(text, known(more))?.map((command) => (command.do === 'open' ? command.target : command));
const app = (name: string) => [{ kind: 'app', name }];

describe('names of apps', () => {
  it('are found the way people say them', () => {
    const said = { chrome: 'Google Chrome', 'google chrome': 'Google Chrome', word: 'Microsoft Word', teams: 'Microsoft Teams', zoom: 'zoom.us', 'vs code': 'Visual Studio Code', 'visual studio': 'Visual Studio', 'find my': 'FindMy', 'voice memos': 'VoiceMemos', 'my messages': 'Messages', imessage: 'Messages', email: 'Mail', 'the Spotify app': 'Spotify', spotifi: 'Spotify', davinci: 'DaVinci Resolve', calendar: 'Calendar', 'notion calendar': 'Notion Calendar' };
    for (const [words, name] of Object.entries(said)) expect(appNamed(words, apps), words).toBe(name);
  });

  it('are not guessed', () => {
    for (const words of ['microsoft', 'google', 'wood', 'the pricing note', '']) expect(appNamed(words, apps), words).toBeNull();
  });
});

describe('opening things outside of Atlas', () => {
  it('takes the app before a note of the same name, unless somebody says note', () => {
    expect(targets('Hey Atlas, open up Spotify')).toEqual(app('Spotify'));
    expect(targets('launch chrome')).toEqual(app('Google Chrome'));
    expect(targets('can you open the notes app please')).toEqual(app('Notes'));
    expect(targets('open Notes')).toEqual(app('Notes'));
    expect(targets('open my notes')).toEqual([{ kind: 'view', view: 'brain' }]);
    expect(targets('open settings')).toEqual([{ kind: 'view', view: 'settings' }]);
    expect(targets('open the Spotify note')).toEqual([{ kind: 'note', title: 'Spotify', path: 'Spotify.md' }]);
    expect(targets('open chrome and Spotify')).toEqual([...app('Google Chrome'), ...app('Spotify')]);
  });

  it('opens well-known websites, and searches them', () => {
    expect(targets('open YouTube')).toEqual([{ kind: 'site', name: 'YouTube' }]);
    expect(targets('open Notion')).toEqual(app('Notion'));
    expect(targets('search YouTube for bread and butter')).toEqual([{ do: 'search', site: 'YouTube', words: 'bread and butter' }]);
    expect(readSearch('google how long to boil an egg')).toEqual({ site: 'Google', words: 'how long to boil an egg' });
    expect(siteNamed('example.com')).toBeNull();
  });

  it('says what is missing, and leaves thoughts to Claude', () => {
    expect(targets('open Photoshop')).toEqual([{ do: 'missing', name: 'Photoshop' }]);
    expect(targets('open up about how the week went for me')).toBeUndefined();
    expect(targets('run outside')).toBeUndefined();
    expect(targets('open YouTube', { apps: [] })).toBeUndefined();
  });

  it('knows the same websites as the Mac app', async () => {
    const swift = await readFile(nodePath.join(PROJECT, 'desktop/mac/Places.swift'), 'utf8');
    const list = /enum Sites \{[\s\S]*?\n {2}\]/.exec(swift)![0];
    expect([...list.matchAll(/"([^"]+)": "https:/g)].map(([, name]) => name).sort()).toEqual(Object.keys(SITES).sort());
  });
});
