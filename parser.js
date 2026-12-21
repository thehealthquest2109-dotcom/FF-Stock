/* FF Stock - speech parser. Turns a dictated sentence into product + quantity rows. */
(function (root) {
  var WORDS = { zero: 0, nought: 0, none: 0, one: 1, two: 2, to: 2, too: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
    twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, half: 0.5, quarter: 0.25 };
  var FRONT = ['front', 'fridge', 'fridges', 'counter', 'cupboard', 'cupboards', 'shelf', 'display', 'bar'];
  var STORAGE = ['storage', 'store', 'storeroom', 'stockroom', 'back', 'downstairs'];
  var FILLER = ['for', 'to', 'too', 'of', 'the', 'and', 'then', 'next', 'we', 'have', 'has', 'got', 'there', 'are', 'is', 'in', 'a', 'x', 'cans', 'can', 'bottles', 'bottle', 'bars', 'bar', 'bags', 'bag', 'tubs', 'tub', 'boxes', 'box', 'packs', 'pack'];
  // Words recognisers commonly mishear -> the word we want
  var ALIASES = { 'coke zero': 'coca cola zero', 'seven up': '7up', '7 up': '7up', nakid: 'nakd', naked: 'nakd', nagomi: 'nagomi', 'my protein': 'myprotein',
    peps: 'pepsi', trek: 'trek', lucozade: 'lucozade', monin: 'monin', 'vitamin well': 'vitamin well' };

  function normalise(s) {
    s = ' ' + String(s).toLowerCase().replace(/[^a-z0-9.\s]/g, ' ').replace(/\s+/g, ' ') + ' ';
    Object.keys(ALIASES).forEach(function (k) { s = s.split(' ' + k + ' ').join(' ' + ALIASES[k] + ' '); });
    return s.trim();
  }

  function isNumberToken(t) { return /^\d+(\.\d+)?$/.test(t) || (t in WORDS); }
  function numberValue(t) { return /^\d/.test(t) ? parseFloat(t) : WORDS[t]; }

  // Read a run of number tokens: "twenty five" -> 25, "point five" handled below, "3 and a half" -> 3.5
  function readNumber(tokens, i) {
    var t = tokens[i];
    var DIG = { oh: 0, o: 0, zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
    function digits(k) { var s = '', d; while (k < tokens.length && ((tokens[k] in DIG) || /^\d$/.test(tokens[k]))) { d = /^\d$/.test(tokens[k]) ? tokens[k] : DIG[tokens[k]]; s += d; k++; } return { s: s, k: k }; }
    if (t === 'point') { var d0 = digits(i + 1); if (d0.s) return { value: parseFloat('0.' + d0.s), next: d0.k }; return null; }
    if (!isNumberToken(t)) return null;
    // "for 3" / "to 5": the word, not the numbers four / two
    if ((t === 'to' || t === 'too' || t === 'for') && tokens[i + 1] && (isNumberToken(tokens[i + 1]) || tokens[i + 1] === 'point')) return null;
    var v = numberValue(t), j = i + 1;
    if (/^\d/.test(t) && tokens[j] === 'point' && digits(j + 1).s) {
      var d1 = digits(j + 1); v = parseFloat(t + '.' + d1.s); j = d1.k;
    } else if (v >= 20 && v % 10 === 0 && j < tokens.length && tokens[j] in WORDS && WORDS[tokens[j]] < 10 && WORDS[tokens[j]] > 0 && !/^\d/.test(tokens[j])) {
      v += WORDS[tokens[j]]; j++;
    } else if (tokens[j] === 'and' && tokens[j + 1] === 'a' && tokens[j + 2] === 'half') { v += 0.5; j += 3; }
    else if (tokens[j] === 'and' && tokens[j + 1] === 'half') { v += 0.5; j += 2; }
    else if (tokens[j] === 'half' && v < 20 && !/^\d/.test(t) === false) { v += 0.5; j++; }
    return { value: v, next: j };
  }

  function keyWords(name) {
    // drop sizes like 4.5kg, 720g, 1kg and punctuation; keep brand/flavour words
    return normalise(name).split(' ').filter(function (w) { return w && !/^\d+(\.\d+)?(kg|g|ml|l)$/.test(w) && FILLER.indexOf(w) < 0; });
  }

  function buildIndex(products) {
    return products.map(function (p) { return { name: p, words: keyWords(p) }; });
  }

  function match(index, phrase) {
    var words = normalise(phrase).split(' ').filter(function (w) { return w && FILLER.indexOf(w) < 0; });
    if (!words.length) return null;
    var best = null, bestScore = 0, second = 0;
    index.forEach(function (p) {
      var hit = 0;
      words.forEach(function (w) {
        if (p.words.indexOf(w) >= 0) hit += 1;
        else if (w.length > 3 && p.words.some(function (pw) { return pw.indexOf(w) === 0 || w.indexOf(pw) === 0 && pw.length > 3; })) hit += 0.6;
      });
      // reward covering the phrase, lightly punish products with lots of unspoken words
      var score = hit / words.length - 0.03 * Math.max(0, p.words.length - hit);
      if (hit === 0) score = 0;
      if (score > bestScore) { second = bestScore; bestScore = score; best = p; }
      else if (score > second) second = score;
    });
    if (!best || bestScore < 0.4) return null;
    return { name: best.name, score: bestScore, ambiguous: second >= bestScore - 0.001 };
  }

  /**
   * parse(transcript, products, opts)
   * opts.location: 'front' | 'storage' starting location (spoken location words switch it)
   * Returns [{ heard, product, qty, location, ambiguous }]
   */
  function parse(transcript, products, opts) {
    opts = opts || {};
    var st = opts.state; // optional {loc, phrase}: carries a half-heard item across dictation chunks
    var loc = (st && st.loc) || opts.location || 'front';
    var index = buildIndex(products);
    var tokens = normalise(transcript).split(' ').filter(Boolean);
    var out = [], phrase = (st && st.phrase) ? st.phrase.slice() : [];
    var i = 0;
    while (i < tokens.length) {
      var t = tokens[i];
      if (FRONT.indexOf(t) >= 0 && !(t === 'bar' && phrase.length)) { loc = 'front'; i++; phrase = []; continue; }
      if (STORAGE.indexOf(t) >= 0) {
        loc = 'storage'; i++;
        if (tokens[i] === 'room') i++;
        phrase = []; continue;
      }
      var n = (t === 'zero' && /\b(cola|well)\b/.test(phrase.join(' ')) && !/\b(zero)\b/.test(phrase.join(' '))) ? null : readNumber(tokens, i);
      if (n && phrase.length) {
        var m = match(index, phrase.join(' '));
        out.push({ heard: phrase.join(' '), product: m ? m.name : null, qty: n.value, location: loc, ambiguous: m ? m.ambiguous : false });
        phrase = []; i = n.next; continue;
      }
      if (n && !phrase.length) { i = n.next; continue; } // stray number
      if (t === 'next' || t === 'then') { i++; continue; }
      phrase.push(t); i++;
    }
    if (st) { st.loc = loc; st.phrase = phrase; }
    return out;
  }

  var api = { parse: parse, normalise: normalise, match: match, buildIndex: buildIndex };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FFParser = api;
})(this);
