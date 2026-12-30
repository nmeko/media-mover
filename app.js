{
const $ = id => document.getElementById(id);
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const EXT = {
  photo: 'jpg jpeg png gif webp heic heif avif bmp tif tiff dng cr2 cr3 nef arw',
  video: 'mp4 mov m4v webm avi mkv 3gp mts',
  song: 'mp3 m4a flac wav aac ogg opus aiff wma'
};
const KIND = Object.create(null); for (const k in EXT) for (const x of EXT[k].split(' ')) KIND[x] = k;
const NAMES = { photo: 'Photos', video: 'Videos', song: 'Songs and audio' };
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', heic: 'image/heic', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg', aac: 'audio/aac' };
const TYPES = { 'video/quicktime': 'mov', 'image/heif': 'heif', 'video/3gpp': '3gp', 'image/tiff': 'tif', 'audio/x-m4a': 'm4a', 'audio/mp3': 'mp3', 'audio/x-wav': 'wav', 'video/x-matroska': 'mkv', 'application/zip': 'zip', 'application/x-zip-compressed': 'zip' };
const realDate = d => d instanceof Date && d > -2e12 && d < 4e12 ? d : null;
const base = p => p.slice(p.lastIndexOf('/') + 1);
const ext = p => /\.([^./]+)$/.exec(p)?.[1].toLowerCase() || '';
const n = x => x.toLocaleString();
const plural = (x, w) => `${n(x)} ${w}${x === 1 ? '' : 's'}`;
const size = b => b < 1e3 ? b + ' B' : b < 1e6 ? (b / 1e3).toFixed(0) + ' KB' : b < 1e9 ? (b / 1e6).toFixed(1) + ' MB' : (b / 1e9).toFixed(2) + ' GB';
const say = t => $('status').textContent = t;
const YOURS = 'Your files';

let items = [], playlists = [], links = [], view = [], shown = 0, undoStack = [], nextId = 1;
const meta = new Map(), tiles = new Map(), byId = new Map();
if (window.zip) zip.configure({ useWebWorkers: false });

/* ---------- Reading what was added ---------- */
function sourceOf(p) {
  if (/your_facebook_activity|(^|\/)facebook-/i.test(p)) return 'Facebook';
  if (/your_instagram_activity|(^|\/)instagram-/i.test(p)) return 'Instagram';
  if (/memories_history\.json|(^|\/)mydata~|(^|\/)chat_media\//i.test(p)) return 'Snapchat';
  if (/tiktok/i.test(p)) return 'TikTok';
  if (/whatsapp|(^|\/)_chat\.txt$|-WA\d{4}\./i.test(p)) return 'WhatsApp';
  if (/(^|\/)Takeout\/|(^|\/)Google Photos\//i.test(p)) return 'Google Photos';
  return null;
}
function nameDate(name) {
  const m = /(?:^|\D)((?:19|20)\d\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?!\d)/.exec(name);
  return m ? new Date(+m[1], m[2] - 1, +m[3], 12) : null;
}
// Exports list dates by a path that may lack the leading folders, so try ever-shorter tails.
function metaDate(path) {
  for (let p = path; ; p = p.slice(p.indexOf('/') + 1)) {
    if (meta.has(p)) return meta.get(p);
    if (!p.includes('/')) return null;
  }
}
function readJson(path, data) {
  const dir = path.slice(0, path.lastIndexOf('/') + 1);
  const track = (title, artist, album) => ({ title: String(title || ''), artist: String(artist || ''), album: String(album || ''), isrc: '' });
  if (/^Playlist\d*\.json$/i.test(base(path)) && Array.isArray(data?.playlists)) {
    for (const p of data.playlists) addPlaylist(String(p.name || 'Playlist'), (p.items || []).filter(i => i.track).map(i => track(i.track.trackName, i.track.artistName, i.track.albumName)));
    return;
  }
  if (/^YourLibrary\.json$/i.test(base(path)) && Array.isArray(data?.tracks)) return addPlaylist('Liked songs', data.tracks.map(t => track(t.track, t.artist, t.album)));
  const tiktok = sourceOf(path) === 'TikTok' || !!(data?.Video || data?.Post);
  const walk = (o, trail) => {
    if (!o || typeof o !== 'object') return;
    const ts = o.creation_timestamp;
    if (typeof o.uri === 'string' && ts > 0) { const d = realDate(new Date(ts * 1000)); if (d) meta.set(o.uri, d); }
    if (typeof o.title === 'string' && +o.photoTakenTime?.timestamp) { const d = realDate(new Date(o.photoTakenTime.timestamp * 1000)); if (d) meta.set(dir + o.title, d); }
    if (tiktok && /VideoList|Posts?\b/i.test(trail) && !/favou?rite|like|brows|watch|repost/i.test(trail)) {
      const url = o.Link || o.link;
      if (typeof url === 'string' && /^https:\/\//.test(url)) links.push({ url, date: String(o.Date || o.date || '') });
    }
    for (const k in o) walk(o[k], Array.isArray(o) ? trail : trail + '.' + k);
  };
  walk(data, '');
}
// The camera writes its date as plain text near the start of the photo; edits add later ones, so take the earliest.
async function takenDate(file) {
  const text = new TextDecoder('latin1').decode(await file.slice(0, 131072).arrayBuffer());
  const all = [...text.matchAll(/((?:19|20)\d\d):(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):([0-5]\d):([0-5]\d)/g)].map(m => +new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  return all.length ? new Date(Math.min(...all)) : null;
}
async function unzip(blob, label) {
  const entries = await new zip.ZipReader(new zip.BlobReader(blob)).getEntries();
  const src = sourceOf(label) || entries.reduce((s, e) => s || sourceOf(e.filename), null);
  return entries.filter(e => !e.directory).map(e => ({
    path: e.filename.replace(/\\/g, '/'), size: e.uncompressedSize, date: e.lastModDate, crc: e.signature >>> 0 || undefined, src,
    get: () => e.getData(new zip.BlobWriter(MIME[ext(e.filename)] || ''), { checkSignature: true })
  }));
}
// Some phones hand over photos with no .jpg on the name, so use the type the device reports.
const typedExt = t => { const x = TYPES[t] || Object.keys(MIME).find(k => MIME[k] === t); return x ? '.' + x : ''; };
let adding = Promise.resolve();
const add = files => adding = adding.then(() => addNow(files)).catch(e => say('Could not read that: ' + (e?.message || e)));
async function addNow(files) {
  if (!files.length) return;
  say(`Reading ${plural(files.length, 'file')}…`);
  const problems = [], all = [], before = items.length, listsBefore = playlists.length;
  for (const { file, path: given } of files) {
    const path = KIND[ext(given)] || /^(zip|csv|m3u8?|json|m4p)$/.test(ext(given)) ? given : given + typedExt(file.type);
    if (ext(path) === 'zip') {
      try { for (const f of await unzip(file, path)) all.push(f); } catch (e) { problems.push(`${base(path)} could not be opened`); }
    } else all.push({ path, size: file.size, date: new Date(file.lastModified), src: null, file, get: async () => file });
  }
  let skipped = 0, locked = 0;
  const known = new Set(items.map(i => [i.path, i.size, i.stamp].join('|')));
  for (const f of all) {
    const name = base(f.path), x = ext(name);
    if (/(^|\/)__MACOSX\/|^\._/.test(f.path) || name.startsWith('.')) continue;
    const src = f.src || sourceOf(f.path);
    if (KIND[x]) {
      const stamp = f.crc ?? +f.date, key = [f.path, f.size, stamp].join('|');
      if (known.has(key)) continue;
      known.add(key);
      const it = { id: nextId++, name, path: f.path, dir: f.path.split('/').slice(0, -1).pop() || '', size: f.size, stamp, crc: f.crc, kind: KIND[x], src: src || YOURS, fileDate: realDate(f.date) || new Date(), file: f.file, get: f.get, sel: true,
        chat: /messages\/|chat_media\/|WhatsApp/i.test(f.path) || src === 'WhatsApp', shot: /screen.?shot|screen.?rec|captura/i.test(f.path) };
      items.push(it); byId.set(it.id, it);
    } else if (/^(m3u8?|csv)$/.test(x) || (x === 'txt' && !src && f.size < 2e6) || (x === 'json' && (src || /^(Playlist\d*|YourLibrary)\.json$/i.test(name)))) {
      if (f.size > 1e8) { problems.push(`${name} is too large to read`); continue; }
      try {
        const text = await (await f.get()).text();
        if (x === 'json') readJson(f.path, JSON.parse(text)); else if (x === 'txt') { if (!readText(name, text)) skipped++; } else readList(name, text);
      } catch (e) { problems.push(`${name} could not be read`); }
    } else if (/^(tgz|gz|rar|7z|tar)$/.test(x)) problems.push(`${name} is a type of archive this can't open. Ask for a zip, or unpack it and add the folder`);
    else { if (x === 'm4p') locked++; else skipped++; }
  }
  for (const i of items) i.date = metaDate(i.path) || nameDate(i.name);
  const undated = items.filter(i => !i.date && i.taken === undefined && i.file && i.kind === 'photo');
  for (let k = 0; k < undated.length; k += 50) {
    say(`Reading photo dates, ${n(k)} of ${n(undated.length)}…`);
    await Promise.all(undated.slice(k, k + 50).map(async i => { i.taken = await takenDate(i.file).catch(() => null); }));
  }
  for (const i of items) i.date ||= i.taken || i.fileDate;
  items.sort((a, b) => b.date - a.date);
  links = [...new Map(links.map(l => [l.url, l])).values()];
  await markDuplicates();
  for (const p of playlists) for (const t of p.tracks) if (!t.chosen) matchTrack(t);
  const count = items.length - before, newLists = playlists.length - listsBefore;
  const notes = [count ? `Added ${plural(count, 'item')}, all selected.` : newLists ? `Added ${plural(newLists, 'playlist')}.` : 'Nothing new to add.'];
  if (skipped) notes.push(`${plural(skipped, 'other file')} left out.`);
  if (locked) notes.push(`${plural(locked, 'song')} locked to Apple Music can't be copied.`);
  if (problems.length) notes.push(problems.slice(0, 3).join('; ') + '.');
  say(notes.join(' '));
  refresh();
}
const TABLE = new Uint32Array(256).map((_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? 0xEDB88320 ^ (i >>> 1) : i >>> 1; return i; });
async function crcOf(blob) {
  let c = -1;
  for (let at = 0; at < blob.size; at += 4194304) for (const b of new Uint8Array(await blob.slice(at, at + 4194304).arrayBuffer())) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
// A copy is written whole or not at all, so size and both ends settle it without reading gigabytes back from a slow stick.
async function sameFile(a, b) {
  if (a.size !== b.size) return false;
  for (const at of [0, Math.max(0, a.size - 65536)]) { const [x, y] = await Promise.all([a, b].map(async f => new Uint8Array(await f.slice(at, at + 65536).arrayBuffer()))); if (x.some((v, k) => v !== y[k])) return false; }
  return true;
}
async function markDuplicates() {
  const sizes = new Map(), seen = new Set();
  for (const i of items) sizes.set(i.size, (sizes.get(i.size) || 0) + 1);
  for (const i of [...items].sort((a, b) => a.id - b.id)) {
    i.dup = false;
    if (sizes.get(i.size) < 2) continue;
    try { i.crc ??= await crcOf(await i.get()); } catch { continue; }
    const key = i.size + ':' + i.crc;
    i.dup = seen.has(key); seen.add(key);
  }
}

/* ---------- Playlists ---------- */
function parseCsv(text) {
  const head = text.slice(0, text.search(/\r?\n|$/)), sep = ['\t', ';', ','].find(s => head.includes(s)) || ',';
  const rows = [[]]; let cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && !cell) q = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter(r => r.some(c => c.trim()));
}
const songLines = (text, songFirst) => text.replace(/^\uFEFF/, '').split(/\r?\n/).map(l => l.trim().replace(/^\d+[.)]\s+/, '')).filter(Boolean).map(l => {
  const [, a, b] = (songFirst ? /^(.+)\s+[-\u2013\u2014]\s+(.+)$/ : /^(.+?)\s+[-\u2013\u2014]\s+(.+)$/).exec(l) || [, '', l];
  return { title: songFirst && a ? a : b, artist: songFirst && a ? b : a, album: '', isrc: '' };
});
// A folder can hold any .txt, so only take one that is nearly all "Artist - Song" lines.
function readText(name, text) {
  const tracks = songLines(text), ok = tracks.length && tracks.filter(t => t.artist).length >= tracks.length * .8;
  if (ok) addPlaylist(name.replace(/\.[^.]+$/, ''), tracks);
  return ok;
}
function readList(name, text) {
  text = text.replace(/^\uFEFF/, '');
  const title = name.replace(/\.[^.]+$/, '');
  if (/^m3u/.test(ext(name))) {
    const tracks = []; let info = '';
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith('#EXTINF')) info = line.slice(line.indexOf(',') + 1).trim();
      else if (line.trim() && !line.startsWith('#')) {
        const file = base(line.trim().replace(/\\/g, '/')), label = info || file.replace(/\.[^.]+$/, ''), cut = label.indexOf(' - ');
        tracks.push({ title: cut < 0 ? label : label.slice(cut + 3), artist: cut < 0 ? '' : label.slice(0, cut), album: '', isrc: '', file }); info = '';
      }
    }
    return addPlaylist(title, tracks);
  }
  const rows = parseCsv(text), head = rows[0].map(c => c.trim().toLowerCase()), col = re => head.findIndex(c => re.test(c));
  const t = col(/^(track|song)?[ _]?(name|title)$|^track$|^song$/), a = col(/^(track )?artist/), b = col(/^album( name)?$/), s = col(/^isrc$/), p = col(/^playlist/);
  if (t < 0) throw new Error('no title column');
  const lists = new Map();
  for (const r of rows.slice(1)) {
    if (!r[t]?.trim()) continue;
    const key = (p >= 0 && r[p]) || title;
    if (!lists.has(key)) lists.set(key, []);
    lists.get(key).push({ title: r[t], artist: r[a] || '', album: r[b] || '', isrc: r[s] || '' });
  }
  for (const [k, tracks] of lists) addPlaylist(k, tracks);
}
function addPlaylist(name, tracks) {
  const key = JSON.stringify([name, tracks.map(t => [t.title, t.artist])]);
  if (tracks.length && !playlists.some(p => p.key === key)) playlists.push({ name, tracks, key, on: true });
}
const words = s => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const VERSION = ['live', 'remix', 'acoustic', 'instrumental', 'karaoke', 'cover', 'demo', 'edit', 'mix', 'sped', 'slowed'];
// shortcut: matches on file and folder names only, add tag reading or audio fingerprints for badly named files.
function matchTrack(t) {
  const title = words(t.title), artist = words(t.artist.split(/[,;]/)[0]), wanted = new Set([...title, ...artist, ...words(t.album)]);
  const hits = [];
  for (const i of items) {
    if (i.kind !== 'song') continue;
    i.words ||= new Set(words(i.path.replace(/\.[^.]+$/, '')));
    i.nameWords ||= new Set(words(i.name.replace(/\.[^.]+$/, '')));
    const sameFile = !!t.file && i.name.toLowerCase() === t.file.toLowerCase();
    if (!sameFile && !(title.length && title.every(w => i.nameWords.has(w)))) continue;
    const byArtist = artist.length > 0 && artist.every(w => i.words.has(w));
    const other = VERSION.some(w => i.nameWords.has(w) && !wanted.has(w));
    const extra = [...i.nameWords].filter(w => !wanted.has(w) && !/^\d+$/.test(w)).length;
    hits.push({ i, sure: sameFile || (byArtist && !other && !extra), extra: extra - (byArtist ? 5 : 0) - (sameFile ? 50 : 0) });
  }
  hits.sort((x, y) => y.sure - x.sure || x.extra - y.extra);
  t.options = hits.slice(0, 8).map(x => x.i);
  t.match = hits[0]?.sure ? hits[0].i : null;
}

/* ---------- Choosing ---------- */
const QUICK = {
  dup: ['Extra copies', i => i.dup], shot: ['Screenshots', i => i.shot], chat: ['From chats and messages', i => i.chat],
  big: ['Over 100 MB', i => i.size > 1e8], on: ['Checked', i => i.sel], off: ['Unchecked', i => !i.sel]
};
const month = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthName = m => new Date(+m.slice(0, 4), m.slice(5) - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
function fill(id, label, pairs) {
  const el = $(id), was = el.value;
  el.replaceChildren(new Option(label, ''), ...pairs.map(([v, t]) => new Option(t, v)));
  el.value = pairs.some(p => p[0] === was) ? was : '';
}
function counts(key) { const m = new Map(); for (const i of items) m.set(key(i), (m.get(key(i)) || 0) + 1); return [...m]; }
function options() {
  fill('fSrc', 'Everywhere', counts(i => i.src).map(([k, c]) => [k, `${k} (${n(c)})`]));
  fill('fKind', 'Everything', counts(i => i.kind).map(([k, c]) => [k, `${NAMES[k]} (${n(c)})`]));
  fill('fMonth', 'Any month', counts(i => month(i.date)).sort((a, b) => a[0] < b[0] ? 1 : -1).map(([k, c]) => [k, `${monthName(k)} (${n(c)})`]));
  fill('fDir', 'Any', counts(i => i.dir).filter(([k]) => k).sort((a, b) => a[0].localeCompare(b[0])).map(([k, c]) => [k, `${k} (${n(c)})`]));
  fill('fQuick', 'All items', Object.entries(QUICK).map(([k, [t, f]]) => [k, t, items.filter(f).length]).filter(x => x[2]).map(([k, t, c]) => [k, `${t} (${n(c)})`]));
}
function setJob(music) {
  $('musicMove').hidden = !music; $('guideBand').hidden = music;
  $('jobMusic').setAttribute('aria-pressed', music); $('jobMedia').setAttribute('aria-pressed', !music); $('addPhotos').hidden = music;
}
$('jobMedia').onclick = () => setJob(false); $('jobMusic').onclick = () => setJob(true);
function refresh() {
  $('work').hidden = !items.length;
  if (items.length || playlists.length) $('links').after($('guideBand'), $('musicMove')); // what was just added comes first
  options(); filter(); drawLists(); stage(items.length || playlists.length ? 1 : 0);
  $('links').hidden = !links.length;
  $('links').replaceChildren(h('h2', { textContent: `${plural(links.length, 'TikTok video')} to download first` }),
    h('p', { textContent: "TikTok's export holds links, not the videos. Open each link to save the video, then add the saved files here. The links stop working after a while." }),
    h('ul', { className: 'files' }, ...links.slice(0, 5000).map((l, k) => h('li', {}, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer', textContent: l.date || `Video ${k + 1}` })))));
}
function filter() {
  const [s, k, m, d, q] = ['fSrc', 'fKind', 'fMonth', 'fDir', 'fQuick'].map(id => $(id).value);
  view = items.filter(i => (!s || i.src === s) && (!k || i.kind === k) && (!m || month(i.date) === m) && (!d || i.dir === d) && (!q || QUICK[q][1](i)));
  shown = 0; tiles.clear(); seen.disconnect(); $('grid').replaceChildren(); showMore(); totals();
}
function showMore() {
  const next = view.slice(shown, shown + 180);
  $('grid').append(...next.map(tile)); shown += next.length;
  $('more').textContent = view.length ? (shown < view.length ? `Showing ${n(shown)} of ${n(view.length)}. Scroll for more.` : '') : 'Nothing here matches those filters.';
  if (shown < view.length) { pageEnd.unobserve($('more')); pageEnd.observe($('more')); }
}
function tile(i) {
  const label = `${i.name}, ${i.date.toLocaleDateString()}`;
  const pick = h('button', { type: 'button', className: 'pick', title: label }, h('span', { className: 'ph', textContent: i.name }));
  pick.setAttribute('role', 'checkbox'); pick.setAttribute('aria-label', label); pick.setAttribute('aria-checked', i.sel); pick.dataset.id = i.id;
  const box = h('div', { className: 'tile' }, pick);
  const tag = i.dup ? 'Copy' : i.kind === 'photo' ? '' : i.kind === 'video' ? 'Video' : 'Audio';
  if (tag) box.append(h('span', { className: 'tag', textContent: tag }));
  const look = h('button', { type: 'button', className: 'look', textContent: i.kind === 'photo' ? 'View' : 'Play', onclick: () => preview(i) });
  look.setAttribute('aria-label', `${look.textContent} ${i.name}`); box.append(look);
  tiles.set(i.id, pick); seen.observe(pick);
  return box;
}
function setSel(list, on, remember = true) {
  const changed = list.filter(i => i.sel !== on);
  for (const i of changed) { i.sel = on; tiles.get(i.id)?.setAttribute('aria-checked', on); }
  if (remember && changed.length) undoStack.push([changed, !on]);
  totals(); return changed;
}
function totals() {
  const sel = items.filter(i => i.sel), on = playlists.filter(p => p.on).length;
  $('count').textContent = `${n(sel.length)} of ${n(items.length)} selected, ${size(sel.reduce((a, i) => a + i.size, 0))}${on ? `, ${plural(on, 'playlist')}` : ''}`;
  $('bar').hidden = !items.length && !playlists.length; $('review').disabled = !sel.length && !on;
  $('undo').disabled = !undoStack.length;
  $('offShown').textContent = `Uncheck these ${n(view.length)}`; $('onShown').textContent = `Check these ${n(view.length)}`;
}
const pageEnd = new IntersectionObserver(es => es.some(e => e.isIntersecting) && shown < view.length && showMore(), { rootMargin: '600px' });
const seen = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); thumbFor(byId.get(+e.target.dataset.id)).then(u => { if (u) e.target.replaceChildren(h('img', { src: u, alt: '' })); }); } }, { rootMargin: '300px' });

/* Tap to toggle, or drag across to set many at once. */
let drag = null;
const at = e => { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.pick'); return el && byId.get(+el.dataset.id); };
$('grid').addEventListener('pointerdown', e => { const i = e.button === 0 && e.target.closest('.pick') && at(e); if (i) { drag = { on: !i.sel, first: i, last: i, moved: false, changed: [] }; } });
addEventListener('pointermove', e => {
  if (!drag) return;
  const i = at(e); if (!i || i === drag.last) return;
  if (!drag.moved) { drag.moved = true; drag.changed.push(...setSel([drag.first], drag.on, false)); }
  // Fill the gap so a fast swipe skips nothing.
  const a = view.indexOf(drag.last), b = view.indexOf(i); drag.last = i;
  drag.changed.push(...setSel(view.slice(Math.min(a, b), Math.max(a, b) + 1), drag.on, false));
});
let swallow = false;
const endDrag = () => { if (drag?.moved) { if (drag.changed.length) undoStack.push([drag.changed, !drag.on]); swallow = true; setTimeout(() => swallow = false); totals(); } drag = null; };
addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag);
$('grid').addEventListener('dragstart', e => e.preventDefault());
$('grid').addEventListener('click', e => { const p = e.target.closest('.pick'); if (p && !swallow) { const i = byId.get(+p.dataset.id); setSel([i], !i.sel); } });
$('offShown').onclick = () => setSel(view, false); $('onShown').onclick = () => setSel(view, true);
$('undo').onclick = () => { const last = undoStack.pop(); if (last) setSel(...last, false); };
for (const id of ['fSrc', 'fKind', 'fMonth', 'fDir', 'fQuick']) $(id).onchange = filter;

/* ---------- Previews ---------- */
let busy = 0; const waiting = [];
const SLOTS = matchMedia('(pointer: coarse)').matches ? 2 : 4; // phones run out of memory with more
async function slot(fn) { if (busy >= SLOTS) await new Promise(r => waiting.push(r)); busy++; try { return await fn(); } finally { busy--; waiting.shift()?.(); } }
const thumbFor = i => i.thumb ||= slot(() => makeThumb(i)).catch(() => null);
async function makeThumb(i) {
  if (i.kind === 'song' || i.size > (i.file ? 2e8 : 5e7)) return null;
  const blob = await i.get(), c = h('canvas', { width: 240, height: 240 }), x = c.getContext('2d');
  const paint = (s, w, ht) => { const k = Math.max(240 / w, 240 / ht); x.drawImage(s, (240 - w * k) / 2, (240 - ht * k) / 2, w * k, ht * k); };
  if (i.kind === 'photo') { const b = await createImageBitmap(blob); paint(b, b.width, b.height); b.close(); }
  else {
    const url = URL.createObjectURL(blob), v = h('video', { muted: true, preload: 'auto', playsInline: true });
    try {
      await new Promise((ok, no) => { v.onloadeddata = () => v.currentTime = Math.min(.5, v.duration / 2 || 0); v.onseeked = ok; v.onerror = no; setTimeout(no, 8000); v.src = url; });
      paint(v, v.videoWidth, v.videoHeight);
    } finally { v.removeAttribute('src'); URL.revokeObjectURL(url); }
  }
  const url = c.toDataURL('image/jpeg', .75); c.width = 0; return url;
}
let openUrl, looking;
async function preview(i) {
  looking = i;
  $('stage').textContent = 'Opening…'; $('lookInfo').textContent = `${i.name} · ${i.date.toLocaleDateString()} · ${size(i.size)} · ${i.src}`; $('look').showModal();
  try {
    const blob = await i.get(); if (!$('look').open || looking !== i) return;
    openUrl = URL.createObjectURL(blob);
    const fail = () => $('stage').textContent = "This browser can't show this format, but the file will still copy exactly.";
    $('stage').replaceChildren(i.kind === 'photo' ? h('img', { src: openUrl, alt: i.name, onerror: fail }) : h(i.kind === 'video' ? 'video' : 'audio', { src: openUrl, controls: true, onerror: fail }));
  } catch { $('stage').textContent = 'This file could not be read.'; }
}
$('lookClose').onclick = () => $('look').close();
$('look').onclose = () => { $('stage').replaceChildren(); URL.revokeObjectURL(openUrl); };

/* ---------- Playlist review ---------- */
function drawLists() {
  $('lists').hidden = !playlists.length;
  $('lists').replaceChildren(h('h2', { textContent: 'Playlists' }), h('p', { className: 'dim', textContent: 'Songs keep their order and are matched to audio files you added. Uncertain matches stay empty until you choose. Every song is also written to a list other music services can import.' }),
    ...playlists.map((p, k) => {
      const sure = p.tracks.filter(t => t.match).length;
      const box = h('input', { type: 'checkbox', checked: p.on, id: 'pl' + k, onchange: e => { p.on = e.target.checked; totals(); } });
      const body = h('details', {}, h('summary', { textContent: `Check songs: ${sure} matched, ${p.tracks.length - sure} to check or missing` }));
      body.ontoggle = () => { if (body.open && body.children.length < 2) body.append(...p.tracks.map((t, j) => {
        const pick = h('select', { onchange: e => { t.match = byId.get(+e.target.value) || null; t.chosen = true; } },
          new Option(t.options.length ? 'Not sure, choose a file' : 'No file found', ''), ...t.options.map(i => new Option(i.path, i.id)));
        pick.value = t.match?.id ?? ''; pick.setAttribute('aria-label', `File for ${t.title}`);
        return h('div', { className: 'track' }, h('span', { className: 'dim', textContent: j + 1 }), h('span', { textContent: t.artist ? `${t.title} by ${t.artist}` : t.title }), pick);
      })); };
      return h('div', {}, h('div', { className: 'row' }, box, h('label', { htmlFor: 'pl' + k }, h('h3', { textContent: `${p.name} (${plural(p.tracks.length, 'song')})` })),
        h('button', { textContent: 'Save song list', onclick: async e => { const b = e.target; b.textContent = 'Getting it ready…'; const said = await saveFile(clean(p.name) + '.csv', new Blob([csv([['title', 'artist', 'album', 'isrc'], ...p.tracks.map(t => [t.title, t.artist, t.album, t.isrc])], RISKY_TITLE)], { type: 'text/csv' })); b.textContent = 'Save song list'; say(said); } }),
        h('button', { textContent: `Go song by song, ${howLong(p.tracks.length)}`, onclick: () => startWalk({ name: p.name, to: $('mTo').value, at: 0, missed: [], tracks: p.tracks.map(t => [t.title, t.artist]) }) })), body);
    }));
}

/* ---------- Copying ---------- */
const clean = s => s.replace(/[<>:"|?*\\\/\x00-\x1f]/g, '_').replace(/[. ]+$/, '').replace(/^\.+/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '_$1') || '_';
function outPath(i) {
  const dirs = i.path.split('/').slice(0, -1);
  return [i.src, ...(i.src === YOURS ? dirs : dirs.slice(-1)), i.name].map(clean);
}
function freeName(parts, k) { const x = ext(parts.at(-1)), f = parts.at(-1), stem = x ? f.slice(0, -x.length - 1) : f; return [...parts.slice(0, -1), k < 2 ? f : `${stem} (${k})${x ? '.' + x : ''}`]; }
function folderTarget(root) {
  const used = new Set();
  return { async put(parts, blob, crc) {
    let dir = root; for (const d of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(d, { create: true });
    for (let k = 1; ; k++) {
      const p = freeName(parts, k), key = p.join('/').toLowerCase(), name = p.at(-1);
      if (used.has(key)) continue;
      let there = null;
      try { there = await (await dir.getFileHandle(name)).getFile(); } catch (e) { if (e.name !== 'NotFoundError') { if (e.name === 'TypeMismatchError') continue; throw e; } }
      if (there?.size && await sameFile(there, blob)) { used.add(key); return { path: p.join('/'), state: 'Already there' }; }
      if (there?.size || (there && !blob.size)) continue;
      const fh = await dir.getFileHandle(name, { create: true });
      let w;
      try {
        w = await fh.createWritable(); await w.write(blob); await w.close();
        if ((await fh.getFile()).size !== blob.size) throw new Error('The copy came out a different size');
      } catch (e) { await w?.abort().catch(() => {}); await dir.removeEntry(name).catch(() => {}); throw e; }
      used.add(key); return { path: p.join('/'), state: 'Copied' };
    }
  } };
}
function zipTarget() {
  const used = new Set(), w = new zip.ZipWriter(new zip.BlobWriter('application/zip'), { level: 0, keepOrder: true });
  return { async put(parts, blob, crc, date) {
    let k = 1; while (used.has(freeName(parts, k).join('/').toLowerCase())) k++;
    const path = freeName(parts, k).join('/');
    await w.add(path, new zip.BlobReader(blob), { lastModDate: date > new Date(1980, 0, 2) ? date : new Date(1980, 0, 2) });
    used.add(path.toLowerCase()); return { path, state: 'Copied' };
  }, finish: () => w.close() };
}
// Names come from other people's files, so stop a spreadsheet from running them as formulas.
const RISKY = /^[=+\-@\t\r]/, RISKY_TITLE = /^[=+\-@\t\r].*[(|!]/s; // songs really are called "+" and "=", so playlists guard only what could run
const csv = (rows, risky = RISKY) => '\uFEFF' + rows.map(r => r.map(c => { c = String(c ?? ''); if (risky.test(c)) c = "'" + c; return `"${c.replace(/"/g, '""')}"`; }).join(',')).join('\r\n');
const framed = window !== top, canFolder = !!window.showDirectoryPicker && !framed;
let ctl = null;
async function saveFile(filename, data) {
  if (!framed) { const a = h('a', { href: URL.createObjectURL(data), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e5); return 'Your browser is saving the file.'; }
  return NO_SAVE;
}
const NO_SAVE = 'Saving is not available in this view. Open Media mover in a web browser or on a computer. Your originals are untouched.';

$('review').onclick = () => {
  const sel = items.filter(i => i.sel), lists = playlists.filter(p => p.on), bytes = sel.reduce((a, i) => a + i.size, 0);
  const rows = new Map(); for (const i of sel) { const k = i.src + '|' + i.kind, r = rows.get(k) || [i.src, NAMES[i.kind], 0, 0]; r[2]++; r[3] += i.size; rows.set(k, r); }
  const warn = [], one = sel.length === 1 && !lists.length ? sel[0] : null, note = h('p', { role: 'status' });
  const dups = sel.filter(i => i.dup).length; if (dups) warn.push(`${plural(dups, 'extra copy').replace('copys', 'copies')} still selected.`);
  const chats = sel.filter(i => i.chat).length; if (chats) warn.push(`${plural(chats, 'item')} came from chats and may have been sent by other people.`);
  const open = lists.flatMap(p => p.tracks).filter(t => !t.match).length; if (open) warn.push(`${plural(open, 'playlist song')} with no file chosen. They will be on the list, without audio.`);
  const left = lists.flatMap(p => p.tracks).filter(t => t.match && !t.match.sel).length; if (left) warn.push(`${plural(left, 'playlist song')} matched to a file you unchecked.`);
  const huge = sel.filter(i => i.size > 4.29e9).length; if (huge) warn.push(`${plural(huge, 'file')} over 4 GB. A USB stick in the older FAT32 format cannot hold a file that big. One in exFAT format can.`);
  const parts = zipParts(sel), groups = Math.ceil(Math.max(sel.length / BATCH.count, bytes / BATCH.bytes)), many = groups > 5;
  $('moveBody').replaceChildren(h('h2', { textContent: 'Is this everything you want to copy?' }),
    h('div', { className: 'scroll' }, h('table', {}, h('tr', {}, ...['From', 'Type', 'Items', 'Size'].map(t => h('th', { textContent: t }))), ...[...rows.values()].map(r => h('tr', {}, ...[r[0], r[1], n(r[2]), size(r[3])].map(t => h('td', { textContent: t })))))),
    h('p', {}, h('strong', { textContent: `${plural(sel.length, 'item')}, ${size(bytes)}${lists.length ? `, ${plural(lists.length, 'playlist')}` : ''}` })),
    ...warn.map(t => h('p', { className: 'warn', textContent: t })),
    h('p', { textContent: canFolder ? `For a USB stick, plug it in first, with an adapter if your device needs one. It needs at least ${size(bytes * 1.05)} free. Then press Copy and pick the stick. You can also pick any folder, or a Google Drive, iCloud Drive, OneDrive or Dropbox folder on a computer.`
      : APPLE_PHONE ? `For a USB stick, plug it in with your adapter first. It needs at least ${size(bytes * 1.05)} free. ${many ? 'Make the zips, and when you save each one choose Save to Files, then the stick.' : 'Press Send to another app, choose Save to Files, then the stick.'}`
      : 'To copy straight to a USB stick, open this page in Chrome or Edge. This browser can only save zips, which you can then move to the stick.' }),
    ...(canShare && many ? [h('p', { className: 'dim', textContent: `Send to another app would take about ${n(groups)} groups, one tap each.` })] : []),
    ...(parts.length > 1 ? [h('p', { className: 'dim', textContent: `Zips are kept to a size your device can handle, so this makes ${n(parts.length)} of them, one after another.` })] : []), note,
    h('div', { className: 'row' },
      ...(canFolder ? [h('button', { className: 'go', textContent: 'Copy to a USB stick or folder', onclick: async () => { let d; try { d = await showDirectoryPicker({ mode: 'readwrite' }); } catch (e) { return; } run(sel, lists, folderTarget(d)); } })] : []),
      ...(canShare && sel.length ? [h('button', { className: canFolder || many ? '' : 'go', textContent: 'Send to another app', onclick: () => send(sel) })] : []),
      ...(one ? [h('button', { className: canFolder || canShare ? '' : 'go', textContent: `Save this ${one.kind}`, onclick: async e => {
        const b = e.target; b.disabled = true; note.textContent = 'Getting it ready…';
        try { note.textContent = await saveFile(clean(one.name), await one.get()); } catch { note.textContent = 'This file could not be read.'; }
        b.disabled = false;
      } })] : []),
      h('button', { className: canFolder || (canShare && !many) || one ? '' : 'go', textContent: parts.length > 1 ? `Make ${n(parts.length)} zips` : 'Make a zip', onclick: () => run(parts[0] || [], parts.length > 1 ? [] : lists, zipTarget(), [], { parts, lists, at: 0 }) }),
      h('button', { textContent: 'Go back', onclick: () => $('move').close() })));
  $('move').showModal(); stage(2);
};
// A second Escape closes a dialog whatever the page says, so bring a running copy back.
$('move').onclose = () => ctl ? $('move').showModal() : stage(1);
$('move').addEventListener('cancel', e => { if (ctl) e.preventDefault(); });
addEventListener('beforeunload', e => { if (ctl) e.preventDefault(); });

/* The phone's own share menu. Each press may hand over one batch, because the browser asks for a tap every time. */
const shareFile = (i, blob) => new File([blob], clean(i.name), { type: { mov: 'video/quicktime' }[ext(i.name)] || MIME[ext(i.name)] || blob.type });
const canShare = !framed && !!navigator.canShare?.({ files: [new File(['x'], 'x.jpg', { type: 'image/jpeg' })] });
// Chrome refuses more than this per share; Safari has no published limit, so stay moderate.
const BATCH = /Chrome|Android/.test(navigator.userAgent) ? { count: 10, bytes: 5e7 } : { count: 50, bytes: 3e8 };
async function send(sel) {
  const left = [...sel], refused = []; let sent = 0, open = true;
  const line = h('p', { role: 'status' }), go = h('button', { className: 'go' }), skip = h('button', { textContent: 'Skip these' }), list = h('ul', { className: 'files' });
  $('moveBody').replaceChildren(h('h2', { textContent: 'Send to another app' }), h('p', { className: 'dim', textContent: 'Pick the app in the menu that opens. Large sets go in groups, so keep choosing the same app until you reach the end.' }), line, list,
    h('div', { className: 'row' }, go, skip, h('button', { textContent: 'Close', onclick: () => $('move').close() })));
  $('move').addEventListener('close', () => { open = false; }, { once: true });
  let batch = [], size = 0;
  const next = async () => {
    go.disabled = skip.disabled = true; batch = []; size = 0;
    while (left.length && batch.length < BATCH.count && open) {
      const i = left[0]; if (batch.length && size + i.size > BATCH.bytes) break;
      line.textContent = `Getting ${i.name} ready…`;
      let f = null, why = 'could not be read';
      try { f = shareFile(i, await i.get()); if (i.size > BATCH.bytes || !navigator.canShare({ files: [f] })) { f = null; why = i.size > BATCH.bytes ? 'too large for the share menu' : 'not a type the share menu accepts'; } } catch {}
      left.shift(); if (f) { batch.push(f); size += i.size; } else refused.push(`${i.name}: ${why}`);
    }
    list.replaceChildren(...refused.map(t => h('li', { textContent: t }))); list.hidden = !refused.length;
    go.disabled = skip.disabled = false; go.hidden = skip.hidden = !batch.length;
    line.textContent = batch.length ? `${n(sent)} of ${n(sel.length)} handed over.` : `Done. ${n(sent)} of ${n(sel.length)} handed over. Check the other app to be sure they arrived.${refused.length ? ' For the ones listed here, go back and make a zip.' : ''}`;
    go.textContent = `Send ${sel.length > batch.length ? 'these ' : ''}${n(batch.length)}`;
  };
  go.onclick = async () => {
    go.disabled = true;
    try { await navigator.share({ files: batch }); sent += batch.length; await next(); }
    catch (e) { go.disabled = false; line.textContent = e?.name === 'AbortError' ? 'Not sent. Press Send to try again.' : 'The share menu refused these. Skip them, or go back and make a zip.'; }
  };
  skip.onclick = next;
  await next();
}

const APPLE_PHONE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
// A phone builds each zip in memory, and an older USB stick refuses files over 4 GB.
const ZIP_MAX = matchMedia('(pointer: coarse)').matches ? 1e9 : 3.9e9;
function zipParts(sel) {
  const parts = []; let room = 0;
  for (const i of sel) { if (!parts.length || i.size > room) { parts.push([]); room = ZIP_MAX; } parts.at(-1).push(i); room -= i.size; }
  return parts;
}
async function run(sel, lists, target, earlier = [], zips = null, again = false) {
  stage(3);
  const me = ctl = { stop: false, wait: null, go: null }, done = [...earlier], failed = [];
  if (!earlier.length && !zips?.at && !again) for (const i of items) i.out = null;
  const bar = h('progress', { max: sel.length || 1, value: 0 }), line = h('p', { textContent: 'Starting…' });
  const pause = h('button', { textContent: 'Pause', onclick: () => { if (me.wait) { me.go(); me.wait = null; pause.textContent = 'Pause'; } else { me.wait = new Promise(r => me.go = r); pause.textContent = 'Resume'; } } });
  $('moveBody').replaceChildren(h('h2', { textContent: zips?.parts.length > 1 ? `Making zip ${n(zips.at + 1)} of ${n(zips.parts.length)}` : 'Copying' }), bar, line, h('div', { className: 'row' }, pause, h('button', { textContent: 'Stop', onclick: () => { me.stop = true; me.go?.(); } })), h('p', { className: 'dim', textContent: 'It runs until it is done, or you pause or stop it. On a computer you can use other tabs meanwhile. On a phone, stay on this page. Stopping keeps what has already been copied.' }));
  const awake = await navigator.wakeLock?.request('screen').catch(() => null);
  let result = null, fatal = '', halt = '', inRow = 0, worked = 0, moved = 0;
  const total = sel.reduce((a, i) => a + i.size, 0);
  // Only time spent copying counts, so a pause does not stretch the estimate.
  const timeLeft = () => { if (worked < 3000 || !moved) return ''; const sec = (total - moved) * worked / moved / 1000; return sec < 60 ? ', less than a minute left' : `, ${howLong(1, sec)} left`; };
  try {
    for (const [k, i] of sel.entries()) {
      if (me.wait) { line.textContent = `Paused at ${n(k)} of ${n(sel.length)}`; await me.wait; }
      if (me.stop) break;
      line.textContent = `${n(k + 1)} of ${n(sel.length)}${timeLeft()}: ${i.name}`; const began = performance.now();
      let blob = null;
      try { blob = await i.get(); const r = await target.put(outPath(i), blob, i.crc, i.date); i.out = r.path; done.push({ i, ...r }); inRow = 0; }
      catch (e) {
        // Going on with a full or unplugged drive would only fail thousands more times.
        if (blob && e?.name === 'QuotaExceededError') { halt = 'There is no room left. Free up space and continue, or carry on with another drive.'; break; }
        failed.push({ i, why: e?.message || 'Could not be read' });
        if (blob && ++inRow >= 10) { halt = 'The last 10 files could not be saved. Check that the drive and adapter are still plugged in, then continue.'; break; }
      }
      bar.value = k + 1; worked += performance.now() - began; moved += i.size;
    }
    const now = new Date(), text = (parts, s) => target.put(parts, new Blob([s]), undefined, now);
    if (!halt) for (const p of lists) {
      const m3u = ['#EXTM3U'], rows = [['Track name', 'Artist name', 'Album', 'Playlist name', 'ISRC']];
      const flat = s => s.replace(/[\r\n]+/g, ' ');
      for (const t of p.tracks) { rows.push([t.title, t.artist, t.album, p.name, t.isrc]); if (t.match?.out) m3u.push(`#EXTINF:-1,${flat(t.artist ? `${t.artist} - ${t.title}` : t.title)}`, '../' + t.match.out); }
      await text(['Playlists', clean(p.name) + '.csv'], csv(rows, RISKY_TITLE));
      if (m3u.length > 1) await text(['Playlists', clean(p.name) + '.m3u8'], m3u.join('\n'));
    }
    const kept = new Set([...done, ...failed].map(d => d.i));
    if (!halt) await text(['Copy report.csv'], csv([['File', 'From', 'Original date', 'Result', 'Copied to or reason'], ...done.map(d => [d.i.path, d.i.src, d.i.date.toISOString(), d.state, d.path]), ...failed.map(d => [d.i.path, d.i.src, d.i.date.toISOString(), 'Failed', d.why]), ...sel.filter(i => !kept.has(i)).map(i => [i.path, i.src, i.date.toISOString(), 'Not copied, stopped', ''])]));
    result = await target.finish?.();
  } catch (e) { fatal = e?.message || String(e); }
  ctl = null; awake?.release();
  const already = done.filter(d => d.state === 'Already there').length, rest = sel.filter(i => !i.out);
  const note = h('p', { role: 'status' });
  const file = `Media mover ${new Date().toLocaleDateString('sv')}${zips?.parts.length > 1 ? ` ${zips.at + 1} of ${zips.parts.length}` : ''}.zip`;
  const save = async () => { note.textContent = 'Getting it ready…'; note.textContent = await saveFile(file, result); };
  $('moveBody').replaceChildren(h('h2', { textContent: fatal || halt ? 'The copy did not finish' : me.stop ? 'Stopped' : failed.length ? 'Copied, with some problems' : result ? 'Your zip is ready' : 'All copied' }),
    ...(fatal || halt ? [h('p', { className: 'warn', textContent: halt || fatal })] : []),
    h('p', { textContent: `${plural(done.length - already, 'item')} copied${already ? `, ${n(already)} already there` : ''}${failed.length ? `, ${n(failed.length)} failed` : ''}. Your originals are untouched.${halt ? '' : ' Copy report.csv lists every file.'}${target.finish || fatal || halt || me.stop ? '' : ' If you used a USB stick, eject it before you unplug it.'}` }),
    ...(failed.length ? [h('ul', { className: 'files' }, ...failed.slice(0, 200).map(f => h('li', { textContent: `${f.i.path}: ${f.why}` })))] : []),
    note, h('div', { className: 'row' },
      ...(result ? [h('button', { className: 'go', textContent: `Save the zip (${size(result.size)})`, onclick: save })] : []),
      ...(rest.length ? [h('button', { textContent: `${me.stop || halt ? 'Continue with' : 'Try again:'} ${plural(rest.length, 'item')}`, onclick: () => target.finish ? run(rest, lists, zipTarget(), [], zips, true) : run(rest, lists, target, done) })] : []),
      ...(halt && !target.finish ? [h('button', { textContent: 'Use another drive', onclick: async () => { let d; try { d = await showDirectoryPicker({ mode: 'readwrite' }); } catch { return; } run(rest, lists, folderTarget(d), done); } })] : []),
      ...(zips && zips.at + 1 < zips.parts.length ? [h('button', { textContent: `Saved it, make zip ${n(zips.at + 2)} of ${n(zips.parts.length)}`, onclick: () => { result = null; const at = zips.at + 1; run(zips.parts[at], at + 1 === zips.parts.length ? zips.lists : [], zipTarget(), [], { ...zips, at }); } })] : []),
      h('button', { textContent: 'Close', onclick: () => $('move').close() })));
}

/* ---------- Adding: buttons and drop ---------- */
const take = fs => add([...fs].map(file => ({ file, path: file.webkitRelativePath || file.name })));
$('addPhotos').onclick = () => $('inPhotos').click(); $('addFiles').onclick = () => $('inFiles').click(); $('addFolder').onclick = () => $('inFolder').click();
for (const id of ['inPhotos', 'inFiles', 'inFolder']) $(id).onchange = e => { take(e.target.files); e.target.value = ''; };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', async e => {
  e.preventDefault(); const out = [], roots = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  const walk = async (en, pre) => {
    if (en.isFile) return out.push({ file: await new Promise((a, b) => en.file(a, b)), path: pre + en.name });
    const rd = en.createReader(); for (let b; (b = await new Promise((a, c) => rd.readEntries(a, c))).length;) for (const x of b) await walk(x, pre + en.name + '/');
  };
  try { for (const r of roots) await walk(r, ''); } catch { say('Part of that folder could not be read.'); }
  add(out);
});

const GUIDES = [
  ['Snapchat', ['In Snapchat, swipe up to open Memories and tap the select icon at the top.', 'Choose up to 100 snaps, tap Export and save them to your phone. Repeat for the next 100.', 'With Media mover installed on Android, you may be able to pick it in the export menu and skip saving.'], 'Open Snapchat My Data', 'https://accounts.snapchat.com/accounts/downloadmydata', ['Turn on Export your Memories, Export Chat Media and Export JSON Files.', 'Submit, wait for the email, then download every zip and add them all here.', 'My Eyes Only is not included. Move those snaps to Memories first.']],
  ['WhatsApp', ['Look in your phone gallery first. Photos people send you are often there already.', 'iPhone: open the chat, tap its name, then its media. Tap Select, then Select All, then Share, then Save.', 'Android: press Add a whole folder at the top and open Android, media, com.whatsapp, WhatsApp, Media. If your phone does not show that folder, copy it to a computer and add it there.', 'To have new ones save by themselves, turn on Save to Camera Roll (iPhone) or Media visibility (Android) in WhatsApp chat settings.'], '', '', ['Open a chat, choose Export chat, then include media. Add the zip here.', 'On Android an export has only recent media.']],
  ['Instagram', ['Stories: open your Archive, open a story, tap the three dots, then Save.', 'Reels: open one, tap Share, then Download.', 'Instagram has no way to save old posts together in the app. For those, use the full export below.', 'To keep new ones from now on, open Archiving and downloading in settings and turn on saving to your phone.'], 'Open Instagram export', 'https://accountscenter.instagram.com/info_and_permissions/dyi', ['Choose Create export and export to your device.', 'Pick JSON, high media quality and all dates.', 'Meta tells you when it is ready. Download the zip within a few days and add it here.']],
  ['Facebook', ['Open a photo or video, tap the three dots, then Save to phone. This is one at a time.', 'For a lot of photos, use the full export below.'], 'Open Facebook export', 'https://accountscenter.facebook.com/info_and_permissions/dyi', ['Choose Create export and export to your device.', 'Pick JSON, high media quality and all dates.', 'Meta tells you when it is ready. Download the zip within a few days and add it here.', 'Want everything in Google Photos? In Accounts Center, choose Transfer a copy of your information and skip the download.']],
  ['TikTok', ['Open one of your videos, tap Share or the three dots, then Save video. This is one at a time.'], 'Open TikTok instructions', 'https://support.tiktok.com/en/account-and-privacy/personalized-ads-and-data/requesting-your-data', ['In the TikTok app, open Settings, then Account, then Download your data.', 'Choose JSON, request it, and download it within four days.', 'It holds links to your videos. Add it here to see them as a list.']],
  ['Phone photos', ['Press Choose photos and videos at the top. Your phone shows its own picker, and this page sees only what you select there.', 'Look for albums in the picker. Many apps, such as Snapchat and WhatsApp, keep what you saved from them in an album of their own.', 'On many phones you can drag across the photos instead of tapping each one. If the picker stops you at a number, such as 100, add those and open it again.', 'On Android, Add a whole folder takes every photo in a folder, such as DCIM, in one go.', 'There is no limit here. With thousands, an iPhone needs time and free space to hand them over, so adding 500 to 1,000 at a time is safer. Each lot joins the ones already here.', 'The quickest way for a very big library is a computer: copy the phone to a folder there, then press Add a whole folder.']],
  ['Copy to a USB stick', ['Use a stick with more free space than your photos and videos take up. exFAT format works on phones, Windows and Mac, and holds very large videos.', 'Computer: plug it in and open this page in Chrome or Edge. If the plug does not fit, use a USB-A to USB-C adapter.', 'Android phone: connect it with a USB-C (OTG) adapter, unless the stick has a USB-C plug. Some phones have an OTG switch in Settings.', 'iPhone 15 or newer: use a USB-C stick or a USB-C adapter. Older iPhones need a Lightning to USB adapter, and many sticks also need the adapter plugged into power.', 'Check that the stick shows up in your Files app before you start.', 'Add your photos and videos here, then press Review and copy. The steps for your device are shown there.', 'If it stops part way, add the same files and pick the same stick again. Files already on it are skipped.']],
  ['Google Photos', ['Press Deselect all, then tick only Google Photos.', 'Create the export, download every zip and add them all here.'], 'Open Google Takeout', 'https://takeout.google.com'],
  ['iCloud Photos', ['Sign in, then choose to get a copy of your data and tick iCloud Photos.', 'Download every zip when Apple says it is ready and add them all here.'], 'Open Apple privacy page', 'https://privacy.apple.com'],
  ['Music files and Spotify playlists', ['Find Download your data and request your account data. Add the zip here to bring in playlists.', 'From other apps, add a playlist saved as CSV or M3U.', 'Add your own song files too.', 'Songs downloaded inside Audiomack, Musi, Spotify or Apple Music are locked there. Press Music and playlists at the top for those.'], 'Open Spotify privacy page', 'https://www.spotify.com/account/privacy/']
];
$('guides').append(...GUIDES.map(([t, steps, label, url, full]) => h('details', {}, h('summary', { textContent: t }), ...(full ? [h('h3', { textContent: 'Fast way, no waiting' }), h('ol', {}, ...steps.map(s => h('li', { textContent: s }))), h('p', {}, h('button', { className: 'go', textContent: 'I saved them, choose them now', onclick: () => $('inPhotos').click() })), h('h3', { textContent: 'Everything at once, may take hours or days' })] : []), ...(url ? [h('a', { className: 'linkbtn', href: url, target: '_blank', rel: 'noopener noreferrer', textContent: label })] : []), h('ol', {}, ...(full || steps).map(s => h('li', { textContent: s }))))));

/* ---------- Music apps ---------- */
const SOUNDIIZ = ['Open Soundiiz', 'https://soundiiz.com'], TUNE = ['Open Tune My Music', 'https://www.tunemymusic.com'];
const LIST_OUT = name => ({ out: [`Open Tune My Music, choose ${name} and sign in there.`, 'Choose your playlists and liked songs, and export them to a file.', 'Add that file here with the button at the top.'], outLink: TUNE });
const LIST_IN = name => ({ in: ['Press Save song list beside your playlist on this page.', `Open Soundiiz, choose Import Playlist, then From File, and add the list. Choose ${name} as the place to put it.`, 'If it asks you to pay or misses a song, press Go song by song beside your playlist here instead. That is always free.'], inLink: SOUNDIIZ });
// "find" opens a search for one song. Musi has no web search, so there the name is copied to paste in the app.
const APPS = {
  Audiomack: { ...LIST_OUT('Audiomack'), outLink: ['Open Audiomack export', 'https://www.tunemymusic.com/transfer/audiomack-to-file'], ...LIST_IN('Audiomack'), find: 'https://audiomack.com/search?q=' },
  Musi: { out: ['In Musi, open More, then Backup, Recover & Transfer, then Save Musi To Backup Code. Copy the code and keep it private, because it opens your whole library.', 'Open Soundiiz, choose Musi and paste the code.', 'Soundiiz can send the playlists straight to many apps. To bring them here, export to a CSV file, which needs its paid plan, then add the file. Or paste the song names below for free.'], outLink: ['Read the Musi code steps', 'https://support.soundiiz.com/hc/en-us/articles/360020137860-Musi-Backup-Code-Transfer-Playlists-to-Spotify-or-Apple-Music'],
    in: ['Musi has no way we know of to load a song list, so each song is added by hand. This page makes that quicker.', 'Make an empty playlist in Musi with the same name.', 'Press Go song by song beside your playlist here. It copies each name for you to paste into Musi search, and remembers your place.', 'Apple removed Musi from the App Store in 2024. If it is not on your phone already, choose another app.'] },
  Spotify: { out: ['Open your Spotify privacy page, find Download your data and request your account data.', 'When the zip arrives, add it here with the button at the top.'], outLink: ['Open Spotify privacy page', 'https://www.spotify.com/account/privacy/'], ...LIST_IN('Spotify'), auto: ['Open the new playlist in Spotify and tap the download arrow. This needs Spotify Premium.', 'That is the only tap. Every song in it downloads by itself, and so do songs added later, whenever Spotify is online.'], find: 'https://open.spotify.com/search/' },
  'Apple Music': { ...LIST_OUT('Apple Music'), ...LIST_IN('Apple Music'), auto: ['On iPhone, open Settings, then Music (inside Apps on newer iPhones), and turn on Automatic Downloads. Do this before you move the playlist.', 'Songs added to your library then download by themselves while you subscribe.'], find: 'https://music.apple.com/us/search?term=' },
  'YouTube Music': { ...LIST_OUT('YouTube Music'), ...LIST_IN('YouTube Music'), auto: ['Open the new playlist in YouTube Music and tap the download arrow. This needs Premium.', 'That is the only tap. It downloads the songs and checks for new ones every day on Wi-Fi.'], find: 'https://music.youtube.com/search?q=' },
  'Another app': { out: ['Look for Export or Share playlist in the app, and save it as CSV, TXT or M3U. Add the file here.', 'If there is no export, use Paste or type a song list below.'], in: ['Look for Import playlist in the new app and give it the saved song list.', 'If it has none, use Go song by song.'] }
};
for (const [id, first] of [['mFrom', 'Audiomack'], ['mTo', 'Musi']]) { $(id).append(...Object.keys(APPS).map(a => new Option(a))); $(id).value = first; $(id).onchange = musicSteps; }
$('mHow').onchange = musicSteps;
// 20 seconds a song is a guess until someone has done a few; then their own pace takes over.
const howLong = (songs, each = 20) => { const m = Math.max(1, Math.round(songs * each / 60)); return m < 60 ? `about ${plural(m, 'minute')}` : `about ${plural(Math.round(m / 6) / 10, 'hour')}`; };
// The text reader is only on the website, not in the single-file or embedded copies.
const canRead = !framed && /^http/.test(location.protocol);
let reader = null;
async function getReader() {
  if (!window.Tesseract) await new Promise((ok, no) => document.head.append(h('script', { src: 'ocr/tesseract.min.js', onload: ok, onerror: () => no(new Error('load')) })));
  const dir = new URL('ocr', location.href).href;
  return Tesseract.createWorker('eng', 1, { workerPath: dir + '/worker.min.js', corePath: dir, langPath: dir, workerBlobURL: false });
}
// Turns a phone screen into dark text on white, without the album art on the left or the times and menus on the right.
function forReading(img, top, height) {
  const scale = 1170 / img.width, W = 1170, H = Math.round(height * scale), c = h('canvas', { width: W, height: H }), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, top, img.width, height, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H), g = new Uint8Array(W * H), seen = new Uint32Array(256);
  for (let k = 0; k < g.length; k++) seen[g[k] = d.data[k * 4] * .3 + d.data[k * 4 + 1] * .59 + d.data[k * 4 + 2] * .11]++;
  const back = seen.indexOf(Math.max(...seen)), dark = back < 128;
  let left = 0;
  for (let cx = 0; cx < W * .35; cx++) {
    let busy = 0, rows = 0;
    for (let y = H * .2 | 0; y < H * .8; y += 3) { const k = (y * W + cx) * 4; rows++; if (Math.abs(d.data[k] - back) > 24 || Math.abs(d.data[k + 1] - back) > 24 || Math.abs(d.data[k + 2] - back) > 24) busy++; }
    if (busy > rows * .4) left = cx + 4;
  }
  for (let k = 0; k < g.length; k++) { const cx = k % W, v = cx < left || cx > W * .85 ? 255 : dark ? 255 - Math.max(0, g[k] - back) * 255 / (255 - back) : Math.min(255, g[k] * 255 / back); d.data[k * 4] = d.data[k * 4 + 1] = d.data[k * 4 + 2] = v; }
  x.putImageData(d, 0, 0); return c;
}
// Music apps show each song as two close lines with a wider gap before the next one.
function songsFrom(lines, H) {
  const rows = [];
  for (const l of lines) {
    const text = l.text.trim().replace(/\s+\d{1,2}:\d\d$/, '').replace(/^E\s+(?=[A-Z])/, '').replace(/^[^\p{L}\p{N}(]+|[^\p{L}\p{N})!?.]+$/gu, '');
    if (l.confidence < 35 || !text || l.bbox.y0 < 4 || l.bbox.y1 > H - 4) continue;
    const last = rows.at(-1)?.at(-1);
    if (last && l.bbox.y0 - last.y1 < (last.y1 - last.y0) * .75) rows.at(-1).push({ text, sure: l.confidence, ...l.bbox }); else rows.push([{ text, sure: l.confidence, ...l.bbox }]);
  }
  // Some apps put "Song •" before every artist. If most rows have it, it is a label and not a name.
  const pairs = rows.filter(r => r.length > 1), LABEL = /^(song|track|single|video)\s+([^\p{L}\p{N}\s]\S?\s+|[e¢]\s+)?/iu, label = pairs.filter(r => LABEL.test(r[1].text)).length > pairs.length / 2;
  return pairs.map(r => ({ text: r[0].text, by: label ? r[1].text.replace(LABEL, '') : r[1].text, sure: Math.min(r[0].sure, r[1].sure) }))
    .filter(r => r.by && !/^\d+ (songs?|tracks?)|^(by|playlist)\b/i.test(r.by)).map(r => ({ text: `${r.text} - ${r.by}`, sure: r.sure }));
}
// The same song is read many times, sometimes with a wrong letter. Digits must agree, so Part 1 and Part 2 stay apart.
function alike(a, b) {
  if (a === b) return true;
  const max = Math.floor(Math.max(a.length, b.length) * .12);
  if (Math.abs(a.length - b.length) > max || a.replace(/\D/g, '') !== b.replace(/\D/g, '')) return false;
  let row = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let k = 1; k <= b.length; k++) next[k] = Math.min(next[k - 1] + 1, row[k] + 1, row[k - 1] + (a[i - 1] !== b[k - 1])); row = next; }
  return row[b.length] <= max;
}
// Adds one screen's songs to the list, keeping order. Two rows on one screen are always two songs.
function merge(list, rows) {
  const used = new Set(), keys = rows.map(r => words(r.text).join(' '));
  const known = keys.map(key => { const near = list.slice(-40), f = list.find(f => !used.has(f) && f.votes.has(key)) || near.find(f => !used.has(f) && [...f.votes.keys()].some(k => alike(k, key))); if (f) used.add(f); return f; });
  rows.forEach((r, k) => {
    let f = known[k];
    if (!f) {
      f = known[k] = { votes: new Map(), seen: 0, sure: 0 };
      const after = k ? list.indexOf(known[k - 1]) + 1 : 0, before = known.slice(k + 1).find(Boolean);
      list.splice(after || (before ? list.indexOf(before) : list.length), 0, f);
    }
    const v = f.votes.get(keys[k]) || { text: r.text, weight: 0 }; v.weight += r.sure; f.votes.set(keys[k], v); f.seen++; f.sure = Math.max(f.sure, r.sure);
  });
}
const bestText = f => [...f.votes.values()].sort((a, b) => b.weight - a.weight)[0].text;
// How far the list has scrolled between two small pictures of the screen, as a share of its height. 1 means it looks like a different screen.
const SW = 48, SH = 120;
function small(img) { const c = h('canvas', { width: SW, height: SH }), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, SW, SH); const d = x.getImageData(0, 0, SW, SH).data, g = new Uint8Array(SW * SH); for (let k = 0; k < g.length; k++) g[k] = d[k * 4 + 1]; return g; }
function scrolled(a, b) {
  let best = Infinity, at = 0;
  for (let by = -60; by <= 60; by++) { let sum = 0, c = 0; for (let y = 24; y < 96; y++) { const o = y + by; if (o < 24 || o >= 96) continue; for (let x = 0; x < SW; x += 2) { sum += Math.abs(a[o * SW + x] - b[y * SW + x]); c++; } } if (c > 400 && sum / c < best) { best = sum / c; at = by; } }
  return best > 14 ? 1 : Math.abs(at) / SH;
}
async function readVideo(file, read, tell, stopped) {
  const url = URL.createObjectURL(file), v = h('video', { muted: true, playsInline: true, preload: 'auto' });
  const until = name => new Promise((ok, no) => { const t = setTimeout(no, 15000, new Error('slow')); v.addEventListener(name, () => { clearTimeout(t); ok(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(t); no(new Error('format')); }, { once: true }); });
  try {
    const ready = until('loadeddata'); v.src = url; v.load(); await ready;
    if (!isFinite(v.duration)) throw new Error('length');
    await v.play().then(() => v.pause()).catch(() => {}); // some phones show no picture until a video has played
    const c = h('canvas', { width: v.videoWidth, height: v.videoHeight }), x = c.getContext('2d'), end = Math.max(0, v.duration - .05), began = Date.now();
    let last = null;
    for (let t = 0; ; t = Math.min(end, t + .2)) {
      if (stopped()) return;
      if (Math.abs(v.currentTime - t) > .001) { const moved = until('seeked'); v.currentTime = t; await moved; }
      x.drawImage(v, 0, 0); const now = small(c);
      if (!last || t >= end || scrolled(last, now) >= .15) { last = now; await read(c); }
      const part = end ? t / end : 1, sec = (Date.now() - began) / 1000 * (1 - part) / (part || 1);
      tell(`${Math.round(part * 100)}% done${part > .08 ? `, ${sec < 60 ? 'less than a minute' : howLong(1, sec)} left` : ''}`);
      if (t >= end) return;
    }
  } finally { v.removeAttribute('src'); URL.revokeObjectURL(url); }
}
let readStop = false;
$('mStop').onclick = () => { readStop = true; };
let shots = [];
$('mShots').onchange = e => { shots = [...e.target.files]; e.target.value = ''; if (!shots.length || !$('mStop').hidden) return; $('mGo').hidden = true; $('mOops').hidden = false;
  if (shots.length <= 40) return readShots();
  $('mListBox').open = true; $('mListBox').scrollIntoView({ block: 'start' }); $('mGo').hidden = false;
  $('mRead').textContent = `You chose ${n(shots.length)} files. That looks like your own library and not pictures of a song list. Which is it?`;
};
$('mGo').onclick = () => { $('mGo').hidden = true; readShots(); };
let readOut = '';
$('mOops').onclick = () => {
  readStop = true; $('mOops').hidden = $('mGo').hidden = true; $('mRead').textContent = '';
  if (readOut) $('mText').value = $('mText').value.replace(readOut, '').trim(); readOut = '';
  setJob(false); take(shots); scrollTo(0, 0);
};
async function readShots() {
  const mineNow = shots, files = [...shots].sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name, undefined, { numeric: true })); readOut = '';
  const songs = [], bad = [], isVideo = f => f.type.startsWith('video/') || KIND[ext(f.name)] === 'video';
  readStop = false; $('mStop').hidden = false; $('mListBox').open = true; $('mListBox').scrollIntoView({ block: 'start' });
  $('mRead').textContent = 'Getting the text reader ready. The first time takes longer.';
  const awake = await navigator.wakeLock?.request('screen').catch(() => null);
  try {
    reader ||= await getReader();
    for (const [k, f] of files.entries()) {
      if (readStop) break;
      const before = songs.length, mine = [], which = files.length > 1 ? ` ${n(k + 1)} of ${n(files.length)}` : '';
      const readPart = async (img, top, height, list) => { const c = forReading(img, top, height), { data } = await reader.recognize(c); merge(list, songsFrom(data.lines, c.height)); };
      if (isVideo(f)) {
        const said = t => { $('mRead').textContent = `Reading recording${which}, ${t}. ${plural(mine.length, 'song')} so far. Keep this page open.`; };
        try { await readVideo(f, c => readPart(c, 0, c.height, mine), said, () => readStop); } catch { if (!mine.length) { bad.push(f.name); continue; } }
        // Something seen once and unclearly was a blur, not a song.
        merge(songs, mine.filter(m => m.seen > 1 || m.sure >= 75).map(m => ({ text: bestText(m), sure: m.sure })));
      } else {
        $('mRead').textContent = `Reading screenshot${which}…`;
        let img; try { img = await createImageBitmap(f); } catch { bad.push(f.name); continue; }
        const tall = Math.round(img.width * 2.4);
        for (let top = 0; ; top += tall - Math.round(img.width * .25)) { // long scrolling screenshots go in overlapping pieces
          await readPart(img, top, Math.min(tall, img.height - top), songs);
          if (top + tall >= img.height || readStop) break;
        }
        img.close();
      }
      if (songs.length === before) bad.push(f.name);
    }
  } catch { reader = null; $('mRead').textContent = 'The text reader could not start. Check your connection and try again, or type the songs below.'; $('mStop').hidden = true; awake?.release(); return; }
  $('mStop').hidden = true; awake?.release();
  if ($('mOops').hidden || shots !== mineNow) return; // handed over as files instead
  if (songs.length) { readOut = songs.map(bestText).join('\n'); $('mText').value = [$('mText').value.trim(), readOut].filter(Boolean).join('\n'); $('mOrder').value = '1'; }
  $('mRead').textContent = `${songs.length ? `${readStop ? 'Stopped. ' : ''}Found ${plural(songs.length, 'song')}. Check the names, and compare the number with your app. If your app shows the artist above the song, change Each line is to Artist - Song.` : 'No songs found. Show the list itself, with song and artist names, and scroll slowly.'}${bad.length && songs.length ? ` ${plural(bad.length, 'file')} added nothing new or could not be read.` : ''}`;
}
function musicSteps() {
  const [from, to] = [$('mFrom').value, $('mTo').value], a = APPS[from], b = APPS[to];
  const part = (title, steps, link) => [h('h3', { textContent: title }), h('ol', {}, ...steps.map(t => h('li', { textContent: t }))), ...(link ? [h('a', { className: 'linkbtn', href: link[1], target: '_blank', rel: 'noopener noreferrer', textContent: link[0] })] : [])];
  const first = `Downloads only move if they are in a playlist. In ${from}, put them in one called Downloads first.`;
  const direct = ![from, to].includes('Another app') && to !== 'Musi';
  const offline = k => part(b.auto ? `${k}. Switch on downloads once` : `${k}. Make them play offline again`, [...(b.auto || [`Open each playlist in ${to} and turn on its download or offline option, if it has one.`]), `Check the new playlist before you delete anything in ${from}.`]);
  const byList = [...part(`1. Get your song list from ${from}`, [first, ...a.out], a.outLink), ...part(`2. Put the songs in ${to}`, b.in, b.inLink), ...offline(3)];
  const hand = h('p', { textContent: `Song by song is free, works for any app and has no song limit. Expect ${howLong(25)} for 25 songs or ${howLong(100)} for 100. You can leave and come back, and it keeps your place.` });
  if (from === to && from !== 'Another app') return $('mSteps').replaceChildren(h('p', { textContent: 'Choose two different apps.' }));
  if (!$('mHow').value) return $('mSteps').replaceChildren(
    ...part(`1. Get your song list from ${from}`, [`Open ${from} on your phone as you always do, and go to your downloads or playlist.`, ...(canRead ? ['Long list: start your phone\'s screen recording, scroll slowly from top to bottom, about one screen every 3 seconds, then stop recording.', 'Short list: take screenshots instead, scrolling until the last song is near the top each time.', 'Press Read a song list and choose them. They are read on this device and not uploaded. It works best with English letters.', 'Check the names, then press Make playlist.'] : ['Paste or type the songs in the box below, then press Make playlist.'])]),
    ...(canRead ? [h('p', {}, h('button', { className: 'go', textContent: 'Read a song list from a recording or screenshots', onclick: () => $('mShots').click() })), h('p', { className: 'dim', textContent: 'This only turns a picture of a song list into song names. To move your own photos and videos as files, press Photos and videos at the top.' })] : []),
    ...part(`2. Put the songs in ${to}`, [`Open ${to} on your phone and make an empty playlist with the same name.`, 'Press Go song by song beside your playlist on this page. It copies each name for you to paste into search, and remembers your place.', ...(to === 'Musi' ? [b.in.at(-1)] : [])]), ...offline(3), hand);
  if (!direct) return $('mSteps').replaceChildren(...byList, hand);
  $('mSteps').replaceChildren(h('p', {}, h('strong', { textContent: 'Fastest way: Soundiiz moves the whole playlist for you.' })),
    ...part(`1. Let Soundiiz move it`, [first, from === 'Musi' ? 'In Musi, make the playlist public, tap Share and copy the link. In Soundiiz, choose Import Playlist, then From Web URL, and paste it.' : `Open Soundiiz, choose Transfer, and connect ${from} and ${to}.`, `Pick one playlist, choose ${to} and start. Keep Soundiiz open until it says it is done.`, 'The free plan moves one playlist at a time, up to 200 songs in each. For a longer one, split it into smaller playlists first.'], SOUNDIIZ), ...offline(2),
    h('details', {}, h('summary', { textContent: 'Free way with no song limit: use a song list' }), ...byList, hand));
}
$('mPaste').onsubmit = e => {
  e.preventDefault(); const tracks = songLines($('mText').value, !!$('mOrder').value), before = playlists.length;
  if (tracks.length) addPlaylist($('mName').value.trim() || 'Downloads', tracks);
  $('mOops').hidden = true; $('mSaid').textContent = !tracks.length ? 'Add at least one song.' : playlists.length === before ? 'That playlist is already here.' : `Added ${plural(tracks.length, 'song')}. Your playlist is higher up on this page.`;
  if (playlists.length > before) { for (const t of playlists.at(-1).tracks) matchTrack(t); $('mText').value = ''; refresh(); $('lists').scrollIntoView({ block: 'start' }); }
};
// Phones often reload a page while you are in another app, so the list and your place are kept on this device.
const WALK = 'mediaMoverSongs';
const keepWalk = w => { try { w ? localStorage.setItem(WALK, JSON.stringify(w)) : localStorage.removeItem(WALK); } catch {} };
function savedWalk() { try { const w = JSON.parse(localStorage.getItem(WALK)); return Array.isArray(w?.tracks) && Array.isArray(w.missed) && w.at < w.tracks.length ? w : null; } catch { return null; } }
function offerWalk() {
  const w = savedWalk(); $('keepGoing').hidden = !w;
  if (w) setJob(true);
  if (w) $('keepGoing').replaceChildren(h('button', { className: 'go', textContent: `Continue ${w.name}, song ${n(w.at + 1)} of ${n(w.tracks.length)}`, onclick: () => startWalk(w) }));
}
let songAt = 0;
function startWalk(w) { songAt = Date.now(); showSong(w); $('walk').showModal(); }
function showSong(w) {
  const total = w.tracks.length, close = h('button', { textContent: 'Close', onclick: () => $('walk').close() });
  if (w.at >= total) {
    keepWalk(null);
    $('walkBody').replaceChildren(h('h2', { textContent: 'End of the list' }), h('p', { textContent: `${plural(total - w.missed.length, 'song')} added to ${w.to}. Now turn on downloads there.` }),
      ...(w.missed.length ? [h('p', { textContent: 'Not found:' }), h('ul', { className: 'files' }, ...w.missed.map(k => h('li', { textContent: w.tracks[k].filter(Boolean).join(' by ') })))] : []), h('div', { className: 'row' }, close));
    return;
  }
  keepWalk(w);
  const [title, artist] = w.tracks[w.at], query = `${title} ${artist}`.trim(), find = APPS[w.to]?.find, said = h('p', { role: 'status' });
  const copy = async () => { try { await navigator.clipboard.writeText(query); said.textContent = `Copied. Paste it into search in ${w.to}.`; } catch { said.textContent = `Search for: ${query}`; } };
  // Long gaps are breaks, not work, so they do not count toward the pace.
  const move = by => { const took = (Date.now() - songAt) / 1000; songAt = Date.now(); if (by > 0 && took < 180) { w.took = (w.took || 0) + took; w.timed = (w.timed || 0) + 1; }
    w.at += by; w.missed = w.missed.filter(k => k < w.at); showSong(w)?.(); $('walkBody').querySelector('button').focus(); };
  $('walkBody').replaceChildren(h('p', { className: 'dim', textContent: `${w.name}, song ${n(w.at + 1)} of ${n(total)}, ${howLong(total - w.at, w.timed > 2 ? w.took / w.timed : 20)} left` }), h('h2', { textContent: title }), h('p', { textContent: artist }),
    h('div', { className: 'row' }, h('button', { className: 'go', textContent: 'Copy name', onclick: copy }),
      ...(find ? [h('a', { className: 'linkbtn', href: find + encodeURIComponent(query), target: '_blank', rel: 'noopener noreferrer', textContent: `Search in ${w.to}` })] : [])), said,
    h('div', { className: 'row' }, h('button', { textContent: 'Added, next song', onclick: () => move(1) }), h('button', { textContent: 'Not found, skip', onclick: () => { w.missed.push(w.at); move(1); } }), h('button', { textContent: 'Back', disabled: !w.at, onclick: () => move(-1) }), close),
    h('p', { className: 'dim', textContent: `The next name is copied for you each time. Paste it in ${w.to}, add the song, then come back here.` }));
  return copy;
}
$('walk').onclose = offerWalk;
musicSteps(); offerWalk();

/* ---------- Help ---------- */
const STEPS = [
  ['Add your media', 'Press Choose photos and videos to open your phone photo picker, or Add a whole folder to take everything in it. Use Add files or exports for songs and zips. Media mover sees only what you choose.', 'addPhotos'],
  ['Get media out of a social app', 'Open the app on your phone, save what you want, then add it here. Pick the app in the list for the steps. It also shows how to ask for everything at once, which takes longer.', 'guideBand'],
  ['Uncheck what should stay behind', 'Everything starts selected. Tap an item to uncheck it, or drag across several. To clear a whole group, pick a month, album or app, then press Uncheck these. Undo takes back a mistake.', 'tools'],
  ['Review the list', 'Press Review and copy. You see how many items, how big they are and anything worth a second look. Nothing has moved yet.', 'review'],
  ['Copy', 'Send to another app, choose a folder, or make a zip. You see the choices your device allows. If you picked just one item, you can save it by itself. You can pause or stop. At the end you see what copied and can retry anything that failed.', '']
];
const ASK = [
  ['Remove extra copies or screenshots?', 'Set Show only to Extra copies or Screenshots, then press Uncheck these. Set it back to All items to see the rest.'],
  ['Move my downloads and playlists to another music app?', 'Press Music and playlists at the top, choose the app you are leaving and the one you are moving to, and follow the steps. The song list moves, then you download the songs again in the new app.'],
  ['Have the songs download by themselves?', 'Move to Spotify, Apple Music or YouTube Music and switch on downloads once, as the steps show. That app then does the downloading. No other app or website can start a download inside it for you.'],
  ['Copy a long list quickly?', 'Record your phone screen while you scroll the list slowly, then press Music and playlists at the top and Read a song list. Turn on Do Not Disturb first so messages do not cover the songs.'],
  ['Move without giving anyone my login?', 'Yes. Press Music and playlists at the top and keep How set to Without signing in anywhere. You record or screenshot the list in the app you already use, this page reads the names on your device, and you add the songs in your new app yourself. For photos and videos, save them to your phone from inside the app, then add them here.'],
  ['Leave the app while it works?', 'Song by song keeps your place even if you close the page. Copying photos, videos and files needs this page open and on screen, because phones pause pages you leave.'],
  ['Have it type the songs for me?', 'Phones do not let a web page type or tap inside another app. Soundiiz is the hands-free way, because it connects to your music accounts directly.'],
  ['Copy a playlist with my own song files?', 'Add the playlist file and your song files. Open Check songs under the playlist and choose a file for any song marked Not sure. The copy also has a song list you can try importing into another music service.'],
  ['Put the copies on my phone or in the cloud?', 'On a phone, press Review and copy, then Send to another app if you see it, and pick the app or save to your photos. On a computer, copy into your Google Drive, iCloud Drive, OneDrive or Dropbox folder and it uploads by itself. With a zip, open it, then add the files to the app you want.'],
  ['Let Media mover open Snapchat or Instagram itself?', 'Phones do not allow that for any app. The permission you see in other apps is for your phone photo library, not for what is stored inside another app. Save the items to your phone first, then pick them here.'],
  ['Put everything on a USB stick?', 'Press Photos and videos at the top and open Copy to a USB stick. It covers computers, Android and iPhone, and which adapter you need.'],
  ['Fix a copy that failed or stopped?', 'Press Try again or Continue on the last screen. If you closed the page, add the same files and choose the same folder. Files already there are not copied twice.'],
  ['Know what happens to my files?', 'Everything is read and copied on this device. Nothing is uploaded, unless you send files to an app yourself.'],
  ['Know my originals are safe?', 'Media mover only makes copies. It never changes or deletes what you added.']
];
let step = 0;
function stage(k) { [...$('steps').children].forEach((li, j) => j === k ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current')); }
function showStep(k) {
  step = k; const [title, text, id] = STEPS[k], el = id && $(id);
  $('helpStep').replaceChildren(h('p', { className: 'dim', textContent: `Step ${k + 1} of ${STEPS.length}` }), h('h3', { textContent: title }), h('p', { textContent: text }),
    ...(el && el.getClientRects().length ? [h('button', { textContent: 'Show me where', onclick: () => {
      $('guide').close(); el.scrollIntoView({ block: el.offsetHeight > innerHeight / 2 ? 'start' : 'center' });
      el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 3000);
    } })] : []));
  $('helpBack').disabled = !k; $('helpNext').textContent = k < STEPS.length - 1 ? 'Next' : 'Got it';
}
const openHelp = () => { showStep(items.length ? 2 : 0); $('guide').showModal(); };
$('help').onclick = $('helpBar').onclick = openHelp;
$('helpBack').onclick = () => showStep(step - 1);
$('helpNext').onclick = () => step < STEPS.length - 1 ? showStep(step + 1) : $('guide').close();
$('helpClose').onclick = () => $('guide').close();
$('guide').onclose = () => { try { localStorage.setItem('mediaMoverHelpSeen', '1'); } catch {} };
$('helpAsk').append(...ASK.map(([q, a]) => h('details', {}, h('summary', { textContent: q }), h('p', { textContent: a }))));
stage(0);
let helpSeen = false; try { helpSeen = !!localStorage.getItem('mediaMoverHelpSeen'); } catch {}
if (!helpSeen) openHelp();
// Files sent here from another app's share menu wait in this cache (see sw.js).
if (new URLSearchParams(location.search).has('shared')) (async () => {
  history.replaceState(null, '', location.pathname);
  const box = await caches.open('shared-in'), got = [];
  for (const key of await box.keys()) { const r = await box.match(key), b = await r.blob(); got.push(new File([b], decodeURIComponent(r.headers.get('x-name')), { type: b.type, lastModified: +r.headers.get('x-date') || Date.now() })); }
  if (!got.length) return say('Nothing arrived from the other app. Try sharing fewer items at once.');
  $('guide').close(); await take(got); await caches.delete('shared-in');
})().catch(() => say('What you shared could not be opened. Add it with the button instead.'));
if (!window.zip) say('The zip reader did not load. Check your connection and reload before adding exports.');
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
