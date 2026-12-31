import { describe, expect, it } from 'vitest';
import data from '../src/data/resources.json';
import { UTILITY_LINKS } from '../src/lib/links';
import { ALL_TOPICS, MAX_NOTE, parseTopic, resourceProblems, siteName, validateResources, type Resource, type Resources } from '../src/lib/resources';

const resources: Resources = data;

describe('resources.json', () => {
  it('has nothing wrong with it', () => {
    expect(resourceProblems(resources)).toEqual([]);
  });

  it('keeps the groups in order', () => {
    expect(resources.groups.map((g) => g.id)).toEqual(['official', 'regulations', 'forums', 'tools', 'blogs', 'youtube']);
  });

  it('links to channels, not videos, on YouTube', () => {
    const { entries } = resources.groups.find((g) => g.id === 'youtube')!;
    for (const { name, url } of entries) expect(url, name).toMatch(/^https:\/\/www\.youtube\.com\/@[\w.-]+$/);
  });

  it('uses http only for the known exception', () => {
    const http = resources.groups.flatMap((g) => g.entries).filter((e) => e.url.startsWith('http:'));
    expect(http.map((e) => e.url)).toEqual(['http://websdr.org/']);
  });

  it('is linked from the footer', () => {
    expect(UTILITY_LINKS.map((l) => l.href)).toContain('/resources/');
  });
});

describe('the resources check', () => {
  const entry: Resource = { name: 'A', url: 'https://a.example/', note: 'A site.' };
  const file = (...entries: Resource[]): Resources => ({
    checked: '2026-12-31',
    groups: [{ id: 'g', title: 'G', short: 'G', intro: 'G.', entries }],
  });

  it('accepts external links, site paths and a documented http link', () => {
    const http = { ...entry, url: 'http://b.example/', httpOnly: 'No https.' };
    expect(resourceProblems(file(entry, { ...entry, url: '/rules/' }, http))).toEqual([]);
  });

  it.each<[string, Partial<Resource>, RegExp]>([
    ['http', { url: 'http://a.example/' }, /not https/],
    ['a needless http excuse', { httpOnly: 'x' }, /not http$/],
    ['a tracking parameter', { url: 'https://a.example/?utm_source=x' }, /tracking/],
    ['a broken URL', { url: 'a.example' }, /not a URL/],
    ['a note without a period', { note: 'A site' }, /period/],
    ['a long note', { note: 'x'.repeat(MAX_NOTE) + '.' }, /characters/],
    ['a bad date', { verified: 'today' }, /not a date/],
  ])('refuses %s', (_, change, why) => {
    const problems = resourceProblems(file({ ...entry, ...change }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(why);
  });

  it('refuses an empty group and a repeated link', () => {
    expect(() => validateResources(file())).toThrow(/is empty/);
    expect(() => validateResources(file(entry, { ...entry, url: 'https://www.a.example' }))).toThrow(/listed twice/);
  });

  it('refuses a group that takes the name of the "All" choice', () => {
    const data = file(entry);
    data.groups[0]!.id = ALL_TOPICS;
    expect(resourceProblems(data)).toEqual([expect.stringMatching(/is taken/)]);
  });

  it('shows a short host, or a channel handle', () => {
    expect(siteName('https://www.a.example/b')).toBe('a.example');
    expect(siteName('https://www.youtube.com/@w2aew')).toBe('@w2aew');
    expect(siteName('https://www.youtube.com/watch')).toBe('youtube.com');
  });
});

describe('the ?topic= value', () => {
  const topics = [...resources.groups.map((g) => g.id), ALL_TOPICS];

  it.each(topics)('keeps %s', (topic) => {
    expect(parseTopic(topic, topics)).toBe(topic);
  });

  it.each([null, '', 'nonsense', 'Regulations'])('falls back to the first topic for %j', (value) => {
    expect(parseTopic(value, topics)).toBe('official');
  });
});
