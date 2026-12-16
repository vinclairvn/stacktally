import { h, ic } from './dom.js';
import { t } from './i18n.js';
import { S } from '../state.js';

// ---------- what the user tracks: the groups in force (core.trackingOf) and how each one looks ----------
// One icon per group, the same in the settings tiles, the sidebar and the Plans filter chips.
export var GROUP_IC = { apps: 'grid', ai: 'ai', domains: 'domains', bills: 'receipt', insurance: 'shield', memberships: 'users', loans: 'landmark' };
export var CUSTOM_IC = 'tag';
var memo = null;
export function tracking() { if (!memo || memo.db !== S.db) memo = { db: S.db, v: core.trackingOf(S.db) }; return memo.v; }
export function groupOn(g) { return tracking().groups.indexOf(g) >= 0; }
export function customGroup(id) { return tracking().custom.find(function (c) { return c.id === id; }) || null; }
export function groupIcon(g) { return GROUP_IC[g] || CUSTOM_IC; }
// the short name (sidebar, chips) and the full name (settings tiles) of a group id
export function groupName(g) { var c = customGroup(g); return c ? c.name : t('trk.s.' + g); }
export function groupFull(g) { var c = customGroup(g); return c ? c.name : t('trk.' + g); }
// the one page that lists the plans of a group; a group that is switched off has none, so its link leads to the switch
export function groupHref(g) { return !groupOn(g) ? '#/settings/track' : g === 'ai' || g === 'domains' ? '#/' + g : '#/subs/' + g; }
// the groups that are on, in a fixed order: built-in groups first, then the custom ones as they were added
export function groupsOn() { var tr = tracking(); return core.TRACK_GROUPS.filter(function (g) { return tr.groups.indexOf(g) >= 0; }).concat(tr.custom.filter(function (c) { return tr.groups.indexOf(c.id) >= 0; }).map(function (c) { return c.id; })); }
export function groupsOff() { var tr = tracking(); return core.TRACK_GROUPS.concat(tr.custom.map(function (c) { return c.id; })).filter(function (g) { return tr.groups.indexOf(g) < 0; }); }
// does a plan belong to this group (a custom group by groupId, else by its category)
export function inGroup(s, g) { return core.groupOfPlan(s) === g; }
// the colour of each group (tokens --g-<tone>-ink/-soft/-solid in app.css; a custom group has no hue of its own) ----------
export var GROUP_TONE = { apps: 'apps', ai: 'ai', domains: 'domains', bills: 'bills', insurance: 'insurance', memberships: 'memberships', loans: 'loans' };
export var CUSTOM_TONE = 'custom';
export function groupTone(g) { return GROUP_TONE[g] || CUSTOM_TONE; }
// the group a record sits in: a plan by core.groupOfPlan, a domain (and its website or hosting) in "domains"
export function groupOfRecord(c, r) { return c === 'subscriptions' ? core.groupOfPlan(r) : 'domains'; }
// accent pieces: the class gives --gi (ink), --gs (soft) and --gx (solid) to the element that wears it
export function groupTile(g, cls) { return '<span class="gtile g-' + groupTone(g) + (cls ? ' ' + cls : '') + '">' + ic(groupIcon(g)) + '</span>'; }
export function groupChip(g) { return '<span class="chip gchip g-' + groupTone(g) + '" title="' + h(groupFull(g)) + '">' + ic(groupIcon(g)) + '<span>' + h(groupName(g)) + '</span></span>'; }
