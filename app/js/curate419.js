/* NickFlix 4.19 - curation refresh (all profiles).
   - Music & art documentaries are gone from curation: the "Music & Culture" documentary collection is removed and every
     curated row (Top Picks, themes, collections, trending...) drops music / concert / art / fashion documentaries and
     music-genre titles.
   - 25 more themes (52 in all). Every day each profile gets 8 theme rows for Movies and 8 for Shows, seeded by the date
     + profile: 6 weighted toward what that profile watches (genre affinity, ratings, and minutes watched of titles that
     fit each theme - learned from 4.19 on) and 2 "discovery" themes from outside its usual taste. Themes shown in the
     last 2 days are held back, and titles shown in theme rows in the last 3 days are pushed out where the row can spare them. */
"use strict";
var CU_VER = 1, CU_PICK = 8, CU_DISC = 2, CU_DAYS = 3;
/* ---------- no music / art documentaries ---------- */
var CU_MA_DOC = /\b(music(al|ian|ians)?|band|concert|rock ?(n|and) ?roll|rockumentary|hip.?hop|rapper|jazz|blues|punk|metal(lica)?|album|on tour|world tour|singer|songwriter|guitar|orchestra|opera|symphon|beatles|rolling stones|queen|elvis|madonna|beyonc|taylor swift|eminem|kanye|woodstock|festival|art(ist|ists|s)?|painter|painting|sculpt|museum|gallery|fashion|designer|couture|ballet|dance(r|rs)?|photograph(er|y))\b/i;
function cuMusicArt(it) {
  if (!it || it.t === "live") return false;
  var gs = []; try { gs = itemGenres(it); } catch (e) {}
  var g = String(it.genre || "");
  if (gs.indexOf("Music") >= 0 || /\bmusic(al)?\b|concert/i.test(g)) return true;
  var doc = gs.indexOf("Documentary") >= 0 || /documentar/i.test(g);
  return doc && CU_MA_DOC.test(String(it.n || "") + " " + String(it.plot || "").slice(0, 400));
}
try { COLLS = COLLS.filter(function (c) { return c[0] !== "dmus"; }); delete COLL_BY.dmus; } catch (e) {}
if (typeof collCompute === "function") {
  var _collCompute419 = collCompute;
  collCompute = function () { return _collCompute419.apply(this, arguments).then(function (out) { for (var k in out) if (out[k] && out[k].filter) out[k] = out[k].filter(function (it) { return !cuMusicArt(it); }); delete out.dmus; return out; }); };
}
/* ---------- 25 more themes ---------- */
var CU_THEMES = [
  { id: "heist", title: "\uD83D\uDCB0 Heist movies", types: "m", g: ["Thriller & Crime", "Action & Adventure"], src: /CRIME|THRILLER|ACTION/,
    allow: /^(heat|the town|inside man|ocean'?s (eleven|twelve|thirteen|8)|the italian job|baby driver|logan lucky|den of thieves|widows|thief|rififi|the score|the bank job|set it off|point break|the thomas crown affair|sneakers|entrapment|the asphalt jungle|dog day afternoon|hell or high water|now you see me|army of thieves|the sting|kelly'?s heroes|triple frontier|money heist|lupin|wolf'?s game)$/i,
    kw: /\bheist\b|bank (robbery|job)|robbers?\b|\bvault\b|safecracker|casino job|crew of thieves|steal(ing)? the/i },
  { id: "action80", title: "\uD83D\uDCA5 80s action", types: "m", g: ["Action & Adventure"], src: /80S|CLASSIC|ACTION|RETRO/, yr: [1979, 1991],
    allow: /^(die hard|lethal weapon( 2)?|predator|commando|rambo.*|first blood|aliens|the terminator|terminator 2.*|robocop|total recall|raiders of the lost ark|indiana jones.*|beverly hills cop.*|top gun|the running man|big trouble in little china|escape from new york|road house|tango (&|and) cash|red heat|cobra|missing in action|bloodsport|kickboxer|the delta force|stakeout|48 hrs\.?|lethal weapon 2)$/i,
    kw: /commando|vigilante|mercenar|special forces|one.man army|cop on the edge|martial arts|bodyguard|explosive/i },
  { id: "truecrime", title: "\uD83D\uDD0E True crime", types: "ms", g: ["Documentary", "Thriller & Crime"], need: "Documentary", src: /DOCU|CRIME|DOKU/,
    allow: /^(making a murderer|the jinx.*|tiger king.*|don'?t f\*+ with cats.*|the staircase|wild wild country|the keepers|evil genius|american murder.*|i'?ll be gone in the dark|the imposter|abducted in plain sight|night stalker.*|conversations with a killer.*|mindhunter|unsolved mysteries|the confession tapes|the tinder swindler|bad vegan.*|catching killers|dirty john|serial|the vow|murder among the mormons|amanda knox)$/i,
    kw: /true crime|serial killer|murder (case|trial|investigation)|unsolved|cold case|detectives? (reopen|investigat)|killer|homicide|kidnapp|con artist|fraud|swindl/i },
  { id: "mindbend", title: "\uD83C\uDF00 Mind-benders & twist endings", types: "m", g: ["Thriller & Crime", "Sci-Fi & Fantasy", "Drama"], src: /THRILLER|MYSTER|SCI.?FI/,
    allow: /^(memento|the sixth sense|shutter island|the prestige|fight club|the usual suspects|se7en|seven|oldboy|primer|coherence|predestination|gone girl|the others|identity|the machinist|donnie darko|vanilla sky|the game|arrival|enemy|triangle|the invisible guest|mulholland drive|old|split|the village|nocturnal animals|the platform|the menu|black swan|the butterfly effect|source code)$/i,
    kw: /twist|mind.?bend|nothing is what it seems|reality (unravel|bend)|unreliable|amnesia|memory loss|loop|puzzle|psychological thriller|identity/i },
  { id: "western2", title: "\uD83E\uDD20 Westerns", types: "ms", g: ["Western"], src: /WESTERN|COWBOY/,
    allow: /^(unforgiven|tombstone|the good,? the bad and the ugly|once upon a time in the west|true grit|3:10 to yuma|the magnificent seven|django unchained|the hateful eight|hostiles|the outlaw josey wales|pale rider|open range|the assassination of jesse james.*|bone tomahawk|the power of the dog|news of the world|the ballad of buster scruggs|yellowstone|1883|1923|deadwood|lonesome dove|godless|westworld|the sons of katie elder|rio bravo|high noon|shane|the searchers|butch cassidy and the sundance kid|young guns( ii)?|the revenant|lawmen: bass reeves|american primeval)$/i,
    kw: /\bwestern\b|cowboy|outlaw|gunslinger|sheriff|frontier|wild west|ranch(er)?|bounty hunter|cattle|stagecoach/i },
  { id: "warepic", title: "\u2694\uFE0F War epics", types: "ms", g: ["War & History"], src: /WAR|HISTOR|MILITAR/,
    allow: /^(saving private ryan|band of brothers|the pacific|dunkirk|1917|hacksaw ridge|full metal jacket|apocalypse now|platoon|black hawk down|we were soldiers|the thin red line|letters from iwo jima|fury|braveheart|gladiator|kingdom of heaven|greyhound|midway|come and see|all quiet on the western front|das boot|enemy at the gates|lone survivor|13 hours.*|the hurt locker|masters of the air|generation kill|valkyrie|inglourious basterds|the bridge on the river kwai|patton|tora! tora! tora!|zulu|the longest day)$/i,
    kw: /world war|\bwwii\b|\bww2\b|battle of|soldiers?|platoon|infantry|front line|military|marines|navy seal|d-?day|vietnam|normandy|army\b/i },
  { id: "cyber", title: "\uD83E\uDD16 Cyberpunk & AI", types: "ms", g: ["Sci-Fi & Fantasy"], src: /SCI.?FI|SCIENCE FICTION/,
    allow: /^(blade runner( 2049)?|ghost in the shell|the matrix.*|ex machina|her|a\.?i\.? artificial intelligence|i,? robot|chappie|elysium|upgrade|alita.*|minority report|tron.*|hackers|johnny mnemonic|strange days|westworld|altered carbon|mr\.? robot|person of interest|black mirror|humans|devs|the creator|m3gan|transcendence|akira|cyberpunk: edgerunners|love,? death (&|\+|and) robots|automata|the terminator|terminator 2.*|real steel|ready player one|free guy|atlas)$/i,
    kw: /artificial intelligence|\bai\b|android|cyborg|robot|hacker|cyberspace|virtual reality|neural|megacorp|cyberpunk|machine (learning|uprising)|sentient/i },
  { id: "wild", title: "\uD83C\uDFDE Nature & wilderness", types: "ms", g: ["Documentary", "Action & Adventure"], src: /DOCU|NATURE|NAT GEO|WILD|DISCOVERY/,
    allow: /^(planet earth.*|our planet.*|blue planet.*|frozen planet.*|seven worlds,? one planet|the last alaskans|life below zero.*|alone.*|into the wild|wild|the grey|the revenant|the edge|dersu uzala|grizzly man|my octopus teacher|chasing coral|night on earth|dynasties|the mountain|a perfect planet|life|africa|north woods law|yellowstone.*|wild yellowstone|the alpinist|free solo|127 hours|everest)$/i,
    kw: /wilderness|wildlife|backcountry|national park|mountains?|forest|glacier|tundra|bush|predator|grizzl|wolves|survive the|remote (cabin|wild)|off.?grid/i },
  { id: "goldrush", title: "\u26CF\uFE0F Mining & gold rush", types: "ms", g: ["Documentary", "Reality", "Western"], src: /DOCU|DISCOVERY|REALITY|WESTERN/,
    allow: /^(gold rush.*|bering sea gold.*|klondike|gold rush: white water|gold rush: parker'?s trail|freddy dodge'?s mine rescue|jungle gold|yukon gold|ice cold gold|gold fever|the treasure of the sierra madre|there will be blood|gold|pale rider|the claim|deadwood|the far country|north to alaska|white fang|call of the wild|the call of the wild|mountain men|outback opal hunters|aussie gold hunters|alaska: the last frontier|coal|black gold|deadliest catch|ice road truckers|highway thru hell)$/i,
    kw: /\bgold\b|mining|\bminers?\b|\bmine\b|prospect(or|ing)|klondike|yukon|placer|claim(s)? |dredg|nugget|ore\b|excavat|boom ?town/i },
  { id: "road", title: "\uD83D\uDE97 Road trips", types: "m", g: ["Comedy", "Drama", "Action & Adventure"], src: /COMED|DRAM|ADVENT/,
    allow: /^(thelma (&|and) louise|little miss sunshine|planes,? trains (&|and) automobiles|national lampoon'?s vacation|vacation|easy rider|the straight story|due date|road trip|eurotrip|we'?re the millers|tommy boy|dumb (&|and) dumber|rain man|green book|nebraska|paris,? texas|the motorcycle diaries|y tu mam[aá] tambi[eé]n|sideways|wild hogs|midnight run|smokey and the bandit|the blues brothers|elizabethtown|zombieland|into the wild|the darjeeling limited|the sure thing|kalifornia|natural born killers|the trip)$/i,
    kw: /road trip|cross.country|on the road|highway|drive across|journey across|motorcycle|van life|runaway|getaway/i },
  { id: "gems", title: "\uD83D\uDC8E Hidden gems", types: "ms", g: [], src: /INDIE|CLASSIC|FESTIVAL|TOP|4K/, gem: 1,
    allow: /^(moon|coherence|primer|the man from earth|frailty|predestination|timecrimes|the fall|blue ruin|green room|mud|short term 12|the station agent|in bruges|sound of metal|hell or high water|wind river|the nice guys|calvary|locke|the guest|cop car|the vast of night|columbus|leave no trace|patriots day|the endless|i saw the tv glow|the wailing|a ghost story|upgrade|prisoners|the hunt|the invisible guest|incendies|the lives of others|the secret in their eyes|dark|happy valley|slow horses|the bear|reservation dogs|mr\.? inbetween|patriot|counterpart|halt and catch fire|the leftovers)$/i,
    kw: /award.winning|acclaimed|festival|indie|sleeper hit|overlooked|underrated/i },
  { id: "disaster", title: "\uD83C\uDF0B Disaster movies", types: "m", g: ["Action & Adventure", "Thriller & Crime"], src: /ACTION|THRILLER/,
    allow: /^(twister|twisters|volcano|dante'?s peak|armageddon|deep impact|the day after tomorrow|2012|san andreas|geostorm|greenland|the impossible|deepwater horizon|sully|the perfect storm|the poseidon adventure|poseidon|titanic|the towering inferno|everest|into the storm|the wave|the quake|hard rain|daylight|contagion|outbreak|only the brave|apollo 13|chernobyl|moonfall|the core)$/i,
    kw: /disaster|earthquake|tsunami|volcano|tornado|hurricane|meteor|asteroid|flood|eruption|wildfire|apocalyp|catastroph/i },
  { id: "creature", title: "\uD83E\uDD96 Creature features", types: "m", g: ["Horror", "Sci-Fi & Fantasy", "Action & Adventure"], src: /HORROR|SCI.?FI|MONSTER/,
    allow: /^(jaws|jurassic park|the lost world.*|jurassic world.*|alien|aliens|predator|tremors|godzilla.*|king kong|kong: skull island|the host|cloverfield|10 cloverfield lane|a quiet place.*|the mist|the thing|pacific rim|the meg|meg 2.*|lake placid|anaconda|arachnophobia|crawl|the descent|deep blue sea|rampage|gremlins|nope|prey|the ritual|annihilation|super 8|monster hunter|monsters)$/i,
    kw: /monster|creature|beast|shark|dinosaur|giant (spider|snake|ape|lizard)|kaiju|predator|alien (creature|invasion)/i },
  { id: "spy", title: "\uD83D\uDD75 Spy thrillers", types: "ms", g: ["Thriller & Crime", "Action & Adventure"], src: /THRILLER|ACTION|SPY/,
    allow: /^(the bourne (identity|supremacy|ultimatum|legacy)|jason bourne|casino royale|skyfall|spectre|no time to die|mission: impossible.*|tinker tailor soldier spy|the spy who came in from the cold|munich|bridge of spies|argo|zero dark thirty|the americans|homeland|the night manager|slow horses|the day of the jackal|jack ryan|tom clancy'?s jack ryan|the recruit|spy game|salt|atomic blonde|red sparrow|the gray man|the bureau|fauda|the little drummer girl|condor|kingsman.*|the man from u\.?n\.?c\.?l\.?e\.?|three days of the condor)$/i,
    kw: /\bspy\b|spies|espionage|\bcia\b|\bmi6\b|\bkgb\b|secret agent|double agent|intelligence (officer|agency)|undercover|assassin/i },
  { id: "court", title: "\u2696\uFE0F Courtroom & legal dramas", types: "ms", g: ["Drama", "Thriller & Crime"], src: /DRAM|CRIME|LEGAL/,
    allow: /^(a few good men|12 angry men|to kill a mockingbird|primal fear|the lincoln lawyer|my cousin vinny|a time to kill|philadelphia|the verdict|anatomy of a murder|erin brockovich|dark waters|just mercy|the trial of the chicago 7|witness for the prosecution|the firm|the rainmaker|runaway jury|better call saul|suits|the good wife|the good fight|boston legal|the people v\. o\.?j\.? simpson.*|goliath|presumed innocent|anatomy of a fall|law (&|and) order.*|damages|the night of|marriage story|kramer vs\.? kramer)$/i,
    kw: /lawyer|attorney|courtroom|\btrial\b|jury|prosecutor|defen(c|s)e attorney|judge|legal (battle|drama)|wrongful(ly)? convict/i },
  { id: "revenge", title: "\uD83E\uDE78 Revenge thrillers", types: "m", g: ["Action & Adventure", "Thriller & Crime"], src: /ACTION|THRILLER/,
    allow: /^(john wick.*|taken|kill bill.*|man on fire|the equalizer.*|oldboy|i saw the devil|blue ruin|nobody|the revenant|gladiator|death wish|the crow|promising young woman|mad max.*|the northman|sicario.*|the count of monte cristo|lady vengeance|sympathy for mr\.? vengeance|get carter|payback|point blank|the outlaw josey wales|law abiding citizen|wind river|monkey man|rambo: last blood|the punisher)$/i,
    kw: /revenge|vengeance|avenge|payback|vigilante|hunts? down|retribution|settle the score/i },
  { id: "martial", title: "\uD83E\uDD4B Martial arts", types: "m", g: ["Action & Adventure"], src: /ACTION|ASIA|KUNG|MARTIAL/,
    allow: /^(enter the dragon|fist of fury|way of the dragon|the raid.*|ong-bak.*|ip man.*|crouching tiger,? hidden dragon|hero|house of flying daggers|kung fu hustle|drunken master.*|police story.*|rumble in the bronx|the protector|bloodsport|kickboxer|the karate kid|cobra kai|shang-chi.*|everything everywhere all at once|the night comes for us|headshot|fearless|kill bill.*|the man with the iron fists|warrior|undisputed.*|furie|redout)$/i,
    kw: /martial arts|kung fu|karate|\bmma\b|taekwondo|muay thai|samurai|ninja|shaolin|fighter|tournament/i },
  { id: "timetravel", title: "\u231B Time travel", types: "ms", g: ["Sci-Fi & Fantasy"], src: /SCI.?FI|FANTAS/,
    allow: /^(back to the future.*|looper|primer|predestination|12 monkeys|twelve monkeys|the terminator|terminator 2.*|edge of tomorrow|groundhog day|about time|source code|time bandits|bill (&|and) ted'?s excellent adventure|the time machine|interstellar|tenet|palm springs|happy death day|timecrimes|dark|outlander|11\.22\.63|timeless|travelers|russian doll|doctor who|the umbrella academy|the old guard|the adam project|loki|frequency|deja vu|the butterfly effect|hot tub time machine|safety not guaranteed)$/i,
    kw: /time travel|time machine|time loop|travels? back in time|from the future|alternate timeline|paradox/i },
  { id: "postapoc", title: "\u2622\uFE0F After the end of the world", types: "ms", g: ["Sci-Fi & Fantasy", "Action & Adventure", "Drama"], src: /SCI.?FI|ACTION|HORROR/,
    allow: /^(mad max.*|the road|children of men|i am legend|28 days later|28 weeks later|the book of eli|snowpiercer|waterworld|a quiet place.*|bird box|the postman|zombieland|world war z|station eleven|the last of us|the walking dead|fallout|silo|jericho|the 100|the rain|z nation|sweet tooth|love and monsters|finch|oblivion|the day after|threads|on the beach|9|wall-?e|planet of the apes|dawn of the planet of the apes|war for the planet of the apes)$/i,
    kw: /post.?apocalyp|apocalyp|wasteland|end of the world|survivors? of (a|the)|pandemic|zombie|collapse of civilization|nuclear (war|winter)|fallout/i },
  { id: "pirates", title: "\uD83C\uDFF4\u200D\u2620\uFE0F Seafaring & pirates", types: "ms", g: ["Action & Adventure"], src: /ADVENT|ACTION|FAMIL/,
    allow: /^(pirates of the caribbean.*|master and commander.*|captain phillips|in the heart of the sea|the perfect storm|black sails|our flag means death|treasure island|hook|cutthroat island|the goonies|kon-tiki|all is lost|life of pi|moby dick|mutiny on the bounty|the sea beast|one piece|vikings|vikings: valhalla|the old man and the sea|adrift|greyhound|crimson tide|das boot|the hunt for red october|k-19.*|u-571|kursk|the abyss)$/i,
    kw: /pirate|sailor|\bship\b|voyage|sea captain|navy|submarine|shipwreck|ocean crossing|high seas|whaler|treasure/i },
  { id: "aviation", title: "\u2708\uFE0F Pilots & flight", types: "ms", g: ["Action & Adventure", "Drama", "War & History"], src: /ACTION|WAR|DOCU/,
    allow: /^(top gun|top gun: maverick|sully|flight|the aviator|catch me if you can|the right stuff|apollo 13|first man|hidden figures|red tails|devotion|memphis belle|the flight of the phoenix|air force one|con air|airplane!?|flightplan|non-stop|plane|masters of the air|pearl harbor|midway|dunkirk|tora! tora! tora!|the great escape|unbroken|air crash investigation|mayday|chuck yeager)$/i,
    kw: /\bpilots?\b|fighter jet|aviat|airplane|aircraft|cockpit|air force|airline|plane crash|flight (crew|school)|squadron|astronaut/i },
  { id: "prison", title: "\uD83D\uDD12 Prison breaks & behind bars", types: "ms", g: ["Drama", "Thriller & Crime"], src: /DRAM|CRIME|THRILLER/,
    allow: /^(the shawshank redemption|escape from alcatraz|the great escape|papillon|cool hand luke|the green mile|a prophet|starred up|bronson|escape plan.*|the longest yard|lock up|prison break|oz|orange is the new black|escape at dannemora|the rock|con air|cell 211|felon|shot caller|midnight express|the experiment|brawl in cell block 99|sing sing|i am a fugitive from a chain gang|the hurricane|in the name of the father)$/i,
    kw: /prison|inmate|convict|jailbreak|escape from|penitentiary|behind bars|cell ?block|death row|warden|maximum security/i },
  { id: "north", title: "\u2744\uFE0F Alaska, Yukon & the far North", types: "ms", g: ["Documentary", "Action & Adventure", "Drama"], src: /DOCU|DISCOVERY|NAT GEO|ADVENT|CANAD/,
    allow: /^(the grey|into the wild|the last alaskans|life below zero.*|alaska: the last frontier|deadliest catch|ice road truckers|yukon men|yukon gold|gold rush.*|mountain men|north of north|the edge|the call of the wild|call of the wild|white fang|the great alone|alaskan bush people|alaska state troopers|the snow walker|the thaw|fortitude|the terror|north to alaska|30 days of night|insomnia|the frozen ground|never cry wolf|the revenant|wind river|arctic|northern exposure|the trackers|alone)$/i,
    kw: /alaska|yukon|arctic|klondike|northwest territories|nunavut|tundra|polar|frozen north|sub.?zero|ice road|dog ?sled|bush pilot|far north/i },
  { id: "buddycop", title: "\uD83D\uDE94 Buddy cops & partners", types: "ms", g: ["Action & Adventure", "Comedy", "Thriller & Crime"], src: /ACTION|COMED|CRIME/,
    allow: /^(lethal weapon.*|bad boys.*|rush hour.*|48 hrs\.?|another 48 hrs\.?|the nice guys|hot fuzz|21 jump street|22 jump street|the other guys|beverly hills cop.*|tango (&|and) cash|men in black.*|turner (&|and) hooch|training day|end of watch|the heat|ride along|true detective|brooklyn nine-nine|starsky (&|and) hutch|miami vice|the rookie|bosch|due south|bad boys for life|red heat|running scared|kiss kiss bang bang|the last boy scout)$/i,
    kw: /partners?\b|buddy cop|detectives? (pair|team)|mismatched|cop (duo|partners)|rookie (cop|partner)/i },
  { id: "outdoors", title: "\uD83C\uDFA3 Hunting, fishing & outdoor life", types: "s", g: ["Documentary", "Reality"], need: "Documentary", src: /DOCU|OUTDOOR|DISCOVERY|NAT GEO|SPORT/,
    allow: /^(meateater|alone|naked and afraid.*|life below zero.*|mountain men|wicked tuna.*|deadliest catch|river monsters|man vs\.? wild|survivorman|dual survival|alaska: the last frontier|the last alaskans|yukon men|swamp people|duck dynasty|bear grylls.*|running wild with bear grylls|edge of alaska|homestead rescue|building off the grid|off the grid|port protection.*|life below zero: port protection|outback wrangler|hunting the hunter)$/i,
    kw: /hunting|hunter|fishing|fisherm|trapper|homestead|off.?grid|bushcraft|survival(ist)?|wilderness|outdoorsm|cabin/i }
];
CU_THEMES.forEach(function (t) { if (!TH_BY[t.id]) { THEMES.push(t); TH_BY[t.id] = t; } });
/* year window (80s action) + hidden gems (well rated, not the most-watched) + never music/art */
var _thMatch419 = thMatch;
thMatch = function (t, it) {
  if (cuMusicArt(it)) return 0;
  var s = _thMatch419(t, it); if (!s) return s;
  if (t.yr && (!(+it.y) || +it.y < t.yr[0] || +it.y > t.yr[1]) && !t.allow.test(String(it.n || "").trim())) return 0;
  if (t.gem) { var r = parseFloat(it.r) || 0; if (r > 10) r /= 10; if (!t.allow.test(String(it.n || "").trim()) && !(r >= 7.2)) return 0; s += 0.6; }
  return s;
};
if (typeof LEARN_KINDS === "object") LEARN_KINDS.th = "Curated themes";
/* interest: minutes watched of titles that fit a theme (cached per title) */
var CU_TM = {};
function cuThemesOf(it) {
  var k = itemKey(it); if (CU_TM[k]) return CU_TM[k];
  var o = []; THEMES.forEach(function (t) { try { if (thTypeOK(t, it.t) && _thMatch419(t, it) >= 2) o.push(t.id); } catch (e) {} });
  CU_TM[k] = o; return o;
}
var _addWatchTime419 = addWatchTime;
addWatchTime = function (it, sec) { _addWatchTime419(it, sec); try { if (it && (it.t === "movies" || it.t === "series")) cuThemesOf(it).forEach(function (id) { learnAdd("th", id, sec / 60); }); } catch (e) {} };
/* per-profile history of shown themes + titles (last CU_DAYS days) */
function cuHist() { var h = lsGet("nf_cu_" + PF.id, null); if (!h || h.v !== CU_VER) h = { v: CU_VER, days: [] }; return h; }
function cuSaveHist(h) { h.days = h.days.slice(0, CU_DAYS + 1); lsSet("nf_cu_" + PF.id, h); }
function cuDay(h) { var d = dpToday(); if (!h.days[0] || h.days[0].d !== d) h.days.unshift({ d: d, th: {}, k: {} }); return h.days[0]; }
function cuRecent(h, field, type, days) { var o = {}; h.days.slice(1, 1 + days).forEach(function (x) { ((x[field] || {})[type] || []).forEach(function (id) { o[id] = 1; }); }); return o; }
/* today's themes: 6 for this profile's taste + 2 discovery, stable all day, seeded by date + profile */
function cuDaily(type) {
  var h = cuHist(), day = cuDay(h);
  if (day.th[type] && day.th[type].length) return day.th[type].map(function (id) { return TH_BY[id]; }).filter(Boolean);
  var rank = thRank(type), n = rank.length;                               // weighted shuffle (taste, ratings, vibes, yesterday penalty)
  var lm = 0; try { lm = learnMax("th") || 0; } catch (e) {}
  var recent = cuRecent(h, "th", type, 2);
  var sc = rank.map(function (t, i) {
    var l = 0; try { l = lm > 0 ? learnScore("th", t.id) / lm : 0; } catch (e) {}
    return { t: t, k: i - 6 * l + (recent[t.id] ? n * 0.6 : 0) };
  });
  sc.sort(function (a, b) { return a.k - b.k; });
  var pick = sc.slice(0, CU_PICK - CU_DISC).map(function (x) { return x.t; });
  var rnd = dpRng(dpToday() + "|" + PF.id + "|disc|" + type);
  var pool = sc.slice(Math.floor(sc.length / 2)).map(function (x) { return x.t; }).filter(function (t) { return !recent[t.id]; });
  if (pool.length < CU_DISC) pool = sc.slice(CU_PICK - CU_DISC).map(function (x) { return x.t; });
  var disc = [];
  for (var d = 0; d < CU_DISC && pool.length; d++) { var t = pool.splice(Math.floor(rnd() * pool.length), 1)[0]; disc.push(t.id); pick.push(t); }
  var order = pick.slice(0, 1).concat(pick.slice(CU_PICK - CU_DISC), pick.slice(1, CU_PICK - CU_DISC));   // a discovery row comes 2nd
  day.th[type] = order.map(function (t) { return t.id; }); day.disc = day.disc || {}; day.disc[type] = disc; cuSaveHist(h);
  return order;
}
function cuIsDisc(type, id) { try { var d = cuHist().days[0]; return !!(d && d.d === dpToday() && d.disc && (d.disc[type] || []).indexOf(id) >= 0); } catch (e) { return false; } }
thDaily = function (type) { try { return cuDaily(type); } catch (e) { return thRank(type).slice(0, CU_PICK); } };
TH_PICK = CU_PICK;
/* push titles shown in theme rows in the last 3 days to the back (kept only if the row would be too short) */
var _thItems419 = thItems;
thItems = function (t, type) {
  return _thItems419(t, type).then(function (l) {
    l = l.filter(function (it) { return !cuMusicArt(it); });
    var h = cuHist(), day = cuDay(h), rec = cuRecent(h, "k", type, CU_DAYS), today = {}; ((day.k || {})[type] || []).forEach(function (k) { today[k] = 1; });
    var fresh = [], old = [];
    l.forEach(function (it) { var k = normTitle(it); (rec[k] && !today[k] ? old : fresh).push(it); });
    var out = fresh.length >= TH_MIN ? fresh : fresh.concat(old.slice(0, Math.max(0, TH_MIN - fresh.length)));
    if (out.length < TH_MIN) return out.length >= 6 ? out : [];
    day.k[type] = (day.k[type] || []).concat(out.map(normTitle)).filter(function (k, i, a) { return a.indexOf(k) === i; }).slice(-400); cuSaveHist(h);
    return out;
  });
};
/* every curated row: no music / art documentaries */
var _curatedRows419 = curatedRows;
curatedRows = function (type) {
  var rows = _curatedRows419(type);
  if (type !== "movies" && type !== "series") return rows;
  rows.forEach(function (r) {
    if (r.local || !r.load || r._cu) return; var ld = r.load; r._cu = 1;
    r.load = function () { var p = ld.apply(this, arguments); return p && p.then ? p.then(function (l) { return (l || []).filter(function (it) { return !it || it.t === "tile" || !cuMusicArt(it); }); }) : p; };
  });
  return rows;
};
