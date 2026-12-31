// The curated links on /resources/, from src/data/resources.json.

export interface Resource {
  name: string;
  /** a full URL, or a site path starting with "/" (without the base) */
  url: string;
  /** one plain sentence: what it is and why a learner would go there */
  note: string;
  /** the day the page itself was fetched and read; absent when the site blocks that and only a search confirmed it */
  verified?: string;
  /** why the link is http: only for a site that does not serve https */
  httpOnly?: string;
}

export interface ResourceGroup {
  /** the group's anchor on the page and its `?topic=` value */
  id: string;
  title: string;
  /** the title in the selector on a narrow screen */
  short: string;
  intro: string;
  entries: Resource[];
}

export interface Resources {
  /** the day the whole list was last gone through */
  checked: string;
  groups: ResourceGroup[];
}

export const MAX_NOTE = 140;

const TRACKING = /^(utm_.*|fbclid|gclid|gad_source|mc_[ce]id|igsh|si|ref|ref_src|tag|affiliate|aff)$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const isInternal = (url: string): boolean => /^\/(?!\/)/.test(url);

/** What to show beside a link: the host without "www.", or the handle of a YouTube channel. */
export function siteName(url: string): string {
  const { hostname, pathname } = new URL(url);
  const host = hostname.replace(/^www\./, '');
  return host === 'youtube.com' && pathname.startsWith('/@') ? pathname.slice(1) : host;
}

/** The choice that shows every group. */
export const ALL_TOPICS = 'all';

/** The `?topic=` value among the choices; anything unknown or absent is the first one. */
export function parseTopic(value: string | null, topics: readonly string[]): string {
  return value !== null && topics.includes(value) ? value : topics[0]!;
}

/**
 * Runs in the browser, inlined into the page right after the selector so that
 * the choice is in place before the list paints. It is turned into source text:
 * everything it uses has to come in as an argument. The page's CSS does the
 * hiding, from data-topic on <html>; without this script every group shows.
 */
export function startTopics(topics: readonly string[], parse: typeof parseTopic): void {
  const PARAM = 'topic';
  const root = document.documentElement;
  const selector = document.querySelector<HTMLElement>('#topics')!;
  const buttons = [...selector.querySelectorAll<HTMLButtonElement>('button[data-topic]')];

  function show(topic: string) {
    root.dataset.topic = topic;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.topic === topic));
  }

  for (const button of buttons) {
    button.addEventListener('click', () => {
      const topic = button.dataset.topic!;
      show(topic);
      const url = new URL(location.href);
      url.hash = '';
      if (topic === topics[0]) url.searchParams.delete(PARAM);
      else url.searchParams.set(PARAM, topic);
      history.replaceState(history.state, '', url);
      // Scrolled far down a longer list: go back to where the new one starts.
      const list = document.querySelector('#topic-list')!;
      if (list.getBoundingClientRect().top < 0) list.scrollIntoView();
    });
  }
  show(parse(new URLSearchParams(location.search).get(PARAM), topics));
  selector.hidden = false;
}

/** Everything wrong with the file, as readable lines. */
export function resourceProblems({ checked, groups }: Resources): string[] {
  const problems: string[] = [];
  const urls = new Set<string>();
  const ids = new Set<string>();
  if (!DATE.test(checked)) problems.push(`checked: "${checked}" is not a date`);
  if (!groups.length) problems.push('there are no groups');
  for (const group of groups) {
    if (!/^[a-z][a-z-]*$/.test(group.id)) problems.push(`${group.id}: not usable as an anchor`);
    if (group.id === ALL_TOPICS) problems.push(`${group.id}: is taken by the choice that shows everything`);
    if (ids.has(group.id)) problems.push(`${group.id}: used twice`);
    ids.add(group.id);
    if (!group.title || !group.short || !group.intro) problems.push(`${group.id}: needs a title, a short title and an intro`);
    if (!group.entries.length) problems.push(`${group.id}: is empty`);
    for (const { name, url, note, verified, httpOnly } of group.entries) {
      const bad = (why: string) => problems.push(`${group.id}, ${name || url}: ${why}`);
      if (!name) bad('has no name');
      if (!note.endsWith('.')) bad('the note does not end with a period');
      if (note.length > MAX_NOTE) bad(`the note is ${note.length} characters, over ${MAX_NOTE}`);
      if (verified !== undefined && !DATE.test(verified)) bad(`"${verified}" is not a date`);
      if (isInternal(url)) {
        if (!url.endsWith('/')) bad('a site path needs a trailing slash');
      } else if (!URL.canParse(url)) {
        bad(`"${url}" is not a URL`);
        continue;
      } else {
        const { protocol, searchParams } = new URL(url);
        if (protocol !== (httpOnly ? 'http:' : 'https:')) bad(httpOnly ? 'httpOnly on a link that is not http' : 'not https');
        for (const param of searchParams.keys()) if (TRACKING.test(param)) bad(`tracking parameter "${param}"`);
      }
      const key = url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
      if (urls.has(key)) bad('the same link is listed twice');
      urls.add(key);
    }
  }
  return problems;
}

/** The file's content, or an error naming every problem. */
export function validateResources(data: Resources): Resources {
  const problems = resourceProblems(data);
  if (problems.length) throw new Error(`resources.json:\n${problems.join('\n')}`);
  return data;
}
