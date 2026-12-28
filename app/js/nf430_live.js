/* NickFlix 4.30.0 - Upgraded Live & Upcoming hub:
   - Clean 6-tab top filter bar inside Live TV ("★ Live & Upcoming"):
       Major Events | Live Now | Coming Up | Sports & Combat | Specials & Culture | All Channels
   - Crisp, trap-free D-pad navigation:
       Left rail (g) <-> Top filter bar (f) <-> Event list (c)
       UP from first event moves to filter bar; LEFT/RIGHT switches tabs instantly; DOWN/OK enters events;
       LEFT/BACK returns to left rail; OK tunes immediately (1 feed) or opens Quick Channel Picker (2+ feeds);
       RIGHT opens Quick Channel Picker; keys 1-3 quick-tune directly.
   - 4-source Major Events discovery:
       1. Live public sports schedules (ESPN, NHL API, TheSportsDB Boxing) with combat/major boosts
       2. Provider live PPV / UFC / Boxing / Olympics / Holiday channel scanner (dead channels filtered via chanOK)
       3. Upgraded EPG guide scanner (fixes countdown filter bug so New Year's Eve Countdowns & Ball Drop show)
       4. Dynamic date-aware Major Events Calendar (New Year's Eve, Rose Parade, Winter Classic, CFP/Bowls,
          Super Bowl, Olympics, Grammys, Oscars, Golden Globes, Stanley Cup, World Cup, F1, UFC/Combat hub)
   - Tizen WebKit snappy: windowed rendering (7 rows), zero backdrop-filter blur, debounced redraws. */
"use strict";

var NF430_TABS = [
  { id: "major",    label: "\u2605 Major Events",        short: "Top Events" },
  { id: "live",     label: "\u25CF Live Now",            short: "Live Now" },
  { id: "upcoming", label: "\uD83D\uDCC5 Coming Up",    short: "Upcoming" },
  { id: "sports",   label: "\uD83E\uDD4A Sports & Combat", short: "Sports" },
  { id: "specials", label: "\uD83C\uDF89 Specials & Culture", short: "Specials" },
];
var NF430_ROWS = 7;
var NF430 = { fi: 0, tab: "major", pv: [], pvRef: null, cal: [], calDay: 0, feed: [], feedSrc: "", feedT: 0, feedBusy: false, feedP: null };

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
  var ia = nf430Importance(a), ib = nf430Importance(b);
  if (ib !== ia) return ib - ia;
  var la = ev4Live(a, now) ? 0 : 1, lb = ev4Live(b, now) ? 0 : 1;
  if (la !== lb) return la - lb;
  return (a.start - b.start);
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

/* ---------- channel matcher: broadcasters first, generic words never match alone ---------- */
var NF430_GENERIC = {
  world: 1, canada: 1, united: 1, states: 1, american: 1, national: 1, live: 1, cup: 1, open: 1,
  series: 1, championship: 1, classic: 1, night: 1, day: 1, show: 1, tv: 1, network: 1, hd: 1,
  "4k": 1, fhd: 1, uhd: 1, sd: 1, ca: 1, us: 1, uk: 1, the: 1, vs: 1, at: 1, and: 1, game: 1,
  event: 1, events: 1, sports: 1, sport: 1, channel: 1, plus: 1, replay: 1, feed: 1, ppv: 1
};

var NF430_NETS = [
  { key: "NHL NETWORK", alias: ["NHL NETWORK", "NHLN", "NHL NET", "NHL CHANNEL"], re: /NHL\s*(NETWORK|CHANNEL|NET)\b/, plus: /NHL\s*(NETWORK|CHANNEL)?\s*(\+|PLUS)/ },
  { key: "SPORTSNET", alias: ["SPORTSNET", "SN", "SN1", "SN360", "SNE", "SNO", "SNP", "SNW"], re: /SPORTSNET/, plus: /SPORTSNET\s*(\+|PLUS)/ },
  { key: "TSN", alias: ["TSN", "TSN1", "TSN2", "TSN3", "TSN4", "TSN5"], re: /\bTSN\s*[1-5]?\b/, plus: /\bTSN\s*(\+|PLUS)/ },
  { key: "RDS", alias: ["RDS", "RDS2"], re: /\bRDS\s*2?\b/, plus: /\bRDS\s*(\+|PLUS)/ },
  { key: "TVA SPORTS", alias: ["TVA SPORTS", "TVAS"], re: /TVA\s*SPORTS/, plus: /TVA\s*SPORTS\s*(\+|PLUS)/ },
  { key: "CBC", alias: ["CBC"], re: /\bCBC\b(?!\s*NEWS)/, plus: /\bCBC\s*(\+|PLUS)/ },
  { key: "ESPN", alias: ["ESPN", "ESPN2"], re: /\bESPN\s*2?\b(?!\s*(NEWS|DEPORTES))/, plus: /\bESPN\s*(\+|PLUS)/ },
  { key: "ABC", alias: ["ABC"], re: /\bABC\b/, plus: null },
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
  var esc = u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
function nf430IsOverflow(u) {
  if (/\b(TSN|RDS|SN|SPORTSNET|ESPN|DAZN)\s*(\+|PLUS)\b/.test(u)) return true;
  if (/\(\s*(TSN|SN|SPORTSNET|RDS)\s*\+/.test(u)) return true;
  if (/\bREPLAY\b/.test(u)) return true;
  if (/\|/.test(u) && (/\bVS\.?\b|\b\d{4}-\d\d-\d\d\b|\b20\d\d\b|\b\d{1,2}:\d\d\b/.test(u))) return true;
  return false;
}
function nf430LinearBroadcaster(u, def) {
  if (!def || !def.re || !def.re.test(u)) return false;
  if (def.plus && def.plus.test(u)) return false;
  if (nf430IsOverflow(u)) return false;
  return true;
}
function nf430TeamsOf(title) {
  var t = String(title || "");
  var m = t.match(/:\s*(.+?)\s+(?:vs\.?|v\.|at)\s+(.+)$/i) || t.match(/^(.+?)\s+(?:vs\.?|at)\s+(.+)$/i);
  if (!m) return [];
  return [m[1], m[2]].map(function (x) { return String(x).replace(/\s+/g, " ").trim().toUpperCase(); }).filter(Boolean);
}
function nf430PhraseIn(hay, phrase) {
  var p = String(phrase || "").toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!p) return false;
  var h = " " + String(hay || "").toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").replace(/\s+/g, " ") + " ";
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
  var teams = nf430TeamsOf(title);
  var hits = teams.filter(function (tm) { return nf430TeamHit(u, tm); });
  var strong = hits.filter(nf430DistinctiveTeam);
  var tourney = /WORLD JUNIORS|\bIIHF\b/.test(u);
  if (teams.length >= 2) {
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
function nf430MatchEvent(e, q) {
  q = q || (e && e.q) || (typeof gameQuery === "function" && e ? gameQuery(e) : {}) || {};
  var out = [], seen = {};
  if (e && e.chs && e.chs.length) {
    e.chs.forEach(function (ch) {
      if (!ch || seen[ch.id]) return;
      if (typeof chanOK === "function" && !chanOK(ch)) return;
      seen[ch.id] = 1;
      out.push({ ch: ch, s: 90, why: ["event feed"] });
    });
  }
  if (typeof CH === "undefined" || !CH.all) return out;
  var kind = nf430SportKind(e);
  var defs = nf430NetsOf(e, q).map(nf430NetDef).filter(Boolean);
  CH.all.forEach(function (ch) {
    if (!ch || seen[ch.id]) return;
    if (typeof chanOK === "function" && !chanOK(ch)) return;
    var u = String(ch.up || ch.n || "").toUpperCase();
    var catTxt = nf430CatText(ch);
    var overflow = nf430IsOverflow(u);
    var broadcaster = null;
    if (!overflow) {
      for (var i = 0; i < defs.length; i++) {
        if (nf430LinearBroadcaster(u, defs[i])) { broadcaster = defs[i]; break; }
      }
    }
    if (nf430Conflict(kind, u, catTxt, !!broadcaster)) return;
    var specific = nf430EventSpecific(e, q, u);
    if (overflow && !specific) return;
    if (!broadcaster && !specific) return;
    var s = 0, why = [];
    if (specific) { s += specific.s; why = why.concat(specific.why); }
    if (broadcaster) {
      s += specific ? 16 : 48;
      why.push(broadcaster.key);
      var num = u.match(/\b(?:TSN|RDS)\s*([1-5])\b/);
      if (num) s += (6 - (+num[1])) * 0.3;
    }
    if (typeof qualityBonus === "function") s += qualityBonus(ch);
    seen[ch.id] = 1;
    out.push({ ch: ch, s: s, why: why, kind: specific ? "event" : "broadcaster" });
  });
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
    return res.filter(function (m) { return !nf430LooksGenericOnly(m); });
  };
}


/* ---------- channel matching (dead channels filtered via chanOK) + activation ---------- */
var _ev4Match430 = typeof ev4Match === "function" ? ev4Match : null;
if (_ev4Match430) {
  ev4Match = function (e) {
    if (!e) return [];
    if (e._m430 && e._mv430 === CH.all) return e._m430;
    var m = [], seen = {};
    if (e.chs && e.chs.length) {
      e.chs.forEach(function (ch) {
        if (!ch || seen[ch.id]) return;
        if (typeof chanOK === "function" && !chanOK(ch)) return;
        seen[ch.id] = 1; m.push({ ch: ch, s: 10, why: ["direct"] });
      });
    }
    if (CH.all && m.length < 5) {
      try {
        var extra = nf430MatchEvent(e, e.q || (typeof gameQuery === "function" ? gameQuery(e) : null)).slice(0, 8);
        extra.forEach(function (x) {
          if (!x || !x.ch || seen[x.ch.id]) return;
          if (typeof chanOK === "function" && !chanOK(x.ch)) return;
          seen[x.ch.id] = 1; m.push(x);
        });
      } catch (x) {}
    }
    m = m.slice(0, 10);
    if (CH.all) { e._m430 = m; e._mv430 = CH.all; }
    return m;
  };
}

function nf430ActivateEvent(e, forceIdx) {
  var go = function () {
    var m = ev4Match(e), items = m.map(function (x) { return x.ch; });
    /* Explicit hotkey 1-3: tune directly */
    if (typeof forceIdx === "number" && forceIdx >= 0 && m.length) {
      var i = Math.min(forceIdx, m.length - 1);
      P.game = e; playItem(items[i], items, i); return;
    }
    /* Explicit RIGHT key: open channel picker when feeds exist */
    if (forceIdx === -1) { openPicker(e); return; }
    /* OK button: if 1 working feed matches, tune immediately; if 2+ feeds match, open Quick Channel Picker */
    if (m.length === 1) {
      P.game = e; playItem(items[0], items, 0); return;
    }
    if (m.length > 1) {
      openPicker(e); return;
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

/* ---------- UI hooks into livetv418.js & events420.js ---------- */
function nf430SelectTab(fi) {
  fi = Math.max(0, Math.min(NF430_TABS.length - 1, fi));
  NF430.fi = fi;
  NF430.tab = NF430_TABS[fi].id;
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
  if (e.nets && e.nets.length) return e.nets.slice(0, 3).join(", ");
  if (typeof CH !== "undefined" && CH.all) {
    var m = ev4Match(e);
    if (m.length) return m[0].ch.n + (m.length > 1 ? " (+" + (m.length - 1) + ")" : "");
  }
  return "";
}
function nf430NoFeedText(e) {
  var nets = (e && e.nets) || [];
  if (nets.length) return "No exact feed yet — check " + nets.slice(0, 3).join(", ");
  return "No exact feed yet";
}

function nf430TimePill(e, now) {
  now = now || Date.now();
  if (e.timeTba) return { top: fmtDay(e.start), sub: "Time TBA", live: false };
  if (ev4Live(e, now)) return { top: "LIVE", sub: e.detail ? String(e.detail).slice(0, 14) : "ON NOW", live: true };
  var s = Math.max(60, Math.round((e.start - now) / 1000));
  if (dayKey(e.start) === dayKey(now)) return { top: fmtClock(e.start), sub: s < 3600 ? "In " + Math.max(1, Math.round(s / 60)) + "m" : "Today", live: false };
  return { top: fmtClock(e.start), sub: fmtDay(e.start), live: false };
}

/* Hook lgBuildGroups: rename up420 to "★ Live & Upcoming" and remove redundant old "events" tile */
if (typeof lgBuildGroups === "function") {
  var _lgBuildGroups430 = lgBuildGroups;
  lgBuildGroups = function () {
    _lgBuildGroups430.apply(this, arguments);
    LG.groups = LG.groups.filter(function (g) { return g.id !== "events"; });
    var all = nf430AllEvents();
    var lvN = all.filter(function (e) { return ev4Live(e); }).length;
    var sub = lvN ? (lvN + " live \u00B7 " + all.length + " events") : (all.length ? all.length + " events" : "major events");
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
      return Promise.resolve(nf430RowsForTab(NF430.tab, nf430AllEvents()));
    }
    return _lgLoadGroup430.apply(this, arguments);
  };
}

/* Hook lgRowEl: rich event card metadata + All Channels jump row */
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
    var e = r.ev4, tp = nf430TimePill(e), cb = nf430CatBadge(e);
    var row = ce("div", "lg-row ev4 nf430-ev" + (focused ? " f" : "") + (tp.live ? " live" : ""));
    var bd = ce("div", "ev4-b nf430-b" + (tp.live ? " live" : ""));
    bd.appendChild(ce("div", "ev4-bt", tp.top));
    bd.appendChild(ce("div", "ev4-bs", tp.sub));
    row.appendChild(bd);
    var m = ce("div", "lg-m");
    m.appendChild(ce("div", "lg-name", e.title));
    var meta = ce("div", "nf430-meta");
    meta.appendChild(ce("span", "nf430-pill " + cb.cls, cb.txt));
    var chLbl = nf430ChanLabel(e);
    if (chLbl) meta.appendChild(ce("span", "nf430-ch", chLbl));
    else if (e.head) meta.appendChild(ce("span", "nf430-sub", e.head));
    m.appendChild(meta);
    row.appendChild(m);
    if (nf430Importance(e) >= 90) { row.appendChild(ce("div", "ev4-star", "\u2605")); row.appendChild(ce("span", "nf430-major", "MAJOR")); }
    return row;
  };
}

/* Hook lgDrawChans: render top filter bar + 7 windowed rows for up420 */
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

    /* Header */
    try { if (LG.el && LG.el.classList) LG.el.classList.add("nf430-live"); } catch (eC) {}
    var hd = ce("div", "lg-h nf430-h");
    hd.appendChild(ce("span", "nf430-title", "Live & Upcoming"));
    var upCount = all.filter(function (e) { return !ev4Live(e); }).length;
    hd.appendChild(ce("span", "lg-cnt nf430-cnt", liveCount + " live · " + upCount + " upcoming"));
    box.appendChild(hd);

    /* Top Filter Bar */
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
      var msg = NF430.tab === "live" ? "No major events live right now \u2013 try Major Events or Coming Up"
              : EV4.run ? "Finding live & upcoming events\u2026"
              : "No events in this tab right now";
      box.appendChild(ce("div", "lg-empty", msg));
      return;
    }

    var n = LG.rows.length;
    LG.top = lgWindow(n, LG.ci, NF430_ROWS, LG.top);
    for (var i = LG.top; i < Math.min(n, LG.top + NF430_ROWS); i++) {
      var r = LG.rows[i], focRow = i === LG.ci && V.zone === "lg" && LG.col === "c";
      var rowEl = lgRowEl(r, focRow, false);
      if (i === LG.ci && LG.col === "c") rowEl.classList.add("sel");
      box.appendChild(rowEl);
    }
    if (LG.top > 0) box.appendChild(ce("div", "lg-more up nf430-up", "\u25B2"));
    if (LG.top + NF430_ROWS < n) box.appendChild(ce("div", "lg-more dn", "\u25BC"));
  };
}

/* Hook lgPreview: compact detail pane, no bulky icon tile */
if (typeof lgPreview === "function") {
  var _lgPreview430 = lgPreview;
  lgPreview = function () {
    var r = lgFocusRow();
    if (!r || !r.ev4 || (typeof LG !== "undefined" && LG.gid !== "up420")) {
      if (r && r.jumpAll) {
        var jb = lgQ("lg-p"); jb.textContent = ""; jb.className = "lg-p ev4p nf430-pv";
        jb.appendChild(ce("div", "ev4p-title", "Full Live TV Guide"));
        jb.appendChild(ce("div", "lgp-time", "Browse every channel by category"));
        jb.appendChild(ce("div", "lgp-hint", "OK  open All Channels"));
        return;
      }
      return _lgPreview430.apply(this, arguments);
    }
    var box = lgQ("lg-p"), e = r.ev4, live = ev4Live(e);
    box.textContent = "";
    box.className = "lg-p ev4p nf430-pv";
    var cb = nf430CatBadge(e);
    var kick = ce("div", "nf430-pv-kicker");
    if (live) kick.appendChild(ce("span", "nf430-pv-live", "LIVE"));
    else kick.appendChild(ce("span", "nf430-pv-cd", typeof countdown === "function" ? countdown(e.start) : ""));
    kick.appendChild(ce("span", "nf430-pill " + cb.cls, cb.txt));
    if (nf430Importance(e) >= 90) kick.appendChild(ce("span", "nf430-major", "MAJOR"));
    box.appendChild(kick);
    box.appendChild(ce("div", "nf430-pv-title", e.title));
    var when = live ? "On now" : ((typeof fmtWhen === "function" ? fmtWhen(e.start) : ""));
    box.appendChild(ce("div", "nf430-pv-when", when));
    var nets = e.nets || [];
    if (nets.length) {
      box.appendChild(ce("div", "nf430-pv-lab", "BROADCAST"));
      var nb = ce("div", "nf430-nets");
      nets.slice(0, 4).forEach(function (n) { nb.appendChild(ce("span", "nf430-net", n)); });
      box.appendChild(nb);
    }
    var summary = e.head || e.info || "";
    if (summary) box.appendChild(ce("div", "nf430-pv-sum", summary));
    box.appendChild(ce("div", "nf430-pv-lab", "WATCH ON"));
    var m = [];
    try { m = ev4Match(e) || []; } catch (xM) { m = []; }
    if (typeof CH !== "undefined" && !CH.all) box.appendChild(ce("div", "nf430-pv-none", "Loading channels\u2026"));
    else if (!m.length) box.appendChild(ce("div", "nf430-pv-none", nf430NoFeedText(e)));
    else m.slice(0, 4).forEach(function (x, i) {
      var line = ce("div", "nf430-pv-ch" + (i === 0 ? " best" : ""));
      line.appendChild(ce("span", "nf430-pv-n", String(i + 1)));
      var tx = ce("div", "nf430-pv-tx");
      tx.appendChild(ce("div", "nf430-pv-cn", x.ch.n));
      tx.appendChild(ce("div", "nf430-pv-why", x.kind === "event" || (x.why && x.why.indexOf("event feed") >= 0) ? "Event feed" : (x.why && x.why.length ? "Broadcaster \u00B7 " + x.why[x.why.length - 1] : "Matched feed")));
      line.appendChild(tx);
      line.appendChild(ce("span", "nf430-pv-key", i < 3 ? String(i + 1) : ""));
      box.appendChild(line);
    });
    box.appendChild(ce("div", "lgp-hint", m.length > 1 ? "OK  pick channel    1-" + Math.min(3, m.length) + "  quick tune" : m.length === 1 ? "OK  watch" : "OK  find channels"));
    if (typeof CH !== "undefined" && !CH.all && typeof EV4 !== "undefined" && !EV4.wait) {
      EV4.wait = 1;
      ensureIndex().then(function () { EV4.wait = 0; if (lgShown() && lgFocusRow() === r) lgPreview(); }, function () { EV4.wait = 0; });
    }
  };
}

/* Hook lgHint: show clear remote guide for filter bar & event list */
if (typeof lgHint === "function") {
  var _lgHint430 = lgHint;
  lgHint = function () {
    if (V.zone === "lg" && LG.gid === "up420") {
      var h = lgQ("lg-hint");
      if (LG.col === "f") {
        h.textContent = "\u25C0 \u25B6  switch tab      \u25BC / OK  browse events      \u25B2  top bar      BACK  categories";
        return;
      }
      if (LG.col === "c") {
        h.textContent = "\u25B2 \u25BC  move (\u25B2 top = tabs)      OK  watch / pick feed      \u25B6  feeds      \u25C0 / BACK  categories";
        return;
      }
    }
    return _lgHint430.apply(this, arguments);
  };
}

/* Hook lgKey: crisp D-pad navigation across g <-> f <-> c */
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
      if (k === "up") {
        var u = lgNextFocus(LG.rows, LG.ci, -1);
        if (u >= 0) { LG.ci = u; lgDrawChans(); lgPreview(); }
        else { LG.col = "f"; LG.top = 0; lgDrawChans(); lgHint(); }
        return;
      }
      if (k === "down") {
        var dn = lgNextFocus(LG.rows, LG.ci, 1);
        if (dn >= 0) { LG.ci = dn; lgDrawChans(); lgPreview(); }
        return;
      }
      if (k === "left" || k === "back") {
        LG.col = "g"; lgDrawGroups(); lgDrawChans(); lgHint(); return;
      }
      if (k === "right") {
        var rr = LG.rows[LG.ci];
        if (rr && rr.ev4) { nf430ActivateEvent(rr.ev4, -1); return; }
        if (rr && rr.jumpAll) { nf430JumpAllChannels(); return; }
        return;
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
