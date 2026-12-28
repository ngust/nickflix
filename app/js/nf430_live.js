/* NickFlix 4.31.1 - Reworked Live & Upcoming Hub:
   - Clean 2-zone TV layout (Left Category Rail + Full-Width 1424px 2-Column Card Grid; no cramped 3rd preview column)
   - Live-updating top filter pills: Top Events | Live Now | Tonight | Upcoming | Sports | Specials
     Moving LEFT/RIGHT on pills updates immediately (no extra OK press); DOWN drops right into the grid.
   - Reliable feed matching & automatic failover:
     - Excludes NF422.dead channels with live cache invalidation when NF422.deadT updates
     - Prefers always-on CA/US HD/FHD linear broadcasters over offline overflow/PPV slots and RAW/4K/HEVC/VIP/BACKUP/foreign feeds
     - Normalizes channel objects (t: "live") before playItem and auto-advances to the next working feed on playback failure
   - Zero backdrop-filter blur for snappy Tizen WebKit performance. */
"use strict";

var NF430_TABS = [
  { id: "major",    label: "\u2605 Major Events",           short: "Top Events" },
  { id: "live",     label: "\u25CF Live Now",               short: "Live Now" },
  { id: "tonight",  label: "\uD83C\uDF19 Tonight",         short: "Tonight" },
  { id: "upcoming", label: "\uD83D\uDCC5 Coming Up",       short: "Upcoming" },
  { id: "sports",   label: "\uD83E\uDD4A Sports & Combat", short: "Sports" },
  { id: "specials", label: "\uD83C\uDF89 Specials & Culture", short: "Specials" }
];
var NF430_ROWS = 8;
var NF430_COLS = 2;
var NF430 = { fi: 0, tab: "major", pv: [], pvRef: null, cal: [], calDay: 0, feed: [], feedSrc: "", feedT: 0, feedBusy: false, feedP: null, badCh: {}, badVer: 0, failHop: 0, triedIds: {}, vtop: 0 };

/* ---------- fix EPG regexes so New Year's Eve Countdowns / Olympics / Combat / Bowls are never dropped ---------- */
try {
  if (typeof EV4_SPECIAL !== "undefined") {
    EV4_SPECIAL = /\b(academy awards|oscars?|grammys?|emmys?|golden globes?|tony awards|baftas?|brit awards|juno awards|billboard music|american music awards|people'?s choice awards|game awards|cma awards|acm awards|country music awards|mtv (?:vmas?|video music)|met gala|nobel|kennedy center honors|state of the union|inauguration|election (?:night|results|coverage|special)|presidential debate|leaders'? debate|town hall|special report|breaking news|press conference|royal wedding|coronation|state funeral|rose parade|thanksgiving day parade|tournament of roses|new year'?s (?:eve|rockin|live|countdown)|rockin'? eve|nashville'?s big bash|times square|ball drop|nye live|nfl draft|nba draft|nhl draft|stanley cup|super bowl|world series|world cup|olympics?|winter games|summer games|paralympics?|milano cortina|wimbledon|u\.?s\.? open|french open|australian open|masters tournament|kentucky derby|indy ?500|daytona 500|grey cup|march madness|final four|heisman|hockey night|boxing day|winter classic|rose bowl|sugar bowl|orange bowl|cotton bowl|fiesta bowl|peach bowl|ufc\s*\d+|fight night|wrestlemania)\b/i;
  }
  if (typeof EV4_NOT !== "undefined") {
    /* Allow New Year's Eve Countdowns while still filtering sports pre-game countdowns & reruns */
    EV4_NOT = /replay|re-?run|highlights?|recap|re-?air|classic|best of|\bpreview\b|pre-?show|post-?show|behind the|documentary|\(r\)|encore|review|reaction|making of|\bhistory of\b/i;
  }
} catch (e) {}

/* ---------- category classification & badges ---------- */
var NF430_COMBAT_RE = /\b(ufc|mma|boxing|fight night|main event|bellator|pfl|one championship|wwe|wrestlemania|aew|ppv fight|heavyweight|title fight)\b/i;
var NF430_OLYMPIC_RE = /\b(olympics?|olympic|winter games|summer games|paralympics?|milano cortina|opening ceremony|closing ceremony)\b/i;
var NF430_HOLIDAY_RE = /\b(new year'?s|rockin'? eve|big bash|times square|ball drop|nye live|rose parade|tournament of roses|thanksgiving.*parade|christmas|holiday special)\b/i;
var NF430_AWARD_RE = /\b(oscars?|academy awards|grammys?|golden globes?|emmys?|tony awards|baftas?|juno awards|billboard music|mtv vma|met gala|kennedy center|nobel)\b/i;
var NF430_MAJOR_BOOST_RE = /\b(super bowl|stanley cup|world series|world cup|nba finals|championship|playoff|final four|rose bowl|sugar bowl|orange bowl|cotton bowl|fiesta bowl|peach bowl|winter classic|all-?star|grand prix|ufc\s*\d{2,3}|olympics?|new year'?s|oscars?|grammys?|golden globes?|wrestlemania|grey cup|masters tournament|wimbledon|daytona 500|indy ?500)\b/i;

function nf430CatOf(e) {
  if (!e) return "sports";
  if (e.cat430) return e.cat430;
  if (e.feed430 && e.feedCat && NF430_FEED_CAT[e.feedCat]) return NF430_FEED_CAT[e.feedCat];
  var txt = (e.title || e.n || "") + " " + (e.head || "") + " " + (e.lgName || "");
  if (e.lg === "OLY" || NF430_OLYMPIC_RE.test(txt)) return "olympics";
  if (e.k === "holiday" || NF430_HOLIDAY_RE.test(txt)) return "holiday";
  if (e.k === "award" || NF430_AWARD_RE.test(txt)) return "award";
  if (e.lg === "UFC" || e.lg === "BOX" || e.lg === "PPV" || NF430_COMBAT_RE.test(txt)) return "combat";
  if (e.k === "news" || e.k === "special" || e.lg === "SPL") return "special";
  return "sports";
}

function nf430CatBadge(e) {
  var c = nf430CatOf(e);
  if (e && e.feed430 && e.badge430) return { cls: c === "award" ? "award" : c, txt: e.badge430 };
  if (c === "combat")   return { cls: "combat",   txt: "\uD83E\uDD4A Combat" };
  if (c === "olympics") return { cls: "olympics", txt: "\uD83C\uDFC5 Olympics" };
  if (c === "holiday")  return { cls: "holiday",  txt: "\uD83C\uDF89 Holiday" };
  if (c === "award")    return { cls: "award",    txt: "\uD83C\uDFC6 Awards" };
  if (c === "special")  return { cls: "special",  txt: "\uD83D\uDCFA Special" };
  if (c === "motorsport") return { cls: "motorsport", txt: "\uD83C\uDFC1 Motorsport" };
  if (c === "racquet")  return { cls: "racquet",  txt: "\uD83C\uDFBE Tennis & Golf" };
  if (c === "music")    return { cls: "music",    txt: "\uD83C\uDFB5 Live Music" };
  if (c === "space")    return { cls: "space",    txt: "\uD83D\uDE80 Space" };
  return { cls: "sports", txt: (e.ic || "\u26BD") + " " + (e.lgName || e.lg || "Sports") };
}

function nf430BoostSig(e) {
  if (!e) return 0;
  var s = e.sig || 50;
  var txt = (e.title || e.n || "") + " " + (e.head || "");
  if (e.lg === "UFC") s = Math.max(s, /UFC\s+\d{2,3}/i.test(txt) ? 94 : 86);
  if (e.lg === "BOX" && /title|championship|heavyweight|main event|vs/i.test(txt)) s = Math.max(s, 82);
  if (NF430_MAJOR_BOOST_RE.test(txt)) s = Math.max(s, 88);
  if (nf430CatOf(e) === "olympics") s = Math.max(s, 86);
  if (nf430CatOf(e) === "holiday") s = Math.max(s, 86);
  return s;
}

/* ---------- extra network regexes for specials, news, combat & Olympics ---------- */
var _netRe430 = typeof netRe === "function" ? netRe : null;
if (_netRe430) {
  netRe = function (n) {
    var u = String(n || "").toUpperCase().replace(/\s+/g, " ").trim();
    var X = {
      "CNN": /\bCNN\b/,
      "CTV": /\bCTV\b/,
      "GLOBAL": /\bGLOBAL\b/,
      "BBC": /\bBBC\s*(ONE|1|TWO|2|NEWS)?\b/,
      "BBC1": /\bBBC\s*(ONE|1)\b/,
      "OLYMPIC": /OLYMPIC|EUROSPORT/,
      "EUROSPORT": /EUROSPORT/,
      "UFC": /\bUFC\b|FIGHT\s*PASS/,
      "PPV": /\bPPV\b|MAIN\s*EVENT|FIGHT/,
      "TNT SPORTS": /TNT\s*SPORTS|BT\s*SPORT/,
      "SKY SPORTS": /SKY\s*SPORTS/,
      "TIMES SQUARE": /TIMES\s*SQUARE|NEW\s*YEAR/,
      "PARAMOUNT+": /PARAMOUNT/,
      "DAZN": /\bDAZN\b/,
      "NHL NETWORK": /NHL\s*NETWORK/,
      "NBCSN": /NBCSN|NBC\s*SPORTS/,
      "E!": /\bE!|\bE\s*ENTERTAINMENT/,
      "ICI": /\bICI\b|RADIO[\s-]*CANADA|SRC\b/,
      "RADIO-CANADA": /RADIO[\s-]*CANADA|\bICI\b/,
      "TRUTV": /TRU\s*TV/,
      "PBS": /\bPBS\b/,
      "NETFLIX": /NETFLIX/,
      "AEW": /\bAEW\b|ALL\s*ELITE/,
      "CTV": /\bCTV\b/
    };
    if (X[u]) return X[u];
    return _netRe430(n);
  };
}

/* ---------- Source 2: Provider PPV & Major Event channel scanner (dead channels excluded via chanOK) ---------- */
var NF430_PV_PLACEHOLDER = /^(ppv|ufc|event|live event|fight|boxing|sports?|channel|ch|test|backup|no event|offline|standby|coming soon|tba|tbd)[\s\-#:\|]*\d*\s*$/i;
var NF430_PV_QUAL = /\b(4K|UHD|FHD|HD|SD|HEVC|H265|RAW|50FPS|60FPS|BACKUP|ALT|FEED\s*\d*|MULTI|EN|US|UK|CA)\b/gi;

function nf430CleanPvTitle(name) {
  var s = String(name || "").trim();
  s = s.replace(/^[A-Z]{2,3}\s*[:\|\-]\s*/i, "");
  s = s.replace(/^(?:PPV|LIVE\s*EVENT|EVENT|FIGHT)\s*\d*\s*[:\|\-]\s*/i, "");
  s = s.replace(/\s*\(\d{4}-\d\d-\d\d[^)]*\)\s*/g, " ");
  s = s.replace(/\s*\[[^\]]*\]\s*/g, " ");
  s = s.replace(NF430_PV_QUAL, " ");
  s = s.replace(/[\|\s]+/g, " ").trim();
  return s;
}

function nf430ParsePvDate(name, now) {
  if (typeof parseChanDate === "function") {
    var d = parseChanDate(name);
    if (d) return d;
  }
  var m = String(name || "").match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\.?\s+(\d{1,2})(?:\s+(\d{1,2})(?::(\d\d))?\s*(AM|PM))?/i);
  if (!m) return 0;
  var months = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
  var mon = months[m[1].toUpperCase()], day = +m[2], yr = new Date(now || Date.now()).getUTCFullYear();
  var hr = m[3] ? +m[3] : 20, mn = m[4] ? +m[4] : 0, ap = (m[5] || "PM").toUpperCase();
  if (ap === "PM" && hr < 12) hr += 12;
  if (ap === "AM" && hr === 12) hr = 0;
  var ts = Date.UTC(yr, mon, day, hr + 5, mn); /* approximate ET -> UTC */
  if (ts < (now || Date.now()) - 60 * 86400000) ts = Date.UTC(yr + 1, mon, day, hr + 5, mn);
  return ts;
}

function nf430ScanProvider(all, now) {
  now = now || Date.now();
  if (!all || !all.length) return [];
  var groups = {}, order = [];
  all.forEach(function (ch) {
    if (!ch || (typeof chanOK === "function" && !chanOK(ch))) return;
    var c = typeof chanCat === "function" ? chanCat(ch) : null;
    var up = String(ch.up || ch.n || "").toUpperCase();
    var cup = String((c && (c.up || c.name)) || "").toUpperCase();
    var isPpvCat = !!(c && c.ltype === "PPV & Events");
    var isMajorCh = /\b(UFC|BOXING|FIGHT NIGHT|MAIN EVENT|WRESTLEMANIA|OLYMPIC|NEW YEAR|TIMES SQUARE|SUPER BOWL|STANLEY CUP|WORLD CUP|OSCARS|GRAMMYS|GOLDEN GLOBES|GRAND PRIX)\b/.test(up);
    if (!isPpvCat && !isMajorCh) return;
    var title = nf430CleanPvTitle(ch.n);
    if (!title || title.length < 4 || NF430_PV_PLACEHOLDER.test(title)) return;
    /* In generic PPV categories, require an actual event name (vs, UFC, Boxing, Fight, Show, etc.) */
    if (isPpvCat && !isMajorCh && !/\bVS\.?\b|\bAT\b|FIGHT|UFC|BOXING|WWE|AEW|F1|NASCAR|CONCERT|SPECIAL|NEW YEAR|OLYMPIC|BOWL|CUP|FINALS/i.test(title)) return;
    var t = nf430ParsePvDate(ch.n, now);
    if (t && (t < now - 10 * 3600000 || t > now + 14 * 86400000)) return;
    var key = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (!key) return;
    if (!groups[key]) {
      var isLive = !t || (t <= now && now - t < 8 * 3600000);
      var cat = NF430_OLYMPIC_RE.test(title + " " + cup) ? "olympics"
              : NF430_HOLIDAY_RE.test(title) ? "holiday"
              : NF430_AWARD_RE.test(title) ? "award"
              : /UFC|MMA|BOXING|FIGHT|WWE|AEW|PPV/i.test(title + " " + cup) ? "combat"
              : "sports";
      var lg = /UFC/i.test(title) ? "UFC" : /BOXING/i.test(title) ? "BOX" : cat === "olympics" ? "OLY" : "PPV";
      var ic = cat === "combat" ? "\uD83E\uDD4A" : cat === "olympics" ? "\uD83C\uDFC5" : cat === "holiday" ? "\uD83C\uDF89" : cat === "award" ? "\uD83C\uDFC6" : "\u2B50";
      var ev = {
        t: "event", k: cat === "holiday" || cat === "award" ? cat : "sport", cat430: cat,
        lg: lg, lgName: lg === "UFC" ? "UFC" : lg === "BOX" ? "Boxing" : lg === "OLY" ? "Olympics" : "PPV & Live Event",
        ic: ic, id: "pv430_" + ch.id, title: title, full: title, n: title,
        start: t || (now - 5 * 60000), state: isLive ? "in" : "pre", dur: 6 * 3600000,
        nets: [], sig: cat === "combat" || cat === "olympics" || cat === "holiday" ? 90 : 84,
        head: isPpvCat ? "Provider PPV / Event Feed" : "Live Event Channel",
        chs: [ch], fromProvider: true, q: { words: [], nets: [], min: 99 }
      };
      groups[key] = ev; order.push(ev);
    } else {
      var o = groups[key];
      if (o.chs.indexOf(ch) < 0 && o.chs.length < 6) o.chs.push(ch);
    }
  });
  order.forEach(function (ev) {
    if (typeof qualityBonus === "function" && ev.chs.length > 1) {
      ev.chs.sort(function (a, b) { return qualityBonus(b) - qualityBonus(a); });
    }
  });
  return order.slice(0, 24);
}

/* ---------- Source 4: Dynamic date-aware Major Events Calendar (works offline, never stale) ---------- */
function nf430NthWeekdayUtc(year, month0, weekday, nth, hourUtc) {
  var first = new Date(Date.UTC(year, month0, 1)).getUTCDay();
  var day = 1 + ((weekday - first + 7) % 7) + (nth - 1) * 7;
  return Date.UTC(year, month0, day, hourUtc || 0, 0, 0);
}

function nf430CalQuery(words, nets, lg) {
  return {
    words: (words || []).map(function (w) { return Array.isArray(w) ? w : [w, 5]; }),
    nets: nets || [],
    min: 4,
    lg: lg || ""
  };
}

function nf430CalendarEvents(now) {
  now = now || Date.now();
  var d0 = new Date(now);
  var y = d0.getUTCFullYear();
  var years = [y - 1, y, y + 1];
  var raw = [];

  function add(id, title, start, durH, opts) {
    opts = opts || {};
    var dur = (durH || 3) * 3600000;
    /* Include events from -6h (currently live) up to +45 days ahead */
    if (start + dur < now - 600000 || start > now + 45 * 86400000) return;
    var live = start <= now && now < start + dur;
    raw.push({
      t: "event",
      k: opts.k || "special",
      cat430: opts.cat || "special",
      lg: opts.lg || "SPL",
      lgName: opts.lgName || "Major Event",
      ic: opts.ic || "\u2B50",
      id: "cal430_" + id,
      title: title,
      full: title,
      n: title,
      start: start,
      dur: dur,
      state: live ? "in" : "pre",
      nets: opts.nets || [],
      sig: opts.sig || 88,
      head: opts.head || "",
      venue: opts.venue || "",
      info: opts.info || "",
      cal430: true,
      q: nf430CalQuery(opts.words, opts.nets, opts.lg)
    });
  }

  years.forEach(function (yr) {
    /* --- New Year's Eve (Dec 31, EST = UTC-5) --- */
    var nye8pm = Date.UTC(yr + 1, 0, 1, 1, 0, 0);   /* Dec 31 8:00 PM EST */
    var nye11pm = Date.UTC(yr + 1, 0, 1, 4, 0, 0);  /* Dec 31 11:00 PM EST */
    add("nye_rockin_" + yr, "Dick Clark's New Year's Rockin' Eve", nye8pm, 5, {
      k: "holiday", cat: "holiday", lg: "SPL", lgName: "New Year's Eve", ic: "\uD83C\uDF89",
      sig: 95, nets: ["ABC", "CITY"], venue: "Times Square, New York",
      head: "Live musical performances & Times Square countdown",
      words: [["NEW YEAR", 7], ["TIMES SQUARE", 6], ["ABC", 5]]
    });
    add("nye_cnn_" + yr, "CNN New Year's Eve Live from Times Square", nye8pm, 5, {
      k: "holiday", cat: "holiday", lg: "SPL", lgName: "New Year's Eve", ic: "\uD83C\uDF89",
      sig: 92, nets: ["CNN"], venue: "Times Square, New York",
      head: "Live Times Square coverage & midnight ball drop",
      words: [["CNN", 6], ["NEW YEAR", 6]]
    });
    add("nye_nashville_" + yr, "New Year's Eve Live: Nashville's Big Bash", nye8pm, 5, {
      k: "holiday", cat: "holiday", lg: "SPL", lgName: "New Year's Eve", ic: "\uD83C\uDF89",
      sig: 88, nets: ["CBS"], venue: "Bicentennial Mall, Nashville",
      head: "Country music New Year's Eve concert special",
      words: [["CBS", 5], ["NEW YEAR", 5]]
    });
    add("nye_balldrop_" + yr, "New Year's Eve Countdown & Times Square Ball Drop", nye11pm, 2, {
      k: "holiday", cat: "holiday", lg: "SPL", lgName: "New Year's Eve", ic: "\uD83C\uDF89",
      sig: 96, nets: ["CBC", "NBC", "FOX", "ABC"], venue: "Times Square, New York",
      head: "Midnight countdown & fireworks celebration",
      words: [["TIMES SQUARE", 7], ["NEW YEAR", 7], ["CBC", 5], ["NBC", 5]]
    });

    /* --- New Year's Day (Jan 1) --- */
    add("rose_parade_" + yr, "Tournament of Roses Parade", Date.UTC(yr, 0, 1, 16, 0, 0), 2.5, {
      k: "holiday", cat: "holiday", lg: "SPL", lgName: "New Year's Day", ic: "\uD83C\uDF39",
      sig: 84, nets: ["ABC", "NBC", "CBS"], venue: "Pasadena, CA",
      head: "Annual New Year's Day floral parade",
      words: [["ABC", 5], ["NBC", 5]]
    });
    add("winter_classic_" + yr, "NHL Winter Classic", Date.UTC(yr, 0, 1, 19, 0, 0), 3.5, {
      k: "sport", cat: "sports", lg: "NHL", lgName: "NHL", ic: "\uD83C\uDFD2",
      sig: 88, nets: ["TNT", "SN", "CBC", "TSN"],
      head: "Outdoor New Year's Day marquee hockey matchup",
      words: [["NHL", 6], ["SPORTSNET", 5], ["TNT", 5]]
    });
    add("cfp_rose_" + yr, "College Football Playoff \u00B7 Rose Bowl", Date.UTC(yr, 0, 1, 22, 0, 0), 4, {
      k: "sport", cat: "sports", lg: "NCAAF", lgName: "College Football", ic: "\uD83C\uDFC8",
      sig: 90, nets: ["ESPN", "TSN", "ABC"], venue: "Rose Bowl, Pasadena",
      head: "New Year's Day College Football Playoff classic",
      words: [["ESPN", 6], ["TSN", 5]]
    });

    /* --- Awards Season (Jan - Mar) --- */
    add("golden_globes_" + yr, "Golden Globe Awards", nf430NthWeekdayUtc(yr, 0, 0, 2, 1) + 86400000, 3.5, {
      k: "award", cat: "award", lg: "SPL", lgName: "Awards Show", ic: "\uD83C\uDFC6",
      sig: 88, nets: ["CBS", "CITY", "PARAMOUNT+"], venue: "Beverly Hilton, Los Angeles",
      head: "Film & television awards ceremony",
      words: [["CBS", 5], ["CITYTV", 5]]
    });
    add("grammys_" + yr, "The Grammy Awards", nf430NthWeekdayUtc(yr, 1, 0, 1, 1) + 86400000, 3.5, {
      k: "award", cat: "award", lg: "SPL", lgName: "Awards Show", ic: "\uD83C\uDFC6",
      sig: 91, nets: ["CBS", "CITY"], venue: "Crypto.com Arena, Los Angeles",
      head: "Music's biggest night \u00B7 live performances & awards",
      words: [["CBS", 5], ["CITYTV", 5]]
    });
    add("super_bowl_" + yr, "Super Bowl", nf430NthWeekdayUtc(yr, 1, 0, 2, 23) + 1800000, 4.5, {
      k: "sport", cat: "sports", lg: "NFL", lgName: "NFL", ic: "\uD83C\uDFC8",
      sig: 100, nets: ["FOX", "CBS", "NBC", "CTV", "TSN"],
      head: "NFL Championship Game & Halftime Show",
      words: [["NFL", 6], ["FOX", 5], ["CBS", 5], ["CTV", 5], ["TSN", 5]]
    });
    add("oscars_" + yr, "The Oscars \u00B7 Academy Awards", nf430NthWeekdayUtc(yr, 2, 0, 2, 0) + 86400000, 3.5, {
      k: "award", cat: "award", lg: "SPL", lgName: "Awards Show", ic: "\uD83C\uDFC6",
      sig: 94, nets: ["ABC", "CTV"], venue: "Dolby Theatre, Hollywood",
      head: "Annual Academy Awards live broadcast",
      words: [["ABC", 5], ["CTV", 5]]
    });
    add("daytona_500_" + yr, "Daytona 500", nf430NthWeekdayUtc(yr, 1, 0, 3, 19) + 1800000, 4, {
      k: "sport", cat: "sports", lg: "NAS", lgName: "NASCAR", ic: "\uD83C\uDFC1",
      sig: 86, nets: ["FOX", "TSN"], venue: "Daytona International Speedway",
      head: "The Great American Race",
      words: [["FOX", 5], ["NASCAR", 6], ["TSN", 5]]
    });

    /* --- Spring / Summer / Fall Marquee --- */
    add("masters_" + yr, "The Masters \u00B7 Final Round", nf430NthWeekdayUtc(yr, 3, 0, 2, 18), 5, {
      k: "sport", cat: "sports", lg: "PGA", lgName: "Golf", ic: "\u26F3",
      sig: 88, nets: ["CBS", "TSN", "CTV"], venue: "Augusta National",
      head: "Golf's premier major championship",
      words: [["CBS", 5], ["TSN", 5], ["GOLF", 6]]
    });
    add("indy_500_" + yr, "Indianapolis 500", nf430NthWeekdayUtc(yr, 4, 0, 4, 16) + 1800000, 4, {
      k: "sport", cat: "sports", lg: "IRL", lgName: "IndyCar", ic: "\uD83C\uDFC1",
      sig: 86, nets: ["FOX", "NBC", "SN"], venue: "Indianapolis Motor Speedway",
      head: "The Greatest Spectacle in Racing",
      words: [["FOX", 5], ["NBC", 5], ["SPORTSNET", 5]]
    });
    add("thanksgiving_parade_" + yr, "Macy's Thanksgiving Day Parade", nf430NthWeekdayUtc(yr, 10, 4, 4, 14), 3, {
      k: "holiday", cat: "holiday", lg: "SPL", lgName: "Holiday Special", ic: "\uD83C\uDF88",
      sig: 84, nets: ["NBC", "PEACOCK"], venue: "New York City",
      head: "Annual Thanksgiving Day parade",
      words: [["NBC", 5]]
    });
  });

  /* --- Olympics (exact Games dates + in-season Olympic Winter/Summer coverage) --- */
  var olyGames = [
    { id: "oly_2026", name: "Milano Cortina 2026 Winter Olympics", start: Date.UTC(2026, 1, 6, 19, 0, 0), end: Date.UTC(2026, 1, 22, 23, 0, 0), venue: "Milan & Cortina, Italy" },
    { id: "oly_2028", name: "Los Angeles 2028 Summer Olympics",    start: Date.UTC(2028, 6, 14, 23, 0, 0), end: Date.UTC(2028, 6, 30, 23, 0, 0), venue: "Los Angeles, USA" },
    { id: "oly_2030", name: "French Alps 2030 Winter Olympics",    start: Date.UTC(2030, 1, 1, 18, 0, 0),  end: Date.UTC(2030, 1, 17, 23, 0, 0), venue: "French Alps" }
  ];
  var hasActiveOly = false;
  olyGames.forEach(function (g) {
    if (now >= g.start - 45 * 86400000 && now <= g.end) {
      hasActiveOly = true;
      var active = now >= g.start && now <= g.end;
      add(g.id, active ? g.name + " \u00B7 Live Coverage" : g.name + " \u00B7 Opening Ceremony", active ? now - 600000 : g.start, active ? 12 : 4, {
        k: "special", cat: "olympics", lg: "OLY", lgName: "Olympics", ic: "\uD83C\uDFC5",
        sig: 100, nets: ["NBC", "CBC", "PEACOCK", "USA", "TSN", "SN", "OLYMPIC"],
        venue: g.venue, head: active ? "Live Olympic medal events & primetime coverage" : "Olympic Games Opening Ceremony",
        words: [["OLYMPIC", 8], ["CBC", 5], ["NBC", 5], ["EUROSPORT", 6]]
      });
    }
  });
  /* Winter / Olympic qualifying season (Nov-Mar) when Games aren't directly active: surface live Olympic & Winter Sports coverage */
  var curMon = d0.getUTCMonth();
  if (!hasActiveOly && (curMon >= 10 || curMon <= 2)) {
    var nextSat = new Date(now);
    var diff = (6 - nextSat.getUTCDay() + 7) % 7;
    nextSat.setUTCDate(nextSat.getUTCDate() + diff);
    nextSat.setUTCHours(17, 0, 0, 0);
    if (nextSat.getTime() < now - 2 * 3600000) nextSat.setUTCDate(nextSat.getUTCDate() + 7);
    add("oly_winter_wc_" + y + "_" + curMon, "Olympic Winter Sports \u00B7 FIS World Cup & Qualifiers", nextSat.getTime(), 4, {
      k: "special", cat: "olympics", lg: "OLY", lgName: "Olympics", ic: "\uD83C\uDFC5",
      sig: 84, nets: ["CBC", "NBC", "PEACOCK", "EUROSPORT", "OLYMPIC", "TSN"],
      head: "Alpine skiing, snowboarding, figure skating & Olympic qualifying events",
      words: [["OLYMPIC", 8], ["EUROSPORT", 7], ["CBC", 5], ["NBC", 5]]
    });
  }

  return raw;
}


/* ---------- 4.30.0 live major-events feed (GitHub raw, cached, offline-safe) ----------
   Source of truth for curated marquee events: data/major_events.json in ngust/nickflix (published to GitHub later).
   Order: fresh remote feed -> cached feed (localStorage nf_major_events_v1) -> bundled app copy (data/major_events.json)
   -> built-in calendar. A copy of the feed is bundled in the app so the verified list is there before the first publish. */
var NF430_FEED_URL = "https://raw.githubusercontent.com/ngust/nickflix/main/data/major_events.json";
var NF430_FEED_LOCAL = "data/major_events.json";
var NF430_FEED_KEY = "nf_major_events_v1";
var NF430_FEED_TTL = 30 * 60000;
var NF430_FEED_CAT = { combat: "combat", olympics: "olympics", sports: "sports", motorsport: "motorsport", racquet_golf: "racquet", holiday: "holiday", awards: "award", music: "music", space: "space", special: "special" };
var NF430_FEED_ICON = { combat: "\uD83E\uDD4A", olympics: "\uD83C\uDFC5", sports: "\uD83C\uDFC6", motorsport: "\uD83C\uDFC1", racquet: "\uD83C\uDFBE", holiday: "\uD83C\uDF89", award: "\uD83C\uDFC6", music: "\uD83C\uDFB5", space: "\uD83D\uDE80", special: "\u2B50" };

function nf430FeedValid(d) {
  return !!(d && typeof d === "object" && Array.isArray(d.events));
}
function nf430FeedDateOnly(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")); }
function nf430FeedStart(x) {
  var s = String(x.start_iso || "");
  if (x.time_tba || nf430FeedDateOnly(s)) {
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return NaN;
    /* noon in the user's zone keeps a TBA event on its announced day */
    var off = 0; try { off = typeof tzOff === "function" ? tzOff(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)) : -420; } catch (e) { off = -420; }
    return Date.UTC(+m[1], +m[2] - 1, +m[3], 12) - off * 60000;
  }
  return Date.parse(s);
}
function nf430FeedEnd(x, start) {
  var s = String(x.end_iso || "");
  if (!s) return start + 3 * 3600000;
  if (nf430FeedDateOnly(s)) { var st = nf430FeedStart({ start_iso: s, time_tba: true }); return isNaN(st) ? start + 3 * 3600000 : st + 12 * 3600000; }
  var t = Date.parse(s); return isNaN(t) ? start + 3 * 3600000 : t;
}
function nf430FeedWords(title) {
  var stop = { the: 1, vs: 1, at: 1, and: 1, game: 1, live: 1, cup: 1, bowl: 1, world: 1, canada: 1, united: 1, states: 1, american: 1, national: 1, open: 1, series: 1, championship: 1, classic: 1, night: 1, day: 1, show: 1, network: 1 };
  return String(title || "").replace(/[^A-Za-z0-9' ]+/g, " ").split(/\s+/).filter(function (w) { return w.length >= 4 && !stop[w.toLowerCase()] && !/^\d+$/.test(w); }).slice(0, 3).map(function (w) { return [w.toUpperCase(), 5]; });
}
function nf430FeedEvents(doc) {
  if (!nf430FeedValid(doc)) return [];
  var out = [];
  doc.events.forEach(function (x) {
    if (!x || !x.id || !x.title) return;
    var start = nf430FeedStart(x); if (isNaN(start)) return;
    var end = nf430FeedEnd(x, start);
    var cat = NF430_FEED_CAT[x.category] || "special";
    var nets = (Array.isArray(x.channels) ? x.channels : []).map(function (c) { return String(c).toUpperCase(); });
    var tba = !!(x.time_tba || nf430FeedDateOnly(x.start_iso));
    out.push({
      t: "event", k: cat === "award" ? "award" : cat === "holiday" ? "holiday" : (cat === "music" || cat === "space" || cat === "special") ? "special" : "sport",
      cat430: cat, feed430: true, feedCat: x.category, major430: !!x.major, badge430: x.badge || "",
      lg: cat === "combat" ? (/\bufc\b/i.test(x.title) ? "UFC" : /boxing/i.test(x.title) ? "BOX" : "PPV") : cat === "olympics" ? "OLY" : "FEED",
      lgName: String(x.badge || "").replace(/^[^\w]+/, "") || "Major Event",
      ic: NF430_FEED_ICON[cat] || "\u2B50",
      id: "feed430_" + x.id, title: x.title, full: x.title, n: x.title,
      start: start, dur: Math.max(3600000, end - start), state: "pre", timeTba: tba,
      nets: nets, sig: x.major ? 90 : 76, head: x.subtitle || "", cal430: true,
      q: { words: nf430FeedWords(x.title), nets: nets, min: 5 }
    });
  });
  return out;
}
function nf430FeedUse(doc, src) {
  if (!nf430FeedValid(doc)) return false;
  NF430.feed = nf430FeedEvents(doc); NF430.feedSrc = src;
  return true;
}
function nf430FeedCacheRead() {
  try { if (typeof lsGet === "function") { var c = lsGet(NF430_FEED_KEY, null); if (c && nf430FeedValid(c.doc)) return c; } } catch (e) {}
  return null;
}
function nf430FeedCacheWrite(doc) {
  try { if (typeof lsSet === "function") lsSet(NF430_FEED_KEY, { t: Date.now(), doc: doc }); } catch (e) {}
}
/* startup: cached feed first (instant), else the bundled copy */
(function () {
  var c = nf430FeedCacheRead();
  if (c) { nf430FeedUse(c.doc, "cache"); NF430.feedT = c.t || 0; }
})();
function nf430FeedGet(url, timeout) {
  if (typeof getJSON === "function") return getJSON(url, timeout || 8000);
  return Promise.reject(new Error("no getJSON"));
}
function nf430FeedBundled() {
  if (NF430.feed.length) return Promise.resolve(false);
  return nf430FeedGet(NF430_FEED_LOCAL, 4000).then(function (d) { return NF430.feed.length ? false : nf430FeedUse(d, "bundled"); }, function () { return false; });
}
function nf430FeedRefresh(force) {
  if (NF430.feedBusy) return NF430.feedP || Promise.resolve(false);
  if (!force && NF430.feedSrc === "remote" && Date.now() - NF430.feedT < NF430_FEED_TTL) return Promise.resolve(false);
  NF430.feedBusy = true;
  var url = NF430_FEED_URL + "?t=" + Math.floor(Date.now() / NF430_FEED_TTL);
  NF430.feedP = nf430FeedGet(url, 8000).then(function (d) {
    NF430.feedBusy = false;
    if (!nf430FeedValid(d)) return nf430FeedBundled();
    var changed = JSON.stringify(d.events) !== JSON.stringify((NF430.feedDoc || {}).events);
    nf430FeedUse(d, "remote"); NF430.feedDoc = d; NF430.feedT = Date.now();
    nf430FeedCacheWrite(d);
    if (changed) nf430FeedRedraw();
    return true;
  }, function () {
    /* offline or not published yet: keep cache, else bundled copy, else built-in calendar */
    NF430.feedBusy = false; NF430.feedT = Date.now() - NF430_FEED_TTL + 5 * 60000;   /* retry in ~5 min */
    return nf430FeedBundled().then(function (ok) { if (ok) nf430FeedRedraw(); return false; });
  });
  return NF430.feedP;
}
function nf430FeedRedraw() {
  try { if (typeof ev4Refresh === "function") ev4Refresh(); } catch (e) {}
}
setTimeout(function () { try { nf430FeedRefresh(true); } catch (e) {} }, 6000);
setInterval(function () { try { if (!(typeof P === "object" && P && P.open)) nf430FeedRefresh(false); } catch (e) {} }, NF430_FEED_TTL);

/* duplicate detection across sources: same local day + same title, or same marquee keyword (Winter Classic, Grammys, ...) */
var NF430_MARQUEE = [
  ["winterclassic", /winter classic/i], ["roseparade", /rose parade|tournament of roses/i], ["rockineve", /rockin'? eve/i],
  ["nye", /new year'?s eve|nye live|times square/i], ["globes", /golden globe/i], ["grammys", /\bgrammys?\b/i], ["oscars", /\boscars?\b|academy awards/i],
  ["superbowl", /super bowl/i], ["daytona500", /daytona 500/i], ["critics", /critics'? choice/i], ["rosebowl", /rose bowl/i],
  ["fiestabowl", /fiesta bowl/i], ["peachbowl", /peach bowl/i], ["cottonbowl", /cotton bowl/i], ["sugarbowl", /sugar bowl/i], ["orangebowl", /orange bowl/i],
  ["allstar", /nba all-?star game/i], ["stadiumseries", /stadium series/i]
];
function nf430MarqueeKey(e) {
  var t = String((e && (e.title || e.n)) || "");
  for (var i = 0; i < NF430_MARQUEE.length; i++) if (NF430_MARQUEE[i][1].test(t)) return NF430_MARQUEE[i][0];
  return "";
}
function nf430SameEvent(a, b) {
  var da = typeof dayKey === "function" ? dayKey(a.start) : Math.floor(a.start / 86400000);
  var db = typeof dayKey === "function" ? dayKey(b.start) : Math.floor(b.start / 86400000);
  if (da !== db) return false;
  var ta = nf430NormTitle(a.title || a.n), tb = nf430NormTitle(b.title || b.n);
  if (ta && ta === tb) return true;
  if (ta.length >= 8 && tb.length >= 8 && (ta.indexOf(tb) >= 0 || tb.indexOf(ta) >= 0)) return true;
  var ka = nf430MarqueeKey(a), kb = nf430MarqueeKey(b);
  if (ka && ka === kb) {
    if (ka === "nye") return /cnn/i.test(a.title) === /cnn/i.test(b.title) && /cbc/i.test(a.title) === /cbc/i.test(b.title) && /nashville|big bash/i.test(a.title) === /nashville|big bash/i.test(b.title);
    return true;
  }
  return false;
}

/* ---------- Unified event aggregation (merges EV4 + Provider PPV + Calendar, no duplicates) ---------- */
function nf430NormTitle(t) {
  return String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\b(the|live|special|20\d\d)\b/g, "").replace(/\s+/g, " ").trim();
}

function nf430AllEvents(now) {
  now = now || Date.now();
  var base = (typeof EV4 !== "undefined" && EV4.items) ? EV4.items : [];
  if (typeof CH !== "undefined" && CH.all && NF430.pvRef !== CH.all) {
    NF430.pv = nf430ScanProvider(CH.all, now);
    NF430.pvRef = CH.all;
  }
  var dk = typeof dayKey === "function" ? dayKey(now) : Math.floor(now / 86400000);
  if (NF430.calDay !== dk || !NF430.cal.length) {
    NF430.cal = nf430CalendarEvents(now);
    NF430.calDay = dk;
  }

  var out = [], seen = {}, hasUfc = false;
  function pushOne(e) {
    if (!e || e.state === "post") return;
    var dur = e.dur || 3 * 3600000;
    var lv = typeof ev4Live === "function" ? ev4Live(e, now) : (e.state === "in" || (e.start <= now && now - e.start < dur));
    if (e.timeTba) { if (now > e.start + 12 * 3600000) return; lv = false; }
    else if (!lv && e.start < now - 600000) return;
    var maxAhead = e.feed430 ? 75 * 86400000 : (e.cal430 || nf430BoostSig(e) >= 84) ? 45 * 86400000 : 7.5 * 86400000;
    if (e.start > now + maxAhead) return;
    var clone = Object.assign({}, e);
    clone.sig = nf430BoostSig(clone);
    clone.cat430 = nf430CatOf(clone);
    var dKey = typeof dayKey === "function" ? dayKey(clone.start) : Math.floor(clone.start / 86400000);
    var k = nf430NormTitle(clone.title || clone.n) + "|" + dKey;
    if (!seen[k]) {
      for (var oi = 0; oi < out.length; oi++) { if (nf430SameEvent(out[oi], clone)) { seen[k] = out[oi]; break; } }
    }
    if (seen[k]) {
      var ex = seen[k];
      /* Merge broadcast networks & direct channels without duplicating the event */
      (clone.nets || []).forEach(function (n) { if ((ex.nets || (ex.nets = [])).indexOf(n) < 0) ex.nets.push(n); });
      if (clone.chs && clone.chs.length) {
        ex.chs = ex.chs || [];
        clone.chs.forEach(function (ch) { if (ex.chs.indexOf(ch) < 0 && ex.chs.length < 6) ex.chs.push(ch); });
      }
      if (clone.sig > ex.sig) ex.sig = clone.sig;
      if (clone.feed430 && !ex.feed430) { ex.cat430 = clone.cat430; if (clone.badge430) ex.badge430 = clone.badge430; ex.feed430 = true; if (clone.head && !ex.head) ex.head = clone.head; }
      if (clone.major430) ex.major430 = true;
      return;
    }
    seen[k] = clone;
    if (clone.lg === "UFC" || /\bufc\b/i.test(clone.title || "")) hasUfc = true;
    out.push(clone);
  }

  /* Priority: real live ESPN/NHL/EPG events first, then Provider PPV feeds, then Calendar fallback */
  base.forEach(pushOne);
  NF430.pv.forEach(pushOne);
  /* Live feed (or cached / bundled copy). When a feed is loaded it replaces the built-in calendar's guesses. */
  var feed = NF430.feed || [];
  feed.forEach(pushOne);
  if (!feed.length) NF430.cal.forEach(pushOne);
  else NF430.cal.forEach(function (c) {
    var ck = nf430MarqueeKey(c);
    var dup = feed.some(function (f) { if (nf430SameEvent(c, f)) return true; var fk = nf430MarqueeKey(f); return !!(ck && fk === ck && Math.abs(f.start - c.start) < 4 * 86400000 && (ck !== "nye" || nf430SameEvent({ start: c.start, title: c.title }, { start: c.start, title: f.title }))); });
    if (!dup) pushOne(c);
  });

  /* If no UFC event appeared in the 7-day ESPN window, still offer a direct UFC/Combat channel hub if user has UFC/PPV channels */
  if (!hasUfc && typeof CH !== "undefined" && CH.all) {
    var ufcChs = CH.all.filter(function (ch) {
      return (typeof chanOK !== "function" || chanOK(ch)) && /\bUFC\b|FIGHT\s*PASS|DAZN|BOXING/.test(ch.up || "");
    });
    if (ufcChs.length) {
      if (typeof qualityBonus === "function") ufcChs.sort(function (a, b) { return qualityBonus(b) - qualityBonus(a); });
      pushOne({
        t: "event", k: "sport", cat430: "combat", lg: "UFC", lgName: "UFC & Combat", ic: "\uD83E\uDD4A",
        id: "hub430_ufc", title: "UFC & Combat Sports Live Channels", full: "UFC & Combat Sports Live Channels",
        n: "UFC & Combat Sports Live Channels", start: now - 60000, dur: 12 * 3600000, state: "in",
        nets: ["UFC", "ESPN", "TSN", "SN", "DAZN"], sig: 86,
        head: "Fight Pass, UFC PPV, Boxing & Combat feeds (" + ufcChs.length + " channels)",
        chs: ufcChs.slice(0, 6), cal430: true
      });
    }
  }
  return out;
}

/* ---------- Tab filtering & section building (pure, tested) ---------- */
function nf430SortLiveFirst(a, b, now) {
  var la = ev4Live(a, now) ? 0 : 1, lb = ev4Live(b, now) ? 0 : 1;
  return (la - lb) || (la === 0 ? (b.sig - a.sig) : 0) || (b.sig - a.sig) || (a.start - b.start);
}

/* ---------- importance ranking ---------- */
function nf430Importance(e) {
  if (!e) return 0;
  var title = nf430Blob(e);
  var low = title.toLowerCase();
  if (/\breplay\b|re-?run|highlights?|encore/.test(low)) return 26;
  var canadaWj = /world juniors/.test(low) && /\bcanada\b/.test(low);
  var medalWj = /world juniors/.test(low) && /medal|gold|bronze|final/.test(low);
  if (/super bowl/.test(low)) return 100;
  if (/world juniors/.test(low)) {
    if (canadaWj || medalWj) return 93;
    return 78;
  }
  if (/olympics?|winter games|summer games|paralympics|opening ceremony|closing ceremony/.test(low) && !/world juniors/.test(low)) return 96;
  if (/fifa|world cup/.test(low) && !/cricket/.test(low)) return 95;
  if (/stanley cup|nba finals|world series|championship series|nba championship/.test(low)) return 94;
  if (/new year'?s|rockin'? eve|ball drop|times square/.test(low)) return 94;
  if (/oscars?|academy awards|grammys?|golden globes?/.test(low)) return 91;
  if (/\bufc\s*\d{2,3}\b/.test(low)) return 93;
  if (/boxing/.test(low) && /title|championship|heavyweight|undisputed/.test(low)) return 91;

  if (/winter classic|stadium series/.test(low)) return 84;
  if (/\bufc\b/.test(low) && /fight night/.test(low)) return 80;
  if (/\bwwe\b|\baew\b|royal rumble|wrestlemania/.test(low)) return 82;
  if (/formula|\bf1\b|grand prix|daytona 500|indy ?500/.test(low)) return 80;
  if (/wimbledon|australian open|french open|us open|masters tournament|pga championship|the open championship/.test(low)) return 78;
  if (/playoff|bowl game|rose bowl|sugar bowl|orange bowl|cotton bowl|fiesta bowl|peach bowl|final four|march madness|conference final/.test(low)) return 76;
  if (/\b(canucks|oilers|maple leafs|flames|canadiens|jets|senators)\b/.test(low)) return 74;

  if (/\bnhl\b|\bnba\b|\bnfl\b|\bmlb\b|premier league|\bmls\b/.test(low) || e.lg === "NHL" || e.lg === "NBA" || e.lg === "NFL" || e.lg === "MLB") return 58;
  if (/college|ncaa|duke|wildcats/.test(low) || e.lg === "NCAAF" || e.lg === "NCAAB") return 52;
  if (/nascar|motorsport|\bufc\b|boxing|fight/.test(low)) return 56;

  var sig = e.sig || 50;
  if (e.major430 && sig >= 88) return Math.max(90, Math.min(96, sig));
  if (sig >= 80) return Math.min(86, Math.max(70, sig - 4));
  if (sig >= 60) return Math.min(68, Math.max(46, sig - 8));
  if (sig < 45) return Math.max(18, sig);
  return 42;
}
function nf430ImportanceTier(e) {
  var s = nf430Importance(e);
  if (s >= 90) return 1;
  if (s >= 70) return 2;
  if (s >= 45) return 3;
  return 4;
}
function nf430CmpImportance(a, b, now) {
  now = now || Date.now();
  var la = ev4Live(a, now) ? 1 : 0, lb = ev4Live(b, now) ? 1 : 0;
  if (lb !== la) return lb - la;
  var ia = nf430Importance(a), ib = nf430Importance(b);
  if (ib !== ia) return ib - ia;
  return (a.start || 0) - (b.start || 0);
}
function nf430CmpBucket(a, b) {
  var d = nf430Importance(b) - nf430Importance(a);
  if (d) return d;
  return (a.start - b.start) || 0;
}

function nf430PushWhen(pushSec, list, now) {
  var todayK = dayKey(now), tomK = dayKey(now + 86400000), wkEnd = now + 7.2 * 86400000;
  var live = [], tonight = [], tomorrow = [], week = [], later = [];
  (list || []).forEach(function (e) {
    if (ev4Live(e, now)) { live.push(e); return; }
    var k = dayKey(e.start);
    if (k === todayK) tonight.push(e);
    else if (k === tomK) tomorrow.push(e);
    else if (e.start <= wkEnd) week.push(e);
    else later.push(e);
  });
  live.sort(nf430CmpBucket); tonight.sort(nf430CmpBucket); tomorrow.sort(nf430CmpBucket); week.sort(nf430CmpBucket); later.sort(nf430CmpBucket);
  pushSec("LIVE NOW", live);
  pushSec("TONIGHT", tonight);
  pushSec("TOMORROW", tomorrow);
  pushSec("THIS WEEK", week);
  pushSec("UPCOMING", later);
}


function nf430RowsForTab(tabId, list, now) {
  now = now || Date.now();
  list = list || [];
  var rows = [];
  function pushSec(title, items, tag) {
    if (!items || !items.length) return;
    rows.push({ hdr: true, title: title, tag: tag || (items.length + (items.length === 1 ? " event" : " events")) });
    items.forEach(function (e) { rows.push({ ev4: e, ev: true, it: e }); });
  }

  if (tabId === "all") {
    rows.push({ hdr: true, title: "\uD83D\uDCFA Full Live TV Guide", tag: "All Categories" });
    rows.push({ jumpAll: true, ev: false, it: { n: "Open All Channels Guide" } });
    return rows;
  }

  if (tabId === "major") {
    var maj = [];
    list.forEach(function (e) {
      var cat = nf430CatOf(e);
      var imp = nf430Importance(e);
      var isMaj = imp >= 70 || e.sig >= 80 || e.major430 || cat === "combat" || cat === "olympics" || cat === "holiday" || cat === "award" || cat === "music" || cat === "space";
      if (isMaj) maj.push(e);
    });
    maj.sort(function (a, b) { return nf430CmpImportance(a, b, now); });
    if (maj.length) {
      rows.push({ hdr: true, title: "TOP EVENTS", tag: "Ranked by importance" });
      maj.forEach(function (e) { rows.push({ ev4: e, ev: true, it: e }); });
    }
    if (!rows.length && list.length) {
      var fallback = list.slice().sort(function (a, b) { return nf430CmpImportance(a, b, now); }).slice(0, 20);
      pushSec("TOP EVENTS", fallback, "Ranked by importance");
    }
    return rows;
  }

  if (tabId === "live") {
    var lvAll = [];
    list.forEach(function (e) { if (ev4Live(e, now)) lvAll.push(e); });
    lvAll.sort(nf430CmpBucket);
    pushSec("LIVE NOW", lvAll);
    return rows;
  }

  if (tabId === "tonight") {
    var tk = dayKey(now), tmk = dayKey(now + 86400000);
    var lvNow = [], ton = [], tom = [];
    list.forEach(function (e) {
      if (ev4Live(e, now)) { lvNow.push(e); return; }
      var k = dayKey(e.start);
      if (k === tk) ton.push(e);
      else if (k === tmk) tom.push(e);
    });
    lvNow.sort(nf430CmpBucket); ton.sort(nf430CmpBucket); tom.sort(nf430CmpBucket);
    pushSec("LIVE NOW", lvNow);
    pushSec("TONIGHT", ton);
    if (!lvNow.length && !ton.length) pushSec("TOMORROW", tom);
    return rows;
  }

  if (tabId === "upcoming") {
    var todayK = dayKey(now), tomK = dayKey(now + 86400000), wkEnd = now + 7.2 * 86400000;
    var tonight = [], tomorrow = [], days = {}, order = [], marquee = [];
    list.forEach(function (e) {
      if (ev4Live(e, now)) return;
      if (e.start > wkEnd) { if (e.sig >= 80) marquee.push(e); return; }
      var k = dayKey(e.start);
      if (k === todayK) tonight.push(e);
      else if (k === tomK) tomorrow.push(e);
      else { if (!days[k]) { days[k] = []; order.push(k); } days[k].push(e); }
    });
    var byTime = nf430CmpBucket;
    tonight.sort(byTime); tomorrow.sort(byTime); marquee.sort(byTime); order.sort(function (a, b) { return a - b; });
    pushSec("TONIGHT", tonight);
    pushSec("TOMORROW", tomorrow);
    order.forEach(function (k) { var l = days[k]; l.sort(byTime); pushSec(fmtDay(l[0].start), l); });
    pushSec("UPCOMING \u00B7 Marquee Calendar", marquee);
    return rows;
  }

  if (tabId === "sports") {
    var combat = [], liveSp = [], upSp = [];
    list.forEach(function (e) {
      var cat = nf430CatOf(e);
      if (cat === "combat") { combat.push(e); return; }
      if (cat !== "sports" && cat !== "olympics" && cat !== "motorsport" && cat !== "racquet") return;
      if (ev4Live(e, now)) liveSp.push(e); else upSp.push(e);
    });
    combat.sort(nf430CmpBucket);
    liveSp.sort(nf430CmpBucket);
    upSp.sort(nf430CmpBucket);
    pushSec("\uD83E\uDD4A UFC, Boxing & Combat", combat);
    pushSec("\u25CF Live Sports", liveSp);
    pushSec("\uD83D\uDCC5 Upcoming Sports", upSp);
    return rows;
  }

  if (tabId === "specials") {
    var hols = [], olys = [], awds = [];
    list.forEach(function (e) {
      var cat = nf430CatOf(e);
      if (cat === "holiday") hols.push(e);
      else if (cat === "olympics") olys.push(e);
      else if (cat === "award" || cat === "special" || cat === "music" || cat === "space") awds.push(e);
    });
    hols.sort(nf430CmpBucket);
    olys.sort(nf430CmpBucket);
    awds.sort(nf430CmpBucket);
    pushSec("\uD83C\uDF89 Holidays & New Year's Eve", hols);
    pushSec("\uD83C\uDFC5 Olympics & Global Events", olys);
    pushSec("\uD83C\uDFC6 Awards, Music & Big TV Specials", awds);
    return rows;
  }

  return rows;
}

/* ---------- channel matcher: dead-channel safe, reliability-ranked, broadcasters first ---------- */
var NF430_GENERIC = {
  world: 1, canada: 1, united: 1, states: 1, american: 1, national: 1, live: 1, cup: 1, open: 1,
  series: 1, championship: 1, classic: 1, night: 1, day: 1, show: 1, tv: 1, network: 1, hd: 1,
  "4k": 1, fhd: 1, uhd: 1, sd: 1, ca: 1, us: 1, uk: 1, the: 1, vs: 1, at: 1, and: 1, game: 1,
  event: 1, events: 1, sports: 1, sport: 1, channel: 1, plus: 1, replay: 1, feed: 1, ppv: 1
};

var NF430_OFFLINE_CH_RE = /\b(NO\s*EVENT|OFFLINE|NO\s*SIGNAL|COMING\s*SOON|TEST\s*STREAM|PLACEHOLDER|NOT\s*ACTIVE)\b/i;

var NF430_NETS = [
  { key: "NHL NETWORK", alias: ["NHL NETWORK", "NHLN", "NHL NET", "NHL CHANNEL"], re: /NHL\s*(NETWORK|CHANNEL|NET)\b/, plus: /NHL\s*(NETWORK|CHANNEL)?\s*(\+|PLUS)/ },
  { key: "SPORTSNET", alias: ["SPORTSNET", "SN", "SN1", "SN360", "SNE", "SNO", "SNP", "SNW"], re: /SPORTSNET/, plus: /SPORTSNET\s*(\+|PLUS)/ },
  { key: "TSN", alias: ["TSN", "TSN1", "TSN2", "TSN3", "TSN4", "TSN5"], re: /\bTSN\s*[1-5]?\b/, plus: /\bTSN\s*(\+|PLUS)/ },
  { key: "RDS", alias: ["RDS", "RDS2"], re: /\bRDS\s*2?\b/, plus: /\bRDS\s*(\+|PLUS)/ },
  { key: "TVA SPORTS", alias: ["TVA SPORTS", "TVAS"], re: /TVA\s*SPORTS/, plus: /TVA\s*SPORTS\s*(\+|PLUS)/ },
  { key: "CBC", alias: ["CBC"], re: /\bCBC\b(?!\s*NEWS)/, plus: /\bCBC\s*(\+|PLUS)/ },
  { key: "ESPN", alias: ["ESPN", "ESPN2"], re: /\bESPN\s*2?\b(?!\s*(NEWS|DEPORTES))/, plus: /\bESPN\s*(\+|PLUS)/ },
  { key: "ABC", alias: ["ABC"], re: /\bABC\b(?!\s*NEWS)/, plus: null },
  { key: "CBS", alias: ["CBS"], re: /\bCBS\b(?!\s*NEWS)/, plus: null },
  { key: "NBC", alias: ["NBC"], re: /\bNBC\b(?!\s*NEWS)/, plus: null },
  { key: "FOX", alias: ["FOX"], re: /\bFOX\b(?!\s*(NEWS|BUSINESS|WEATHER))/, plus: null },
  { key: "TNT", alias: ["TNT"], re: /\bTNT\b/, plus: null },
  { key: "CNN", alias: ["CNN"], re: /\bCNN\b/, plus: null },
  { key: "CTV", alias: ["CTV"], re: /\bCTV\b/, plus: null },
  { key: "CITY", alias: ["CITY", "CITYTV", "CITY TV"], re: /\bCITY\s*TV\b|\bCITYTV\b/, plus: null },
  { key: "DAZN", alias: ["DAZN"], re: /\bDAZN\b/, plus: null },
  { key: "BBC", alias: ["BBC"], re: /\bBBC\b/, plus: null }
];


/* ---------- 4.31.1 feed vetting: channel name + current EPG program ---------- */
/* Names / guide titles that mean the feed is empty or inactive ("No Program", "Off Air", ...) */
var NF430_INACTIVE_RE = /\bNO\s*(?:PROGRAM(?:ME)?S?|INFORMATION|INFO|EVENTS?|BROADCASTS?|SIGNAL|EPG|DATA|SCHEDULE)\b|\bNOT\s+(?:BROADCASTING|AVAILABLE|IN\s+USE|ACTIVE)\b|\bOFF[\s\-]*AIR\b|\b(?:CURRENTLY\s+|CHANNEL\s+|STREAM\s+)?OFFLINE\b|\bSTAY\s+TUNED\b|\bCOMING\s+SOON\b|\bTEST\s*(?:CARD|STREAM|PATTERN)\b|\bPLACEHOLDER\b|\bSTAND[\s\-]*BY\b|\bCLOSED?DOWN\b|\bTO\s+BE\s+(?:ANNOUNCED|CONFIRMED)\b|^\s*(?:TBA|TBC|N\/?A|-+|\.+)\s*$/i;
var NF430_EPG_TTL = 10 * 60000;
NF430.epg = NF430.epg || {};
NF430.epgVer = NF430.epgVer || 0;
NF430.epgQ = NF430.epgQ || [];
NF430.epgRun = NF430.epgRun || 0;

function nf430InactiveText(t) {
  t = String(t == null ? "" : t).replace(/\s+/g, " ").trim();
  if (!t) return false;
  return NF430_INACTIVE_RE.test(t);
}
function nf430EpgDecode(s) {
  s = String(s == null ? "" : s);
  if (typeof b64 === "function") { try { return String(b64(s)).trim(); } catch (e) {} }
  return s.trim();
}
/* Store raw guide listings (placeholder titles kept, unlike the shared EPG cache which drops them) */
function nf430EpgStore(id, v) {
  if (!v) { NF430.epg[id] = { t: Date.now(), v: null, fail: true }; return; } /* fetch failed: guide unknown */
  NF430.epg[id] = { t: Date.now(), v: v };
  NF430.epgVer++;
}
function nf430EpgPump() {
  while (NF430.epgRun < 2 && NF430.epgQ.length) {
    (function (id) {
      NF430.epgRun++;
      var done = function (v) {
        nf430EpgStore(id, v);
        NF430.epgRun--;
        nf430EpgPump();
        if (!NF430.epgQ.length && !NF430.epgRun) nf430EpgArrived();
      };
      try {
        api("get_short_epg", "stream_id=" + id + "&limit=6", 10000).then(function (d) {
          var L = (d && d.epg_listings) || [], v = [];
          L.forEach(function (x) {
            var st = +x.start_timestamp, en = +x.stop_timestamp || +x.end_timestamp;
            if (st && en) v.push({ t: nf430EpgDecode(x.title), s: st * 1000, e: en * 1000 });
          });
          done(v);
        }, function () { done(null); });
      } catch (e) { done(null); }
    })(NF430.epgQ.shift());
  }
}
function nf430EpgArrived() {
  try {
    if (typeof lgShown === "function" && lgShown() && typeof LG !== "undefined" && LG && LG.gid === "up420" && !(typeof OV !== "undefined" && OV && OV.top && OV.top())) {
      lgDrawChans();
    }
  } catch (e) {}
  try {
    if (typeof PK !== "undefined" && PK && PK.item && PK.list && typeof renderPicker === "function" && typeof $ === "function") {
      var box = $("pick-inner");
      if (box && box.classList && box.classList.contains("nf430-pk")) renderPicker(PK.list);
    }
  } catch (e2) {}
}
function nf430EpgWant(ch) {
  if (!ch || !ch.id || typeof api !== "function") return;
  var c = NF430.epg[ch.id];
  if (c && (c.p || (c.t && Date.now() - c.t < NF430_EPG_TTL))) return;
  NF430.epg[ch.id] = { t: 0, p: true, v: c && c.v };
  NF430.epgQ.push(ch.id);
  nf430EpgPump();
}
/* Current program for a channel.
   -> null when no guide is loaded; { loaded, cur: title|null, blank, inactive } otherwise.
   blank = guide loaded but nothing (or only a placeholder) is scheduled right now. */
function nf430EpgNow(ch) {
  if (!ch || !ch.id) return null;
  if (!nf430AnyEpg()) return null;
  var now = Date.now(), v = null, raw = false, t0 = now;
  var c = NF430.epg[ch.id];
  if (c && c.v && c.t && t0 - c.t < NF430_EPG_TTL) { v = c.v; raw = true; }
  if (!v) {
    try { var e4 = typeof EV4 !== "undefined" && EV4 && EV4.epg && EV4.epg[ch.id]; if (e4 && e4.v && t0 - e4.t < 30 * 60000) { v = e4.v; raw = true; } } catch (x1) {}
  }
  if (!v) {
    try { var g = typeof EPG !== "undefined" && EPG && EPG.c && EPG.c[ch.id]; if (g && g.v && g.t && t0 - g.t < NF430_EPG_TTL) { v = g.v; raw = false; } } catch (x2) {}
  }
  if (!v) return null;
  var cur = null;
  for (var i = 0; i < v.length; i++) { var x = v[i]; if (x && x.s <= now && now < x.e) { cur = x; break; } }
  var title = cur ? String(cur.t || "").trim() : null;
  var inactive = !!(title && nf430InactiveText(title));
  var blank = !title || inactive;
  /* Shared cache drops placeholder titles: guide entries exist but none covers now => placeholder / blank slot */
  if (!raw && !cur && v.length) blank = true;
  return { loaded: true, cur: title, blank: blank, inactive: inactive };
}
function nf430EpgRealTitle(ch) {
  var g = nf430EpgNow(ch);
  return g && g.cur && !g.inactive && !g.blank ? g.cur : "";
}
function nf430SlotChannel(ch) {
  if (ch && ch._slotc431 !== undefined && ch._slotcN431 === ch.n) return ch._slotc431;
  var r = nf430SlotChannelRaw(ch);
  try { if (ch) { ch._slotc431 = r; ch._slotcN431 = ch.n; } } catch (x) {}
  return r;
}
function nf430SlotChannelRaw(ch) {
  var u = String((ch && (ch.up || ch.n)) || "").toUpperCase();
  if (nf430IsOverflow(u) || nf430IsOverflowSlot(ch)) return true;
  if (/\bPPV\b|\bEVENT\s*#?\s*\d+\b|\bLIVE\s*EVENT\b|\bSLOT\b/.test(u)) return true;
  try { var c = typeof chanCat === "function" ? chanCat(ch) : null; if (c && /PPV/i.test(String(c.ltype || "") + " " + String(c.title || ""))) return true; } catch (e) {}
  return false;
}
/* Empty / inactive feed? Checks channel name AND current EPG title. */
function nf430FeedInactive(ch, e, q) {
  if (!ch) return false;
  var nameBad = ch._inact431;
  if (nameBad === undefined || ch._inactN431 !== ch.n) {
    var name = String(ch.n || "") + " " + String(ch.up || "");
    nameBad = !!(nf430InactiveText(name) || NF430_OFFLINE_CH_RE.test(name));
    try { ch._inact431 = nameBad; ch._inactN431 = ch.n; } catch (xI) {}
  }
  if (nameBad) return true;
  var g = nf430EpgNow(ch);
  if (!g) return false;
  if (g.inactive) return true;
  var isLive = false;
  try { isLive = !!(e && typeof ev4Live === "function" && ev4Live(e)); } catch (x) {}
  if (e && g.blank && nf430SlotChannel(ch)) {
    var u = String(ch.up || ch.n || "").toUpperCase();
    var named = null, guided = null;
    try { named = nf430EventSpecific(e, q || e.q, u); } catch (x2) {}
    try { if (g.cur) guided = nf430EventSpecific(e, q || e.q, g.cur.toUpperCase()); } catch (x3) {}
    if (!named && !guided) return true;
  }
  return false;
}
/* Live event whose current EPG title positively names the event / teams / league */
function nf430EpgConfirms(ch, e, q) {
  if (!e || !nf430AnyEpg()) return false;
  var isLive = false;
  try { isLive = typeof ev4Live === "function" && ev4Live(e); } catch (x) {}
  if (!isLive) return false;
  var t = nf430EpgRealTitle(ch);
  if (!t) return false;
  try { return !!nf430EventSpecific(e, q || e.q, t.toUpperCase()); } catch (x2) { return false; }
}
/* Remove every feed vetted as empty / inactive ("No Program", "Off Air", empty PPV slot, ...).
   Nicholas: "IF we can vet them then remove them, no point if there is no feed" - never kept as a fallback. */
function nf430VetList(list, e, q) {
  return (list || []).filter(function (m) { return m && m.ch && !nf430FeedInactive(m.ch, e, q); });
}

function nf430DeadVer() {
  var dT = 0, dN = 0;
  try { if (typeof NF422 !== "undefined" && NF422) { dT = NF422.deadT || 0; dN = NF422.deadN || 0; } } catch (e) {}
  return dT + ":" + dN + ":" + NF430.badVer + ":" + (NF430.epgVer || 0);
}

function nf430ChanAlive(ch) {
  if (!ch || !ch.id) return false;
  if (!ch || !ch.id) return false;
  try { if (typeof NF422 !== "undefined" && NF422 && NF422.dead && NF422.dead[ch.id]) return false; } catch (e) {}
  if (typeof chanOK === "function" && !chanOK(ch)) return false;
  return true;
}

function nf430NormChan(ch) {
  if (ch && !ch.t) ch.t = "live";
  return ch;
}

function nf430FeedFailedRecently(ch) {
  if (!ch || !ch.id) return false;
  var t = NF430.badCh[ch.id];
  return !!(t && Date.now() - t < 900000);
}

function nf430FeedCode(ch) {
  try {
    var c = typeof chanCat === "function" ? chanCat(ch) : null;
    if (c && c.code) return String(c.code).toUpperCase();
  } catch (e) {}
  var u = String((ch && (ch.up || ch.n)) || "").toUpperCase();
  if (/^CA[\s|:(]/.test(u)) return "CA";
  if (/^US[\s|:(]/.test(u)) return "US";
  if (/^UK[\s|:(]/.test(u)) return "UK";
  return "";
}

function nf430ReliabilityBonus(ch) {
  if (ch && ch._rel431 !== undefined && !nf430FeedFailedRecently(ch) && !ch._relFail431) return ch._rel431;
  var r = nf430ReliabilityBonusRaw(ch);
  try { if (ch) { ch._rel431 = r; ch._relFail431 = nf430FeedFailedRecently(ch); } } catch (x) {}
  return r;
}
function nf430ReliabilityBonusRaw(ch) {
  var s = 0;
  var u = String((ch && (ch.up || ch.n)) || "").toUpperCase();
  var code = nf430FeedCode(ch);
  if (code === "CA") s += 10;
  else if (code === "US") s += 8;
  else if (code === "EN") s += 3;
  else if (code === "PPV") s += 2;
  else if (code === "UK") s += 0;
  else if (code) s -= 8;

  if (/\bFHD\b|1080/.test(u)) s += 4.5;
  else if (/\bHD\b|ᴴᴰ|720/.test(u)) s += 4;
  if (ch && ch.e) s += 2;

  /* Penalize unreliable IPTV live stream variants on Samsung Tizen AVPlay */
  if (/\bRAW\b/.test(u)) s -= 8;
  if (/\b(HEVC|H\.?265)\b/.test(u)) s -= 6;
  if (/\b(4K|UHD|ᵁᴴᴰ|2160)\b/.test(u)) s -= 4;
  if (/\bVIP\b/.test(u)) s -= 3;
  if (/\b(BACKUP|ALT)\b|\(S\)|\[ALT/.test(u)) s -= 5;
  if (/\b(SD|LOW)\b/.test(u)) s -= 3;

  if (nf430FeedFailedRecently(ch)) s -= 45;
  return s;
}

function nf430FeedBadges(ch, kind) {
  var out = [];
  var code = nf430FeedCode(ch);
  if (code) out.push({ txt: code, cls: code === "CA" || code === "US" ? "cc-na" : "cc" });
  var u = String((ch && (ch.up || ch.n)) || "").toUpperCase();
  if (/\bFHD\b|1080/.test(u)) out.push({ txt: "FHD", cls: "hd" });
  else if (/\bHD\b|ᴴᴰ|720/.test(u)) out.push({ txt: "HD", cls: "hd" });
  else if (/\b(4K|UHD|ᵁᴴᴰ)\b/.test(u)) out.push({ txt: "4K", cls: "warn" });
  else if (/\bSD\b/.test(u)) out.push({ txt: "SD", cls: "muted" });
  if (/\bRAW\b/.test(u)) out.push({ txt: "RAW", cls: "warn" });
  if (kind === "event") out.push({ txt: "EVENT", cls: "ev" });
  else if (kind === "broadcaster") out.push({ txt: "TV", cls: "tv" });
  if (nf430FeedFailedRecently(ch)) out.push({ txt: "FAILED", cls: "bad" });
  return out;
}
function nf430PickerBadges(m) {
  var out = nf430FeedBadges(m.ch, m.kind);
  if (m.epgOk) out.unshift({ txt: "\u2713 ON NOW", cls: "ev" });
  return out;
}

function nf430NormNet(n) {
  return String(n || "").toUpperCase().replace(/[^A-Z0-9+ ]+/g, " ").replace(/\s+/g, " ").trim();
}
function nf430NetDef(n) {
  var u = nf430NormNet(n);
  if (!u) return null;
  for (var i = 0; i < NF430_NETS.length; i++) {
    var d = NF430_NETS[i];
    if (d.key === u) return d;
    for (var j = 0; j < d.alias.length; j++) if (d.alias[j] === u) return d;
  }
  if (/^TSN\s*[1-5]$/.test(u)) return NF430_NETS[2];
  if (/^RDS/.test(u)) return NF430_NETS[3];
  if (/SPORTSNET|^SN\b/.test(u)) return NF430_NETS[1];
  if (/NHL/.test(u) && /NET|CHANNEL/.test(u)) return NF430_NETS[0];
  var esc = u.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
  return { key: u, alias: [u], re: new RegExp("\\b" + esc + "\\b"), plus: null };
}
function nf430Blob(e) {
  if (!e) return "";
  return [e.title, e.n, e.full, e.head, e.lgName, e.badge430, e.lg, e.feedCat].join(" ");
}
function nf430SportKind(e) {
  var txt = nf430Blob(e);
  if (/world juniors|\biihf\b|\bnhl\b|hockey|stanley cup|winter classic|stadium series/i.test(txt)) return "hockey";
  if (/\bufc\b|\bmma\b|boxing|\bwwe\b|\baew\b|wrestl/i.test(txt)) return "combat";
  if (/tennis|united cup|wimbledon|australian open/i.test(txt)) return "tennis";
  if (/cricket/i.test(txt)) return "cricket";
  if (/\bgolf\b|\bpga\b/i.test(txt)) return "golf";
  if (/nascar|formula|\bF1\b|grand prix|daytona/i.test(txt)) return "motorsport";
  if (/\bnfl\b|super bowl|college football|\bcfp\b/i.test(txt)) return "football";
  if (/\bnba\b|basketball/i.test(txt)) return "basketball";
  if (/\bmlb\b|baseball/i.test(txt)) return "baseball";
  if (/fifa|soccer|premier league|champions league/i.test(txt)) return "soccer";
  var cat = "";
  try { cat = e ? nf430CatOf(e) : ""; } catch (x) { cat = ""; }
  if (cat === "holiday" || cat === "award" || cat === "music" || cat === "special") return "special";
  if (cat === "olympics" && !/world juniors/i.test(txt)) return "olympics";
  return "sports";
}
function nf430CatText(ch) {
  if (ch && ch._cat431 !== undefined) return ch._cat431;
  var r = nf430CatTextRaw(ch);
  try { if (ch) ch._cat431 = r; } catch (x) {}
  return r;
}
function nf430CatTextRaw(ch) {
  try {
    var c = typeof chanCat === "function" ? chanCat(ch) : null;
    if (!c) return "";
    return [c.title, c.name, c.ltype, c.up, c.code].join(" ").toUpperCase();
  } catch (e) { return ""; }
}
function nf430Conflict(kind, u, catTxt, listedLinear) {
  if (listedLinear) return false;
  var blob = (u + " " + catTxt).toUpperCase();
  if (kind === "hockey") {
    return /\bFIFA\b|WORLD CUP|SOCCER|\bTENNIS\b|UNITED CUP|CRICKET|FISHING|\bGOLF\b|\bUFC\b|\bMMA\b|BOXING|\bNFL\b|\bNBA\b|\bMLB\b|NASCAR|FORMULA|\bF1\b|\bREPLAY\b|DOCUMENTARY|\bA\s*&\s*E\b|\bHGTV\b|\bFOOD\b|CARTOON|\bMOVIES?\b|\bBBC\b/.test(blob);
  }
  if (kind === "soccer") return /HOCKEY|\bNHL\b|WORLD JUNIORS|\bTENNIS\b|CRICKET|FISHING|DOCUMENTARY|\bA\s*&\s*E\b/.test(blob);
  if (kind === "tennis") return /HOCKEY|\bNHL\b|WORLD JUNIORS|\bFIFA\b|SOCCER|CRICKET|FISHING|DOCUMENTARY/.test(blob);
  if (kind !== "special") return /FISHING|DOCUMENTARY|\bA\s*&\s*E\b/.test(blob) && !/\bUFC\b|BOXING|FIGHT|OLYMPIC/.test(u);
  return false;
}
/* ---------- 4.33 overflow / PPV / numbered event slots ----------
   IPTV providers expose dozens of numbered event slots ("CA TSN+ 30", ":Sportsnet+ 15", "NHL PPV 03",
   "LIVE EVENT 07", "ESPN+ 12", ":NBA 09", ":Paramount+ 12", "DAZN 04" ...) whose NAME never says "No Event"
   and whose guide is empty or generic, while the video itself loops a "NO EVENT" slate.
   Such a slot is only ever offered when its name or its current guide title names the event itself. */
var NF430_LINEAR_NET_RE = /\b(?:TSN|RDS|ESPN|FS|FOX|NBC|CBS|ABC|CBC|CTV|SN|SPORTSNET|NHL|NBA|MLB|TNT|TBS|USA|CITY|GLOBAL|BBC|ITV|CNN|BNN|AMI|CPAC|OMNI|TVA|NOOVO)\b/;
var NF430_LINEAR_QUAL_RE = /^(?:TSN|RDS|ESPN|FS|FOX|NBC|CBS|ABC|CBC|CTV|SN|SPORTSNET|NHL|NBA|MLB|TNT|TBS|USA|CITY|GLOBAL|BBC|ITV|CNN|BNN|AMI|CPAC|OMNI|TVA|NOOVO|HD|FHD|SD|UHD|4K|8K|RAW|HEVC|H265|H264|50FPS|60FPS|FPS|VIP|BACKUP|ALT|EAST|WEST|PACIFIC|ONTARIO|ONE|TWO|THREE|FOUR|FIVE|CANADA|CA|US|USA|UK|EN|FR|FEED|TV|CHANNEL|NETWORK|SPORTS?|PLUS|LIVE|HQ|FULL|SUPER|ULTRA|\d{1,3}|[A-Z])$/;
function nf430KnownLinear(u) {
  u = String(u || "").toUpperCase();
  if (u.indexOf("+") >= 0 || /\bPPV\b/.test(u)) return false;
  /* "NBA 09", "NHL 12": a 2-digit slot number is never a 24/7 linear channel (FOX 10 affiliates excepted) */
  var tt = u.replace(/[\s:|\-]+$/, "");
  if (/\d{2}$/.test(tt) && /(?:^|[\s:#|\-])\d{2}$/.test(tt.replace(/\s+(?:HD|FHD|SD|UHD|4K|RAW|HEVC)$/, "").replace(/[\s:|\-]+$/, "")) && tt.indexOf("FOX") < 0) return false;
  var s = u.replace(/[^A-Z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/^(?:CA|US|UK|USA) /, "");
  if (!NF430_LINEAR_NET_RE.test(s)) return false;
  var toks = s.split(" ");
  for (var i = 0; i < toks.length; i++) if (!NF430_LINEAR_QUAL_RE.test(toks[i])) return false;
  return true;
}
var NF430_OVF_RE = /\b(?:TSN|RDS|SN|SPORTSNET|ESPN|DAZN|CBC|NHL|NBA|MLB|NFL|DISCOVERY|PARAMOUNT|PEACOCK|VICTORY|PRIME|FLO|FUBO|MAX|APPLE|VIX|WILLOW|TVA)\s*(?:\+|PLUS\b)|\+|\bPPV\b|\bEVENTS?\b|\bMATCH(?:ES)?\b|\bGAMES?\b|\bPASS\b|\bEXTRA\b|\bPLUS\b|\bOVERFLOW\b|\bBACKUP\b|\bFEEDS?\b|\bSTREAMS?\b|\bSLOTS?\b|\b(?:DAZN|PEACOCK|PARAMOUNT|PRIME VIDEO|PRIME|OPTUS SPORT|STAN SPORT|STAN|NOW SPORTS|SKY SPORTS|DISCOVERY|APPLE TV|MAX)\s*\d+\b|\bOPTUS\b|\bSTAN\b|\bNOW SPORTS\b|\bSKY SPORTS\s*\+|\bLIVE\s*#?\s*\d+\b|\bCH\s*#?\s*\d+\b|\b209[0-9]-/;
var NF430_OVF_CAT_RE = /\bPPV\b|\bEVENTS?\b|\bEVENTOS\b/;
function nf430OverflowName(u) {
  u = String(u || "").toUpperCase();
  if (nf430KnownLinear(u)) return false;
  if (NF430_OVF_RE.test(u)) return true;
  /* trailing slot number 01-99 (optionally followed by a colon), e.g. ":NBA 09", "BOXING 01:", "NHL 12" */
  var t = u.replace(/[\s:|\-]+$/, "").replace(/\s+(?:HD|FHD|SD|UHD|4K|RAW|HEVC)$/, "").replace(/[\s:|\-]+$/, "");
  if (/(?:^|[\s:#|\-])\d{2}$/.test(t)) return true;
  /* numbered event slot followed by a colon: "NCAAF 01: ESPN", "MLB 04 :", "AHL 03:" */
  if (/(?:^|[\s|:#\-])\d{1,3}\s*:/.test(u)) return true;
  return false;
}
function nf430IsOverflowSlot(ch) {
  if (!ch) return false;
  if (ch._ovf431 !== undefined && ch._ovfN431 === ch.n) return ch._ovf431;
  var u = String(ch.up || ch.n || "").toUpperCase();
  var r = false;
  if (!nf430KnownLinear(u)) {
    r = nf430OverflowName(u);
    if (!r) {
      try { var c = typeof chanCat === "function" ? chanCat(ch) : null; if (c && NF430_OVF_CAT_RE.test(String(c.ltype || "") + " " + String(c.title || ""))) r = true; } catch (e) {}
    }
  }
  try { ch._ovf431 = r; ch._ovfN431 = ch.n; } catch (e2) {}
  return r;
}
/* Concrete keywords of an event: team names (full, city, nickname), distinctive title words, marquee names.
   Never just the network / league ("TSN", "NHL", "ESPN" ...). */
var NF430_KW_STOP = { tsn: 1, sportsnet: 1, rds: 1, espn: 1, nhl: 1, nba: 1, nfl: 1, mlb: 1, mls: 1, dazn: 1, abc: 1, cbc: 1, ctv: 1,
  nbc: 1, cbs: 1, fox: 1, tnt: 1, tbs: 1, usa: 1, network: 1, sports: 1, sport: 1, live: 1, channel: 1, channels: 1, event: 1, events: 1,
  game: 1, games: 1, world: 1, cup: 1, the: 1, and: 1, with: 1, from: 1, vs: 1, hd: 1, fhd: 1, ppv: 1, plus: 1, feed: 1, feeds: 1,
  fight: 1, night: 1, special: 1, show: 1, coverage: 1, preview: 1, week: 1, day: 1, season: 1, league: 1, national: 1, american: 1,
  united: 1, states: 1, canada: 1, city: 1, club: 1, team: 1, tour: 1, open: 1, series: 1, championship: 1, final: 1, finals: 1,
  round: 1, match: 1, hockey: 1, football: 1, basketball: 1, baseball: 1, soccer: 1, tennis: 1, golf: 1, combat: 1, boxing: 1,
  ufc: 1, major: 1, awards: 1, award: 1, ceremony: 1, television: 1, today: 1, tonight: 1, new: 1, year: 1, years: 1 };
function nf430KwNorm(s) { return String(s || "").toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").replace(/\s+/g, " ").trim(); }
function nf430EventKeywords(e, q) {
  if (!e) return [];
  if (e._kw431 && e._kwq431 === q) return e._kw431;
  var out = [], seen = {};
  function add(s, minLen) {
    s = nf430KwNorm(s);
    if (!s || s.length < (minLen || 3) || seen[s]) return;
    if (NF430_KW_STOP[s.toLowerCase()] && s.indexOf(" ") < 0) return;
    if (/^\d+$/.test(s)) return;
    seen[s] = 1; out.push(s);
  }
  var title = String(e.title || e.n || "");
  var teams = nf430TeamsOf(title);
  [e.home, e.away].forEach(function (t) {
    if (!t) return;
    if (typeof t === "string") { teams.push(t.toUpperCase()); return; }
    [t.full, t.common, t.place, t.name].forEach(function (x) { if (x) teams.push(String(x).toUpperCase()); });
  });
  teams.forEach(function (tm) {
    tm = nf430KwNorm(tm);
    if (!tm) return;
    if (tm === "USA" || tm === "UNITED STATES") { add("USA"); add("UNITED STATES"); add("US"); return; }
    if (tm === "CANADA") { if (!seen.CANADA) { seen.CANADA = 1; out.push("CANADA"); } return; }
    add(tm);
    var parts = tm.split(" ");
    if (parts.length > 1) parts.forEach(function (p) { if (p.length >= 4) add(p, 4); });
  });
  var blob = nf430Blob(e);
  [[/world juniors/i, "WORLD JUNIORS"], [/super bowl/i, "SUPER BOWL"], [/stanley cup/i, "STANLEY CUP"], [/world series/i, "WORLD SERIES"],
   [/world cup/i, "WORLD CUP"], [/grey cup/i, "GREY CUP"], [/winter classic/i, "WINTER CLASSIC"], [/olympics?/i, "OLYMPIC"],
   [/united cup/i, "UNITED CUP"], [/four nations/i, "FOUR NATIONS"], [/all star/i, "ALL STAR"], [/march madness/i, "MARCH MADNESS"],
   [/new year/i, "NEW YEAR"], [/rockin.? eve/i, "ROCKIN"], [/wrestlemania/i, "WRESTLEMANIA"], [/kentucky derby/i, "KENTUCKY DERBY"]].forEach(function (p) {
    if (p[0].test(blob)) { if (!seen[p[1]]) { seen[p[1]] = 1; out.push(p[1]); } }
  });
  ((q && q.words) || (e.q && e.q.words) || []).forEach(function (w) { var raw = String(Array.isArray(w) ? w[0] : w); if (raw.length >= 4) add(raw, 4); });
  title.toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).forEach(function (w) { if (w.length >= 4) add(w, 4); });
  try { e._kw431 = out; e._kwq431 = q; } catch (x) {}
  return out;
}
function nf430TextNamesEvent(e, q, text) {
  var t = nf430KwNorm(text);
  if (!t) return false;
  var h = " " + t + " ";
  var kws = nf430EventKeywords(e, q);
  for (var i = 0; i < kws.length; i++) if (h.indexOf(" " + kws[i] + " ") >= 0) return true;
  return false;
}
/* Hard rule: an overflow / PPV / numbered slot is only a candidate when its name or its CURRENT guide title
   explicitly names the event (team / matchup / event keyword). Applies to live AND upcoming events. */
function nf430SlotAllowed(ch, e, q) {
  if (!e) return false;
  var u = String(ch.up || ch.n || "");
  if (nf430TextNamesEvent(e, q, u)) return true;
  var gt = "";
  try { gt = nf430EpgRealTitle(ch); } catch (x) { gt = ""; }
  return !!(gt && nf430TextNamesEvent(e, q, gt));
}

function nf430IsOverflow(u) {
  if (/\b(TSN|RDS|SN|SPORTSNET|ESPN|DAZN)\s*(\+|PLUS)\b/.test(u)) return true;
  if (/\(\s*(TSN|SN|SPORTSNET|RDS)\s*\+/.test(u)) return true;
  if (/\bREPLAY\b/.test(u)) return true;
  if (/\|/.test(u) && (/\bVS\.?\b|\b\d{4}-\d\d-\d\d\b|\b20\d\d\b|\b\d{1,2}:\d\d\b/.test(u))) return true;
  if (/\bPPV\b|\bEVENT\s*#?\s*\d+\b/.test(u)) return true;
  return false;
}
function nf430LinearBroadcaster(u, def) {
  if (!def || !def.re || !def.re.test(u)) return false;
  if (def.plus && def.plus.test(u)) return false;
  var k = def.key || "";
  var memo = NF430_LB[u];
  if (memo !== undefined && memo[k] !== undefined) return memo[k];
  var r = !(nf430IsOverflow(u) || nf430OverflowName(u));
  if (!memo) { if (NF430_LB_N > 40000) { NF430_LB = {}; NF430_LB_N = 0; } memo = NF430_LB[u] = {}; NF430_LB_N++; }
  memo[k] = r;
  return r;
}
var NF430_LB = {}, NF430_LB_N = 0;
function nf430TeamsOf(title) {
  var t = String(title || "");
  var m = t.match(/:\s*(.+?)\s+(?:vs\.?|v\.|at)\s+(.+)$/i) || t.match(/^(.+?)\s+(?:vs\.?|at)\s+(.+)$/i);
  if (!m) return [];
  return [m[1], m[2]].map(function (x) { return String(x).replace(/\s+/g, " ").trim().toUpperCase(); }).filter(Boolean);
}
var NF430_HAY = {}, NF430_HAY_N = 0;
function nf430PhraseIn(hay, phrase) {
  var p = nf430KwNorm(phrase);
  if (!p) return false;
  var hs = String(hay || "");
  var h = NF430_HAY[hs];
  if (h === undefined) {
    h = " " + nf430KwNorm(hs) + " ";
    if (NF430_HAY_N > 60000) { NF430_HAY = {}; NF430_HAY_N = 0; }
    NF430_HAY[hs] = h; NF430_HAY_N++;
  }
  return h.indexOf(" " + p + " ") >= 0;
}
function nf430TeamHit(u, tm) {
  if (tm === "UNITED STATES" || tm === "USA") return nf430PhraseIn(u, "UNITED STATES") || /\bUSA\b/.test(u);
  return nf430PhraseIn(u, tm);
}
function nf430DistinctiveTeam(tm) {
  if (!tm) return false;
  if (tm === "UNITED STATES" || tm === "USA") return true;
  var parts = tm.split(/\s+/);
  if (parts.length === 1 && NF430_GENERIC[tm.toLowerCase()]) return false;
  return tm.length >= 3;
}
function nf430EventSpecific(e, q, u) {
  var title = String((e && (e.title || e.n)) || "");
  var teams = e && e._tm431 && e._tmT431 === title ? e._tm431 : nf430TeamsOf(title);
  if (e && e._tm431 !== teams) { try { e._tm431 = teams; e._tmT431 = title; } catch (xT) {} }
  var tourney = /WORLD JUNIORS|\bIIHF\b/.test(u);
  if (teams.length >= 2) {
    var hits = [], strong = [], ti;
    for (ti = 0; ti < teams.length; ti++) {
      if (nf430TeamHit(u, teams[ti])) { hits.push(teams[ti]); if (nf430DistinctiveTeam(teams[ti])) strong.push(teams[ti]); }
    }
    if (/\bVS\.?\b/.test(u) && hits.length === 0) return null;
    if (hits.length >= 2) return { s: 62, why: hits.map(function (t) { return t.toLowerCase(); }) };
    if (strong.length >= 1) return { s: 52, why: strong.map(function (t) { return t.toLowerCase(); }) };
    return null;
  }
  if (tourney && /world juniors|iihf/i.test(nf430Blob(e)) && !/\bVS\.?\b/.test(u)) return { s: 34, why: ["world juniors"] };
  var words = ((q && q.words) || []).concat([]);
  var dist = [];
  words.forEach(function (w) {
    var raw = String(Array.isArray(w) ? w[0] : w).toUpperCase();
    if (!raw || NF430_GENERIC[raw.toLowerCase()]) return;
    if (raw.length < 3) return;
    if (nf430PhraseIn(u, raw)) dist.push(raw);
  });
  title.toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).forEach(function (w) {
    if (w.length < 4 || NF430_GENERIC[w.toLowerCase()]) return;
    if (nf430PhraseIn(u, w) && dist.indexOf(w) < 0) dist.push(w);
  });
  if (dist.length) return { s: 30 + dist.length * 4, why: dist.map(function (x) { return x.toLowerCase(); }) };
  return null;
}
function nf430NetsOf(e, q) {
  var nets = [];
  function add(n) { n = String(n || "").trim(); if (n && nets.indexOf(n) < 0) nets.push(n); }
  ((e && e.nets) || []).forEach(add);
  ((q && q.nets) || []).forEach(add);
  return nets;
}
/* Listed broadcasters keep their listing order: the 1st listed network outranks the 2nd, etc.
   (e.g. Super Bowl listed ABC, ESPN, CTV, TSN -> ABC / ESPN / CTV before TSN) */
function nf430NetOrderBonus(defs, idx) {
  if (idx < 0) return 0;
  return Math.max(0, 15 - idx * 5);
}
function nf430ListedIdxCh(ch, defs, u) {
  if (ch._liD431 === defs) return ch._liI431;
  var r = nf430ListedIdx(defs, u);
  try { ch._liD431 = defs; ch._liI431 = r; } catch (x) {}
  return r;
}
function nf430ListedIdx(defs, u) {
  for (var i = 0; i < defs.length; i++) {
    var def = defs[i];
    if (def && def.re && def.re.test(u) && nf430LinearBroadcaster(u, def)) return i;
  }
  return -1;
}
/* ---------- 4.33 pre-indexed channel pool ----------
   Matching used to scan all of CH.all (8,500-38,000 channels) for every event on every render.
   Build ONCE (keyed on CH.all identity/length + dead list + session failures) a small pool:
   - linearPool: alive, non-slot channels in enabled CA/US/UK/EN categories (broadcasters, sports, news)
   - slotPool:   alive overflow / PPV / numbered slots (only usable when they name the event)
   Everything else (foreign entertainment, movies, kids, 24/7 loops ...) can never be a broadcaster match
   and is only relevant when its name carries event text, which slotPool / named channels cover. */
var NF430_POOL_CODES = { CA: 1, US: 1, UK: 1, EN: 1, PPV: 1 };
/* Category types that can never carry a live sports / news / awards broadcast */
var NF430_POOL_SKIP_TYPE = /movie|kid|music|documentary|24\/7|adult|radio|religio/i;
/* ...unless the channel name itself is a major broadcaster / sports network */
var NF430_POOL_NET_RE = /\b(?:TSN|RDS|SPORTSNET|SN\s*(?:1|360)|NHL|NBA|MLB|NFL|ESPN|ABC|CBS|NBC|FOX|CTV|CBC|TNT|TBS|CITY|GLOBAL|BBC|ITV|SKY\s*SPORTS|DAZN|SPORTSNET|SPORTS?\s*NET|OLYMPIC|EUROSPORT|USA\s*NETWORK|NEWS)/;
var NF430_POOL_LINEAR_TYPE = /sports|news|ppv|events|entertainment|general|local/i;
NF430.pool = null;
function nf430PoolVer() {
  var dN = 0, dT = 0;
  try { if (typeof NF422 !== "undefined" && NF422) { dN = NF422.deadN || 0; dT = NF422.deadT || 0; } } catch (e) {}
  return dN + ":" + dT + ":" + NF430.badVer;
}
function nf430BuildPool() {
  var all = (typeof CH !== "undefined" && CH.all) || [];
  var linear = [], slots = [], scan = [];
  for (var i = 0; i < all.length; i++) {
    var ch = all[i];
    if (!ch || !ch.id || !nf430ChanAlive(ch)) continue;
    var slot = nf430IsOverflowSlot(ch);
    var code = nf430FeedCode(ch);
    if (slot) { slots.push(ch); scan.push(ch); continue; }
    if (code && !NF430_POOL_CODES[code]) continue;
    var c = null;
    try { c = typeof chanCat === "function" ? chanCat(ch) : null; } catch (x) { c = null; }
    var lt = c ? String(c.ltype || "") : "";
    var u = String(ch.up || ch.n || "").toUpperCase();
    if (lt && NF430_POOL_SKIP_TYPE.test(lt) && !NF430_POOL_NET_RE.test(u)) continue;
    if (lt && !NF430_POOL_LINEAR_TYPE.test(lt) && !NF430_POOL_NET_RE.test(u)) continue;
    linear.push(ch); scan.push(ch);
  }
  NF430.pool = { all: all, len: all.length, ver: nf430PoolVer(), linear: linear, slots: slots, scan: scan };
  return NF430.pool;
}
function nf430GetPool() {
  var all = (typeof CH !== "undefined" && CH.all) || null;
  var p = NF430.pool;
  if (p && p.all === all && p.len === (all ? all.length : 0) && p.ver === nf430PoolVer()) return p;
  return nf430BuildPool();
}
function nf430ScanPool() {
  if (typeof CH === "undefined" || !CH.all) return [];
  return nf430GetPool().scan;
}

/* Candidate pre-selection: token index over the scan pool + broadcaster buckets.
   An event only ever looks at channels that share a word with its keywords, plus the buckets of its listed networks. */
var NF430_BUCKET_RES = [
  /NHL\s*(NETWORK|CHANNEL|NET)\b/, /SPORTSNET|\bSN\s*(1|360|E|O|P|W)?\b/, /\bTSN\b/, /\bRDS\b/, /TVA\s*SPORTS/, /\bCBC\b/,
  /\bESPN\b/, /\bABC\b/, /\bCBS\b/, /\bNBC\b/, /\bFOX\b/, /\bTNT\b/, /\bTBS\b/, /\bCNN\b/, /\bCTV\b/, /\bCITY\s*TV\b|\bCITYTV\b/,
  /\bDAZN\b/, /\bBBC\b/, /\bUSA\b/, /\bGLOBAL\b/, /\bNBA\b/, /\bNFL\b/, /\bMLB\b/, /SKY\s*SPORTS/
];
var NF430_MAYBE_NET_RE = /TSN|RDS|SPORTSNET|\bSN|NHL|TVA|CBC|ESPN|ABC|CBS|NBC|FOX|TNT|TBS|CNN|CTV|CITY|DAZN|BBC|USA|GLOBAL|NBA|NFL|MLB|SKY/;
function nf430MaybeNet(h) { return NF430_MAYBE_NET_RE.test(h); }
function nf430IndexPool(p) {
  if (p.tok) return p;
  var tok = {}, buckets = [], epgSlots = [], i, j;
  for (i = 0; i < NF430_BUCKET_RES.length; i++) buckets.push([]);
  for (i = 0; i < p.scan.length; i++) {
    var ch = p.scan[i];
    var u = String(ch.up || ch.n || "").toUpperCase();
    var h = nf430KwNorm(u);
    ch._hay431 = " " + h + " ";
    var words = h.split(" "), seenW = {};
    for (j = 0; j < words.length; j++) {
      var w = words[j];
      if (w.length < 2 || seenW[w]) continue;
      seenW[w] = 1;
      (tok[w] = tok[w] || []).push(ch);
    }
    if (!nf430IsOverflowSlot(ch) && nf430MaybeNet(h)) {
      for (j = 0; j < NF430_BUCKET_RES.length; j++) if (NF430_BUCKET_RES[j].test(u)) buckets[j].push(ch);
    }
  }
  p.tok = tok; p.buckets = buckets; p.stamp = {};
  p.stampN = 0;
  return p;
}
function nf430EpgKnown(ch) {
  try {
    var c = NF430.epg[ch.id];
    if (c && c.v) return true;
    var e4 = typeof EV4 !== "undefined" && EV4 && EV4.epg && EV4.epg[ch.id];
    if (e4 && e4.v) return true;
    var g = typeof EPG !== "undefined" && EPG && EPG.c && EPG.c[ch.id];
    if (g && g.v) return true;
  } catch (e) {}
  return false;
}
/* Channels worth testing for this event (superset of every possible match) */
function nf430Candidates(e, q, defs, kind) {
  if (typeof CH === "undefined" || !CH.all) return [];
  var p = nf430IndexPool(nf430GetPool());
  var stamp = {}, out = [], i, j;   /* unique object per call: never collides across pool rebuilds */
  function add(ch) { if (ch._st431 === stamp) return; ch._st431 = stamp; out.push(ch); }
  var kws = nf430EventKeywords(e, q);
  for (i = 0; i < kws.length; i++) {
    var kw = kws[i], first = kw.split(" ")[0];
    var lst = p.tok[first];
    if (!lst) continue;
    var phrase = kw.indexOf(" ") >= 0 ? " " + kw + " " : null;
    for (j = 0; j < lst.length; j++) {
      if (phrase && lst[j]._hay431.indexOf(phrase) < 0) continue;
      add(lst[j]);
    }
  }
  /* listed broadcasters (linear only) */
  var res = [];
  (defs || []).forEach(function (d) { if (d && d.re) res.push(d.re); });
  if (kind === "football") res.push(/\bTSN\b/);
  /* Use the pre-built broadcaster buckets when the network regex is one of them; otherwise scan linear channels */
  var scanLinear = false;
  for (j = 0; j < res.length; j++) {
    var bi = -1, src = String(res[j]);
    for (i = 0; i < NF430_BUCKET_RES.length; i++) if (String(NF430_BUCKET_RES[i]) === src) { bi = i; break; }
    if (bi < 0) {
      /* a listed-network regex that contains a bucket regex (e.g. TSN alias) */
      for (i = 0; i < NF430_BUCKET_RES.length; i++) if (src.indexOf(String(NF430_BUCKET_RES[i]).slice(1, -1)) >= 0) { bi = i; break; }
    }
    if (bi < 0) {
      /* bucket whose pattern matches every channel this network regex can match: test the bucket regex on the network key */
      var dk = String((defs && defs[j] && defs[j].key) || "");
      if (kind === "football" && j === res.length - 1 && String(res[j]) === String(/\bTSN\b/)) dk = "TSN";
      for (i = 0; dk && i < NF430_BUCKET_RES.length; i++) if (NF430_BUCKET_RES[i].test(dk)) { bi = i; break; }
    }
    if (bi < 0) { scanLinear = true; break; }
    var bk = p.buckets[bi];
    for (i = 0; i < bk.length; i++) {
      if (res[j].test(String(bk[i].up || bk[i].n || "").toUpperCase())) add(bk[i]);
    }
  }
  if (scanLinear) {
    for (i = 0; i < p.linear.length; i++) {
      var ch = p.linear[i];
      if (ch._st431 === stamp) continue;
      var u = String(ch.up || ch.n || "").toUpperCase();
      for (j = 0; j < res.length; j++) if (res[j].test(u)) { add(ch); break; }
    }
  }
  /* slots / channels whose CURRENT guide title may name the event */
  if (nf430AnyEpg()) {
    for (i = 0; i < p.scan.length; i++) {
      var c2 = p.scan[i];
      if (c2._st431 === stamp) continue;
      if (nf430EpgKnown(c2)) add(c2);
    }
  }
  return out;
}
function nf430AnyEpg() {
  var now = Date.now();
  if (NF430.anyEpgT && now - NF430.anyEpgT < 2000) return NF430.anyEpgV;
  var v = nf430AnyEpgRaw();
  NF430.anyEpgT = now; NF430.anyEpgV = v;
  return v;
}
function nf430AnyEpgRaw() {
  try { for (var k in NF430.epg) { if (NF430.epg[k] && NF430.epg[k].v) return true; } } catch (e) {}
  try { if (typeof EV4 !== "undefined" && EV4 && EV4.epg) { for (var k2 in EV4.epg) { if (EV4.epg[k2] && EV4.epg[k2].v) return true; } } } catch (e2) {}
  try { if (typeof EPG !== "undefined" && EPG && EPG.c) { for (var k3 in EPG.c) { if (EPG.c[k3] && EPG.c[k3].v) return true; } } } catch (e3) {}
  return false;
}

function nf430TsnBucket() {
  if (typeof CH === "undefined" || !CH.all) return [];
  var p = nf430IndexPool(nf430GetPool());
  return p.buckets[2] || [];
}
function nf430HayHasKeyword(ch, e, q) {
  var h = ch._hay431;
  if (h === undefined) h = " " + nf430KwNorm(ch.up || ch.n || "") + " ";
  var kws = nf430EventKeywords(e, q);
  for (var i = 0; i < kws.length; i++) if (h.indexOf(" " + kws[i] + " ") >= 0) return true;
  if (h.indexOf(" JUNIORS ") >= 0 || h.indexOf(" IIHF ") >= 0) return true;
  return false;
}
function nf430DefsFor(e, q) {
  if (e && e._defs431 && e._defsq431 === q) return e._defs431;
  var d = nf430NetsOf(e, q).map(nf430NetDef).filter(Boolean);
  try { if (e) { e._defs431 = d; e._defsq431 = q; } } catch (x) {}
  return d;
}
function nf430MaybeListed(defs, u) {
  for (var i = 0; i < defs.length; i++) if (defs[i] && defs[i].re && defs[i].re.test(u)) return true;
  return false;
}
function nf430MatchEvent(e, q) {
  q = q || (e && e.q) || (typeof gameQuery === "function" && e ? gameQuery(e) : {}) || {};
  var out = [], seen = {};
  var isLive = false, m_epg = false;
  try { isLive = !!(e && typeof ev4Live === "function" && ev4Live(e)); } catch (xL) {}

  if (e && e.chs && e.chs.length) {
    e.chs.forEach(function (ch) {
      if (!ch || seen[ch.id] || !nf430ChanAlive(ch)) return;
      if (nf430IsOverflowSlot(ch) && !nf430SlotAllowed(ch, e, q)) { seen[ch.id] = 1; return; }
      seen[ch.id] = 1;
      var dm = { ch: nf430NormChan(ch), s: 90 + nf430ReliabilityBonus(ch), why: ["event feed"], kind: "event" };
      if (nf430EpgConfirms(ch, e, q)) { dm.s += 40; dm.epgOk = true; dm.why = ["guide: on now", "event feed"]; }
      out.push(dm);
      nf430EpgWant(ch);
    });
  }
  if (typeof CH === "undefined" || !CH.all) { out = nf430VetList(out, e, q); return out; }
  var kind = nf430SportKind(e);
  var defs = nf430DefsFor(e, q);
  nf430Candidates(e, q, defs, kind).forEach(function (ch) {
    if (!ch || seen[ch.id] || !nf430ChanAlive(ch)) return;
    var u = String(ch.up || ch.n || "").toUpperCase();
    var catTxt = nf430CatText(ch);
    var slot = nf430IsOverflowSlot(ch);
    var overflow = slot || nf430IsOverflow(u);
    /* Hard rule: overflow / PPV / numbered slots only when they explicitly name this event */
    if (slot && !nf430SlotAllowed(ch, e, q)) return;
    if (!slot && !overflow && !nf430HayHasKeyword(ch, e, q) && !nf430MaybeListed(defs, u) && !(nf430AnyEpg() && nf430EpgKnown(ch))) return;
    var broadcaster = null, bIdx = -1;
    if (!overflow) {
      bIdx = nf430ListedIdxCh(ch, defs, u);
      if (bIdx >= 0) broadcaster = defs[bIdx];
    }
    if (nf430Conflict(kind, u, catTxt, !!broadcaster)) return;
    var specific = null;
    if (broadcaster) {
      if (nf430HayHasKeyword(ch, e, q)) specific = nf430EventSpecific(e, q, u);
    } else if (nf430HayHasKeyword(ch, e, q)) {
      specific = nf430EventSpecific(e, q, u);
    }
    /* Overflow / PPV slot whose name lacks the event can still be confirmed by its current guide listing */
    var epgSpecific = null;
    if (!specific && nf430AnyEpg() && (overflow || nf430SlotChannel(ch))) {
      var gt = nf430EpgRealTitle(ch);
      if (gt) { try { epgSpecific = nf430EventSpecific(e, q, gt.toUpperCase()); } catch (xG) { epgSpecific = null; } }
    }
    if (overflow && !specific && !epgSpecific) return;
    if (!broadcaster && !specific && epgSpecific) specific = epgSpecific;
    if (!broadcaster && !specific && slot && nf430SlotAllowed(ch, e, q)) specific = { s: 50, why: ["event slot"] };
    if (!broadcaster && !specific) return;

    /* Always-on linear CA/US HD broadcasters outrank overflow/PPV slots (which are often empty when not live) */
    var s = 0, why = [];
    if (broadcaster) {
      s += 64 + nf430NetOrderBonus(defs, bIdx);
      why.push(broadcaster.key);
      if (specific) { s += 12; why = specific.why.concat(why); }
      var num = u.match(/\b(?:TSN|RDS)\s*([1-5])\b/);
      if (num) s += (6 - (+num[1])) * 0.4;
    } else if (specific) {
      /* Event-specific overflow slot: higher when event is actually live, lower before game time */
      s += isLive ? Math.min(58, specific.s) : Math.min(44, specific.s - 12);
      why = why.concat(specific.why);
    }
    s += nf430ReliabilityBonus(ch);
    if (nf430EpgConfirms(ch, e, q)) { s += 40; why = ["guide: on now"].concat(why); m_epg = true; }
    seen[ch.id] = 1;
    var mm = { ch: nf430NormChan(ch), s: s, why: why, kind: broadcaster ? "broadcaster" : "event" };
    if (m_epg) mm.epgOk = true;
    m_epg = false;
    out.push(mm);
    nf430EpgWant(ch);
  });
  /* NFL / football: if none of the listed broadcasters exists in the channel list, fall back to TSN (Canadian NFL carrier) */
  if (kind === "football" && defs.length && !out.some(function (m) { return m.kind === "broadcaster"; })) {
    var tsnDef = nf430NetDef("TSN");
    nf430TsnBucket().forEach(function (ch) {
      if (!ch || seen[ch.id] || !nf430ChanAlive(ch)) return;
      var u2 = String(ch.up || ch.n || "").toUpperCase();
      if (nf430IsOverflowSlot(ch) || nf430IsOverflow(u2) || !nf430LinearBroadcaster(u2, tsnDef)) return;
      seen[ch.id] = 1;
      out.push({ ch: nf430NormChan(ch), s: 40 + nf430ReliabilityBonus(ch), why: ["TSN", "fallback"], kind: "broadcaster" });
      nf430EpgWant(ch);
    });
  }
  out = nf430VetList(out, e, q);
  out.sort(function (a, b) { return b.s - a.s; });
  return out.slice(0, 12);
}
function nf430LooksGenericOnly(m) {
  var why = (m && m.why) || [];
  if (!why.length) return false;
  return why.every(function (w) { return !!NF430_GENERIC[String(w).toLowerCase()]; });
}
if (typeof matchChannels === "function") {
  var _matchChannels431 = matchChannels;
  matchChannels = function (q) {
    var ev = null;
    try {
      if (typeof PK !== "undefined" && PK && PK.item && (PK.item.t === "event" || PK.item.t === "game" || PK.item.feed430 || PK.item.cal430 || PK.item.nets)) ev = PK.item;
    } catch (e0) {}
    if (ev) {
      try { return nf430MatchEvent(ev, q || ev.q); } catch (e1) {}
    }
    var res = [];
    try { res = _matchChannels431(q) || []; } catch (e2) { res = []; }
    return nf430VetList(res.filter(function (m) { return m && m.ch && nf430ChanAlive(m.ch) && !nf430LooksGenericOnly(m); }), ev, q);
  };
}


/* ---------- channel matching (dead-channel + session-fail cache safe) + activation ---------- */
var _ev4Match430 = typeof ev4Match === "function" ? ev4Match : null;
if (_ev4Match430) {
  ev4Match = function (e) {
    if (!e) return [];
    var dver = nf430DeadVer();
    if (e._m430 && e._mv430 === CH.all && e._md430 === dver) return e._m430;
    var ckey = null;
    try {
      var liveK = (typeof ev4Live === "function" && ev4Live(e)) ? "L" : "U";
      ckey = [e.title || e.n || "", (e.nets || []).join(","), liveK, e.home && (e.home.full || e.home) || "", e.away && (e.away.full || e.away) || "",
        e.chs && e.chs.length ? e.chs.map(function (c) { return c && c.id; }).join(",") : "", dver, CH.all ? CH.all.length : 0].join("|");
      if (NF430.mcVer !== dver || NF430.mcAll !== CH.all) { NF430.mc = {}; NF430.mcVer = dver; NF430.mcAll = CH.all; NF430.mcN = 0; }
      var hit = NF430.mc && NF430.mc[ckey];
      if (hit) { e._m430 = hit; e._mv430 = CH.all; e._md430 = dver; return hit; }
    } catch (xK) { ckey = null; }
    var m = [], seen = {};
    if (e.chs && e.chs.length) {
      e.chs.forEach(function (ch) {
        if (!ch || seen[ch.id] || !nf430ChanAlive(ch)) return;
        if (nf430IsOverflowSlot(ch) && !nf430SlotAllowed(ch, e, e.q)) { seen[ch.id] = 1; return; }
        seen[ch.id] = 1;
        var dmx = { ch: nf430NormChan(ch), s: 90 + nf430ReliabilityBonus(ch), why: ["direct"], kind: "event" };
        if (nf430EpgConfirms(ch, e, e.q)) { dmx.s += 40; dmx.epgOk = true; dmx.why = ["guide: on now", "direct"]; }
        m.push(dmx);
        nf430EpgWant(ch);
      });
    }
    m = nf430VetList(m, e, e.q);
    if (CH.all && m.length < 10) {
      try {
        var extra = nf430MatchEvent(e, e.q || (typeof gameQuery === "function" ? gameQuery(e) : null)).slice(0, 12);
        extra.forEach(function (x) {
          if (!x || !x.ch || seen[x.ch.id] || !nf430ChanAlive(x.ch)) return;
          seen[x.ch.id] = 1; m.push(x);
        });
      } catch (x) {}
    }
    m = nf430VetList(m, e, e.q);
    m.sort(function (a, b) { return (b.s || 0) - (a.s || 0); });
    m = m.slice(0, 10);
    if (CH.all) { e._m430 = m; e._mv430 = CH.all; e._md430 = dver; }
    if (ckey && CH.all) { try { if (NF430.mcN > 2000) { NF430.mc = {}; NF430.mcN = 0; } NF430.mc[ckey] = m; NF430.mcN++; } catch (xS) {} }
    return m;
  };
}

function nf430ActivateEvent(e, forceIdx) {
  var go = function () {
    var m = ev4Match(e), items = m.map(function (x) { return nf430NormChan(x.ch); });
    NF430.failHop = 0; NF430.triedIds = {};
    /* Explicit hotkey 1-3: tune directly */
    if (typeof forceIdx === "number" && forceIdx >= 0 && m.length) {
      var i = Math.min(forceIdx, m.length - 1);
      P.game = e; playItem(items[i], items, i); return;
    }
    /* Explicit picker open */
    if (forceIdx === -1) { openPicker(e); return; }
    /* OK button: if 1 working feed matches, tune immediately; if 2+ feeds match, open Watch / Pick Feed modal */
    if (m.length === 1) {
      P.game = e; playItem(items[0], items, 0); return;
    }
    openPicker(e);
  };
  if (typeof CH !== "undefined" && CH.all) go(); else ensureIndex().then(go, function () { openPicker(e); });
}

if (typeof ev4Go === "function") {
  ev4Go = function (e, idx) {
    nf430ActivateEvent(e, typeof idx === "number" ? idx : undefined);
  };
}

/* ---------- Automatic feed failover on live event playback failure ---------- */
function nf430HandleFeedFailure() {
  try {
    if (typeof P === "undefined" || !P || !P.open || P.vod || !P.dead || !P.game || !P.list || P.list.length < 2) return false;
    var cur = P.item;
    if (cur && cur.id) {
      NF430.badCh[cur.id] = Date.now();
      NF430.badVer++;
      NF430.triedIds[cur.id] = 1;
    }
    if (NF430.failHop >= 3) {
      if (typeof osd === "function") osd("Feed unavailable", "\u25B2 \u25BC  try another feed      OK  retry      BACK  exit", true);
      return false;
    }
    var n = P.list.length, nextIdx = -1;
    for (var step = 1; step < n; step++) {
      var candIdx = (P.idx + step) % n;
      var cand = P.list[candIdx];
      if (cand && cand.id && !NF430.triedIds[cand.id] && nf430ChanAlive(cand) && !nf430FeedInactive(cand, P.game)) { nextIdx = candIdx; break; }
    }
    if (nextIdx < 0) {
      if (typeof osd === "function") osd("All matched feeds failed", "\u25B2 \u25BC  try again      BACK  pick another", true);
      return false;
    }
    var nextCh = nf430NormChan(P.list[nextIdx]);
    NF430.failHop++;
    P.dead = false;
    var msg = "Feed failed \u2013 switching to " + nextCh.n + " (" + (nextIdx + 1) + "/" + n + ")";
    if (typeof toastSafe === "function") toastSafe(msg);
    else if (typeof toast === "function") toast(msg);
    playItem(nextCh, P.list, nextIdx);
    if (typeof osd === "function") osd(msg, "\u25B2 \u25BC  switch feed      BACK  exit", false);
    return true;
  } catch (e) { return false; }
}

if (typeof pbTrouble === "function") {
  var _pbTrouble430 = pbTrouble;
  pbTrouble = function () {
    var r = _pbTrouble430.apply(this, arguments);
    try { if (typeof P !== "undefined" && P && P.dead && !P.vod && P.game) nf430HandleFeedFailure(); } catch (e) {}
    return r;
  };
}

/* ---------- Enhanced centered Watch / Pick Feed modal for Live & Upcoming ---------- */
if (typeof renderPicker === "function") {
  var _renderPicker430 = renderPicker;
  renderPicker = function (list, err) {
    var it = typeof PK !== "undefined" && PK ? PK.item : null;
    if (!it || !(it.feed430 || it.cal430 || it.t === "event" || it.t === "game" || it.nets)) {
      return _renderPicker430.apply(this, arguments);
    }
    var box = $("pick-inner");
    if (!box) return _renderPicker430.apply(this, arguments);
    box.textContent = ""; box.style.transform = "";
    box.classList.add("nf430-pk");
    var ln = PK.ln = LN(box, 540);
    var cb = nf430CatBadge(it);
    var live = typeof ev4Live === "function" ? ev4Live(it) : it.state === "in";

    var kick = ce("div", "pk-kick nf430-pk-kick");
    kick.appendChild(ce("span", "nf430-pill " + cb.cls, cb.txt));
    if (live) kick.appendChild(ce("span", "nf430-live-badge", "\u25CF LIVE NOW"));
    if (nf430Importance(it) >= 90) kick.appendChild(ce("span", "nf430-major", "\u2605 MAJOR"));
    box.appendChild(kick);

    box.appendChild(ce("div", "pk-title", it.home && it.away ? it.away.full + " at " + it.home.full : (it.title || it.n)));
    var whenTxt = (live ? "On now" : (typeof fmtWhen === "function" ? fmtWhen(it.start) : "") + (typeof countdown === "function" && countdown(it.start) ? "  \u00B7  " + countdown(it.start) : ""))
                + (it.nets && it.nets.length ? "   \u00B7   TV: " + it.nets.slice(0, 4).join(" \u00B7 ") : "");
    box.appendChild(ce("div", "pk-when", whenTxt));

    if (!list) {
      box.appendChild(ce("div", "pk-note", err || "Finding working feeds\u2026"));
      var b0 = ce("div", "btn", "\u2190 Back"); b0._act = closePicker;
      var l0 = ce("div", "s-line"); l0.appendChild(b0); box.appendChild(l0); lnAdd(ln, l0, [b0]); lnFocus(ln);
      return;
    }

    box.appendChild(ce("div", "pk-note", list.length
      ? "Ranked by reliability (CA/US HD linear feeds first). Press OK to watch; \u25B2 \u25BC flips feeds while watching."
      : (err || nf430NoFeedText(it))));

    var items = list.map(function (m) { return nf430NormChan(m.ch); });
    list.slice(0, 12).forEach(function (m, i) {
      var c = typeof chanCat === "function" ? chanCat(m.ch) : null;
      var l = ce("div", "s-line"), b = ce("div", "pk-ch nf430-pk-ch");
      b.appendChild(ce("div", "nf430-pk-rank" + (i === 0 ? " best" : ""), String(i + 1)));
      if (typeof logoImg === "function" && typeof logoFor === "function") {
        b.appendChild(logoImg(logoFor(m.ch) || m.ch.ic, "pk-ic" + (logoFor(m.ch) ? " lp" : "")));
      }
      var tx = ce("div", "pk-tx");
      tx.appendChild(ce("div", "pk-n", m.ch.n));
      tx.appendChild(ce("div", "pk-c", (c ? c.title : "Live TV") + (m.why && m.why.length ? "  \u00B7  " + m.why.slice(0, 3).join(", ") : "")));
      var epgNow = "";
      try { epgNow = nf430EpgRealTitle(m.ch); nf430EpgWant(m.ch); } catch (xE) { epgNow = ""; }
      if (epgNow) {
        var snip = epgNow.length > 58 ? epgNow.slice(0, 56).replace(/\s+\S*$/, "") + "\u2026" : epgNow;
        var epgEl = ce("div", "pk-c nf430-pk-epg" + (m.epgOk ? " ok" : ""), "Now: " + snip);
        epgEl.style.color = m.epgOk ? "#7CFC9A" : "#cfd6e4";
        epgEl.style.fontSize = "15px";
        tx.appendChild(epgEl);
      }
      b.appendChild(tx);

      var badges = ce("div", "nf430-pk-badges");
      nf430PickerBadges(m).forEach(function (bg) {
        badges.appendChild(ce("span", "nf430-fbadge " + bg.cls, bg.txt));
      });
      if (i === 0) badges.appendChild(ce("span", "pk-best", "BEST"));
      b.appendChild(badges);

      b._act = function () {
        closePicker(true);
        NF430.failHop = 0; NF430.triedIds = {};
        P.game = it;
        playItem(items[i], items, i);
      };
      l.appendChild(b); box.appendChild(l); lnAdd(ln, l, [b]);
    });

    var bl = ce("div", "s-line"), bits = [];
    var bb = ce("div", "btn", "\u2190 Back"); bb._act = closePicker; bl.appendChild(bb); bits.push(bb);
    box.appendChild(bl); lnAdd(ln, bl, bits);
    lnFocus(ln);
  };
}

/* ---------- 2-Column Grid Layout & D-pad Navigation Helpers (pure, tested) ---------- */
function nf430VisualRows(rows) {
  var out = [];
  if (!rows || !rows.length) return out;
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (!r) continue;
    if (r.hdr) {
      out.push({ type: "hdr", rowIdx: i, title: r.title, tag: r.tag });
    } else if (r.jumpAll) {
      out.push({ type: "full", idxs: [i] });
    } else if (r.ev4) {
      var prev = out[out.length - 1];
      if (prev && prev.type === "pair" && prev.idxs.length < NF430_COLS) prev.idxs.push(i);
      else out.push({ type: "pair", idxs: [i] });
    }
  }
  return out;
}

function nf430FindCardPos(vrows, ci) {
  for (var vr = 0; vr < vrows.length; vr++) {
    var v = vrows[vr];
    if (!v.idxs) continue;
    var c = v.idxs.indexOf(ci);
    if (c >= 0) return { vr: vr, col: c };
  }
  return { vr: -1, col: 0 };
}

/* Returns next LG.ci index, or: -1 (no move), -2 (exit to left rail 'g'), -3 (move up to filter pills 'f') */
function nf430GridMove(rows, ci, dir) {
  var vrows = nf430VisualRows(rows);
  var pos = nf430FindCardPos(vrows, ci);
  if (pos.vr < 0) return dir === "left" ? -2 : (dir === "up" ? -3 : -1);
  var cur = vrows[pos.vr];

  if (dir === "right") {
    if (cur.idxs.length > pos.col + 1) return cur.idxs[pos.col + 1];
    return -1;
  }
  if (dir === "left") {
    if (pos.col > 0) return cur.idxs[pos.col - 1];
    return -2;
  }
  if (dir === "up") {
    for (var u = pos.vr - 1; u >= 0; u--) {
      if (vrows[u].idxs && vrows[u].idxs.length) {
        return vrows[u].idxs[Math.min(pos.col, vrows[u].idxs.length - 1)];
      }
    }
    return -3;
  }
  if (dir === "down") {
    for (var d = pos.vr + 1; d < vrows.length; d++) {
      if (vrows[d].idxs && vrows[d].idxs.length) {
        return vrows[d].idxs[Math.min(pos.col, vrows[d].idxs.length - 1)];
      }
    }
    return -1;
  }
  return -1;
}

function nf430VisualHeight(v) {
  if (v.type === "hdr") return 38;
  if (v.type === "full") return 96;
  return 174;
}

function nf430GridWindow(vrows, focusVr, curTop, maxH) {
  maxH = maxH || 744;
  if (!vrows.length) return { start: 0, end: 0 };
  var top = Math.max(0, Math.min(curTop || 0, vrows.length - 1));
  if (focusVr >= 0) {
    /* Include immediately preceding section header when focusing the first row of a section */
    var wantTop = (focusVr > 0 && vrows[focusVr - 1].type === "hdr") ? focusVr - 1 : focusVr;
    if (wantTop < top) top = wantTop;
    /* Advance top until focusVr fits within maxH */
    while (top < focusVr) {
      var h = 0;
      for (var i = top; i <= focusVr; i++) h += nf430VisualHeight(vrows[i]);
      if (h <= maxH) break;
      top++;
    }
  }
  var used = 0, end = top;
  while (end < vrows.length) {
    var vh = nf430VisualHeight(vrows[end]);
    if (end > top && used + vh > maxH) break;
    used += vh;
    end++;
  }
  return { start: top, end: end };
}

/* ---------- UI hooks into livetv418.js & events420.js ---------- */
function nf430SelectTab(fi) {
  fi = Math.max(0, Math.min(NF430_TABS.length - 1, fi));
  NF430.fi = fi;
  NF430.tab = NF430_TABS[fi].id;
  NF430.vtop = 0;
  if (typeof LG !== "undefined" && LG.gid === "up420") {
    var all = nf430AllEvents();
    LG.rows = nf430RowsForTab(NF430.tab, all);
    LG.top = 0;
    var f = lgFirstChan(LG.rows);
    LG.ci = f < 0 ? 0 : f;
    lgDrawChans(); lgPreview(); lgHint();
  }
}

function nf430JumpAllChannels() {
  if (typeof LG === "undefined") return;
  var idx = -1;
  LG.groups.forEach(function (g, i) { if (g.id === "all") idx = i; });
  if (idx < 0) idx = Math.max(0, LG.groups.length - 1);
  LG.col = "g";
  lgSelectGroup(idx);
  lgHint();
}

function nf430ChanLabel(e) {
  if (e.nets && e.nets.length) return e.nets.slice(0, 3).join(" \u00B7 ");
  if (typeof CH !== "undefined" && CH.all) {
    var m = ev4Match(e);
    if (m.length) return m[0].ch.n + (m.length > 1 ? " (+" + (m.length - 1) + ")" : "");
  }
  return "";
}
function nf430NoFeedText(e) {
  var nets = (e && e.nets) || [];
  if (nets.length) return "No working feed yet \u2014 check " + nets.slice(0, 3).join(", ");
  return "No working feed yet";
}

function nf430TimePill(e, now) {
  now = now || Date.now();
  if (e.timeTba) return { top: fmtDay(e.start), sub: "Time TBA", live: false };
  if (ev4Live(e, now)) return { top: "LIVE", sub: e.detail ? String(e.detail).slice(0, 14) : "ON NOW", live: true };
  var s = Math.max(60, Math.round((e.start - now) / 1000));
  if (dayKey(e.start) === dayKey(now)) return { top: fmtClock(e.start), sub: s < 3600 ? "In " + Math.max(1, Math.round(s / 60)) + "m" : "Today", live: false };
  return { top: fmtClock(e.start), sub: fmtDay(e.start), live: false };
}

function nf430CardTimeText(e, now) {
  var tp = nf430TimePill(e, now);
  if (tp.live) return "\u25CF LIVE" + (tp.sub && tp.sub !== "ON NOW" ? " \u00B7 " + tp.sub : "");
  if (e.timeTba) return tp.top + " \u00B7 TBA";
  if (tp.sub === "Today") return "Today \u00B7 " + tp.top;
  if (/^In /.test(tp.sub)) return tp.sub + " \u00B7 " + tp.top;
  return tp.sub + " \u00B7 " + tp.top;
}

function nf430CardEl(e, focused, selected) {
  var tp = nf430TimePill(e), cb = nf430CatBadge(e), imp = nf430Importance(e);
  var card = ce("div", "nf430-card" + (focused ? " f" : "") + (selected ? " sel" : "") + (tp.live ? " live" : ""));

  /* Top row: Time/Live badge + Category pill + Gold MAJOR pill */
  var top = ce("div", "nf430-ctop");
  top.appendChild(ce("span", "nf430-ctime" + (tp.live ? " live" : ""), nf430CardTimeText(e)));
  top.appendChild(ce("span", "nf430-pill " + cb.cls, cb.txt));
  if (imp >= 90) top.appendChild(ce("span", "nf430-major", "\u2605 MAJOR"));
  card.appendChild(top);

  /* Middle: Crisp event title */
  card.appendChild(ce("div", "nf430-ctitle", e.title));

  /* Bottom row: Broadcast networks + Top matched working feed */
  var bot = ce("div", "nf430-cbot");
  var nets = (e.nets || []).slice(0, 3).join(" \u00B7 ");
  bot.appendChild(ce("span", "nf430-cnets", nets || e.head || ""));

  var m = [];
  try { if (typeof CH !== "undefined" && CH.all) m = ev4Match(e) || []; } catch (xM) { m = []; }
  if (m.length) {
    var feedTxt = "\u25B6 " + m[0].ch.n + (m.length > 1 ? " (+" + (m.length - 1) + ")" : "");
    bot.appendChild(ce("span", "nf430-cfeed ok", feedTxt));
  } else if (typeof CH !== "undefined" && !CH.all) {
    bot.appendChild(ce("span", "nf430-cfeed", "Checking feeds\u2026"));
  } else {
    bot.appendChild(ce("span", "nf430-cfeed none", "No feed yet"));
  }
  card.appendChild(bot);
  return card;
}


/* ---------- 4.33 instant D-pad focus: toggle classes only, never rebuild the grid on a move ---------- */
function nf430ClsHas(el, c) { return (" " + String(el.className || "") + " ").indexOf(" " + c + " ") >= 0; }
function nf430ClsSet(el, c, on) {
  if (!el) return;
  var has = nf430ClsHas(el, c);
  if (on && !has) el.className = String(el.className || "") + " " + c;
  else if (!on && has) el.className = (" " + String(el.className || "") + " ").replace(" " + c + " ", " ").replace(/^\s+|\s+$/g, "");
}
/* Returns true when focus moved without touching the DOM structure */
function nf430FocusGridFast(prevCi) {
  try {
    if (!NF430.cardEls || NF430.domRows !== LG.rows || NF430.domCol !== "c" || LG.col !== "c") return false;
    if (NF430.domZone !== V.zone) return false;
    var vrows = nf430VisualRows(LG.rows);
    var pos = nf430FindCardPos(vrows, LG.ci);
    if (pos.vr < 0) return false;
    var win = nf430GridWindow(vrows, pos.vr, NF430.vtop, 744);
    if (win.start !== NF430.domStart || win.end !== NF430.domEnd) return false;
    var oldEl = NF430.cardEls[prevCi], newEl = NF430.cardEls[LG.ci];
    if (!newEl) return false;
    if (oldEl && oldEl !== newEl) { nf430ClsSet(oldEl, "f", false); nf430ClsSet(oldEl, "sel", false); }
    nf430ClsSet(newEl, "sel", true);
    nf430ClsSet(newEl, "f", V.zone === "lg");
    NF430.domCi = LG.ci;
    return true;
  } catch (e) { return false; }
}
/* Hook lgBuildGroups: rename up420 to "★ Live & Upcoming" and remove redundant old "events" tile */
if (typeof lgBuildGroups === "function") {
  var _lgBuildGroups430 = lgBuildGroups;
  lgBuildGroups = function () {
    _lgBuildGroups430.apply(this, arguments);
    LG.groups = LG.groups.filter(function (g) { return g.id !== "events"; });
    var all = nf430AllEvents();
    var lvN = all.filter(function (e) { return ev4Live(e); }).length;
    var sub = lvN ? (lvN + " live") : (all.length ? String(all.length) : "");
    var up = null;
    LG.groups.forEach(function (g) { if (g.id === "up420") up = g; });
    if (up) { up.n = "\u2605 Live & Upcoming"; up.sub = sub; }
    else LG.groups.unshift({ id: "up420", n: "\u2605 Live & Upcoming", sub: sub });
    if (LG.gi >= LG.groups.length) LG.gi = 0;
  };
}

/* Hook lgLoadGroup: serve active filter tab rows for up420 */
if (typeof lgLoadGroup === "function") {
  var _lgLoadGroup430 = lgLoadGroup;
  lgLoadGroup = function (g, more) {
    if (g && g.id === "up420") {
      if (typeof ev4Load === "function") ev4Load();
      try { nf430FeedRefresh(false); } catch (eF) {}
      NF430.vtop = 0;
      return Promise.resolve(nf430RowsForTab(NF430.tab, nf430AllEvents()));
    }
    return _lgLoadGroup430.apply(this, arguments);
  };
}

/* Hook lgRowEl: All Channels jump row + fallback for any single-row caller */
if (typeof lgRowEl === "function") {
  var _lgRowEl430 = lgRowEl;
  lgRowEl = function (r, focused, cur) {
    if (r && r.jumpAll) {
      var jr = ce("div", "lg-row nf430-jump" + (focused ? " f" : ""));
      jr.appendChild(ce("div", "nf430-jic", "\uD83D\uDCFA"));
      var jm = ce("div", "lg-m");
      jm.appendChild(ce("div", "lg-name", "Browse All Live TV Channels"));
      jm.appendChild(ce("div", "lg-now", "Press OK to open the full channel guide by category"));
      jr.appendChild(jm);
      return jr;
    }
    if (!r || !r.ev4) return _lgRowEl430.apply(this, arguments);
    return nf430CardEl(r.ev4, focused, false);
  };
}

/* Hook lgDrawChans: render 2-zone full-width header, live-updating filter pills, and 2-column card grid */
if (typeof lgDrawChans === "function") {
  var _lgDrawChans430 = lgDrawChans;
  lgDrawChans = function () {
    var g = LG.groups[LG.gi];
    if (!g || g.id !== "up420") {
      try { if (LG.el && LG.el.classList) LG.el.classList.remove("nf430-live"); } catch (eC0) {}
      return _lgDrawChans430.apply(this, arguments);
    }
    var box = lgQ("lg-c"); box.textContent = "";
    var all = nf430AllEvents();
    var liveCount = all.filter(function (e) { return ev4Live(e); }).length;

    /* Activate 2-zone full-width mode (hides 3rd preview column .lg-p) */
    try { if (LG.el && LG.el.classList) LG.el.classList.add("nf430-live"); } catch (eC) {}

    /* Header */
    var hd = ce("div", "lg-h nf430-h");
    hd.appendChild(ce("span", "nf430-title", "Live & Upcoming"));
    var upCount = all.filter(function (e) { return !ev4Live(e); }).length;
    hd.appendChild(ce("span", "lg-cnt nf430-cnt", liveCount + " live \u00B7 " + upCount + " upcoming"));
    box.appendChild(hd);

    /* Top Filter Pills (live-update on LEFT/RIGHT) */
    var bar = ce("div", "nf430-bar" + (V.zone === "lg" && LG.col === "f" ? " focus" : ""));
    NF430_TABS.forEach(function (t, i) {
      var active = i === NF430.fi;
      var foc = active && V.zone === "lg" && LG.col === "f";
      var el = ce("div", "nf430-tab" + (active ? " sel" : "") + (foc ? " f" : ""));
      el.appendChild(ce("span", "nf430-tl", t.short));
      if (t.id === "live" && liveCount > 0) el.appendChild(ce("span", "nf430-live-n", String(liveCount)));
      bar.appendChild(el);
    });
    box.appendChild(bar);

    if (LG.loading) { box.appendChild(ce("div", "lg-empty", "Loading events\u2026")); return; }
    if (!LG.rows.length) {
      var msg = NF430.tab === "live" ? "No major events live right now \u2013 switch to Top Events or Tonight"
              : EV4.run ? "Finding live & upcoming events\u2026"
              : "No events in this tab right now";
      box.appendChild(ce("div", "lg-empty", msg));
      return;
    }

    var vrows = nf430VisualRows(LG.rows);
    var pos = nf430FindCardPos(vrows, LG.ci);
    var win = nf430GridWindow(vrows, pos.vr, NF430.vtop, 744);
    NF430.vtop = win.start;

    var grid = ce("div", "nf430-grid");
    NF430.cardEls = {};
    for (var vi = win.start; vi < win.end; vi++) {
      var vr = vrows[vi];
      if (vr.type === "hdr") {
        var sec = ce("div", "lg-sec nf430-sec");
        sec.appendChild(ce("span", "", vr.title));
        if (vr.tag) sec.appendChild(ce("span", "lg-tag", vr.tag));
        grid.appendChild(sec);
      } else if (vr.type === "full") {
        var rIdx = vr.idxs[0];
        var focF = rIdx === LG.ci && V.zone === "lg" && LG.col === "c";
        var jel = lgRowEl(LG.rows[rIdx], focF, false);
        NF430.cardEls[rIdx] = jel;
        grid.appendChild(jel);
      } else if (vr.type === "pair") {
        var rowDiv = ce("div", "nf430-grid-row");
        vr.idxs.forEach(function (idx) {
          var r = LG.rows[idx];
          var focC = idx === LG.ci && V.zone === "lg" && LG.col === "c";
          var selC = idx === LG.ci && LG.col === "c";
          var cel = nf430CardEl(r.ev4, focC, selC);
          NF430.cardEls[idx] = cel;
          rowDiv.appendChild(cel);
        });
        grid.appendChild(rowDiv);
      }
    }
    box.appendChild(grid);
    NF430.domRows = LG.rows; NF430.domCol = LG.col; NF430.domStart = win.start; NF430.domEnd = win.end;
    NF430.domZone = V.zone; NF430.domCi = LG.ci;

    if (win.start > 0) box.appendChild(ce("div", "lg-more up nf430-up", "\u25B2"));
    if (win.end < vrows.length) box.appendChild(ce("div", "lg-more dn", "\u25BC"));

    /* Ensure channel index loads in background so working feed pills populate automatically */
    if (typeof CH !== "undefined" && !CH.all && typeof EV4 !== "undefined" && !EV4.wait) {
      EV4.wait = 1;
      ensureIndex().then(function () { EV4.wait = 0; if (lgShown() && LG.gid === "up420") lgDrawChans(); }, function () { EV4.wait = 0; });
    }
  };
}

/* Hook lgPreview: no 3rd column needed for up420 (2-zone layout) */
if (typeof lgPreview === "function") {
  var _lgPreview430 = lgPreview;
  lgPreview = function () {
    if (typeof LG !== "undefined" && LG.gid === "up420") {
      var box = lgQ("lg-p");
      if (box) { box.textContent = ""; box.className = "lg-p empty"; }
      return;
    }
    return _lgPreview430.apply(this, arguments);
  };
}

/* Hook lgHint: crisp 2-zone remote guide */
if (typeof lgHint === "function") {
  var _lgHint430 = lgHint;
  lgHint = function () {
    if (V.zone === "lg" && LG.gid === "up420") {
      var h = lgQ("lg-hint");
      if (LG.col === "f") {
        h.textContent = "\u25C0 \u25B6  switch filter      \u25BC / OK  browse cards      \u25B2  top bar      BACK  categories";
        return;
      }
      if (LG.col === "c") {
        h.textContent = "\u25B2 \u25BC \u25C0 \u25B6  move (\u25B2 top = filters, \u25C0 left = categories)      OK  watch / pick feed      BACK  categories";
        return;
      }
    }
    return _lgHint430.apply(this, arguments);
  };
}

/* Hook lgKey: dead-simple 2-zone D-pad navigation across g <-> f <-> 2-col grid (c) */
if (typeof lgKey === "function") {
  var _lgKey430 = lgKey;
  lgKey = function (k) {
    if (LG.gid !== "up420") return _lgKey430.apply(this, arguments);
    LG.moved = 1;

    if (LG.col === "g") {
      if (k === "right" || k === "enter") {
        if (LG.rows.length && !LG.loading) { LG.col = "c"; var f = lgFirstChan(LG.rows); if (f >= 0) LG.ci = f; }
        else { LG.col = "f"; }
        lgDrawGroups(); lgDrawChans(); lgPreview(); lgHint();
        return;
      }
      return _lgKey430.apply(this, arguments);
    }

    if (LG.col === "f") {
      if (k === "left") {
        if (NF430.fi > 0) nf430SelectTab(NF430.fi - 1);
        else { LG.col = "g"; lgDrawGroups(); lgDrawChans(); lgHint(); }
        return;
      }
      if (k === "right") {
        if (NF430.fi < NF430_TABS.length - 1) nf430SelectTab(NF430.fi + 1);
        return;
      }
      if (k === "up") { lgToNav(); return; }
      if (k === "down" || k === "enter") {
        if (NF430.tab === "all") { nf430JumpAllChannels(); return; }
        var first = lgFirstChan(LG.rows);
        if (first >= 0) { LG.col = "c"; LG.ci = first; lgDrawChans(); lgPreview(); lgHint(); }
        return;
      }
      if (k === "back") { LG.col = "g"; lgDrawGroups(); lgDrawChans(); lgHint(); return; }
      return;
    }

    if (LG.col === "c") {
      if (k === "up" || k === "down" || k === "left" || k === "right") {
        var nxt = nf430GridMove(LG.rows, LG.ci, k);
        if (nxt >= 0) {
          var prevCi = LG.ci;
          LG.ci = nxt;
          if (!nf430FocusGridFast(prevCi)) lgDrawChans();
          return;
        }
        if (nxt === -2) { LG.col = "g"; lgDrawGroups(); lgDrawChans(); lgHint(); return; }
        if (nxt === -3) { LG.col = "f"; NF430.vtop = 0; lgDrawChans(); lgHint(); return; }
        return;
      }
      if (k === "back") {
        LG.col = "g"; lgDrawGroups(); lgDrawChans(); lgHint(); return;
      }
      if (k === "enter") {
        var r = LG.rows[LG.ci];
        if (r && r.jumpAll) { nf430JumpAllChannels(); return; }
        if (r && r.ev4) { nf430ActivateEvent(r.ev4); return; }
        return;
      }
    }
    return _lgKey430.apply(this, arguments);
  };
}

/* Hook ev4Redraw so background schedule arrivals preserve active tab & focused event */
if (typeof ev4Redraw === "function") {
  var _ev4Redraw430 = ev4Redraw;
  ev4Redraw = function () {
    try {
      if (!lgShown() || OV.top()) return;
      if (LG.gid !== "up420") return _ev4Redraw430.apply(this, arguments);
      var cur = LG.rows[LG.ci] && LG.rows[LG.ci].ev4 && LG.rows[LG.ci].ev4.id;
      LG.rows = nf430RowsForTab(NF430.tab, nf430AllEvents());
      LG.loading = false;
      var ix = -1;
      if (cur) LG.rows.forEach(function (r, i) { if (r.ev4 && r.ev4.id === cur) ix = i; });
      LG.ci = ix >= 0 ? ix : (lgFirstChan(LG.rows) < 0 ? 0 : lgFirstChan(LG.rows));
      lgBuildGroups();
      lgDrawChans(); lgPreview(); lgDrawGroups();
    } catch (e) {}
  };
}
