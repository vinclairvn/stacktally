// ---------- first-run setup: typical plans per group ----------
// One data file. Each template is a plan a person is likely to have, with a typical price in USD. About 80 of them: the ones marked top:true are the
// tiles of the setup screen (3 or 6 per group, so that every row of three is full); the rest are found by typing in the search box above the tiles.
// The setup screen shows the price as typical (or converted through the user's own rates) and the user edits it to match the bill.
// id: short key (also the base of the record id); name: a brand name, or nameKey: a key in ui/i18n for a generic one ("Phone plan");
// cat: the plan category in the core (it decides the group); usd: typical price per charge; cycle: a plan cycle of the core;
// varies: a bill that changes every month (priceVaries); days: where the sample "next renewal" falls, counted from today;
// logo: the slug of the brand logo in assets/logos (a missing file falls back to a letter tile); a generic plan has no logo.
// Domains have no templates: a domain needs its own name, so it is added on the Domains page.
export var TEMPLATES = {
  apps: [
    { id: 'netflix', name: 'Netflix', cat: 'saas', usd: 15.49, cycle: 'monthly', days: 27, logo: 'netflix', top: true },
    { id: 'spotify', name: 'Spotify', cat: 'saas', usd: 11.99, cycle: 'monthly', days: 14, logo: 'spotify', top: true },
    { id: 'youtube-premium', name: 'YouTube Premium', cat: 'saas', usd: 13.99, cycle: 'monthly', days: 19, logo: 'youtube', top: true },
    { id: 'icloud', name: 'iCloud+', cat: 'saas', usd: 2.99, cycle: 'monthly', days: 9, logo: 'icloud', top: true },
    { id: 'google-one', name: 'Google One', cat: 'saas', usd: 1.99, cycle: 'monthly', days: 22, logo: 'google', top: true },
    { id: 'microsoft-365', name: 'Microsoft 365', cat: 'saas', usd: 99.99, cycle: 'yearly', days: 120, logo: 'microsoft', top: true },
    { id: 'disney-plus', name: 'Disney+', cat: 'saas', usd: 13.99, cycle: 'monthly', days: 6, logo: 'disneyplus' },
    { id: 'amazon-prime', name: 'Amazon Prime', cat: 'saas', usd: 14.99, cycle: 'monthly', days: 23, logo: 'amazonprime' },
    { id: 'apple-music', name: 'Apple Music', cat: 'saas', usd: 10.99, cycle: 'monthly', days: 11, logo: 'applemusic' },
    { id: 'apple-tv', name: 'Apple TV+', cat: 'saas', usd: 9.99, cycle: 'monthly', days: 17, logo: 'appletv' },
    { id: 'apple-one', name: 'Apple One', cat: 'saas', usd: 19.95, cycle: 'monthly', days: 13, logo: 'apple' },
    { id: 'hbo-max', name: 'Max (HBO)', cat: 'saas', usd: 16.99, cycle: 'monthly', days: 20, logo: 'hbomax' },
    { id: 'hulu', name: 'Hulu', cat: 'saas', usd: 9.99, cycle: 'monthly', days: 8, logo: 'hulu' },
    { id: 'paramount-plus', name: 'Paramount+', cat: 'saas', usd: 8.99, cycle: 'monthly', days: 24, logo: 'paramount' },
    { id: 'audible', name: 'Audible', cat: 'saas', usd: 14.95, cycle: 'monthly', days: 26, logo: 'audible' },
    { id: 'kindle-unlimited', name: 'Kindle Unlimited', cat: 'saas', usd: 11.99, cycle: 'monthly', days: 21, logo: 'kindle' },
    { id: 'xbox-game-pass', name: 'Xbox Game Pass', cat: 'saas', usd: 16.49, cycle: 'monthly', days: 7, logo: 'xbox' },
    { id: 'playstation-plus', name: 'PlayStation Plus', cat: 'saas', usd: 9.99, cycle: 'monthly', days: 12, logo: 'playstation' },
    { id: 'nintendo-online', name: 'Nintendo Switch Online', cat: 'saas', usd: 19.99, cycle: 'yearly', days: 140, logo: 'nintendo' },
    { id: 'notion', name: 'Notion', cat: 'saas', usd: 10, cycle: 'monthly', days: 10, logo: 'notion' },
    { id: 'canva', name: 'Canva Pro', cat: 'saas', usd: 15, cycle: 'monthly', days: 16, logo: 'canva' },
    { id: 'adobe-cc', name: 'Adobe Creative Cloud', cat: 'saas', usd: 59.99, cycle: 'monthly', days: 4, logo: 'adobe' },
    { id: 'figma', name: 'Figma', cat: 'saas', usd: 15, cycle: 'monthly', days: 25, logo: 'figma' },
    { id: 'dropbox', name: 'Dropbox', cat: 'saas', usd: 11.99, cycle: 'monthly', days: 9, logo: 'dropbox' },
    { id: 'github', name: 'GitHub Pro', cat: 'saas', usd: 4, cycle: 'monthly', days: 19, logo: 'github' },
    { id: 'slack', name: 'Slack', cat: 'saas', usd: 8.75, cycle: 'monthly', days: 22, logo: 'slack' },
    { id: 'zoom', name: 'Zoom', cat: 'saas', usd: 15.99, cycle: 'monthly', days: 14, logo: 'zoom' },
    { id: 'google-workspace', name: 'Google Workspace', cat: 'saas', usd: 7, cycle: 'monthly', days: 3, logo: 'google' },
    { id: 'todoist', name: 'Todoist', cat: 'saas', usd: 4, cycle: 'monthly', days: 28, logo: 'todoist' },
    { id: 'linear', name: 'Linear', cat: 'saas', usd: 10, cycle: 'monthly', days: 11, logo: 'linear' },
    { id: 'grammarly', name: 'Grammarly', cat: 'saas', usd: 12, cycle: 'monthly', days: 17, logo: 'grammarly' },
    { id: 'duolingo', name: 'Duolingo Super', cat: 'saas', usd: 12.99, cycle: 'monthly', days: 8, logo: 'duolingo' },
    { id: '1password', name: '1Password', cat: 'saas', usd: 2.99, cycle: 'monthly', days: 20, logo: '1password' },
    { id: 'bitwarden', name: 'Bitwarden Premium', cat: 'saas', usd: 10, cycle: 'yearly', days: 210, logo: 'bitwarden' },
    { id: 'nordvpn', name: 'NordVPN', cat: 'saas', usd: 12.99, cycle: 'monthly', days: 13, logo: 'nordvpn' },
    { id: 'expressvpn', name: 'ExpressVPN', cat: 'saas', usd: 12.95, cycle: 'monthly', days: 23, logo: 'expressvpn' },
    { id: 'headspace', name: 'Headspace', cat: 'saas', usd: 12.99, cycle: 'monthly', days: 15, logo: 'headspace' },
    { id: 'calm', name: 'Calm', cat: 'saas', usd: 69.99, cycle: 'yearly', days: 175, logo: 'calm' },
    { id: 'strava', name: 'Strava', cat: 'saas', usd: 11.99, cycle: 'monthly', days: 26, logo: 'strava' },
    { id: 'nyt', name: 'The New York Times', cat: 'saas', usd: 17, cycle: 'monthly', days: 18, logo: 'nytimes' }
  ],
  ai: [
    { id: 'chatgpt-plus', name: 'ChatGPT Plus', cat: 'ai', usd: 20, cycle: 'monthly', days: 12, logo: 'openai', top: true },
    { id: 'claude-pro', name: 'Claude Pro', cat: 'ai', usd: 20, cycle: 'monthly', days: 16, logo: 'anthropic', top: true },
    { id: 'gemini', name: 'Google AI Pro', cat: 'ai', usd: 19.99, cycle: 'monthly', days: 21, logo: 'googlegemini', top: true },
    { id: 'perplexity-pro', name: 'Perplexity Pro', cat: 'ai', usd: 20, cycle: 'monthly', days: 25, logo: 'perplexity', top: true },
    { id: 'chatgpt-pro', name: 'ChatGPT Pro', cat: 'ai', usd: 200, cycle: 'monthly', days: 9, logo: 'openai' },
    { id: 'claude-max', name: 'Claude Max', cat: 'ai', usd: 100, cycle: 'monthly', days: 18, logo: 'anthropic' },
    { id: 'supergrok', name: 'SuperGrok', cat: 'ai', usd: 30, cycle: 'monthly', days: 7, logo: 'grok' },
    { id: 'github-copilot', name: 'GitHub Copilot', cat: 'ai', usd: 10, cycle: 'monthly', days: 14, logo: 'github', top: true },
    { id: 'cursor', name: 'Cursor Pro', cat: 'ai', usd: 20, cycle: 'monthly', days: 5, logo: 'cursor' },
    { id: 'copilot-pro', name: 'Microsoft Copilot Pro', cat: 'ai', usd: 20, cycle: 'monthly', days: 23, logo: 'microsoft' },
    { id: 'mistral-pro', name: 'Le Chat Pro', cat: 'ai', usd: 14.99, cycle: 'monthly', days: 11, logo: 'mistral' },
    { id: 'midjourney', name: 'Midjourney', cat: 'ai', usd: 10, cycle: 'monthly', days: 19, logo: 'midjourney' },
    { id: 'runway', name: 'Runway', cat: 'ai', usd: 15, cycle: 'monthly', days: 27, logo: 'runway' },
    { id: 'ideogram', name: 'Ideogram Plus', cat: 'ai', usd: 7, cycle: 'monthly', days: 6, logo: 'ideogram' },
    { id: 'elevenlabs', name: 'ElevenLabs', cat: 'ai', usd: 5, cycle: 'monthly', days: 15, logo: 'elevenlabs', top: true },
    { id: 'suno', name: 'Suno Pro', cat: 'ai', usd: 10, cycle: 'monthly', days: 22, logo: 'suno' }
  ],
  bills: [
    { id: 'phone', nameKey: 'tpl.phone', cat: 'bill', usd: 25, cycle: 'monthly', days: 8, top: true },
    { id: 'internet', nameKey: 'tpl.internet', cat: 'bill', usd: 30, cycle: 'monthly', days: 11, top: true },
    { id: 'electricity', nameKey: 'tpl.electricity', cat: 'bill', usd: 60, cycle: 'monthly', days: 13, varies: true, top: true },
    { id: 'water', nameKey: 'tpl.water', cat: 'bill', usd: 15, cycle: 'monthly', days: 17, varies: true, top: true },
    { id: 'gas', nameKey: 'tpl.gas', cat: 'bill', usd: 25, cycle: 'monthly', days: 15, varies: true, top: true },
    { id: 'rent', nameKey: 'tpl.rent', cat: 'bill', usd: 800, cycle: 'monthly', days: 2, top: true },
    { id: 'cable-tv', nameKey: 'tpl.cable', cat: 'bill', usd: 40, cycle: 'monthly', days: 19 },
    { id: 'waste', nameKey: 'tpl.waste', cat: 'bill', usd: 12, cycle: 'monthly', days: 21 }
  ],
  insurance: [
    { id: 'health-insurance', nameKey: 'tpl.health_ins', cat: 'insurance', usd: 120, cycle: 'monthly', days: 18, top: true },
    { id: 'car-insurance', nameKey: 'tpl.car_ins', cat: 'insurance', usd: 1100, cycle: 'yearly', days: 150, top: true },
    { id: 'home-insurance', nameKey: 'tpl.home_ins', cat: 'insurance', usd: 450, cycle: 'yearly', days: 200, top: true },
    { id: 'life-insurance', nameKey: 'tpl.life_ins', cat: 'insurance', usd: 40, cycle: 'monthly', days: 14 },
    { id: 'travel-insurance', nameKey: 'tpl.travel_ins', cat: 'insurance', usd: 120, cycle: 'yearly', days: 240 },
    { id: 'pet-insurance', nameKey: 'tpl.pet_ins', cat: 'insurance', usd: 30, cycle: 'monthly', days: 9 },
    { id: 'phone-insurance', nameKey: 'tpl.phone_ins', cat: 'insurance', usd: 10, cycle: 'monthly', days: 22 }
  ],
  memberships: [
    { id: 'gym', nameKey: 'tpl.gym', cat: 'membership', usd: 40, cycle: 'monthly', days: 3, top: true },
    { id: 'club', nameKey: 'tpl.club', cat: 'membership', usd: 60, cycle: 'yearly', days: 90, top: true },
    { id: 'yoga', nameKey: 'tpl.yoga', cat: 'membership', usd: 60, cycle: 'monthly', days: 12, top: true },
    { id: 'coworking', nameKey: 'tpl.coworking', cat: 'membership', usd: 150, cycle: 'monthly', days: 6 },
    { id: 'costco', name: 'Costco', cat: 'membership', usd: 65, cycle: 'yearly', days: 180, logo: 'costco' }
  ],
  loans: [
    { id: 'phone-installment', nameKey: 'tpl.phone_loan', cat: 'loan', usd: 45, cycle: 'monthly', days: 10, top: true },
    { id: 'car-loan', nameKey: 'tpl.car_loan', cat: 'loan', usd: 350, cycle: 'monthly', days: 5, top: true },
    { id: 'mortgage', nameKey: 'tpl.mortgage', cat: 'loan', usd: 1200, cycle: 'monthly', days: 1, top: true },
    { id: 'student-loan', nameKey: 'tpl.student_loan', cat: 'loan', usd: 300, cycle: 'monthly', days: 16 },
    { id: 'personal-loan', nameKey: 'tpl.personal_loan', cat: 'loan', usd: 200, cycle: 'monthly', days: 20 }
  ]
};
// the category a plan typed by hand gets in each group (a group of the user's own has none: the plan is "other" there)
export var GROUP_CAT = { apps: 'saas', ai: 'ai', bills: 'bill', insurance: 'insurance', memberships: 'membership', loans: 'loan' };
// The groups that offer templates, in the order of the core's group list.
export function templateGroups(groups) { return groups.filter(function (g) { return TEMPLATES[g] && TEMPLATES[g].length; }); }
// Every template of the groups given, as [{ group, items }]; a group with no templates (domains, a group of the user's own) is left out.
export function templatesFor(groups) { return templateGroups(groups).map(function (g) { return { group: g, items: TEMPLATES[g] }; }); }
export function findTemplate(id) {
  var out = null;
  Object.keys(TEMPLATES).forEach(function (g) { TEMPLATES[g].forEach(function (x) { if (x.id === id) out = Object.assign({ group: g }, x); }); });
  return out;
}
// The tiles of a group: its 3 or 6 most common templates. The rest are found by typing in the search box.
// the brand logo slug of the template whose brand name is `name` (case and accents ignored); null when there is none
export function logoFor(name) {
  var n = fold(name), out = null; if (!n) return null;
  Object.keys(TEMPLATES).forEach(function (g) { TEMPLATES[g].forEach(function (x) { if (!out && x.logo && x.name && fold(x.name) === n) out = x.logo; }); });
  return out;
}
export function topOf(g) { return (TEMPLATES[g] || []).filter(function (x) { return x.top; }); }
// text for a search: lower case, no accents, and the Vietnamese d with a bar as a plain d
var MARKS = new RegExp('[' + String.fromCharCode(0x300) + '-' + String.fromCharCode(0x36f) + ']', 'g'), D_BAR = new RegExp(String.fromCharCode(0x111), 'g');
export function fold(s) { return String(s || '').toLowerCase().normalize('NFD').replace(MARKS, '').replace(D_BAR, 'd').replace(/\s+/g, ' ').trim(); }
// The suggestions for what was typed: every template of the groups given whose name (in the language of nameOf) starts with the text, then starts a word with it,
// then contains it. Names that read the same go in catalog order. nameOf(tpl) gives the name shown. Returns [{ group, tpl, name }], at most `max`.
export function searchTemplates(q, groups, nameOf, max) {
  var f = fold(q); if (!f) return [];
  var hits = [];
  groups.forEach(function (g, gi) {
    (TEMPLATES[g] || []).forEach(function (x, xi) {
      var name = nameOf(x), n = fold(name), at = n.indexOf(f), rank;
      if (at < 0) return;
      rank = at === 0 ? 0 : n.charAt(at - 1) === ' ' ? 1 : 2;
      hits.push({ group: g, tpl: x, name: name, rank: rank, ord: gi * 1000 + xi });
    });
  });
  hits.sort(function (a, b) { return a.rank - b.rank || a.ord - b.ord; });
  return hits.slice(0, max || 8).map(function (x) { return { group: x.group, tpl: Object.assign({ group: x.group }, x.tpl), name: x.name }; });
}
// the names a name field can offer as it is typed (the "Add plan" form): every template name, once
export function templateNames(nameOf) {
  var seen = {}, out = [];
  Object.keys(TEMPLATES).forEach(function (g) { TEMPLATES[g].forEach(function (x) { var n = nameOf(x); if (n && !seen[n]) { seen[n] = 1; out.push(n); } }); });
  return out;
}
