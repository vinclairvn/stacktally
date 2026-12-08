// ---------- B7b: the date groups of the Upcoming charges list on Today (pure: no DOM) ----------
// Weeks run Monday to Sunday. A charge is in "week" when it falls in the current week, in "next_week" in the week after, then "month" = later
// the same calendar month, "next_month" = the month after, "later" = anything further. Overdue charges come first, in their own group.
export var DATE_GROUPS = ['overdue', 'week', 'next_week', 'month', 'next_month', 'later'];
function dayIndex(ms, today) { var p = core.vn(ms); return Math.round((core.fromVN(p.y, p.m, p.d) - today) / core.DAY); }
// which group one event belongs to (kind 'overdue' always goes to the first)
export function dateGroupKey(e, nowMs) {
  if (e.kind === 'overdue') return 'overdue';
  var p0 = core.vn(nowMs), today = core.fromVN(p0.y, p0.m, p0.d), idx = dayIndex(e.at, today), toSunday = (7 - p0.wd) % 7;
  if (idx <= toSunday) return 'week';
  if (idx <= toSunday + 7) return 'next_week';
  var p = core.vn(e.at), months = (p.y - p0.y) * 12 + p.m - p0.m;
  return months <= 0 ? 'month' : months === 1 ? 'next_month' : 'later';
}
// events (already in date order) -> [{ key, items }] in the fixed order above, empty groups left out; each group keeps the order of its items
export function dateGroups(events, nowMs) {
  var by = {};
  events.forEach(function (e) { var k = dateGroupKey(e, nowMs); (by[k] = by[k] || []).push(e); });
  return DATE_GROUPS.filter(function (k) { return by[k]; }).map(function (k) { return { key: k, items: by[k] }; });
}
