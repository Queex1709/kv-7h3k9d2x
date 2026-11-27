(function () {
  'use strict';
  var D = window.RadarDiff;
  var CATS = D.CATS;

  var TYPE = {
    nova: { label: 'Nová provozovna', bg: '#E3F3E8', fg: '#14532D' },
    najemce: { label: 'Změna nájemce', bg: '#FFEFD0', fg: '#6B3A00' },
    zruseno: { label: 'Zrušeno', bg: '#E9EAEC', fg: '#43474F' }
  };
  var STATUS = {
    novy: { label: 'Nový lead', bg: '#FCE4E7', fg: '#8A0A20', bar: '#C8102E' },
    osloveno: { label: 'Osloveno', bg: '#E1ECFA', fg: '#133C75', bar: '#2F6DB5' },
    uzavreno: { label: 'Uzavřeno', bg: '#2B2E33', fg: '#FFFFFF', bar: '#2B2E33' }
  };
  var NEXT = { novy: 'osloveno', osloveno: 'uzavreno', uzavreno: 'novy' };
  var NACE_TXT = {
    '47.11': 'Nespecializované prodejny s převahou potravin', '47.21': 'Ovoce a zelenina', '47.24': 'Pečivo a cukrářské výrobky',
    '47.25': 'Nápoje', '47.26': 'Tabákové výrobky', '47.29': 'Ostatní potraviny', '47.78': 'Ostatní specializovaný maloobchod'
  };
  var POS_LIMIT = 500;

  var state = {
    view: 'events', district: 'all', type: 'all', dist: 'all', cat: 'all', q: '',
    data: { premises: [], events: [], closed: [], demo: false }, mode: 'github',
    statuses: {}, distrib: null, lastSeen: null, evByPrem: {}, banner: ''
  };

  /* ---------- pomocné ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function pad2(n) { return ('0' + n).slice(-2); }
  function isoDate(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function fmtDate(iso) { return (+iso.slice(8, 10)) + '. ' + (+iso.slice(5, 7)) + '. ' + iso.slice(0, 4); }
  function fmtNum(n) { return Number(n).toLocaleString('cs-CZ'); }
  function distName(d) { return d === 'P1' ? 'Praha 1' : (d === 'P2' ? 'Praha 2' : '—'); }
  function mapUrl(x) { return 'https://mapy.cz/zakladni?q=' + encodeURIComponent(x.street + (x.psc ? ', ' + x.psc : '') + ' Praha'); }
  function icpOf(id) { var s = String(id).replace(/^z-/, ''); return /@/.test(s) ? '' : s; }
  function naceText(x) { return x.nace === 'ČNB' ? 'Směnárna – licence ČNB' : (x.nace ? 'CZ-NACE ' + x.nace + (NACE_TXT[x.nace] ? ' – ' + NACE_TXT[x.nace] : '') : ''); }
  function todayIso() { return isoDate(new Date()); }
  function addDays(iso, n) { var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDate(d); }

  var memStore = {};
  var dbp = new Promise(function (res) {
    try {
      var r = indexedDB.open('radar-provozoven', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { res(null); };
    } catch (e) { res(null); }
  });
  function kvGet(k) {
    return dbp.then(function (db) {
      if (!db) return memStore[k];
      return new Promise(function (res) {
        try { var q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = function () { res(q.result); }; q.onerror = function () { res(undefined); }; }
        catch (e) { res(memStore[k]); }
      });
    });
  }
  function kvSet(k, v) {
    memStore[k] = v;
    return dbp.then(function (db) {
      if (!db) return;
      return new Promise(function (res) {
        try { var tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = res; tx.onerror = res; } catch (e) { res(); }
      });
    });
  }
  function kvDel(k) {
    delete memStore[k];
    return dbp.then(function (db) {
      if (!db) return;
      return new Promise(function (res) {
        try { var tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(k); tx.oncomplete = res; tx.onerror = res; } catch (e) { res(); }
      });
    });
  }

  var keyCache = new WeakMap(), hayCache = new WeakMap();
  function keyOf(x) { var k = keyCache.get(x); if (k === undefined) { k = D.addrKey(x.street); keyCache.set(x, k); } return k; }
  function hayOf(x) { var h = hayCache.get(x); if (h === undefined) { h = D.norm(x.name + ' ' + x.street + ' ' + x.ico + ' ' + icpOf(x.id)); hayCache.set(x, h); } return h; }

  function distribOf(x) {
    if (state.distrib) return state.distrib.icos.has(x.ico) || state.distrib.keys.has(keyOf(x));
    return !!x.distrib;
  }
  function statusOf(e) { return state.statuses[e.id] || 'novy'; }

  /* ---------- data ---------- */
  function prepare() {
    var t = new Date();
    var data = state.data;
    data.premises = data.premises || []; data.events = data.events || []; data.closed = data.closed || [];
    data.events.forEach(function (e) {
      if (!e.d) e.d = isoDate(new Date(t.getFullYear(), t.getMonth(), t.getDate() - (e.ago || 0)));
    });
    data.events.sort(function (a, b) { return a.d < b.d ? 1 : (a.d > b.d ? -1 : 0); });
    data.premises.sort(function (a, b) {
      return (a.dist || '').localeCompare(b.dist || '') || a.street.localeCompare(b.street, 'cs');
    });
    state.evByPrem = {};
    data.events.forEach(function (e) { if (e.type !== 'zruseno') state.evByPrem[e.id] = e; });
  }

  function loadRemote() {
    return fetch('data/data.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  /* ---------- filtry ---------- */
  function pass(x, withType) {
    if (state.district !== 'all' && x.dist !== state.district) return false;
    if (state.cat !== 'all' && x.cat !== state.cat) return false;
    if (state.dist !== 'all' && (state.dist === 'yes') !== distribOf(x)) return false;
    if (withType && state.type !== 'all' && x.type !== state.type) return false;
    var q = D.norm(state.q);
    if (q && hayOf(x).indexOf(q) === -1) return false;
    return true;
  }
  function filteredEvents() { return state.data.events.filter(function (e) { return pass(e, true); }); }
  function filteredPremises() { return state.data.premises.filter(function (p) { return pass(p, false); }); }
  function inDistrict(list) { return list.filter(function (x) { return state.district === 'all' || x.dist === state.district; }); }

  /* ---------- vykreslení ---------- */
  function btns(defs, cur, act, chip) {
    return defs.map(function (d) {
      var on = cur === d[0];
      return '<button type="button" class="btn' + (chip ? ' chip' : '') + (on ? ' on' : '') + '" data-act="' + act +
        '" data-val="' + d[0] + '" aria-pressed="' + on + '">' + esc(d[1]) + '</button>';
    }).join('');
  }
  function typeBadge(e, sm) { var t = TYPE[e.type]; return '<span class="badge' + (sm ? ' sm' : '') + '" style="background:' + t.bg + ';color:' + t.fg + '">' + t.label + '</span>'; }
  function distBadge(x, sm) { var y = distribOf(x); return '<span class="badge' + (sm ? ' sm' : '') + ' ' + (y ? 'd-yes' : 'd-no') + '">' + (y ? 'Máme distribuci' : 'Bez distribuce') + '</span>'; }
  function statusPill(e) {
    var s = STATUS[statusOf(e)];
    return '<span class="p" style="background:' + s.bg + ';color:' + s.fg + '"><span>' + s.label + '</span>' +
      '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>';
  }
  function mapLink(x) {
    return '<a class="maplink" href="' + mapUrl(x) + '" target="_blank" rel="noopener noreferrer" aria-label="Otevřít adresu ' + esc(x.street) + ' na Mapy.cz v nové záložce"><span>Mapy.cz</span>' +
      '<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg></a>';
  }

  function renderFilters() {
    var evs = state.data.events, prs = state.data.premises;
    var all = (state.view === 'events' || state.view === 'board') ? evs : prs;
    function cd(d) { return all.filter(function (x) { return d === 'all' || x.dist === d; }).length; }
    var scope = inDistrict(evs);
    function ct(t) { return scope.filter(function (x) { return t === 'all' || x.type === t; }).length; }
    var scopeAll = inDistrict(all);
    function cx(v) { return scopeAll.filter(function (x) { return v === 'all' || (v === 'yes') === distribOf(x); }).length; }
    $('districtBtns').innerHTML = btns([['all', 'Vše (' + cd('all') + ')'], ['P1', 'Praha 1 (' + cd('P1') + ')'], ['P2', 'Praha 2 (' + cd('P2') + ')']], state.district, 'district', false);
    $('typeBtns').innerHTML = btns([['all', 'Všechny typy (' + ct('all') + ')'], ['nova', 'Nová provozovna (' + ct('nova') + ')'],
      ['najemce', 'Změna nájemce (' + ct('najemce') + ')'], ['zruseno', 'Zrušeno (' + ct('zruseno') + ')']], state.type, 'type', true);
    $('distBtns').innerHTML = btns([['all', 'Vše (' + cx('all') + ')'], ['yes', 'Máme distribuci (' + cx('yes') + ')'], ['no', 'Bez distribuce (' + cx('no') + ')']], state.dist, 'dist', true);
    $('viewBtns').innerHTML = btns([['events', 'Změny'], ['board', 'Dlaždice'], ['map', 'Mapa'], ['pos', 'Všechna POS']], state.view, 'view', false);
  }

  function renderCards() {
    var weekStart = addDays(todayIso(), -6);
    var evs = inDistrict(state.data.events), prs = inDistrict(state.data.premises);
    var wk = evs.filter(function (e) { return e.d >= weekStart; });
    var wkNew = wk.filter(function (e) { return e.type === 'nova'; });
    var wkSwap = wk.filter(function (e) { return e.type === 'najemce'; });
    var open = evs.filter(function (e) { return e.type !== 'zruseno' && statusOf(e) === 'novy' && !distribOf(e); });
    function split(list, base) {
      if (state.district !== 'all') return base + ' · ' + distName(state.district);
      return base + ' · P1: ' + list.filter(function (x) { return x.dist === 'P1'; }).length + ' · P2: ' + list.filter(function (x) { return x.dist === 'P2'; }).length;
    }
    var withD = prs.filter(distribOf).length;
    var pct = prs.length ? Math.round(withD / prs.length * 100) : 0;
    var p1 = state.data.premises.filter(function (x) { return x.dist === 'P1'; }).length;
    var p2 = state.data.premises.filter(function (x) { return x.dist === 'P2'; }).length;
    var totalSub = (state.district === 'all' ? 'P1: ' + fmtNum(p1) + ' · P2: ' + fmtNum(p2) : distName(state.district)) + ' · distribuce ' + pct + ' %';
    var a = 'aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
    function card(title, bg, svg, num, sub) {
      return '<div class="card"><div class="h"><div>' + title + '</div><div class="ico" style="background:' + bg + '">' + svg + '</div></div><div class="num">' + num + '</div><div class="s">' + esc(sub) + '</div></div>';
    }
    $('cards').innerHTML =
      card('Nové provozovny (7 dní)', '#FCE4E7', '<svg ' + a + ' stroke="#8A0A20"><path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v11h16V9"/><path d="M12 13v4M10 15h4"/></svg>', wkNew.length, split(wkNew, 'Za posledních 7 dní')) +
      card('Změna nájemce na stejné adrese', '#FFEFD0', '<svg ' + a + ' stroke="#6B3A00"><path d="M4 8h14l-3-3"/><path d="M20 16H6l3 3"/></svg>', wkSwap.length, split(wkSwap, 'Za posledních 7 dní')) +
      card('Nové leady bez naší distribuce', '#E1ECFA', '<svg ' + a + ' stroke="#133C75"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>', open.length, 'Sem poslat OZ jako první') +
      card('Celkem sledovaných POS P1 / P2', '#E9EAEC', '<svg ' + a + ' stroke="#2B2E33"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>', fmtNum(prs.length), totalSub);
  }

  function renderEvents(list) {
    var today = todayIso(), yest = addDays(today, -1);
    $('evRows').innerHTML = list.map(function (e) {
      var rel = e.d === today ? 'dnes' : (e.d === yest ? 'včera' : '');
      return '<div class="row" role="row">' +
        '<div role="cell"><div class="b num-t">' + fmtDate(e.d) + '</div>' + (rel ? '<div class="sub">' + rel + '</div>' : '') + '</div>' +
        '<div role="cell">' + typeBadge(e) + '</div>' +
        '<div role="cell" style="min-width:0"><div class="b">' + esc(e.name) + '</div><div class="sub num-t">IČO ' + esc(e.ico || '—') + (icpOf(e.id) ? ' · IČP ' + esc(icpOf(e.id)) : '') + '</div>' +
          (e.type === 'najemce' && e.prevName ? '<div class="prev">Dříve: ' + esc(e.prevName) + (e.prevIco ? ' (IČO ' + esc(e.prevIco) + ')' : '') + '</div>' : '') + '</div>' +
        '<div role="cell" style="min-width:0"><div style="font-weight:500">' + esc(e.street) + '</div><div class="sub">' + esc((e.psc || '') + ' ' + distName(e.dist)) + '</div>' + mapLink(e) + '</div>' +
        '<div role="cell" style="min-width:0"><div class="b">' + CATS[e.cat] + '</div><div class="sub">' + esc(naceText(e)) + '</div></div>' +
        '<div role="cell">' + distBadge(e) + '</div>' +
        '<div role="cell">' + (e.type === 'zruseno' ? '<span class="sub">—</span>' :
          '<button type="button" class="cycle" data-act="cycle" data-val="' + esc(e.id) + '" aria-label="Stav oslovení: ' + STATUS[statusOf(e)].label + '. Změnit na ' + STATUS[NEXT[statusOf(e)]].label + '">' + statusPill(e) + '</button>') + '</div>' +
        '</div>';
    }).join('');
  }

  function renderBoard(list) {
    var leads = list.filter(function (e) { return e.type !== 'zruseno'; });
    $('view-board').innerHTML = ['novy', 'osloveno', 'uzavreno'].map(function (s) {
      var items = leads.filter(function (e) { return statusOf(e) === s; });
      var body = items.length ? items.map(function (e) {
        return '<div class="kc" draggable="true" data-id="' + esc(e.id) + '">' +
          '<div class="irow">' + typeBadge(e, true) + distBadge(e, true) + '</div>' +
          '<div class="b">' + esc(e.name) + '</div><div class="sub num-t">IČO ' + esc(e.ico || '—') + '</div>' +
          '<div style="margin-top:2px;font-size:13px">' + esc(e.street) + ', ' + esc(distName(e.dist)) + '</div>' +
          (e.type === 'najemce' && e.prevName ? '<div class="prev">Dříve: ' + esc(e.prevName) + '</div>' : '') +
          '<div class="sub">' + CATS[e.cat] + ' · ' + fmtDate(e.d) + '</div>' + mapLink(e) +
          '<button type="button" class="kmove" data-act="cycle" data-val="' + esc(e.id) + '">' + (s === 'uzavreno' ? 'Vrátit na Nový lead' : 'Posunout na: ' + STATUS[NEXT[s]].label) + '</button></div>';
      }).join('') : '<div class="colempty">Zatím nic. Karty sem můžete přetáhnout myší.</div>';
      return '<div class="col" data-drop="' + s + '"><div class="colhd" style="border-top-color:' + STATUS[s].bar + '"><b>' + STATUS[s].label + '</b><span class="cnt">' + items.length + '</span></div><div class="colbody">' + body + '</div></div>';
    }).join('');
    return leads.length;
  }

  function renderPos(list) {
    var shown = list.slice(0, POS_LIMIT);
    $('posRows').innerHTML = shown.map(function (p) {
      var ev = state.evByPrem[p.id];
      return '<div class="row" role="row">' +
        '<div role="cell" style="min-width:0"><div class="b">' + esc(p.name) + '</div><div class="sub num-t">IČO ' + esc(p.ico || '—') + (icpOf(p.id) ? ' · IČP ' + esc(icpOf(p.id)) : '') + '</div>' +
          (ev ? '<div style="margin-top:2px">' + typeBadge(ev, true) + '</div>' : '') + '</div>' +
        '<div role="cell" style="min-width:0"><div style="font-weight:500">' + esc(p.street) + '</div><div class="sub">' + esc(p.psc || '') + '</div>' + mapLink(p) + '</div>' +
        '<div role="cell" style="min-width:0"><div class="b">' + CATS[p.cat] + '</div><div class="sub">' + esc(naceText(p)) + '</div></div>' +
        '<div role="cell">' + distBadge(p) + '</div>' +
        '<div role="cell">' + esc(distName(p.dist)) + '</div></div>';
    }).join('');
    var more = $('posMore');
    more.hidden = list.length <= POS_LIMIT;
    more.textContent = 'Zobrazeno prvních ' + POS_LIMIT + ' z ' + fmtNum(list.length) + ' míst. Celý seznam získáte exportem do Excelu.';
  }

  var map = null, layer = null;
  function popupHtml(p, ev) {
    return '<div class="b">' + esc(p.name) + '</div><div class="sub num-t">IČO ' + esc(p.ico || '—') + '</div>' +
      '<div style="margin-top:4px">' + esc(p.street) + ', ' + esc(distName(p.dist)) + '</div><div class="sub">' + CATS[p.cat] + '</div>' +
      '<div class="irow" style="margin-top:6px">' + distBadge(p, true) + (ev ? typeBadge(ev, true) : '') + '</div>' +
      (ev && ev.type === 'najemce' && ev.prevName ? '<div class="prev">Dříve: ' + esc(ev.prevName) + '</div>' : '') +
      '<div style="margin-top:6px"><a href="' + mapUrl(p) + '" target="_blank" rel="noopener noreferrer">Otevřít na Mapy.cz</a></div>';
  }
  function renderMap(list) {
    if (!map) {
      map = L.map('map', { preferCanvas: true }).setView([50.0825, 14.4260], 14);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; přispěvatelé <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(map);
      layer = L.layerGroup().addTo(map);
    }
    layer.clearLayers();
    var pts = list.filter(function (p) { return typeof p.lat === 'number' && typeof p.lon === 'number'; });
    var bounds = [];
    pts.forEach(function (p) {
      var d = distribOf(p), ev = state.evByPrem[p.id];
      var isNew = !!ev && statusOf(ev) === 'novy';
      var ll = [p.lat, p.lon];
      if (isNew) L.circleMarker(ll, { radius: 14, color: '#1F5FBF', weight: 3, fill: false, interactive: false }).addTo(layer);
      L.circleMarker(ll, { radius: isNew ? 9 : 7, color: d ? '#FFFFFF' : '#C8102E', weight: d ? 2 : 3, fillColor: d ? '#2B2E33' : '#FFFFFF', fillOpacity: 1 })
        .bindPopup(popupHtml(p, ev)).addTo(layer);
      bounds.push(ll);
    });
    var note = 'Na mapě: ' + fmtNum(pts.length) + ' z ' + fmtNum(list.length) + ' míst' + (pts.length < list.length ? ' (ostatní nemají souřadnice).' : '.');
    if (!state.distrib && !state.data.demo && !list.some(function (p) { return p.distrib; })) note += ' Seznam distribuce není nahrán, proto jsou všechna místa bez distribuce.';
    $('mapNote').textContent = note;
    setTimeout(function () {
      map.invalidateSize();
      if (bounds.length) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 });
    }, 30);
    return pts.length;
  }

  function renderChrome() {
    var m = state.mode, d = state.data;
    var dot = $('modeDot'), txt = $('modeText'), tag = $('dataTag');
    dot.className = 'dot' + (d.demo ? ' warn' : '');
    if (d.demo) { txt.textContent = 'Ukázková data'; }
    else if (m === 'local') { txt.textContent = 'Vlastní data (nahráno ' + fmtDate(String(d.generated || todayIso()).slice(0, 10)) + ')'; }
    else { txt.textContent = d.generated ? 'Aktualizováno ' + fmtDate(String(d.generated).slice(0, 10)) : 'Data načtena'; }
    tag.className = 'tag' + (d.demo ? ' demo' : '');
    tag.textContent = d.demo ? 'Ukázková data: firmy, IČO a polohy jsou smyšlené' : fmtNum(d.premises.length) + ' POS · ' + fmtNum(d.events.length) + ' událostí';
    $('foot').textContent = state.distrib
      ? 'Seznam distribuce: ' + state.distrib.name + ' (' + fmtNum(state.distrib.count) + ' záznamů, nahráno ' + fmtDate(String(state.distrib.at).slice(0, 10)) + '). Zůstává jen v tomto prohlížeči.'
      : (d.demo ? 'U ukázkových dat je distribuce vymyšlená.' : 'Seznam distribuce zatím není nahrán (Data a import).');
    var b = $('banner');
    if (state.banner) {
      b.hidden = false;
      b.innerHTML = '<div class="banner"><span>' + esc(state.banner) + '</span><span class="group"><button type="button" class="btn sec" data-act="showNew">Zobrazit</button><button type="button" class="btn sec" data-act="hideBanner">Skrýt</button></span></div>';
    } else { b.hidden = true; b.innerHTML = ''; }
  }

  function render() {
    renderChrome();
    renderFilters();
    renderCards();
    var v = state.view, count = 0, total = 0, text = '';
    ['events', 'board', 'map', 'pos'].forEach(function (k) { $('view-' + k).hidden = k !== v; });
    $('typeWrap').hidden = (v === 'map' || v === 'pos');
    if (v === 'events') {
      var evs = filteredEvents(); renderEvents(evs); count = evs.length; total = state.data.events.length;
      text = 'Zobrazeno ' + count + ' z ' + total + ' událostí';
    } else if (v === 'board') {
      var n = renderBoard(filteredEvents()); count = n; total = state.data.events.filter(function (e) { return e.type !== 'zruseno'; }).length;
      text = 'Leadů: ' + n + ' z ' + total;
    } else if (v === 'map') {
      var pl = filteredPremises(); count = renderMap(pl); total = state.data.premises.length;
      text = 'Na mapě ' + fmtNum(count) + ' míst';
    } else {
      var pp = filteredPremises(); renderPos(pp); count = pp.length; total = state.data.premises.length;
      text = 'Zobrazeno ' + fmtNum(count) + ' z ' + fmtNum(total) + ' míst';
    }
    $('resultText').textContent = text;
    $('empty').hidden = !(count === 0 && v !== 'board');
    if (v === 'board') $('empty').hidden = true;
  }

  /* ---------- export ---------- */
  function exportXlsx() {
    var evs = filteredEvents(), pos = filteredPremises();
    var wb = XLSX.utils.book_new();
    var ev = [['Datum zjištění', 'Typ změny', 'Subjekt', 'IČO', 'IČP provozovny', 'Adresa provozovny', 'PSČ', 'Městská část', 'Obor činnosti', 'CZ-NACE', 'Naše distribuce', 'Stav oslovení', 'Dříve (název)', 'Dříve (IČO)', 'Mapy.cz']]
      .concat(evs.map(function (e) {
        return [fmtDate(e.d), TYPE[e.type].label, e.name, e.ico || '', icpOf(e.id), e.street, e.psc || '', distName(e.dist), CATS[e.cat], e.nace || '',
          distribOf(e) ? 'Ano' : 'Ne', e.type === 'zruseno' ? '' : STATUS[statusOf(e)].label, e.prevName || '', e.prevIco || '', mapUrl(e)];
      }));
    var ps = [['Subjekt', 'IČO', 'IČP provozovny', 'Adresa provozovny', 'PSČ', 'Městská část', 'Obor činnosti', 'CZ-NACE', 'Naše distribuce', 'Mapy.cz']]
      .concat(pos.map(function (p) {
        return [p.name, p.ico || '', icpOf(p.id), p.street, p.psc || '', distName(p.dist), CATS[p.cat], p.nace || '', distribOf(p) ? 'Ano' : 'Ne', mapUrl(p)];
      }));
    var w1 = XLSX.utils.aoa_to_sheet(ev), w2 = XLSX.utils.aoa_to_sheet(ps);
    w1['!cols'] = [{ wch: 14 }, { wch: 18 }, { wch: 36 }, { wch: 11 }, { wch: 14 }, { wch: 24 }, { wch: 9 }, { wch: 12 }, { wch: 22 }, { wch: 9 }, { wch: 14 }, { wch: 13 }, { wch: 30 }, { wch: 11 }, { wch: 40 }];
    w2['!cols'] = [{ wch: 36 }, { wch: 11 }, { wch: 14 }, { wch: 24 }, { wch: 9 }, { wch: 12 }, { wch: 22 }, { wch: 9 }, { wch: 14 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(wb, w1, 'Změny');
    XLSX.utils.book_append_sheet(wb, w2, 'Všechna POS');
    XLSX.writeFile(wb, 'radar-provozoven-' + todayIso() + '.xlsx');
  }

  /* ---------- import ---------- */
  function decodeText(buf) {
    var t = new TextDecoder('utf-8').decode(buf);
    if (t.indexOf('�') !== -1) { try { t = new TextDecoder('windows-1250').decode(buf); } catch (e) { /* nechat utf-8 */ } }
    return t;
  }
  function readTable(file) {
    return file.arrayBuffer().then(function (buf) {
      if (/\.(csv|txt)$/i.test(file.name)) return D.parseCsv(decodeText(buf));
      var wb = XLSX.read(buf, { type: 'array' });
      return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
    });
  }
  function show(el, html, err) { el.hidden = false; el.className = 'res' + (err ? ' err' : ''); el.innerHTML = html; }
  function mapList(map) {
    return Object.keys(map).map(function (k) { return '<li>' + esc(k) + ' ← „' + esc(map[k]) + '“</li>'; }).join('');
  }
  var pending = null;

  function onPremFile(ev) {
    var f = ev.target.files[0]; if (!f) return;
    var res = $('resPrem'); pending = null;
    show(res, 'Načítám…');
    readTable(f).then(function (rows) {
      if (!rows.length) throw new Error('Soubor neobsahuje žádné řádky.');
      var r = D.rowsToPremises(rows);
      if (!r.premises.length) throw new Error(r.warnings.join(' ') || 'Nepodařilo se načíst žádná prodejní místa.');
      var inScope = r.premises.filter(function (p) { return p.dist === 'P1' || p.dist === 'P2'; });
      var dropped = 0;
      if (inScope.length && inScope.length < r.premises.length) { dropped = r.premises.length - inScope.length; r.premises = inScope; }
      var hadLocal = state.mode === 'local';
      var prevIdx = {};
      if (hadLocal) state.data.premises.forEach(function (p) { prevIdx[p.id] = p; });
      var out = D.applyDiff({ premises: prevIdx, events: hadLocal ? state.data.events : [], closed: hadLocal ? state.data.closed : [] }, r.premises, todayIso());
      var c = { P1: 0, P2: 0, x: 0 };
      r.premises.forEach(function (p) { if (p.dist === 'P1') c.P1++; else if (p.dist === 'P2') c.P2++; else c.x++; });
      var cnt = { nova: 0, najemce: 0, zruseno: 0 };
      out.created.forEach(function (e) { cnt[e.type]++; });
      var html = '<b>Načteno ' + fmtNum(r.premises.length) + ' míst</b> (Praha 1: ' + c.P1 + ', Praha 2: ' + c.P2 + (c.x ? ', nezařazeno: ' + c.x : '') + (r.skipped ? ', přeskočeno: ' + r.skipped : '') + (dropped ? ', mimo Prahu 1 a 2 vynecháno: ' + dropped : '') + ').' +
        '<ul>' + mapList(r.map) + '</ul>' +
        (r.warnings.length ? '<div><b>Pozor:</b> ' + esc(r.warnings.join(' ')) + '</div>' : '') +
        (hadLocal ? '<div style="margin-top:6px">Oproti předchozímu nahrání: nové ' + cnt.nova + ', změna nájemce ' + cnt.najemce + ', zrušeno ' + cnt.zruseno + '.</div>'
          : '<div style="margin-top:6px">První nahrání se uloží jako výchozí stav. Změny se začnou ukazovat od dalšího nahrání.</div>') +
        '<div class="group"><button type="button" class="btn dl" data-act="applyPrem">Použít tento seznam</button><button type="button" class="btn sec" data-act="cancelPrem">Zrušit</button></div>';
      pending = out.state;
      show(res, html);
    }).catch(function (e) { show(res, esc(e.message || e), true); });
  }

  function applyPrem() {
    if (!pending) return;
    state.data = { demo: false, generated: new Date().toISOString(), premises: Object.keys(pending.premises).map(function (k) { return pending.premises[k]; }), events: pending.events, closed: pending.closed };
    state.mode = 'local'; pending = null;
    kvSet('local', state.data);
    prepare(); render();
    show($('resPrem'), 'Hotovo. Seznam je uložen v tomto prohlížeči.');
    $('fPrem').value = '';
  }

  function onDistFile(ev) {
    var f = ev.target.files[0]; if (!f) return;
    var res = $('resDist');
    show(res, 'Načítám…');
    readTable(f).then(function (rows) {
      if (!rows.length) throw new Error('Soubor neobsahuje žádné řádky.');
      var map = D.detectColumns(Object.keys(rows[0]));
      if (!map.ico && !map.address && !map.street) throw new Error('Nenalezen sloupec IČO ani Adresa/Ulice. Přejmenujte záhlaví sloupců.');
      var icos = [], keys = [], seenI = {}, seenK = {};
      rows.forEach(function (r) {
        if (map.ico) {
          var i = String(r[map.ico]).replace(/\D/g, '');
          if (i) { i = ('00000000' + i).slice(-8); if (!seenI[i]) { seenI[i] = 1; icos.push(i); } }
        }
      });
      if (map.address || map.street) {
        D.rowsToPremises(rows, map).premises.forEach(function (p) {
          var k = D.addrKey(p.street); if (k && !seenK[k]) { seenK[k] = 1; keys.push(k); }
        });
      }
      var cand = { icos: new Set(icos), keys: new Set(keys) };
      var hit = state.data.premises.filter(function (p) { return cand.icos.has(p.ico) || cand.keys.has(keyOf(p)); }).length;
      var obj = { icos: icos, keys: keys, name: f.name, at: new Date().toISOString(), count: rows.length };
      state.distrib = { icos: cand.icos, keys: cand.keys, name: obj.name, at: obj.at, count: obj.count };
      kvSet('distrib', obj);
      render();
      var n = state.data.premises.length;
      show(res, '<b>Uloženo.</b> Načteno ' + fmtNum(rows.length) + ' řádků (IČO: ' + icos.length + ', adres: ' + keys.length + ').<ul>' + mapList(map) + '</ul>' +
        '<div>Shoda s ' + fmtNum(hit) + ' z ' + fmtNum(n) + ' prodejních míst' + (n ? ' (' + Math.round(hit / n * 100) + ' %)' : '') + '.</div>');
      $('fDist').value = '';
    }).catch(function (e) { show(res, esc(e.message || e), true); });
  }

  function resetLocal() {
    kvDel('local'); kvDel('statuses'); state.statuses = {}; pending = null;
    return loadRemote().then(function (d) { state.data = d; state.mode = d.demo ? 'demo' : 'github'; }).catch(function () { state.data = { premises: [], events: [], closed: [], demo: false }; state.mode = 'github'; })
      .then(function () { prepare(); render(); show($('resReset'), 'Nahraná data a stavy oslovení byly smazány.'); });
  }
  function resetDist() {
    kvDel('distrib'); state.distrib = null; render(); show($('resReset'), 'Seznam distribuce byl smazán.');
  }

  /* ---------- události ---------- */
  function cycle(id) {
    var cur = state.statuses[id] || 'novy';
    state.statuses[id] = NEXT[cur];
    kvSet('statuses', state.statuses);
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (e.target.closest && e.target.closest('#exportBtn')) { try { exportXlsx(); } catch (x) { alert('Export se nepodařil: ' + x.message); } return; }
    if (!el) return;
    var act = el.getAttribute('data-act'), val = el.getAttribute('data-val');
    if (act === 'district') state.district = val;
    else if (act === 'type') state.type = val;
    else if (act === 'dist') state.dist = val;
    else if (act === 'view') state.view = val;
    else if (act === 'cycle') cycle(val);
    else if (act === 'hideBanner') state.banner = '';
    else if (act === 'showNew') { state.banner = ''; state.view = 'events'; state.type = 'all'; }
    else if (act === 'applyPrem') { applyPrem(); return; }
    else if (act === 'cancelPrem') { pending = null; $('resPrem').hidden = true; $('fPrem').value = ''; return; }
    render();
  });

  var dragId = null;
  document.addEventListener('dragstart', function (e) {
    var kc = e.target.closest ? e.target.closest('.kc') : null; if (!kc) return;
    dragId = kc.getAttribute('data-id');
    try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch (x) { /* nic */ }
  });
  document.addEventListener('dragover', function (e) {
    var col = e.target.closest ? e.target.closest('[data-drop]') : null; if (!col || dragId === null) return;
    e.preventDefault(); col.classList.add('over');
  });
  document.addEventListener('dragleave', function (e) { var col = e.target.closest ? e.target.closest('[data-drop]') : null; if (col) col.classList.remove('over'); });
  document.addEventListener('drop', function (e) {
    var col = e.target.closest ? e.target.closest('[data-drop]') : null; if (!col || dragId === null) return;
    e.preventDefault();
    state.statuses[dragId] = col.getAttribute('data-drop'); kvSet('statuses', state.statuses);
    dragId = null; render();
  });
  document.addEventListener('dragend', function () { dragId = null; render(); });

  $('q').addEventListener('input', function (e) { state.q = e.target.value; render(); });
  $('cat').innerHTML = '<option value="all">Všechny obory</option>' + Object.keys(CATS).map(function (k) { return '<option value="' + k + '">' + CATS[k] + '</option>'; }).join('');
  $('cat').addEventListener('change', function (e) { state.cat = e.target.value; render(); });
  $('dataBtn').addEventListener('click', function () { $('dlg').showModal(); });
  $('dlgClose').addEventListener('click', function () { $('dlg').close(); });
  $('fPrem').addEventListener('change', onPremFile);
  $('fDist').addEventListener('change', onDistFile);
  $('resetLocal').addEventListener('click', resetLocal);
  $('resetDist').addEventListener('click', resetDist);

  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; $('installBtn').hidden = false; });
  $('installBtn').addEventListener('click', function () {
    if (!installEvt) return;
    installEvt.prompt(); installEvt = null; $('installBtn').hidden = true;
  });
  window.addEventListener('appinstalled', function () { $('installBtn').hidden = true; });

  /* ---------- start ---------- */
  function init() {
    Promise.all([kvGet('local'), kvGet('statuses'), kvGet('distrib'), kvGet('lastSeen')]).then(function (v) {
      state.statuses = v[1] || {};
      if (v[2]) state.distrib = { icos: new Set(v[2].icos), keys: new Set(v[2].keys), name: v[2].name, at: v[2].at, count: v[2].count };
      state.lastSeen = v[3] || null;
      if (v[0]) { state.data = v[0]; state.mode = 'local'; return; }
      return loadRemote().then(function (d) { state.data = d; state.mode = d.demo ? 'demo' : 'github'; })
        .catch(function () { state.data = { premises: [], events: [], closed: [], demo: false }; state.mode = 'github'; state.banner = 'Data se nepodařilo načíst. Zkontrolujte připojení nebo nahrajte seznam v části Data a import.'; });
    }).then(function () {
      prepare();
      if (state.lastSeen) {
        var n = state.data.events.filter(function (e) { return e.type !== 'zruseno' && e.d > state.lastSeen; }).length;
        if (n > 0 && !state.data.demo) state.banner = 'Od poslední návštěvy (' + fmtDate(state.lastSeen) + ') přibylo ' + n + ' nových nálezů.';
      }
      kvSet('lastSeen', todayIso());
      render();
      if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(function () { /* bez offline režimu */ });
    });
  }
  init();
})();
