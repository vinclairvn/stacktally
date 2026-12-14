// ---------- illustrations: one picture per place in assets/illustrations/, each on its own teal ground, so the same file fits light and dark ----------
const SIZE = { welcome: [960, 1200], 'getting-started': [252, 252] };
export function ill(name) {
  const [w, hh] = SIZE[name] || [660, 495];
  return '<img class="ill ill-' + name + '" src="assets/illustrations/' + name + '.webp" width="' + w + '" height="' + hh + '" alt="" decoding="sync">';
}
