/* Master Binder: fallback pictures for cards the card database (TCGdex) has no image for.
   Found 8 Dec 2026 by checking every card. Sources: pokemontcg.io (and its image host, scrydex) and TCGplayer.
   Loaded by index.html and share.html before the main script. */
(() => {
  const PT = 'https://images.pokemontcg.io/', SX = 'https://images.scrydex.com/pokemon/', TP = 'https://tcgplayer-cdn.tcgplayer.com/product/';

  // Whole sets: TCGdex set id -> pokemontcg.io set id. Used only for cards with no TCGdex image.
  // The card number is used as is; ':z' drops leading zeros (H01 -> H1). Every missing card in these sets was checked
  // to have the same number and name on pokemontcg.io, apart from the few in SKIP.
  const SETS = {
    'swsh12.5gg': 'swsh12pt5gg', swsh12tg: 'swsh12tg', swsh11tg: 'swsh11tg', swsh10tg: 'swsh10tg', swsh9tg: 'swsh9tg',
    'swsh4.5sv': 'swsh45sv', cel25: 'cel25', swshp: 'swshp', smp: 'smp', xyp: 'xyp', hgssp: 'hsp',
    'sm7.5': 'sm75', 'sm3.5': 'sm35', sm10: 'sm10', sm6: 'sm6', sm2: 'sm2', xy8: 'xy8', pl2: 'pl2', pop6: 'pop6',
    '2022swsh': 'mcd22', '2021swsh': 'mcd21', '2019sm': 'mcd19', '2016xy': 'mcd16', '2012bw': 'mcd12', '2011bw': 'mcd11',
    exu: 'ex10', ecard3: 'ecard3:z', ecard2: 'ecard2:z', bog: 'bp',
    'tk-ex-latia': 'tk1a', 'tk-ex-latio': 'tk1b', 'tk-ex-p': 'tk2a', 'tk-ex-m': 'tk2b',
  };

  // in those sets but not on pokemontcg.io (it answers with a card back, so skip them)
  const SKIP = new Set(['ecard2-50a', 'ecard2-50b', 'ecard2-74a', 'ecard2-74b', 'ecard2-95a', 'ecard2-95b', 'ecard2-103a', 'ecard2-103b',
    'exu-?', 'exu-%3F', 'hgssp-HGSS18', 'swshp-SWSH299', 'swshp-SWSH300', 'swshp-SWSH301']);

  // Single cards. p: pokemontcg.io set/number, s: scrydex id, t: TCGplayer product id.
  // p: and s: entries also replace a TCGdex image whose file is missing on its server.
  const CARDS = {
    // numbered differently on pokemontcg.io, matched by name
    'cel25cc-CC001': 'p:cel25c/2_A', 'cel25cc-CC002': 'p:cel25c/4_A', 'cel25cc-CC003': 'p:cel25c/15_A', 'cel25cc-CC004': 'p:cel25c/73_A',
    'cel25cc-CC005': 'p:cel25c/8_A', 'cel25cc-CC006': 'p:cel25c/15_B', 'cel25cc-CC007': 'p:cel25c/15_C', 'cel25cc-CC008': 'p:cel25c/24_A',
    'cel25cc-CC009': 'p:cel25c/20_A', 'cel25cc-CC010': 'p:cel25c/66_A', 'cel25cc-CC011': 'p:cel25c/9_A', 'cel25cc-CC012': 'p:cel25c/86_A',
    'cel25cc-CC013': 'p:cel25c/88_A', 'cel25cc-CC014': 'p:cel25c/93_A', 'cel25cc-CC015': 'p:cel25c/17_A', 'cel25cc-CC016': 'p:cel25c/15_D',
    'cel25cc-CC017': 'p:cel25c/109_A', 'cel25cc-CC018': 'p:cel25c/145_A', 'cel25cc-CC019': 'p:cel25c/107_A', 'cel25cc-CC020': 'p:cel25c/113_A',
    'cel25cc-CC021': 'p:cel25c/114_A', 'cel25cc-CC022': 'p:cel25c/54_A', 'cel25cc-CC023': 'p:cel25c/97_A', 'cel25cc-CC024': 'p:cel25c/76_A',
    'cel25cc-CC025': 'p:cel25c/60_A',
    '30th-c-001': 's:me55c-4', '30th-c-002': 's:me55c-5', '30th-c-003': 's:me55c-11', '30th-c-004': 's:me55c-11g', '30th-c-005': 's:me55c-18',
    '30th-c-006': 's:me55c-19', '30th-c-007': 's:me55c-25', '30th-c-008': 's:me55c-33', '30th-c-009': 's:me55c-41', '30th-c-010': 's:me55c-43',
    '30th-c-011': 's:me55c-47', '30th-c-012': 's:me55c-50', '30th-c-013': 's:me55c-57', '30th-c-014': 's:me55c-58', '30th-c-015': 's:me55c-69',
    '30th-c-016': 's:me55c-85', '30th-c-017': 's:me55c-89', '30th-c-018': 's:me55c-94', '30th-c-021': 's:me55c-101', '30th-c-023': 's:me55c-106m',
    '30th-c-024': 's:me55c-106', '30th-c-025': 's:me55c-108', '30th-c-026': 's:me55c-114', '30th-c-027': 's:me55c-123', '30th-c-028': 's:me55c-138',
    '30th-c-029': 's:me55c-149', '30th-c-030': 's:me55c-203',
    'svp-085': 'p:svp/85', 'svp-200': 'p:svp/43', 'svp-213': 'p:svp/89',
    'bwp-BW04': 'p:bwp/BW004', 'bwp-BW05': 'p:bwp/BW005', 'bwp-BW96': 'p:bwp/BW96',
    // TCGdex lists an image but the file is missing on its server
    'ex7-88': 'p:ex7/88', 'dc1-1': 'p:dc1/1', 'g1-19': 'p:g1/19', 'xy10-79': 'p:xy10/79', 'sm3-165': 'p:sm3/165', 'swsh6-181': 'p:swsh6/181', 'sv10-028': 'p:sv10/28',
    // XY trainer kits: TCGplayer scans (small, but real)
    'tk-xy-n-1': 't:97996', 'tk-xy-n-2': 't:97997', 'tk-xy-n-3': 't:97998', 'tk-xy-n-4': 't:97999', 'tk-xy-n-5': 't:98000', 'tk-xy-n-6': 't:98001',
    'tk-xy-n-7': 't:98002', 'tk-xy-n-8': 't:98003', 'tk-xy-n-9': 't:98004', 'tk-xy-n-10': 't:98005', 'tk-xy-n-11': 't:98006', 'tk-xy-n-12': 't:98007',
    'tk-xy-n-13': 't:98008', 'tk-xy-n-15': 't:98010', 'tk-xy-n-16': 't:98011', 'tk-xy-n-17': 't:98012', 'tk-xy-n-18': 't:98013', 'tk-xy-n-19': 't:98014',
    'tk-xy-n-20': 't:98018', 'tk-xy-n-22': 't:98015', 'tk-xy-n-25': 't:98022', 'tk-xy-n-26': 't:98016', 'tk-xy-n-27': 't:98023', 'tk-xy-n-28': 't:98017',
    'tk-xy-n-30': 't:98025',
    'tk-xy-sy-1': 't:97966', 'tk-xy-sy-2': 't:97967', 'tk-xy-sy-3': 't:97968', 'tk-xy-sy-4': 't:97969', 'tk-xy-sy-5': 't:97970', 'tk-xy-sy-6': 't:97971',
    'tk-xy-sy-7': 't:97972', 'tk-xy-sy-8': 't:97973', 'tk-xy-sy-9': 't:97974', 'tk-xy-sy-10': 't:97975', 'tk-xy-sy-11': 't:97976', 'tk-xy-sy-12': 't:97977',
    'tk-xy-sy-13': 't:97978', 'tk-xy-sy-14': 't:97979', 'tk-xy-sy-15': 't:97980', 'tk-xy-sy-16': 't:97981', 'tk-xy-sy-17': 't:97982', 'tk-xy-sy-18': 't:97983',
    'tk-xy-sy-19': 't:97984', 'tk-xy-sy-20': 't:97985', 'tk-xy-sy-21': 't:97986', 'tk-xy-sy-22': 't:97987', 'tk-xy-sy-24': 't:97989', 'tk-xy-sy-25': 't:97990',
    'tk-xy-sy-27': 't:97992', 'tk-xy-sy-29': 't:97994', 'tk-xy-sy-30': 't:97995',
    'tk-xy-b-20': 't:98168', 'tk-xy-w-24': 't:98201', 'tk-xy-latio-20': 't:98338', 'tk-xy-latio-30': 't:98368',
    'tk-xy-latia-20': 't:98338', 'tk-xy-latia-29': 't:98345', 'tk-xy-latia-30': 't:98346',
    'tk-xy-su-1': 't:118828', 'tk-xy-su-2': 't:118829', 'tk-xy-su-3': 't:118830', 'tk-xy-su-4': 't:118839', 'tk-xy-su-5': 't:118831', 'tk-xy-su-6': 't:118840',
    'tk-xy-su-7': 't:118842', 'tk-xy-su-8': 't:118832', 'tk-xy-su-9': 't:118833', 'tk-xy-su-10': 't:118834', 'tk-xy-su-11': 't:118844', 'tk-xy-su-12': 't:118846',
    'tk-xy-su-13': 't:118848', 'tk-xy-su-14': 't:118850', 'tk-xy-su-15': 't:118852', 'tk-xy-su-16': 't:118853', 'tk-xy-su-17': 't:118835', 'tk-xy-su-18': 't:118854',
    'tk-xy-su-19': 't:118836', 'tk-xy-su-20': 't:118826', 'tk-xy-su-21': 't:118841', 'tk-xy-su-22': 't:118837', 'tk-xy-su-23': 't:118845', 'tk-xy-su-24': 't:118843',
    'tk-xy-su-25': 't:118847', 'tk-xy-su-26': 't:118849', 'tk-xy-su-27': 't:118855', 'tk-xy-su-28': 't:118838', 'tk-xy-su-29': 't:118857', 'tk-xy-su-30': 't:118851',
    'tk-xy-p-1': 't:118798', 'tk-xy-p-2': 't:118800', 'tk-xy-p-3': 't:118801', 'tk-xy-p-4': 't:118810', 'tk-xy-p-5': 't:118802', 'tk-xy-p-6': 't:118803',
    'tk-xy-p-7': 't:118812', 'tk-xy-p-8': 't:118804', 'tk-xy-p-9': 't:118805', 'tk-xy-p-10': 't:118806', 'tk-xy-p-11': 't:118813', 'tk-xy-p-12': 't:118815',
    'tk-xy-p-13': 't:118817', 'tk-xy-p-14': 't:118819', 'tk-xy-p-15': 't:118821', 'tk-xy-p-16': 't:118823', 'tk-xy-p-17': 't:118807', 'tk-xy-p-18': 't:118808',
    'tk-xy-p-19': 't:118824', 'tk-xy-p-20': 't:118826', 'tk-xy-p-21': 't:118827', 'tk-xy-p-22': 't:118818', 'tk-xy-p-23': 't:118822', 'tk-xy-p-24': 't:118825',
    'tk-xy-p-25': 't:118811', 'tk-xy-p-26': 't:118816', 'tk-xy-p-27': 't:118799', 'tk-xy-p-28': 't:118814', 'tk-xy-p-29': 't:118809', 'tk-xy-p-30': 't:118820',
  };

  // pokemontcg.io has no large scan of these (it answers with a card back)
  const NO_HIRES = new Set(['xyp/XY39', 'xyp/XY46', 'xyp/XY68'].map(x => PT + x));

  const base = v => v.startsWith('p:') ? PT + v.slice(2) : v.startsWith('s:') ? SX + v.slice(2) : v.startsWith('t:') ? TP + v.slice(2) : '';

  // the fallback base for a card, or '' when there is none
  function altFor(id, localId, hasImage) {
    const v = CARDS[id];
    if (v && (!hasImage || !v.startsWith('t:'))) return base(v);
    if (hasImage || !id || localId == null || SKIP.has(id)) return '';
    const setId = id.slice(0, id.length - String(localId).length - 1), rule = SETS[setId];
    if (!rule || id !== `${setId}-${localId}`) return '';
    const [ps, z] = rule.split(':');
    return PT + ps + '/' + (z ? String(localId).replace(/^([A-Za-z]*)0+(?=\d)/, '$1') : localId);
  }

  // fill in missing pictures on a card, a list of cards, or a set (its cards), in place
  function patch(v) {
    const one = c => { if (c && typeof c === 'object' && c.id) { const a = altFor(c.id, c.localId, !!c.image); if (a) c.image = a; } };
    if (Array.isArray(v)) v.forEach(one);
    else if (v && typeof v === 'object') { one(v); if (Array.isArray(v.cards)) v.cards.forEach(one); }
    return v;
  }

  // picture URL for a card image base, whichever host it is on
  function url(b, q = 'low') {
    if (!b) return '';
    if (b.startsWith(PT)) return b + (q === 'high' && !NO_HIRES.has(b) ? '_hires' : '') + '.png';
    if (b.startsWith(SX)) return b + (q === 'high' ? '/large' : '/small');
    if (b.startsWith(TP)) return b + '_in_400x400.jpg';
    return `${b}/${q}.webp`;
  }
  const isCardImg = b => /^https:\/\/(assets\.tcgdex\.net|images\.pokemontcg\.io|images\.scrydex\.com|tcgplayer-cdn\.tcgplayer\.com)\//.test(String(b || ''));

  window.CardImages = { patch, url, isCardImg, altFor };
})();
