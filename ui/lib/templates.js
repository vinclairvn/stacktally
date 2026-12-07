// ---------- first-run setup: typical plans per group ----------
// One data file. Each template is a plan a person is likely to have, with a typical price in USD.
// The setup screen shows the price as typical (or converted through the user's own rates) and the user edits it to match the bill.
// id: short key (also the base of the record id); name: a brand name, or nameKey: a key in ui/i18n for a generic one ("Phone plan");
// cat: the plan category in the core (it decides the group); usd: typical price per charge; cycle: a plan cycle of the core;
// varies: a bill that changes every month (priceVaries); days: where the sample "next renewal" falls, counted from today.
// Domains have no templates: a domain needs its own name, so it is added on the Domains page.
export var TEMPLATES = {
  apps: [
    { id: 'netflix', name: 'Netflix', cat: 'saas', usd: 15.49, cycle: 'monthly', days: 27 },
    { id: 'spotify', name: 'Spotify', cat: 'saas', usd: 11.99, cycle: 'monthly', days: 14 },
    { id: 'youtube-premium', name: 'YouTube Premium', cat: 'saas', usd: 13.99, cycle: 'monthly', days: 19 },
    { id: 'icloud', name: 'iCloud+', cat: 'saas', usd: 2.99, cycle: 'monthly', days: 9 },
    { id: 'google-one', name: 'Google One', cat: 'saas', usd: 1.99, cycle: 'monthly', days: 22 },
    { id: 'microsoft-365', name: 'Microsoft 365', cat: 'saas', usd: 99.99, cycle: 'yearly', days: 120 }
  ],
  ai: [
    { id: 'chatgpt-plus', name: 'ChatGPT Plus', cat: 'ai', usd: 20, cycle: 'monthly', days: 12 },
    { id: 'claude-pro', name: 'Claude Pro', cat: 'ai', usd: 20, cycle: 'monthly', days: 16 },
    { id: 'gemini', name: 'Google AI Pro', cat: 'ai', usd: 19.99, cycle: 'monthly', days: 21 },
    { id: 'perplexity-pro', name: 'Perplexity Pro', cat: 'ai', usd: 20, cycle: 'monthly', days: 25 }
  ],
  bills: [
    { id: 'phone', nameKey: 'tpl.phone', cat: 'bill', usd: 25, cycle: 'monthly', days: 8 },
    { id: 'internet', nameKey: 'tpl.internet', cat: 'bill', usd: 30, cycle: 'monthly', days: 11 },
    { id: 'electricity', nameKey: 'tpl.electricity', cat: 'bill', usd: 60, cycle: 'monthly', days: 13, varies: true },
    { id: 'water', nameKey: 'tpl.water', cat: 'bill', usd: 15, cycle: 'monthly', days: 17, varies: true }
  ],
  insurance: [
    { id: 'health-insurance', nameKey: 'tpl.health_ins', cat: 'insurance', usd: 120, cycle: 'monthly', days: 18 },
    { id: 'car-insurance', nameKey: 'tpl.car_ins', cat: 'insurance', usd: 1100, cycle: 'yearly', days: 150 },
    { id: 'home-insurance', nameKey: 'tpl.home_ins', cat: 'insurance', usd: 450, cycle: 'yearly', days: 200 }
  ],
  memberships: [
    { id: 'gym', nameKey: 'tpl.gym', cat: 'membership', usd: 40, cycle: 'monthly', days: 3 },
    { id: 'club', nameKey: 'tpl.club', cat: 'membership', usd: 60, cycle: 'yearly', days: 90 }
  ],
  loans: [
    { id: 'phone-installment', nameKey: 'tpl.phone_loan', cat: 'loan', usd: 45, cycle: 'monthly', days: 10 },
    { id: 'car-loan', nameKey: 'tpl.car_loan', cat: 'loan', usd: 350, cycle: 'monthly', days: 5 }
  ]
};
// The groups that offer templates, in the order of the core's group list.
export function templateGroups(groups) { return groups.filter(function (g) { return TEMPLATES[g] && TEMPLATES[g].length; }); }
// Every template of the groups given, as [{ group, items }]; a group with no templates (domains, a group of the user's own) is left out.
export function templatesFor(groups) { return templateGroups(groups).map(function (g) { return { group: g, items: TEMPLATES[g] }; }); }
export function findTemplate(id) {
  var out = null;
  Object.keys(TEMPLATES).forEach(function (g) { TEMPLATES[g].forEach(function (x) { if (x.id === id) out = Object.assign({ group: g }, x); }); });
  return out;
}
