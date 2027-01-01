/* NickFlix - custom curated rows for Jake on the Tizen 2.4 build. ES5. */
(function (W) {
  "use strict";

  function active() {
    return !!(W && W.NF_TIZEN24_BUILD && typeof PF !== "undefined" && PF &&
      /^jake$/i.test(String(PF.name || "").trim()));
  }
  function dict() { return Object.create(null); }

  var FOREIGN = "fr|fra|fre|french|vf|vff|vfq|vost|vostfr|de|ger|deu|german|deutsch|es|esp|spa|spanish|lat|latino|castellano|it|ita|italian|pt|por|portuguese|br|ar|ara|arabic|ru|rus|russian|pl|pol|polish|nl|dut|dutch|tr|tur|turkish|in|hi|hin|hindi|se|swe|swedish|dk|dan|danish|no|nor|norwegian|fi|fin|nb|ko|kor|korean|cn|zh|chi|chinese|tw|th|tha|thai|gr|greek|cz|cs|ro|hu|he|ir|fa|fa|sc|nordec|alb|al|ex|ex-yu";
  var LANGPREFIX = FOREIGN + "|en|eng|english|us|usa|ca|uk|au|jp|jpn|jap|ja|japanese|multi|4k|uhd|nf|amz|az|ds|hbo|ap|dstv|dst|nrc|sub|dub";
  var foreignMap = dict(), i0;
  FOREIGN.split("|").forEach(function (x) { foreignMap[x] = 1; });
  // EX and SC are also legacy provider/source prefixes in quality.js; treat title prefixes cautiously below.
  var prefixRe = new RegExp("^\\s*[|\\u2503]?\\s*[\\[(]?\\s*(" + LANGPREFIX + ")\\s*(?:[\\])|\\u2503:]|\\s+-\\s*|-\\s*|-(?=4k|uhd))\\s*", "i");
  var bracketPrefix = new RegExp("^\\s*[\\[(]\\s*(" + LANGPREFIX + ")\\s*[\\])]\\s*", "i");

  var SUFFIX = "(?:19\\d\\d|20\\d\\d)|4kl?|uhd|fhd|hd|sd|2160p|1080p|720p|480p|web-?dl|webrip|bluray|blu-ray|hdrip|brrip|hevc|x26[45]|h\\.?26[45]|multi(?:sub)?|multisubs?|esub|e-sub|eng-sub|eng-dub|en-dub|jp-sub|sub|subs|subbed|subtitled|dub|dubbed|dubs|dual(?: audio)?|eng|en|english|jp|jpn|jap|ja|japanese|nf|amz|amzv|vp|ds|dsnp|mx|tb|ap|oa|az|dl|nogrp|hdcam|camrip|hdts|fr|de|es|it|ar|lat|vostfr|vost|vf|vff|hi|hin|hindi|pt|br|ru|pl|nl|tr";
  var suffixRe = new RegExp("(?:[\\s_\\-\\u2013\\u2014|:.]+|\\s*)(?:(" + SUFFIX + "))\\s*$", "i");
  var TAGWORD = new RegExp("^(?:" + SUFFIX + "|subtitles?|subtitled|eng sub|english sub|english dub|english dubbed|audio|original|us|usa|ca|uk|za|hdsub|hc|french|german|spanish|latino|arabic|french sub|ger sub|" + FOREIGN + ")(?:[\\s\\/+,&.\\-]+(?:" + SUFFIX + "|subtitles?|audio|original|us|usa|ca|uk|hc|" + FOREIGN + "))*$", "i");

  var ACC = {
    "\u00e0":"a","\u00e1":"a","\u00e2":"a","\u00e3":"a","\u00e4":"a","\u00e5":"a",
    "\u00e7":"c","\u00e8":"e","\u00e9":"e","\u00ea":"e","\u00eb":"e",
    "\u00ec":"i","\u00ed":"i","\u00ee":"i","\u00ef":"i","\u00f1":"n",
    "\u00f2":"o","\u00f3":"o","\u00f4":"o","\u00f5":"o","\u00f6":"o","\u00f8":"o",
    "\u014d":"o","\u00f9":"u","\u00fa":"u","\u00fb":"u","\u00fc":"u","\u016b":"u",
    "\u0101":"a","\u0113":"e","\u012b":"i","\u00ff":"y"
  };
  function plain(s) {
    s = String(s == null ? "" : s).toLowerCase();
    return s.replace(/[^\u0000-\u007f]/g, function (ch) {
      if (ACC[ch]) return ACC[ch];
      if (ch === "\u00d7" || ch === "&") return " x ";
      return " ";
    });
  }
  function key(s) {
    return plain(s).replace(/&/g, " and ").replace(/['\u2019]/g, "")
      .replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "")
      .replace(/^(?:the|a|an)\s+/, "");
  }

  function classify(tags, c) {
    var sub = false, dub = false, jp = false, en = false, dual = false, foreign = false;
    var k, t;
    function scan(text, inferred) {
      t = String(text || "").toLowerCase().replace(/_/g, " ");
      if (!t) return;
      if (/\bdual\s*(?:audio)?\b|\bdub\s*(?:\/|&|\+|and|,)\s*sub|\bsub\s*(?:\/|&|\+|and|,)\s*dub/.test(t)) dual = true;
      if (/(?:^|[^a-z])(subs?|subbed|subtitled|subtitles|esub|e-sub|eng-sub)(?:$|[^a-z])/.test(t)) sub = true;
      if (/(?:^|[^a-z])(dubs?|dubbed|eng-dub|en-dub)(?:$|[^a-z])/.test(t)) dub = true;
      if (/(?:^|[^a-z])(eng|english sub)(?:$|[^a-z])/.test(t) && !/sub/.test(t)) dub = true;
      if (/(?:^|[^a-z])(jp|jpn|jap|ja|japanese)(?:$|[^a-z])/.test(t)) jp = true;
      if (inferred && /(?:^|[^a-z])(en|us|usa|ca|uk)(?:$|[^a-z])/.test(t)) en = true;
      if (!inferred && /(?:^|[^a-z])en(?:$|[^a-z])/.test(t)) dub = true;
    }
    for (k = 0; k < tags.length; k++) {
      var tag = tags[k].v.toLowerCase().trim();
      if (foreignMap[tag] && tag !== "ex" && tag !== "sc") {
        // "IN" is ambiguous only outside provider tags; here it is a tag.
        foreign = true;
      }
      if (/(?:^|[\s\-\/])(?:fr|french|vf|vff|vfq|vost|vostfr|de|ger|german|es|esp|spanish|latino|castellano|it|ita|italian|ar|arabic|hi|hin|hindi|pt|portuguese|ru|russian)(?:$|[\s\-\/])/.test(tag)) foreign = true;
      scan(tag, !!tags[k].prefix);
    }
    if (c) {
      var code = String(c.code || "").toLowerCase();
      var cu = String(c.up || c.raw || "").toLowerCase();
      if (foreignMap[code] || c.qc) foreign = true;
      if (!sub && !dub && !dual) {
        if (/\b(?:anime|animes|manga|japanese)\b/.test(cu)) {
          if (/(?:^|[^a-z])(?:sub|subs|subbed|esub)(?:$|[^a-z])/.test(cu) && !/(?:^|[^a-z])(?:dub|dubbed)(?:$|[^a-z])/.test(cu)) sub = true;
          else if (/(?:^|[^a-z])(?:dub|dubbed)(?:$|[^a-z])/.test(cu) && !/(?:^|[^a-z])(?:sub|subs)(?:$|[^a-z])/.test(cu)) dub = true;
        }
        if (code === "jp") jp = true;
        if (/^(en|us|ca|uk)$/.test(code)) en = true;
      }
    }
    if (foreign) return "foreign";
    if (dual || (sub && dub)) return "dual";
    if (sub) return "sub";
    if (dub) return "dub";
    if (jp) return "sub";
    if (en) return "en";
    return "";
  }

  function parse(raw) {
    var s = String(raw == null ? "" : raw).replace(/^\s+|\s+$/g, ""), tags = [], m, n;
    if ((s.match(/[A-Za-z0-9]\.[A-Za-z0-9]/g) || []).length >= 2) s = s.replace(/([A-Za-z0-9])\.(?=[A-Za-z0-9])/g, "$1 ");
    s = s.replace(/^\s*[|]\s*([a-z0-9+]{2,5})\s*\|\s*/i, function (_, p) { return p + " - "; });
    for (n = 0; n < 4; n++) {
      m = s.match(bracketPrefix) || s.match(prefixRe);
      if (!m || m[0].length >= s.length) break;
      // Do not strip a bare title such as "Up" or hyphenated words unless the prefix is a real tag.
      tags.push({ v: m[1], prefix: true });
      s = s.slice(m[0].length);
      s = s.replace(/^(?:4kl?|uhd|fhd|hd|1080p|2160p)\s+/i, "");
      s = s.replace(/^\s*[\u272a\u2605]+\s*/, "");
    }
    s = s.replace(/[\[({]([^\])}]*)[\])}]/g, function (all, inner) {
      var t = inner.replace(/^\s+|\s+$/g, "");
      if (TAGWORD.test(t)) { tags.push({ v: t, prefix: false }); return " "; }
      return " " + t + " ";
    });
    var cut = s.search(/\s+(?:2160p|1080p|720p|480p|web-?dl|webrip|bluray|blu-ray|hdrip|brrip|x26[45]|hevc)\b/i);
    if (cut > 1) {
      var rest = s.slice(cut);
      var rr = rest.toLowerCase().match(/\b(?:esub|msub|subs?|dubbed|dub|eng|jp|jpn|dual)\b/g);
      if (rr) rr.forEach(function (x) { tags.push({ v: x, prefix: false }); });
      s = s.slice(0, cut);
    }
    for (n = 0; n < 10; n++) {
      s = s.replace(/[\s_\-\u2013\u2014|:,]+$/g, "");
      m = s.match(suffixRe);
      if (!m) break;
      var idx = m.index;
      // Require a separator before the suffix, so words ending in "en" or "hd" stay intact.
      if (idx === 0) break;
      var whole = m[0], val = m[1];
      if (!/^[\s_\-\u2013\u2014|:.!]/.test(whole)) break;
      // Bare lower-case "en" etc. are accepted only as explicit provider separators.
      if (/^(?:en|fr|de|es|it|ar|in|hi|pt|br|ru|pl|nl|tr|ja)$/i.test(val)) {
        var sep = whole.slice(0, whole.length - val.length);
        if (!/[_\-|]/.test(sep) && val !== val.toUpperCase()) break;
      }
      var before = s.slice(0, idx);
      if (!/[a-z0-9]/i.test(before)) break;
      tags.push({ v: val, prefix: false });
      s = before;
    }
    return { n: key(s), lang: classify(tags, null), tags: tags };
  }

  function titleKey(s) { return parse(s).n; }


  /* Trailing * includes franchise sequels. Titles are selected for ages up to PG-13 / TV-14. */
  var MINE = "A Minecraft Movie*|Minecraft*|The LEGO Movie*|LEGO Movie*|LEGO Batman*|The LEGO Batman Movie|LEGO Ninjago*|The LEGO Ninjago Movie|Ninjago*|LEGO Star Wars*|LEGO Marvel*|LEGO DC*|LEGO Jurassic World*|LEGO Monkie Kid*|LEGO DreamZzz*|LEGO City*|LEGO Masters*|LEGO Bionicle*|LEGO Nexo Knights*|Nexo Knights*|LEGO Harry Potter*|LEGO*|Wreck-It Ralph|Ralph Breaks the Internet|The Mitchells vs. the Machines|The Wild Robot|Toy Story*|The Croods*|Cloudy with a Chance of Meatballs*|Puss in Boots: The Last Wish|How to Train Your Dragon*";

  var GAMES = "A Minecraft Movie*|Minecraft*|The Super Mario Bros. Movie|The Super Mario Galaxy Movie|Sonic the Hedgehog*|Sonic Prime*|Sonic Boom*|Sonic X*|Sonic Underground*|Knuckles|Detective Pikachu|Pokemon Detective Pikachu|Pokemon the Movie*|Wreck-It Ralph|Ralph Breaks the Internet|Free Guy|Pixels|Ready Player One|Jumanji*|Tomb Raider|Lara Croft*|Uncharted|The Angry Birds Movie*|Angry Birds*|Pac-Man*|Mega Man*|MegaMan*|Transformers One|Final Fantasy: Legend of the Crystals|Final Fantasy: Unlimited|Street Fighter|Monster Hunter: Legends of the Guild|Warcraft|The LEGO Movie*|The Wizards: wizard|Scott Pilgrim Takes Off|High Score*|Speed Racer*|Gran Turismo|Street Fighter*|Angry Birds 2|LEGO*|The Super Mario";

  var GHIBLI = "Spirited Away|My Neighbor Totoro|Howl's Moving Castle|Princess Mononoke|Kiki's Delivery Service|Castle in the Sky|Ponyo*|The Cat Returns|Whisper of the Heart|The Secret World of Arrietty|Arrietty|From Up on Poppy Hill|The Wind Rises|The Tale of the Princess Kaguya|When Marnie Was There|The Boy and the Heron|Tales from Earthsea|Nausicaa*|Earwig and the Witch";

  var ANIME = "Naruto*|Boruto*|The Last: Naruto the Movie|Road to Ninja*|Dragon Ball*|Dragonball*|Super Dragon Ball Heroes*|One Piece*|Demon Slayer*|Kimetsu no Yaiba*|My Hero Academia*|Boku no Hero Academia*|Jujutsu Kaisen*|Pokemon*|Spy x Family*|Haikyu*|Dr. Stone*|Doctor Stone*|Mob Psycho 100*|Your Name|Weathering with You|Suzume*|The Girl Who Leapt Through Time|Summer Wars|Wolf Children|Mary and the Witch's Flower|Ronja the Robber's Daughter*|One-Punch Man*|Hunter x Hunter*|Bleach*|Yu-Gi-Oh*|YuGiOh*|Digimon*|Beyblade*|Bakugan*|Inazuma Eleven*|Black Clover*|Fairy Tail*|Fullmetal Alchemist*|The Seven Deadly Sins*|Mashle*|The Disastrous Life of Saiki K*|Doraemon*|Detective Conan*|Case Closed*|Cardcaptor Sakura*|Sailor Moon*|Frieren*|Captain Tsubasa*|Kuroko's Basketball*|Kuroko no Basket*|Prince of Tennis*|The Prince of Tennis*|Yowamushi Pedal*|Eyeshield 21*|Sk8 the Infinity*|Ace of Diamond*|Slam Dunk*|The First Slam Dunk|Ranma*|Assassination Classroom*|Medabots*|Zoids*|Sonic X*|Shangri-La Frontier*|Wistoria*|Sakamoto Days*|Yo-kai Watch*|Astro Boy*|Saint Seiya*|Knights of the Zodiac*|Dragon Quest*|The Adventure of Dai*|Ranking of Kings*|March Comes in Like a Lion*|A Silent Voice|Violet Evergarden*|Monster Hunter Stories*|Monster Hunter: Legends of the Guild|Final Fantasy: Legend of the Crystals|Final Fantasy: Unlimited|Megalobox*|Star Wars: Visions*|" + GHIBLI;

  var HERO = "Iron Man|Iron Man 2|Iron Man 3|Iron Man: Armored Adventures*|The Incredible Hulk|Thor|Thor: *|Thor: The Dark World|Thor: Ragnarok|Thor: Love and Thunder|Captain America*|The Avengers|Avengers*|Spider-Man|Spider-Man 2|Spider-Man 3|Spider-Man: Homecoming|Spider-Man: Far From Home|Spider-Man: No Way Home|Spider-Man: Into the Spider-Verse|Spider-Man: Across the Spider-Verse|Spider-Man: Brand New Day|The Amazing Spider-Man|The Amazing Spider-Man 2|Guardians of the Galaxy*|Ant-Man*|Doctor Strange|Doctor Strange in the Multiverse of Madness|Black Panther*|Black Widow|Shang-Chi*|Eternals|The Marvels|Captain Marvel|Fantastic Four*|The Fantastic Four*|X-Men|X2*|X-Men: First Class|X-Men: Days of Future Past|X-Men: Apocalypse|X-Men: Dark Phoenix|X-Men: The Last Stand|X-Men: Origins: Wolverine|X-Men '97*|X-Men: Evolution*|X-Men: The Animated Series*|The Wolverine|Batman|Batman Begins|The Dark Knight|The Dark Knight Rises|Batman Returns|Batman Forever|Batman & Robin|The Batman|Batman: The Animated Series*|Batman: The Brave and the Bold*|Batman Ninja|LEGO Batman*|The LEGO Batman Movie|Batman vs. Teenage Mutant Ninja Turtles|Superman*|Man of Steel|Batman v Superman*|Justice League*|Wonder Woman*|Aquaman*|Shazam*|The Flash*|Black Adam|Blue Beetle|Green Lantern*|Teen Titans*|Young Justice*|DC Super Hero Girls*|DC League of Super-Pets*|The Incredibles|Incredibles 2|Big Hero 6|Megamind*|Sky High|Hancock|Loki*|WandaVision*|Hawkeye*|What If*|Moon Knight*|Ms. Marvel*|She-Hulk*|The Falcon and the Winter Soldier*|The Spectacular Spider-Man*|Ultimate Spider-Man*|Spider-Man: The Animated Series*|Your Friendly Neighborhood Spider-Man*|Agents of S.H.I.E.L.D.*|Supergirl*|Arrow|Smallville*|My Adventures with Superman*|Krypto*|Power Rangers*|Teenage Mutant Ninja Turtles*|Rise of the Teenage Mutant Ninja Turtles*|Tales of the Teenage Mutant Ninja Turtles*|Ben 10*|The Mask|LEGO Marvel*|LEGO DC*";

  var ACTION = "Indiana Jones*|Raiders of the Lost Ark|Pirates of the Caribbean*|Jurassic Park*|Jurassic World*|The Lost World: Jurassic Park|Jumanji*|National Treasure*|The Goonies|Harry Potter*|Fantastic Beasts*|The Lord of the Rings*|The Hobbit*|The Chronicles of Narnia*|Percy Jackson*|The Hunger Games*|The Maze Runner*|Divergent*|Eragon|Aladdin|The Jungle Book|Mulan|Paddington*|Night at the Museum*|The Adventures of Tintin*|Tintin*|Uncharted|Tomb Raider|Lara Croft*|Top Gun*|Mission: Impossible|Mission: Impossible II|Mission: Impossible III|Mission: Impossible 2|Mission: Impossible 3|Mission: Impossible - Ghost Protocol|Mission: Impossible - Rogue Nation|Mission: Impossible - Fallout|Mission: Impossible - Dead Reckoning*|Mission: Impossible - The Final Reckoning|The Karate Kid*|Zathura*|Jack the Giant Slayer|Peter Pan*|Hook|Treasure Planet|Atlantis: The Lost Empire|King Kong|Godzilla*|Kong: Skull Island|Monarch: Legacy of Monsters*|Pacific Rim*|Holes|The Princess Bride|Free Guy|The Mummy|The Mummy Returns|How to Train Your Dragon*|Avatar*|The Legend of Korra*|The Mandalorian*|Ahsoka*|Star Wars*|Obi-Wan Kenobi*|Skeleton Crew*|Hilda*|Gravity Falls*|The Mysterious Benedict Society*|Lockwood*|Alex Rider*|Cobra Kai*|Twisters|Independence Day|The Rocketeer|Hugo|His Dark Materials*|Willow*|One Piece|The Adventures of Sharkboy*|Robin Hood|Enola Holmes*|The Dragon Prince*";

  var COMEDY = "Home Alone*|Home Sweet Home Alone|The Mask|Mrs. Doubtfire|Jumanji: Welcome to the Jungle|Jumanji: The Next Level|Night at the Museum*|Yes Man|Liar Liar|Bruce Almighty|Evan Almighty|The Pacifier|Cheaper by the Dozen*|Daddy Day Care*|Spy Kids*|Big|Honey, I Shrunk the Kids*|Honey, I Blew Up the Kid|Flubber|Paddington*|Mr. Bean*|Bean|Johnny English*|Scooby-Doo*|The Addams Family*|Addams Family Values|Matilda*|Willy Wonka*|Charlie and the Chocolate Factory|Wonka|Elf|The Grinch|How the Grinch Stole Christmas|Diary of a Wimpy Kid*|The Sandlot*|Shrek*|Minions*|Despicable Me*|Ice Age*|Madagascar*|Kung Fu Panda*|Captain Underpants*|Dog Man|The SpongeBob*|SpongeBob*|Phineas and Ferb*|Gravity Falls*|Regular Show*|Adventure Time*|The Amazing World of Gumball*|Craig of the Creek*|Codename: Kids Next Door*|Dexter's Laboratory*|Ed, Edd n Eddy*|The Fairly OddParents*|Danny Phantom*|Kim Possible*|Recess*|DuckTales*|Milo Murphy's Law*|The Owl House*|Amphibia*|The Loud House*|Malcolm in the Middle*|Young Sheldon*|iCarly*|Drake & Josh*|Henry Danger*|The Thundermans*|Lab Rats*|Wizards of Waverly Place*|The Suite Life*|Phil of the Future*|Jimmy Neutron*|The Adventures of Jimmy Neutron*|Garfield*|Tom and Jerry*|Tom & Jerry*|Looney Tunes*|Space Jam*|Hotel Transylvania*|Monsters, Inc.|Monsters University|Spy x Family*|The Disastrous Life of Saiki K*|The Mitchells vs. the Machines|The Bad Guys*|Free Guy|Playing with Fire|The Game Plan|Bedtime Stories|Click|Nacho Libre|Freaky Friday|Tooth Fairy|The Santa Clause*|Kindergarten Cop|Jingle All the Way|Enola Holmes*|The Muppets*|Muppets*|The Muppet Movie*|LEGO Movie*|The LEGO Movie*|LEGO Batman*|The LEGO Batman Movie|Cool Runnings|Dodgeball: Never|The Penguins of Madagascar*";

  var ANIM = "LEGO*|The LEGO*|Ninjago*|Minecraft*|A Minecraft Movie|Toy Story*|Finding Nemo|Finding Dory|The Incredibles|Incredibles 2|Monsters, Inc.|Monsters University|Cars|Cars 2|Cars 3|Ratatouille|WALL-E|Up|Brave|Coco|Soul|Luca|Onward|Inside Out*|Turning Red|Elemental|Elio|Zootopia*|Zootropolis*|Big Hero 6|Moana*|Frozen|Frozen II|Frozen 2|Tangled|Encanto|Raya and the Last Dragon|The Lion King*|Hercules|Tarzan|Treasure Planet|Atlantis: The Lost Empire|Lilo & Stitch*|Wreck-It Ralph|Ralph Breaks the Internet|Bolt|Meet the Robinsons|Shrek*|Puss in Boots*|Kung Fu Panda*|How to Train Your Dragon*|Madagascar*|The Croods*|Megamind*|Trolls*|Turbo|Rise of the Guardians|The Bad Guys*|The Wild Robot|Ruby Gillman*|Wish|Strange World|Ice Age*|Rio|Rio 2|Despicable Me*|Minions*|Sing|Sing 2|The Secret Life of Pets*|The Super Mario Bros. Movie|The Super Mario Galaxy Movie|Spider-Man: Into the Spider-Verse|Spider-Man: Across the Spider-Verse|Teenage Mutant Ninja Turtles: Mutant Mayhem|Transformers One|The Mitchells vs. the Machines|Cloudy with a Chance of Meatballs*|Hotel Transylvania*|Open Season*|Over the Hedge|Kubo and the Two Strings|Wallace & Gromit*|Chicken Run*|Klaus|The Iron Giant|Robots|Horton Hears a Who*|Surf's Up*|Happy Feet*|The Emperor's New Groove|Brother Bear*|The Road to El Dorado|The Prince of Egypt|Antz|A Bug's Life|The Good Dinosaur|Dog Man|Captain Underpants*|The SpongeBob*|SpongeBob*|Avatar: The Last Airbender*|The Legend of Korra*|Gravity Falls*|Phineas and Ferb*|Adventure Time*|Regular Show*|Ben 10*|Scooby-Doo*|The Owl House*|Amphibia*|Hilda*|Star Wars: The Clone Wars*|Star Wars: Rebels*|Star Wars: The Bad Batch*|Voltron*|Transformers: Prime*|Danny Phantom*|Kim Possible*|DuckTales*|Teen Titans*|Young Justice*|Sonic Prime*|The Dragon Prince*|The Last Kids on Earth*|Jurassic World Camp Cretaceous*|Jurassic World: Camp Cretaceous*|Jurassic World: Chaos Theory*|DreamWorks Dragons*|Migration|The Sea Beast|Abominable|" + GHIBLI;

  var SCIFI = "Back to the Future*|Star Wars*|Rogue One*|Solo: A Star Wars Story|The Mandalorian*|Ahsoka*|Obi-Wan Kenobi*|Skeleton Crew*|Star Trek*|E.T.*|The Iron Giant|WALL-E|Interstellar|The Martian|Gravity|Arrival|Independence Day*|Men in Black*|I, Robot|Inception|Edge of Tomorrow|Pacific Rim*|Ready Player One|Transformers*|Bumblebee|Godzilla*|Kong: Skull Island|Monarch: Legacy of Monsters*|Jurassic Park*|Jurassic World*|The Hunger Games*|The Maze Runner*|Divergent*|Ender's Game|The Adam Project|Space Jam*|Lightyear|Treasure Planet|Atlantis: The Lost Empire|Avatar|Avatar: The Way of Water|Avatar: Fire and Ash|Dune|Dune: Part Two|Doctor Who*|Lost in Space*|Stargate*|The Flash*|Supergirl*|Smallville*|Power Rangers*|Voltron*|Ben 10*|Danny Phantom*|Lab Rats*|Wizards of Waverly Place*|Percy Jackson*|Harry Potter*|The Lord of the Rings*|The Hobbit*|The Chronicles of Narnia*|His Dark Materials*|The Dragon Prince*|Dr. Stone*|Doctor Stone*|Fullmetal Alchemist*|The Last Starfighter|Flight of the Navigator|Short Circuit*|Honey, I Shrunk the Kids|The Spiderwick Chronicles*|Spy Kids*|Meet the Robinsons|Tomorrowland|Tron|Tron: Legacy|Tron: Ares|Project Hail Mary";

  var SPORTS = "Haikyu*|Blue Lock*|Captain Tsubasa*|Kuroko's Basketball*|Kuroko no Basket*|The Prince of Tennis*|Prince of Tennis*|Inazuma Eleven*|Yowamushi Pedal*|Eyeshield 21*|Sk8 the Infinity*|Ace of Diamond*|Slam Dunk*|The First Slam Dunk|Space Jam*|Cars|Cars 2|Cars 3|Turbo|The Sandlot*|The Mighty Ducks*|D2: The Mighty Ducks*|D3: The Mighty Ducks*|Bend It Like Beckham|Remember the Titans|Coach Carter|Miracle|McFarland, USA|Rocky|Rocky II|Rocky III|Rocky IV|Rocky V|Rocky Balboa|Creed*|The Karate Kid*|Karate Kid: Legends|Cobra Kai*|Rush|Ford v Ferrari|Ford vs Ferrari|Le Mans '66|Senna|Goal! The Dream Begins|Goal II*|She's the Man|Like Mike*|Air Bud*|Rudy|Hoosiers|King Richard|Ted Lasso*|Rookie of the Year|Angels in the Outfield|Cool Runnings|Eddie the Eagle|Little Giants|Nacho Libre|Beyblade*|Bakugan*|Free Solo|The Dawn Wall|Formula 1: Drive to Survive*|Drive to Survive*|The Last Dance*|F1|F1 the Movie|Gran Turismo|Friday Night Lights*|Supa Strikas*|The Game Plan|Surf's Up*|Planes|Planes: Fire & Rescue|Speed Racer*|Initial D*|Megalobox*|Home Team|Chang Can Dunk|Win or Lose*|Pele*|Ronaldo|Messi*|Beckham*|Break Point*|Full Swing*|Quarterback*|Sonic Racing*|Hot Wheels*";

  function tidy(s) {
    return s.split("|").filter(function (x) {
      return x && !/^(The Wizards: wizard|Dodgeball: Never|LEGO\*|The LEGO\*)$/i.test(x);
    }).join("|");
  }
  // Generic LEGO prefix is fine when it is not used to broaden gaming rows.
  var LegoAnim = "|LEGO*";
  MINE = tidy(MINE) + LegoAnim;
  GAMES = tidy(GAMES).replace("|Sonic Racing*", "");
  COMEDY = tidy(COMEDY);
  ANIM = tidy(ANIM) + LegoAnim;

  var JAKE_THEMES = [
    { id: "jake_minecraft", title: "Minecraft & LEGO Worlds", types: "ms", g: ["Animation & Anime", "Kids & Family"], src: /MINECRAFT|LEGO|ANIMATION|KIDS|DREAMWORKS|CARTOON/, list: MINE, kw: /\b(minecraft|lego|ninjago|roblox)\b/i },
    { id: "jake_anime_dub", title: "Anime: English Dub", types: "ms", g: ["Animation & Anime"], src: /ANIMES?|MANGA|CRUNCHYROLL/, list: ANIME, lang: "dub", kw: /\banime\b/i },
    { id: "jake_anime_sub", title: "Anime: Japanese Sub", types: "ms", g: ["Animation & Anime"], src: /(?:ANIMES?.*SUB|SUB.*ANIMES?|JAPANESE.*ANIM|ANIMES?|MANGA|CRUNCHYROLL)/, list: ANIME, lang: "sub", kw: /\banime\b/i },
    { id: "jake_games", title: "From Video Games to the Screen", types: "ms", g: ["Action & Adventure", "Animation & Anime"], src: /VIDEO.?GAMES?|GAMING|ANIMATION|KIDS|ACTION/, list: GAMES, kw: /\bvideo games?\b|\bgamers?\b|\barcade\b/i },
    { id: "jake_anime", title: "More Anime: Ninjas, Pirates & Monsters", types: "ms", g: ["Animation & Anime"], src: /ANIMES?|MANGA|CRUNCHYROLL|ANIMATION/, list: ANIME, kw: /\banime\b/i },
    { id: "jake_super", title: "Marvel & DC Superheroes", types: "ms", g: ["Action & Adventure"], src: /MARVEL|\bDC\b|SUPERHERO|DISNEY|ACTION/, list: HERO, kw: /\bsuperheroes?\b|\bsuperhero\b|\bsuperpowers?\b/i },
    { id: "jake_ghibli", title: "Studio Ghibli", types: "m", g: ["Animation & Anime"], src: /GHIBLI|ANIMES?|ANIMATION/, list: GHIBLI, kw: /\bghibli\b|\bhayao miyazaki\b/i },
    { id: "jake_action", title: "Action & Epic Adventures", types: "ms", g: ["Action & Adventure"], src: /ACTION|ADVENTURE/, list: ACTION, kw: /\bepic quest\b|\btreasure hunt\b/i },
    { id: "jake_comedy", title: "Jake's Laugh Attack", types: "ms", g: ["Comedy"], src: /COMED|CARTOON|ANIMATION/, list: COMEDY, kw: /\bcomedy\b|\bhilarious\b|\bslapstick\b/i },
    { id: "jake_animated", title: "Animated Movies", types: "ms", g: ["Animation & Anime", "Kids & Family"], src: /ANIMATION|CARTOON|DREAMWORKS|PIXAR|KIDS/, list: ANIM, kw: /\banimation\b|\banimated\b|\bcartoons?\b/i },
    { id: "jake_scifi", title: "Sci-Fi, Space & Fantasy Worlds", types: "ms", g: ["Sci-Fi & Fantasy"], src: /SCI.?FI|SCIENCE FICTION|FANTAS/, list: SCIFI, kw: /\bscience fiction\b|\bsci-fi\b|\btime travel\b|\bouter space\b/i },
    { id: "jake_sports", title: "Game On: Sports & Racing", types: "ms", g: ["Action & Adventure"], src: /\bSPORTS?\b|RACING/, list: SPORTS, kw: /\bsoccer\b|\bfootball\b|\bbasketball\b|\bhockey\b|\bbaseball\b|\bvolleyball\b|\bskateboard|\bchampionship\b/i }
  ];

  var exact = dict(), prefixes = dict();
  function esc(s) {
    var out = "", chars = ".*+?^" + String.fromCharCode(36) + "{}()|[]\\", i;
    for (i = 0; i < s.length; i++) out += (chars.indexOf(s.charAt(i)) >= 0 ? "\\" : "") + s.charAt(i);
    return out;
  }
  JAKE_THEMES.forEach(function (t, ti) {
    var parts = [];
    t.list.split("|").forEach(function (entry) {
      var wild = /\*$/.test(entry), k = key(entry.replace(/\*$/, ""));
      if (!k) return;
      var d = wild ? prefixes : exact;
      if (!d[k]) d[k] = [];
      if (d[k].indexOf(ti) < 0) d[k].push(ti);
    });
  });
  function allowRegex(t) {
    if (t._allow) return t._allow;
    var parts = t.list.split("|").map(function (entry) {
      var wild = /\*$/.test(entry), k = key(entry.replace(/\*$/, ""));
      return esc(k).replace(/ /g, "[^a-z0-9]+") + (wild ? "(?: .*)?" : "");
    });
    t._allow = new RegExp("^(?:the |a |an )?(?:" + parts.join("|") + ")$", "i");
    return t._allow;
  }


  var BLOCK_CAT = /ADULT|XXX|PORN|HANIME|HENTAI|ECCHI|EROTIC|HORROR|SLASHER|18\+|\+18|TV.?MA\b|GANGSTER|MAFIA|NC.?17/;
  var BLOCK_TITLE = /^(?:deadpool|logan|joker|suicide squad|brightburn|boys|invincible|attack on titan|shingeki no kyojin|berserk|chainsaw man|tokyo ghoul|hellsing|high school dxd|high school of the dead|dragon ball evolution|south park|family guy|rick and morty|grave of the fireflies)(?: |$)/;
  var BLOCK_WORDS = /\b(?:hentai|hanime|ecchi|porn|pornography|xxx|uncensored|erotic|gore|slasher)\b/;
  var CAM = /\b(?:hd)?cam(?:rip)?\b|\bhdts\b|\btelesync\b|\btelecine\b|\bdvdscr\b|\bpre.?dvd\b/i;
  var BLOCK_PLOT = /\b(?:graphic violence|graphic sex|sexual content|softcore|pornographic|dismemberment)\b/i;

  function catOf(it) { return typeof catById !== "undefined" && catById ? catById[it.t + ":" + it.c] : null; }
  function catText(c) { return c ? String(c.up || c.raw || c.title || "").toUpperCase() : ""; }

  function cert(v) {
    if (v == null || v === "") return 0;
    var s = String(v).toUpperCase().replace(/^\s+|\s+$/g, "").replace(/^(?:US|USA|MPAA|RATED)\s*[: -]\s*/, "");
    if (/^(?:G|PG|PG[ -]?13|TV[ -]?Y7?(?:[ -]?FV)?|TV[ -]?G|TV[ -]?PG|TV[ -]?14|U|12A?|0|6|7|8|10|11|12|13|FSK ?0|FSK ?6|FSK ?12)$/.test(s)) return 1;
    if (/^(?:R|NC[ -]?17|TV[ -]?MA|X|XXX|18\+?|\+18|15|16|17|18|21|FSK ?16|FSK ?18|MA|M|AO|ADULT)$/.test(s)) return -1;
    if (/\b(?:TV[ -]?MA|NC[ -]?17|18\+)/.test(s)) return -1;
    return 0;
  }
  function ageState(it) {
    var fs = [it.age, it.mpaa_rating, it.certification, it.content_rating, it.jkAge], ok = 0;
    for (var i = 0; i < fs.length; i++) {
      var v = cert(fs[i]);
      if (v < 0) return -1;
      if (v > 0) ok = 1;
    }
    return ok;
  }

  var memo = dict(), memoN = 0;
  function parsed(s) {
    s = String(s || "");
    if (memo[s]) return memo[s];
    if (memoN > 6000) { memo = dict(); memoN = 0; }
    var p = parse(s);
    memo[s] = p; memoN++;
    return p;
  }
  function language(it, p, c) {
    var cl = c ? classify([], c) : "";
    if (cl === "foreign") return "foreign";
    var l = it.jkLang || p.lang;
    if (l === "foreign") return l;
    if (l && l !== "en") return l;
    return cl || l || "";
  }

  // Ambiguous short titles must agree with a known release year when one is supplied.
  var YEARS = {
    "up":[2009], "soul":[2020], "coco":[2017], "brave":[2012], "big":[1988],
    "miracle":[2004], "gravity":[2013], "click":[2006], "cars":[2006], "sing":[2016],
    "rio":[2011], "bolt":[2008], "luca":[2021], "frozen":[2013], "hercules":[1997,2014],
    "aladdin":[1992,2019], "mulan":[1998,2020], "tarzan":[1999], "mummy":[1999],
    "arrow":[2012], "rush":[2013], "hancock":[2008], "f1":[2025], "dune":[2021],
    "avatar":[2009], "your name":[2016], "planes":[2013], "wish":[2023],
    "tangled":[2010], "robots":[2005], "bean":[1997], "hook":[1991], "holes":[2003],
    "hugo":[2011], "tron":[1982], "mask":[1994], "flash":[2014,2023],
    "batman":[1989,2004,2022], "robin hood":[1973,2010], "king kong":[1933,2005]
  };

  function analyze(it) {
    var c = catOf(it), p = parsed(it.n || it.name || ""), n = p.n, hits = dict(), found = [];
    function addHits(a) {
      if (!a) return;
      for (var j = 0; j < a.length; j++) if (!hits[a[j]]) { hits[a[j]] = 1; found.push(a[j]); }
    }
    addHits(exact[n]); addHits(prefixes[n]);
    var pos = n.indexOf(" ");
    while (pos > 0) { addHits(prefixes[n.slice(0, pos)]); pos = n.indexOf(" ", pos + 1); }
    var ys = YEARS[n], y = +it.y || 0;
    if (ys && y) {
      var ok = false;
      for (var k = 0; k < ys.length; k++) if (Math.abs(ys[k] - y) <= 1) ok = true;
      if (!ok) { hits = dict(); found = []; }
    }
    // Live-action One Piece remains an adventure show, but is not labelled Japanese anime.
    var liveOnePiece = n === "one piece" && it.t === "series" &&
      ((y >= 2023 && !/anim/i.test(String(it.genre || ""))) ||
       (!!it.genre && !/anim/i.test(String(it.genre)) && !/ANIME/.test(catText(c))));
    if (liveOnePiece) {
      for (var q = found.length - 1; q >= 0; q--) {
        if (JAKE_THEMES[found[q]].id.indexOf("jake_anime") === 0) { delete hits[found[q]]; found.splice(q, 1); }
      }
    }
    return { n: n, hits: hits, found: found, lang: language(it, p, c) };
  }

  function blocked(it, a) {
    if (!it || it.ad || it.is_adult == 1 || it.nas) return true;
    var c = catOf(it), n = a ? a.n : parsed(it.n || it.name || "").n;
    if (c && c.adult) return true;
    if (BLOCK_CAT.test(catText(c)) || /horror|hentai|ecchi|erotica/i.test(String(it.genre || ""))) return true;
    if (ageState(it) < 0 || BLOCK_TITLE.test(n) || BLOCK_WORDS.test(n) || it.jkUnsafe) return true;
    if (BLOCK_PLOT.test(String(it.plot || "").slice(0, 600))) return true;
    return false;
  }
  function visibleCat(c) {
    if (!c || c.adult || c.cam || c.fdub || BLOCK_CAT.test(catText(c))) return false;
    return typeof catVisibleV !== "function" || catVisibleV(c);
  }
  function allowedItem(it) {
    if (typeof itemOK === "function" && !itemOK(it)) return false;
    if (typeof rtDisliked === "function" && rtDisliked(it)) return false;
    var c = catOf(it);
    if (typeof catById !== "undefined" && (!c || !visibleCat(c))) return false;
    if (it.cam || it.jkCam || CAM.test(String(it.n || ""))) return false;
    if (!it.ic && !String(it.plot || "").trim()) return false;
    return true;
  }

  function match(t, it, prepared) {
    if (!it) return 0;
    if (it.t && t.types.indexOf(it.t === "movies" ? "m" : it.t === "series" ? "s" : "-") < 0) return 0;
    var a = prepared || analyze(it);
    if (a.lang === "foreign" || blocked(it, a)) return 0;
    var ti = JAKE_THEMES.indexOf(t), score = 0;
    if (a.hits[ti]) score = 4;
    else if (ageState(it) > 0) {
      // Additional titles need an explicit teen-safe certification, because catalogue movies
      // otherwise usually have neither a certification nor genre metadata.
      var text = String(it.genre || "") + " " + String(it.plot || "").slice(0, 500);
      var animeCat = /ANIME|MANGA|GHIBLI/.test(catText(catOf(it))) || /anime/i.test(String(it.genre || ""));
      if ((t.lang || t.id === "jake_anime" || t.id === "jake_ghibli") && !animeCat) return 0;
      if (t.kw.test(a.n)) score = 2;
      else if (t.kw.test(text)) score = 1.5;
    }
    if (!score) return 0;
    if (t.lang === "sub" && a.lang !== "sub" && a.lang !== "dual") return 0;
    if (t.lang === "dub" && a.lang !== "dub" && a.lang !== "dual" && a.lang !== "en") return 0;
    return score;
  }

  var JAKE_TS_SEED = {
    id: "jake-2027-01", re: /^jake$/i,
    gen: { "Animation & Anime":100, "Animation":95, "Anime":100, "Action & Adventure":90, "Action":80,
      "Adventure":85, "Comedy":80, "Sci-Fi & Fantasy":85, "Sci-Fi":75, "Science Fiction":75,
      "Fantasy":80, "Kids & Family":55, "Family":55, "Sport":65, "Sports":65 },
    titles: [], people: { "Hayao Miyazaki":2 },
    kw: [["\\bminecraft\\b|\\blego\\b",2], ["\\banime\\b|\\bshonen\\b|\\bninja",1.5],
      ["\\bvideo games?\\b|\\bgamer",1.3], ["\\bsuperheroes?\\b|\\bsuperhero\\b|\\bsuperpowers?\\b",1.2],
      ["\\bstudio ghibli\\b|\\bmiyazaki\\b",1.2], ["\\bdragons?\\b|\\bdinosaurs?\\b|\\brobots?\\b",0.8],
      ["\\bsoccer\\b|\\bvolleyball\\b|\\bhockey\\b|\\bbasketball\\b",0.7]],
    th: {}, pr: {}
  };
  function seed(title, type, year, genres, weight) {
    JAKE_TS_SEED.titles.push([title, type, year, 0, weight || 2, genres, []]);
  }
  seed("A Minecraft Movie","movies",2025,["Adventure","Animation"]);
  seed("Minecraft Story Mode","series",2015,["Adventure","Animation"]);
  seed("The LEGO Movie","movies",2014,["Animation","Comedy"]);
  seed("Naruto","series",2002,["Anime","Action"]);
  seed("Naruto Shippuden","series",2007,["Anime","Action"]);
  seed("Dragon Ball Z","series",1989,["Anime","Action"]);
  seed("Dragon Ball Super","series",2015,["Anime","Action"]);
  seed("One Piece","series",1999,["Anime","Adventure"]);
  seed("Demon Slayer: Kimetsu no Yaiba","series",2019,["Anime","Action"]);
  seed("My Hero Academia","series",2016,["Anime","Action"]);
  seed("Jujutsu Kaisen","series",2020,["Anime","Action"],1);
  seed("Pokemon","series",1997,["Anime","Adventure"]);
  seed("Spy x Family","series",2022,["Anime","Comedy"]);
  seed("Haikyu!!","series",2014,["Anime","Sports"],1);
  seed("Dr. Stone","series",2019,["Anime","Science Fiction"],1);
  seed("Mob Psycho 100","series",2016,["Anime","Comedy"],1);
  seed("Spirited Away","movies",2001,["Animation","Fantasy"]);
  seed("The Super Mario Bros. Movie","movies",2023,["Animation","Comedy"]);
  seed("Sonic the Hedgehog","movies",2020,["Action","Comedy"]);
  seed("Spider-Man: Into the Spider-Verse","movies",2018,["Animation","Action"]);
  seed("The Avengers","movies",2012,["Action","Adventure"],1);
  seed("Jurassic Park","movies",1993,["Adventure","Science Fiction"],1);
  JAKE_THEMES.forEach(function (t, ix) { JAKE_TS_SEED.th[t.id] = ix < 5 ? 1.4 : 1; });

  var seedIndex = dict();
  JAKE_TS_SEED.titles.forEach(function (t) { seedIndex[t[1] + ":" + key(t[0])] = t[4]; });
  var SEED_FR = /^(?:minecraft|naruto|dragon ball|dragonball|pokemon|one piece|demon slayer|my hero academia|sonic the hedgehog|super mario|spy x family)(?: |$)/;
  function seedWeight(it, a) {
    var n = a ? a.n : parsed(it.n || it.name || "").n;
    return seedIndex[it.t + ":" + n] || (SEED_FR.test(n) ? 1 : 0);
  }
  function applySeed() {
    if (!active() || typeof PD === "undefined" || !PD) return false;
    if (PD.tp && PD.tp.seed === JAKE_TS_SEED.id) return false;
    var S = JAKE_TS_SEED, tp = { gen:{}, pp:{}, tl:{}, tm:{}, th:{}, pr:{} }, k;
    for (k in S.gen) tp.gen[k] = S.gen[k];
    S.titles.forEach(function (t) {
      var nk = typeof tsNorm === "function" ? tsNorm(t[0]) : key(t[0]).replace(/ /g, "");
      tp.tl[t[1] + ":" + nk] = t[4];
      if (t[3]) tp.tm[t[1] + ":" + t[3]] = t[4];
    });
    for (k in S.people) tp.pp[typeof tsPerson === "function" ? tsPerson(k) : k.toLowerCase()] = S.people[k];
    for (k in S.th) tp.th[k] = S.th[k];
    tp.kw = S.kw.slice(); tp.seed = S.id;
    tp.v = typeof TS_VER !== "undefined" ? TS_VER : 2;
    tp.ts = Date.now();
    PD.tp = tp;
    if (typeof TSC !== "undefined" && TSC) TSC.v = null;
    if (typeof savePD === "function") savePD();
    return true;
  }
  function affinityForJake() {
    var a = {}, k;
    for (k in JAKE_TS_SEED.gen) a[k] = JAKE_TS_SEED.gen[k] / 10;
    if (typeof affinity === "function" && active()) {
      var learned = affinity();
      for (k in learned) a[k] = (a[k] || 0) + Math.max(0, learned[k] || 0) * 0.2;
    }
    return a;
  }

  /* Load only catalogue metadata, through the app's cached loadCat(), at most 3 at a time. */
  var queue = [], running = 0, pending = dict();
  function pump() {
    while (running < 3 && queue.length) {
      (function (job) {
        running++;
        var p;
        try { p = Promise.resolve(loadCat(job.c)); } catch (e) { p = Promise.resolve([]); }
        function done(l) {
          if (job.done) return;
          job.done = true; running--;
          delete pending[job.key];
          job.resolve(Array.isArray(l) ? l : []);
          pump();
        }
        p.then(done, function () { done([]); });
      })(queue.shift());
    }
  }
  function getCat(c) {
    var k = c.type + ":" + c.id;
    if (typeof cache !== "undefined" && cache[k]) return Promise.resolve(cache[k]);
    if (pending[k]) return pending[k];
    pending[k] = new Promise(function (resolve) { queue.push({ c:c, key:k, resolve:resolve }); });
    var out = pending[k];
    pump();
    return out;
  }

  function rankCat(c) {
    var u = catText(c), s = 0;
    if (/ANIMES?|MANGA|CRUNCHYROLL/.test(u)) s += 30;
    if (/ANIMATION|CARTOON|DREAMWORKS|PIXAR/.test(u)) s += 25;
    if (/KIDS|FAMILY/.test(u)) s += 15;
    if (/DISNEY|NETFLIX|TOP WATCH|MARVEL|\bDC\b/.test(u)) s += 12;
    if (/ACTION|ADVENTURE|SCI.?FI|SCIENCE FICTION/.test(u)) s += 8;
    if (/COMEDY|SPORT/.test(u)) s += 5;
    if (c.code === "EN") s += 4;
    if (/4K|UHD|DOLBY/.test(u)) s -= 18;
    if (/ROMANCE|DRAMA/.test(u)) s -= 10;
    return s;
  }
  function candidates(type) {
    var l = typeof cats !== "undefined" && cats[type] ? cats[type] : [];
    return l.filter(function (c) {
      return visibleCat(c) && !/DOCUMENTARY|DOCU|REPLAY|TURKISH|NORDIC/.test(catText(c));
    }).map(function (c, i) { return { c:c, s:rankCat(c), i:i }; })
      .sort(function (a,b) { return (b.s-a.s) || (a.i-b.i); })
      .map(function (x) { return x.c; });
  }
  function sources(t, type) {
    var all = candidates(type), out = [], seen = dict();
    function add(c) {
      var k = c.type + ":" + c.id;
      if (!seen[k]) { seen[k] = 1; out.push(c); }
    }
    if (t.lang === "sub") all.filter(function (c) {
      return /ANIME|MANGA/.test(catText(c)) && /SUB|JAPAN/.test(catText(c));
    }).slice(0,3).forEach(add);
    if (type === "movies" && (t.id === "jake_minecraft" || t.id === "jake_top")) {
      // In the local provider catalogue, A Minecraft Movie is filed under 2025 releases.
      var recent = all.filter(function (c) { return /MINECRAFT|2025/.test(catText(c)) && !/4K|UHD/.test(catText(c)); });
      recent.sort(function (a,b) {
        function p(c) { var u=catText(c); return /MINECRAFT/.test(u) ? 0 : /MOVIES 2025/.test(u) ? 1 : 2; }
        return p(a)-p(b);
      });
      recent.slice(0,1).forEach(add);
    }
    if (t.id === "jake_top") {
      [/ANIMES?|MANGA/, /ANIMATION|CARTOON/, /KIDS|DREAMWORKS/, /DISNEY/, /NETFLIX/, /ACTION/].forEach(function (re) {
        for (var j=0; j<all.length; j++) if (re.test(catText(all[j]))) { add(all[j]); break; }
      });
    } else {
      all.filter(function (c) { return t.src.test(catText(c)); }).slice(0,3).forEach(add);
      all.filter(function (c) {
        return (c.genres || []).some(function (g) { return t.g.indexOf(g) >= 0; });
      }).slice(0,2).forEach(add);
    }
    if (!out.length) all.slice(0,4).forEach(add);
    return out;
  }

  var loaded = { movies:dict(), series:dict() };
  var analysis = typeof WeakMap === "function" ? new WeakMap() : null;
  function info(it) {
    var c = catOf(it);
    if (analysis && analysis.has(it)) {
      var old = analysis.get(it);
      if (old.name === it.n && old.cat === c && old.age === it.age && old.genre === it.genre) return old.a;
    }
    var a = analyze(it);
    if (analysis) analysis.set(it, { name:it.n, cat:c, age:it.age, genre:it.genre, a:a });
    return a;
  }
  function loadMany(list) {
    return Promise.all(list.map(function (c) {
      return getCat(c).then(function (l) { loaded[c.type][c.id] = l || []; return l || []; });
    }));
  }
  function gathered(type) {
    var out = [], list = typeof cats !== "undefined" && cats[type] ? cats[type] : [];
    for (var i=0; i<list.length; i++) {
      var c=list[i];
      if (!visibleCat(c)) continue;
      var l = typeof cache !== "undefined" && cache[c.type+":"+c.id];
      if (!l) l=loaded[type][c.id];
      if (l) for (var j=0; j<l.length; j++) out.push(l[j]);
    }
    return out;
  }
  function copyScore(it) {
    var u=catText(catOf(it))+" "+String(it.n || "").toUpperCase();
    return (it.ic ? 4 : 0) - (/\b4K\b|UHD|2160P|DOLBY/.test(u) ? 3 : 0);
  }
  function franchise(n) {
    var words=n.split(" ");
    for (var len=Math.min(4,words.length); len>=1; len--) {
      var pre=words.slice(0,len).join(" ");
      if (prefixes[pre]) return pre;
    }
    return n;
  }

  function select(t, type, includeOther) {
    var items=gathered(type);
    if (includeOther) items=items.concat(gathered(type==="movies" ? "series" : "movies"));
    var by=dict(), list=[], seen=typeof dpSeen==="function" ? dpSeen() : {}, aff=affinityForJake();
    for (var i=0; i<items.length; i++) {
      var it=items[i];
      if (!it || (!includeOther && it.t && it.t!==type)) continue;
      var a=info(it), m=0;
      if (t.id==="jake_top") {
        if (a.found.length && a.lang!=="foreign" && !blocked(it,a)) m=4;
      } else m=match(t,it,a);
      if (m<1.2 || !allowedItem(it)) continue;
      var gs=typeof itemGenres==="function" ? itemGenres(it) : [], g=0;
      for (var j=0; j<gs.length; j++) {
        var off=typeof PD!=="undefined" && PD && PD.st && PD.st.v && PD.st.v.genresOff;
        if (!(off && off[gs[j]])) g+=aff[gs[j]] || 0;
      }
      var r=parseFloat(it.r)||0; if(r>10) r/=10;
      var ik=typeof itemKey==="function" ? itemKey(it) : it.t+":"+it.id;
      var liked=0;
      if(typeof rtGet==="function") { try { liked=rtGet(it)||0; } catch(e) {} }
      var score=2*m+Math.min(3,g/12)+seedWeight(it,a)*2.5+(r>0 ? Math.min(r,9.6)/5 : 0)+copyScore(it)*0.25+liked*2;
      if(seen[ik]) score-=5;
      if(it.t!==type) score-=3;
      if(t.id==="jake_top" && /^minecraft(?: |$)/.test(a.n)) score+=8;
    if(t.id==="jake_minecraft") {
        if(/minecraft/.test(a.n)) score+=12;
        else if(/\blego\b|ninjago/.test(a.n)) score+=6;
      }
      if(t.lang==="dub" && (a.lang==="dub" || a.lang==="dual")) score+=3;
      var k=it.t+":"+a.n, prev=by[k], o={it:it,s:score,n:a.n,k:k};
      if(!prev) { by[k]=o; list.push(o); }
      else if(copyScore(it)>copyScore(prev.it) || (copyScore(it)===copyScore(prev.it) && score>prev.s)) {
        list[list.indexOf(prev)]=o; by[k]=o;
      }
    }
    list.sort(function(a1,b1){return b1.s-a1.s;});
    var min=typeof TH_MIN!=="undefined" ? TH_MIN : 6;
    var max=Math.min(typeof TH_MAX!=="undefined" ? TH_MAX : 24,16);
    var out=[], later=[], counts=dict();
    list.forEach(function(o1){
      var f=franchise(o1.n);
      counts[f]=(counts[f]||0)+1;
      if(counts[f]<=3) { if(out.length<max) out.push(o1.it); }
      else later.push(o1.it);
    });
    for(var z=0; out.length<min && z<later.length; z++) out.push(later[z]);
    return out;
  }

  function loadRow(t,type) {
    if(!active()) return Promise.resolve([]);
    var owner=PF, ownerData=typeof PD!=="undefined" ? PD : null;
    var min=typeof TH_MIN!=="undefined" ? TH_MIN : 6;
    function same(){return active() && PF===owner && (typeof PD==="undefined" || PD===ownerData);}
    function finish(mixed){
      if(!same()) return [];
      var out=select(t,type,mixed);
      return out.length>=min ? out : [];
    }
    var first=sources(t,type), cross=t.id==="jake_minecraft";
    var initial=loadMany(first);
    if(cross && type==="series") {
      var movieSources=sources(t,"movies");
      initial=Promise.all([initial,loadMany(movieSources.slice(0,2))]).then(function(x){return x[0];});
    }
    return initial.then(function(){
      if(!same()) return [];
      var out=finish(cross);
      if(out.length) return out;
      var used=dict(), fallback=[];
      first.forEach(function(c){used[c.id]=1;});
      candidates(type).forEach(function(c){
        if(!used[c.id] && fallback.length<4 && !(typeof cache!=="undefined" && cache[c.type+":"+c.id])) fallback.push(c);
      });
      var other=type==="movies" ? "series" : "movies";
      return Promise.all([
        loadMany(fallback),
        cross ? loadMany(sources(t,other).slice(0,3)) : Promise.resolve([])
      ]).then(function(){return finish(cross);});
    }).then(function(out){return out||[];},function(){return [];});
  }

  var TOP={id:"jake_top",title:"Jake's Top Picks",types:"ms",g:["Animation & Anime"],src:/ANIM|KIDS|DISNEY/,kw:/minecraft|anime/i,list:""};

  function rows(type) {
    if(type!=="movies" && type!=="series") return [];
    var out=[], hidden=dict();
    try {
      if(typeof ccHides==="function") ccHides(type).forEach(function(h){hidden[h]=1;});
    } catch(e) {}
    if(typeof rowsLocal==="function") {
      rowsLocal(type).forEach(function(r){
        if(hidden["x:"+r.title] || hidden["cat:"+r.title]) return;
        out.push(r);
      });
    }
    var order=JAKE_THEMES.slice();
    if(type==="series") {
      var preferred=["jake_anime_dub","jake_anime_sub","jake_minecraft","jake_anime","jake_games"];
      order.sort(function(a,b){
        var ai=preferred.indexOf(a.id), bi=preferred.indexOf(b.id);
        if(ai<0) ai=100+JAKE_THEMES.indexOf(a);
        if(bi<0) bi=100+JAKE_THEMES.indexOf(b);
        return ai-bi;
      });
    }
    [TOP].concat(order).forEach(function(t,idx){
      if(t.types.indexOf(type==="movies" ? "m" : "s")<0) return;
      if(hidden["th:"+t.id] || hidden["cat:"+t.title]) return;
      var title=t.title;
      if(type==="series" && t.id==="jake_animated") title="Cartoons Jake Will Love";
      var sp={title:title,tag:"Jake",theme:t.id,noFloor:true,load:function(){return loadRow(t,type);}};
      if(idx===0) sp.hero=true;
      out.push(sp);
    });
    return out;
  }

  function safeRows(type) {
    try { applySeed(); } catch(e1) {}
    try { return rows(type); }
    catch(e2) { return typeof rowsLocal==="function" ? rowsLocal(type) : []; }
  }

  function install() {
    if(!W.NF_TIZEN24_BUILD || W.__nfJakeCurationInstalled) return;
    W.__nfJakeCurationInstalled=true;

    // Preserve language and certification metadata before the app cleans provider titles.
    if(typeof slim==="function") {
      var oldSlim=slim;
      slim=function(type,it,catId){
        var o=oldSlim.apply(this,arguments);
        if(o && it && (type==="movies" || type==="series")) {
          try {
            var raw=String(it.name||"");
            var c=typeof catById!=="undefined" ? catById[type+":"+catId] : null;
            if(/sub|dub|dual|eng|jp|jpn|jap|japan|vo|vf|fr|deutsch|^(?:[|\[( ]*)[a-z]{2,7}(?:[|\]) :\-])/i.test(raw) || /[\s_\-([](?:en|us|usa|ca|uk|ja)[\])]?$/i.test(raw)) {
              var pp0=parse(raw), lang=classify(pp0.tags,c);
              if(lang) o.jkLang=lang;
            }
            var age=it.age || it.mpaa_rating || it.certification || it.content_rating;
            if(age!=null && age!=="") o.jkAge=age;
            if(it.is_adult==1) o.ad=true;
            if(CAM.test(raw)) o.jkCam=1;
            if(BLOCK_WORDS.test(key(raw))) o.jkUnsafe=1;
          } catch(e) {}
        }
        return o;
      };
    }
    if(typeof curatedRows==="function") {
      var oldRows=curatedRows;
      curatedRows=function(type){
        if(active() && (type==="movies" || type==="series") && !(typeof V!=="undefined" && V && V.vpage && V.vpage.view===type)) return safeRows(type);
        return oldRows.apply(this,arguments);
      };
    }
    if(typeof specsFor==="function") {
      var oldSpecs=specsFor;
      specsFor=function(view){
        if(active() && (view==="movies" || view==="series")) {
          var page=typeof V!=="undefined" && V && V.vpage && V.vpage.view===view;
          var mode=typeof modeOf==="function" ? modeOf(view) : "curated";
          if(mode==="curated" && !page) return safeRows(view);
        }
        return oldSpecs.apply(this,arguments);
      };
    }
    if(typeof loadProfile==="function") {
      var oldLoad=loadProfile;
      loadProfile=function(){
        var r=oldLoad.apply(this,arguments);
        try { applySeed(); } catch(e) {}
        return r;
      };
    }
    if(typeof tsIsSeedTitle==="function") {
      var oldSeed=tsIsSeedTitle;
      tsIsSeedTitle=function(it){
        if(active() && it) {
          var w=seedWeight(it);
          if(w) return w;
        }
        return oldSeed.apply(this,arguments);
      };
    }
    try { applySeed(); } catch(e) {}
  }

  JAKE_THEMES.forEach(function(t){
    Object.defineProperty(t,"allow",{enumerable:true,configurable:true,get:function(){return allowRegex(t);}});
  });
  W.NFJakeCuration={
    active:active,themes:JAKE_THEMES,seed:JAKE_TS_SEED,rows:rows,
    parse:parse,normalize:titleKey,match:match,analyze:analyze,
    applySeed:applySeed,affinity:affinityForJake,install:install
  };
  W.JAKE_THEMES=JAKE_THEMES;
  W.JAKE_TS_SEED=JAKE_TS_SEED;
  if(W.NF_TIZEN24_BUILD) install();
})(typeof window!=="undefined" ? window : this);
