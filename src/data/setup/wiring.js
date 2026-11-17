// @ts-check
// The wiring steps of chapter 0 for a saved setup, from the planner's result:
// 1. before you start (power off);
// 2. parts that aren't wired with jumper wires, in catalog order: what sits under the Pi
//    first (the UPS HUB), then boards on the header (a top board after those it sits on),
//    ribbon cables, USB devices; a plug on the header (the Touch Display 2's power cable)
//    right after its part;
// 3. the breadboard: required (then one step per rail wire, and the jumper between the + rails
//    when pull-ups sit on both sides), or optional when a module takes power from the header;
// 4. each wired module in catalog order: fitting it on the breadboard if it sits there, then
//    one wire per step (power, ground, then data), with a pin's pull-up resistor in the step
//    of its wire. A USB cable (the ESP32's) comes after the module's wires.
import { DEVICES } from './devices.js';
import { HEADER } from './header.js';
import { signalsOf } from './allocate.js';

/** @typedef {import('./allocate.js').Result} Result */
/** @typedef {import('./allocate.js').Selection} Selection */

/**
 * @typedef {object} Step
 * @property {string} key   The same while the wiring is the same: a moved pin changes it
 * @property {'start' | 'part' | 'plug' | 'breadboard' | 'rail' | 'bridge' | 'fit' | 'wire' | 'usb'} kind
 * @property {string} [device]
 * @property {'header' | 'pcie' | 'camera' | 'display' | 'usb'} [how]   part: how it connects
 * @property {string} [connector]   part/usb: the connector it uses, e.g. 'CAM/DISP 0'
 * @property {boolean} [required]   breadboard
 * @property {{supply: '3v3' | '5v', modules: number, pins: number}[]} [over]   breadboard:
 *   supplies with more modules than free pins on the header
 * @property {string[]} [mounted]   breadboard: devices that sit on it
 * @property {boolean} [powered]    breadboard: a module takes power from the Pi or the rails
 * @property {boolean} [shared]     breadboard: modules take power from a rail
 * @property {boolean} [straight]   breadboard: a module takes power straight from a Pi pin
 * @property {string[]} [pullUps]   rail: devices whose pull-ups go to its + strip
 * @property {string} [header]      rail: the device header on whose side the + rail is
 * @property {'3v3' | '5v'} [rail]   rail/wire: the breadboard rail pair
 * @property {'+' | '−'} [side]     rail/wire: the rail's supply (+) or ground (−) strip
 * @property {number} [pin]          rail/wire: the header pin
 * @property {number[]} [pins]       plug: the header pins it covers
 * @property {number} [gpio]         wire
 * @property {string} [signal]       wire: signal id
 * @property {string} [label]        wire: e.g. 'Power', 'Handshake'
 * @property {string} [devicePin]    wire: the pin's name on the module, e.g. 'VCC', 'IO3'
 * @property {'gpio' | 'power' | 'ground'} [type]   wire
 * @property {number} [index]        wire: 1-based, among the module's wires
 * @property {number} [count]        wire: how many wires the module has
 * @property {number} [pullUp]       wire: ohms of the pull-up resistor in the same hole, to the + rail
 */

const TYPE_ORDER = { power: 0, ground: 1, gpio: 2 };

/**
 * @param {Selection} selection
 * @param {Result} result
 * @param {import('./devices.js').Device[]} [catalog]
 * @returns {Step[]}
 */
export function wiringSteps(selection, result, catalog = DEVICES) {
  /** @type {Step[]} */
  const steps = [{ key: 'start', kind: 'start' }];
  const chosen = new Map(selection.devices.map((d) => [d.id, d]));
  const devices = catalog.filter((d) => chosen.has(d.id));
  const connectorsOf = (/** @type {string} */ id) => result.connectors.filter((c) => c.device === id);
  const wiresOf = (/** @type {string} */ id) => result.assignments.filter((a) => a.device === id && a.how !== 'header' && a.how !== 'plug' && (a.pin !== undefined || a.rail));
  const wired = devices.filter((d) => wiresOf(d.id).length > 0);
  const first = (/** @type {import('./devices.js').Device} */ d) => (d.plug?.under ? 0 : d.header?.top ? 2 : 1);
  const parts = [...devices].sort((a, b) => first(a) - first(b));

  // Parts without jumper wires
  for (const d of parts) {
    if (wired.includes(d)) continue;
    const conn = connectorsOf(d.id);
    if (d.header?.covers) steps.push({ key: `part:${d.id}`, kind: 'part', device: d.id, how: 'header', ...(conn[0] ? { connector: conn[0].name } : {}) });
    else if (conn[0]) steps.push({ key: `part:${d.id}:${conn[0].name}`, kind: 'part', device: d.id, how: conn[0].kind, connector: conn[0].name });
    const plug = result.plugs.find((x) => x.device === d.id);
    if (plug) steps.push({ key: `plug:${d.id}:${plug.pins.join(',')}`, kind: 'plug', device: d.id, pins: plug.pins });
  }

  // Breadboard
  const powered = result.assignments.filter((a) => a.type === 'power' && a.how !== 'header' && a.how !== 'plug' && (a.pin !== undefined || a.rail));
  if (result.breadboard.required) {
    /** @type {Record<'3v3' | '5v', Set<string>>} */
    const per = { '3v3': new Set(), '5v': new Set() };
    for (const a of powered) {
      const supply = a.rail ?? a.supply;
      if (supply) per[supply].add(a.device);
    }
    const taken = result.plugs.flatMap((x) => x.pins);
    const free = (/** @type {'3v3' | '5v'} */ s) => HEADER.filter((h) => h.kind === s && !taken.includes(h.pin)).length;
    const over = /** @type {const} */ (['3v3', '5v']).filter((s) => per[s].size > free(s)).map((s) => ({ supply: s, modules: per[s].size, pins: free(s) }));
    steps.push({
      key: 'breadboard', kind: 'breadboard', required: true, over, mounted: result.breadboard.mounted, powered: powered.length > 0,
      shared: powered.some((a) => a.rail), straight: powered.some((a) => !a.rail),
    });
    for (const r of result.breadboard.rails) {
      steps.push({
        key: `rail:${r.rail}+:${r.supply}`, kind: 'rail', rail: r.rail, side: '+', pin: r.supply,
        ...(r.pullUps.length ? { pullUps: r.pullUps } : {}), ...(r.header ? { header: r.header } : {}),
      });
      if (r.ground !== undefined) steps.push({ key: `rail:${r.rail}−:${r.ground}`, kind: 'rail', rail: r.rail, side: '−', pin: r.ground });
    }
    if (result.breadboard.bridge) steps.push({ key: 'bridge:3v3', kind: 'bridge', rail: '3v3' });
  } else if (powered.length) {
    steps.push({ key: 'breadboard', kind: 'breadboard', required: false });
  }

  // Wired modules, one wire per step
  for (const d of wired) {
    if (result.breadboard.mounted.includes(d.id)) steps.push({ key: `fit:${d.id}`, kind: 'fit', device: d.id });
    const order = (signalsOf(d, chosen.get(d.id)?.mode) ?? []).map((s) => s.id);
    const wires = [...wiresOf(d.id)].sort((a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || order.indexOf(a.signal) - order.indexOf(b.signal));
    wires.forEach((a, i) => {
      const side = a.rail ? (a.type === 'power' ? '+' : '−') : undefined;
      const where = a.rail ? `${a.rail}${side}` : String(a.pin);
      steps.push({
        // A wire with a pull-up has its own key, so a tick from before the resistor was added doesn't count
        key: `wire:${d.id}.${a.signal}:${where}${a.pullUp ? ':pull-up' : ''}`, kind: 'wire', device: d.id, signal: a.signal, label: a.label, devicePin: a.devicePin, type: a.type,
        ...(a.rail ? { rail: a.rail, side } : { pin: a.pin }),
        ...(a.gpio !== undefined ? { gpio: a.gpio } : {}),
        ...(a.pullUp ? { pullUp: a.pullUp } : {}),
        index: i + 1, count: wires.length,
      });
    });
    for (const c of connectorsOf(d.id).filter((x) => x.kind === 'usb')) {
      steps.push({ key: `usb:${d.id}`, kind: 'usb', device: d.id, connector: c.name });
    }
  }
  return steps;
}
