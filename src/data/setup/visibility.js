// @ts-check
// Hiding what doesn't match the viewer's setup, without a flash: a tiny script in every
// page's <head> marks <html> with the saved setup before anything is shown, and plain CSS
// hides the marked parts. With no setup (or JavaScript off) nothing is marked, so the page
// shows everything.
//
// Marks on <html>:
//   data-setup            a setup is saved
//   data-track="student"  its track, when one is chosen
//   data-board="rpi5"
//   data-hw="id id …"     chosen devices
//   data-modes="id:mode …"
//   data-sensors="none|one|many"  how many sensor-category devices are chosen
//   data-off-setup        this page's audience (<meta name="pst-audience">) doesn't match
// What the content marks (see src/components/Only.astro):
//   data-when-hw="id"     only with that device       data-when-not-hw="id"  only without it
//   data-when-mode="id:mode"                          data-when-not-mode="id:mode"
//   data-when-track="student"
//   data-when-sensors="one|many|any"
//   data-when-setup       only with a saved setup     data-when-no-setup     only without one
import { DEVICES } from './devices.js';
import { SETUP_KEY, SETUP_VERSION, TAB_LABELS, TAB_PREFIX } from './store.js';

const TRACKS = ['student', 'server'];
const SENSOR_MODES = ['one', 'many', 'any'];

/**
 * The FastAPI module name for systemd ExecStart: 'api' when 2 or more sensors are chosen
 * (the combined file), or the lone sensor's apiModule when 1 sensor is chosen.
 * @param {{id: string}[]} chosen
 * @param {import('./devices.js').Device[]} [catalog]
 */
export function sensorApiModule(chosen, catalog = DEVICES) {
  const byId = new Map(catalog.map((d) => [d.id, d]));
  const sensors = chosen.map((d) => byId.get(d.id)).filter((d) => d?.category === 'sensor');
  return sensors.length === 1 && sensors[0]?.apiModule ? sensors[0].apiModule : 'api';
}

/** The <head> script, as text. @param {import('./devices.js').Device[]} [catalog] */
export function headScript(catalog = DEVICES) {
  const tabs = JSON.stringify(TAB_LABELS);
  const sensorIds = JSON.stringify(catalog.filter((d) => d.category === 'sensor').map((d) => d.id));
  return `(() => {
  try {
    const s = JSON.parse(localStorage.getItem(${JSON.stringify(SETUP_KEY)}) || 'null');
    if (!s || s.version !== ${SETUP_VERSION} || !Array.isArray(s.devices)) return;
    const devices = s.devices.filter((d) => d && typeof d.id === 'string');
    const have = new Set(devices.flatMap((d) => (typeof d.mode === 'string' ? [d.id, d.id + ':' + d.mode] : [d.id])));
    const sensorIds = new Set(${sensorIds});
    const sensorCount = devices.filter((d) => sensorIds.has(d.id)).length;
    const root = document.documentElement;
    root.dataset.setup = '';
    root.dataset.board = typeof s.board === 'string' ? s.board : 'rpi5';
    if (s.track === 'student' || s.track === 'server') root.dataset.track = s.track;
    root.dataset.hw = devices.map((d) => d.id).join(' ');
    root.dataset.modes = devices.filter((d) => typeof d.mode === 'string').map((d) => d.id + ':' + d.mode).join(' ');
    root.dataset.sensors = sensorCount === 0 ? 'none' : sensorCount === 1 ? 'one' : 'many';
    // This page's audience, written just before this script
    const meta = document.querySelector('meta[name="pst-audience"]');
    const page = meta ? JSON.parse(meta.getAttribute('content') || '{}') : {};
    const badSensors = (page.sensors === 'any' && sensorCount === 0)
      || (page.sensors === 'one' && sensorCount !== 1)
      || (page.sensors === 'many' && sensorCount < 2);
    if ((page.track && root.dataset.track && page.track !== root.dataset.track) || (page.hw && !have.has(page.hw)) || badSensors) {
      root.dataset.offSetup = '';
    }
    // Tab groups the setup decides open on the viewer's choice (their tab bar is hidden)
    const tabs = ${tabs};
    for (const key in tabs) {
      for (const token in tabs[key]) if (have.has(token)) localStorage.setItem(${JSON.stringify(TAB_PREFIX)} + key, tabs[key][token]);
    }
  } catch (e) {
    // No setup, or storage blocked: show everything
  }
})();`;
}

/** @param {string} token  'id' or 'id:mode' */
const marked = (token) => (token.includes(':') ? `[data-modes~="${token}"]` : `[data-hw~="${token}"]`);
const HIDE = '{display:none!important}';

/**
 * The CSS rules, as text.
 * @param {import('./devices.js').Device[]} [catalog]
 */
export function visibilityCss(catalog = DEVICES) {
  const rules = [
    `html[data-setup] [data-when-no-setup]${HIDE}`,
    `html:not([data-setup]) [data-when-setup]${HIDE}`,
    `html[data-setup]:not([data-sensors="one"]) [data-when-sensors="one"]${HIDE}`,
    `html[data-setup]:not([data-sensors="many"]) [data-when-sensors="many"]${HIDE}`,
    `html[data-setup][data-sensors="none"] [data-when-sensors="any"]${HIDE}`,
    '.pst-only{display:contents}',
  ];
  for (const t of TRACKS) {
    rules.push(`html[data-track]:not([data-track="${t}"]) [data-when-track="${t}"]${HIDE}`);
    // Sidebar: the link's list item, and a group whose links are all for this track
    rules.push(`html[data-track]:not([data-track="${t}"]) .sidebar-content li:has(> a[data-when-track="${t}"])${HIDE}`);
    rules.push(`html[data-track]:not([data-track="${t}"]) .sidebar-content li:has(> details):not(:has(a:not([data-when-track="${t}"])))${HIDE}`);
  }
  rules.push('.pst-off-setup{display:none}', 'html[data-off-setup] .pst-off-setup{display:block}');
  for (const d of catalog) {
    rules.push(`html[data-setup]:not([data-hw~="${d.id}"]) [data-when-hw="${d.id}"]${HIDE}`);
    rules.push(`html[data-hw~="${d.id}"] [data-when-not-hw="${d.id}"]${HIDE}`);
    rules.push(`html[data-setup]:not([data-hw~="${d.id}"]) .sidebar-content li:has(> a[data-when-hw="${d.id}"])${HIDE}`);
    for (const mode of Object.keys(d.modes ?? {})) {
      rules.push(`html[data-setup]:not([data-modes~="${d.id}:${mode}"]) [data-when-mode="${d.id}:${mode}"]${HIDE}`);
      rules.push(`html[data-modes~="${d.id}:${mode}"] [data-when-not-mode="${d.id}:${mode}"]${HIDE}`);
    }
  }
  // Hide a Camera and Display sidebar group when none of its devices are chosen
  const media = catalog.filter((d) => d.category === 'camera' || d.category === 'display').map((d) => d.id);
  if (media.length) {
    const noneChosen = media.map((id) => `:not([data-hw~="${id}"])`).join('');
    const notMedia = media.map((id) => `:not([data-when-hw="${id}"])`).join('');
    rules.push(`html[data-setup]${noneChosen} .sidebar-content li:has(> details):not(:has(a${notMedia}))${HIDE}`);
  }
  // A tab group the setup decides shows only the chosen tab: hide its tab bar
  for (const [syncKey, labels] of Object.entries(TAB_LABELS)) {
    for (const token of Object.keys(labels)) {
      rules.push(`html${marked(token)} starlight-tabs[data-sync-key="${syncKey}"]>.tablist-wrapper${HIDE}`);
    }
  }
  return rules.join('\n');
}

/**
 * Check an <Only> condition while building, so a typo fails the build instead of hiding
 * content for everyone. Throws on an unknown device, mode, track or sensors value.
 * @param {{hw?: string, notHw?: string, mode?: string, notMode?: string, track?: string, sensors?: string}} when
 * @param {import('./devices.js').Device[]} [catalog]
 */
export function checkCondition(when, catalog = DEVICES) {
  for (const id of [when.hw, when.notHw].filter(Boolean)) {
    if (!catalog.some((d) => d.id === id)) throw new Error(`<Only>: unknown device "${id}"`);
  }
  for (const token of [when.mode, when.notMode].filter(Boolean)) {
    const [id, mode] = /** @type {string} */ (token).split(':');
    if (!catalog.find((d) => d.id === id)?.modes?.[mode]) throw new Error(`<Only>: unknown mode "${token}"`);
  }
  if (when.track && !TRACKS.includes(when.track)) throw new Error(`<Only>: unknown track "${when.track}"`);
  if (when.sensors && !SENSOR_MODES.includes(when.sensors)) throw new Error(`<Only>: unknown sensors "${when.sensors}"`);
}
