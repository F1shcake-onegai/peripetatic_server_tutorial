// @ts-check
// Starlight route middleware: tags each sidebar link with its page's audience, so pages
// that don't match the viewer's saved setup can be hidden (src/data/setup/visibility.js),
// and lists the pages in reading order for Previous/Next (src/scripts/setup-runtime.js),
// including Chapter 6's sensor subpages and more-about-fastapi without adding them to the sidebar.
import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { getCollection } from 'astro:content';
import { DEVICES } from './data/setup/devices.js';

const DEVICE_ORDER = new Map(DEVICES.map((d, i) => [d.id, i]));
const MORE_FASTAPI_ID = 'guide/06-gpio/more-about-fastapi';

/** Page id ('guide/04-ai-hat', '' for the home page) from a sidebar href. */
const idOf = (/** @type {string} */ href) => href.replace(import.meta.env.BASE_URL, '').replace(/^\/|\/$/g, '');

/** @param {{href: string, label: string} | undefined} page */
const toLink = (page) => (page ? { type: /** @type {const} */ ('link'), label: page.label, href: page.href, isCurrent: false, badge: undefined, attrs: {} } : undefined);

export const onRequest = defineRouteMiddleware(async (context) => {
  const docs = await getCollection('docs');
  const audiences = new Map(docs.map((e) => [e.id === 'index' ? '' : e.id, e.data.audience]));
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const gpioSubpages = docs
    .filter((e) => e.id.startsWith('guide/06-gpio/'))
    .sort((a, b) => {
      if (a.id === MORE_FASTAPI_ID) return 1;
      if (b.id === MORE_FASTAPI_ID) return -1;
      const ai = DEVICE_ORDER.get(a.data.audience?.hw ?? '') ?? 9999;
      const bi = DEVICE_ORDER.get(b.data.audience?.hw ?? '') ?? 9999;
      return ai - bi || a.id.localeCompare(b.id);
    })
    .map((e) => ({ href: `${base}/${e.id}/`, label: e.data.title, ...e.data.audience }));

  const route = context.locals.starlightRoute;

  /** @type {{href: string, label: string, track?: string, hw?: string, sensors?: string}[]} */
  const pages = [];
  /** @param {any[]} entries */
  const tag = (entries) => {
    for (const e of entries) {
      if (e.type === 'group') { tag(e.entries); continue; }
      const id = idOf(e.href);
      const audience = audiences.get(id);
      if (audience?.track) e.attrs = { ...e.attrs, 'data-when-track': audience.track };
      if (audience?.hw) e.attrs = { ...e.attrs, 'data-when-hw': audience.hw };
      pages.push({ href: e.href, label: e.label, ...audience });
      if (id === 'guide/06-gpio') pages.push(...gpioSubpages);
    }
  };
  tag(route.sidebar);

  // Give Chapter 6 subpages (and neighbors of 06-gpio) matching Previous/Next links
  const currentId = route.id === 'index' ? '' : route.id;
  const here = pages.findIndex((p) => idOf(p.href) === currentId);
  if (here >= 0 && gpioSubpages.length && (currentId.startsWith('guide/06-gpio') || idOf(pages[here - 1]?.href ?? '').startsWith('guide/06-gpio/'))) {
    route.pagination = { prev: toLink(pages[here - 1]), next: toLink(pages[here + 1]) };
  }

  /** @type {any} */ (context.locals).pstPages = pages;
});
