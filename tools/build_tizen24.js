#!/usr/bin/env node
/* Build Tizen 2.4 (Chrome 38 WebKit) compatible NickFlix app tree from app/
   - Transpiles all app/js/*.js to ES5 via Babel (@babel/preset-env chrome 38, sourceType: script)
   - Injects js/polyfills_t24.js first in index.html
   - Rewrites CSS for old WebKit (removes var(), display:grid, flex gap, backdrop-filter)
   - Adjusts config.xml for Tizen 2.4 (required_version="2.3", drops voicecontrol privilege)
   - Verifies every output JS file and inline script parses with acorn ecmaVersion: 5
*/
"use strict";
const fs = require("fs");
const path = require("path");
const { createRequire } = require("module");

const toolsReq = createRequire("/workspace/nf424/tizen24-tools/package.json");
const babel = toolsReq("@babel/core");
const presetEnv = toolsReq("@babel/preset-env");
const acorn = toolsReq("acorn");

const args = process.argv.slice(2);
function arg(name, def) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
}
const SRC = path.resolve(arg("--src", "/workspace/nf424/repo/app"));
const OUT = path.resolve(arg("--out", "/workspace/nf424/tizen24-app"));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

function walk(dir, rel = "") {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + "/" + ent.name : ent.name;
    if (ent.isDirectory()) out.push(...walk(path.join(dir, ent.name), r));
    else out.push(r);
  }
  return out;
}

function transformCss(css, filename) {
  // 4.37.1: never rewrite inside comments (4.37.0 ate the end of a comment in nf430_live.css)
  const comments = [];
  let s = css.replace(/\/\*[\s\S]*?\*\//g, (c) => { comments.push(c); return "/*__C" + (comments.length - 1) + "__*/"; });
  // 1. Replace CSS custom property var(--...) in keyframes with 0px fallback
  s = s.replace(/var\(--[^)]+\)/g, "0px");

  // 2. Replace the 2 display:grid layouts with flex-wrap 2-column fallbacks
  s = s.replace(
    /#nf-scrub\.sc-pz:not\(\.sc-on\)\s+\.n430-bp-grid\{[^}]*\}/g,
    "#nf-scrub.sc-pz:not(.sc-on) .n430-bp-grid{display:-webkit-flex;display:flex;-webkit-flex-wrap:wrap;flex-wrap:wrap}" +
    "#nf-scrub.sc-pz:not(.sc-on) .n430-bp-grid>div{width:48%;box-sizing:border-box;margin-right:2%;margin-bottom:10px}"
  );
  s = s.replace(
    /#nf-more\s+\.mi-ppl\{[^}]*\}/g,
    "#nf-more .mi-ppl{display:-webkit-flex;display:flex;-webkit-flex-wrap:wrap;flex-wrap:wrap;max-width:1600px;margin-bottom:30px}" +
    "#nf-more .mi-ppl>*{width:47%;box-sizing:border-box;margin-right:3%;margin-bottom:10px}"
  );

  // 3. Remove backdrop-filter
  s = s.replace(/(?:-webkit-)?backdrop-filter\s*:[^;\}]+;?/gi, "");

  // 4. Convert flex gap: ... into child margin rules
  const extraRules = [];
  s = s.replace(/([^{}@]+)\{([^{}]*)\}/g, (match, selRaw, body) => {
    const sel = selRaw.trim();
    if (!/(?:^|;|\s)(?:row-|column-)?gap\s*:/.test(body)) return match;
    const isCol = /flex-direction\s*:\s*column/i.test(body);
    const isWrap = /flex-wrap\s*:\s*wrap/i.test(body);
    let rowGap = null, colGap = null;
    const newBody = body.replace(/(^|;)\s*(row-|column-)?gap\s*:\s*([^;\}]+)(?=;|\s*$)/gi, (_, pre, kind, val) => {
      const parts = val.trim().split(/\s+/);
      if (kind && kind.toLowerCase() === "row-") rowGap = parts[0];
      else if (kind && kind.toLowerCase() === "column-") colGap = parts[0];
      else {
        rowGap = parts[0];
        colGap = parts[1] || parts[0];
      }
      return pre;
    });
    const sels = sel.split(",").map(x => x.trim()).filter(Boolean);
    if (isWrap) {
      const props = [];
      if (colGap) props.push("margin-right:" + colGap);
      if (rowGap) props.push("margin-bottom:" + rowGap);
      if (props.length) extraRules.push(sels.map(x => x + ">*").join(",") + "{" + props.join(";") + "}");
    } else if (isCol) {
      if (rowGap) extraRules.push(sels.map(x => x + ">*+*").join(",") + "{margin-top:" + rowGap + "}");
    } else {
      if (colGap) extraRules.push(sels.map(x => x + ">*+*").join(",") + "{margin-left:" + colGap + "}");
    }
    return selRaw + "{" + newBody.replace(/;;+/g, ";") + "}";
  });

  // 5. 4.37.1: Tizen 2.4 WebKit (r152340) only knows the 2012 flexbox syntax with -webkit- prefixes.
  //    Emit the prefixed declaration right before each standard one (standard kept for newer engines).
  const FLEXPROPS = ["flex-direction", "flex-wrap", "flex-flow", "flex-grow", "flex-shrink", "flex-basis", "flex",
    "align-items", "align-self", "align-content", "justify-content", "order"];
  s = s.replace(/([^{}]+)\{([^{}]*)\}/g, (match, sel, body) => {
    const decls = body.split(";");
    const out = [];
    for (let d of decls) {
      const m = d.match(/^(\s*)([-\w]+)\s*:\s*([\s\S]*)$/);
      if (!m) { out.push(d); continue; }
      const ws = m[1], prop = m[2].toLowerCase(), val = m[3].trim();
      if (prop === "display" && (val === "flex" || val === "inline-flex")) {
        out.push(ws + "display:-webkit-" + val);
      } else if (FLEXPROPS.indexOf(prop) >= 0) {
        out.push(ws + "-webkit-" + prop + ":" + val);
      } else if (prop === "inset") {
        const p = val.split(/\s+/);
        const t = p[0], r = p[1] || p[0], bt = p[2] || p[0], l = p[3] || r;
        out.push(ws + "top:" + t + ";right:" + r + ";bottom:" + bt + ";left:" + l);
        continue;
      }
      out.push(d);
    }
    return sel + "{" + out.join(";") + "}";
  });

  if (extraRules.length) {
    s += "\n/* Tizen 2.4 flex-gap margin fallbacks */\n" + extraRules.join("\n") + "\n";
  }
  // 6. 4.37.1: the gap fallback "#tabs>*+*{margin-left:10px}" outranks ".ptab{margin-left:auto}",
  //    which pulled the profile chip left, away from the clock. Restore the auto margin.
  s += "\n/* 4.37.1 Tizen 2.4: keep the profile chip right-aligned next to the clock */\n#tabs>.ptab{margin-left:auto}\n";
  s = s.replace(/\/\*__C(\d+)__\*\//g, (_, i) => comments[+i]);
  return s;
}

function transformConfigXml(xml) {
  let s = xml.replace(/required_version="[^"]+"/, 'required_version="2.3"').replace(/<tizen:profile\s+name="tv-samsung"\s*\/>/, '<tizen:profile name="tv"/>');
  s = s.replace(/\s*<tizen:privilege\s+name="http:\/\/developer\.samsung\.com\/privilege\/voicecontrol"\s*\/>\s*/g, "\n");
  return s;
}

function transformIndexHtml(html) {
  if (!html.includes("js/polyfills_t24.js")) {
    html = html.replace(
      "<head>",
      '<head>\n<script src="js/polyfills_t24.js"></script>'
    );
  }
  return html;
}

const files = walk(SRC);
let jsCount = 0, cssCount = 0, es5Failures = 0;

for (const rel of files) {
  if (rel === "js/config.js" || rel.startsWith("private") || rel === "deadch.json" || rel.endsWith(".log")) continue;
  const srcPath = path.join(SRC, rel);
  const dstPath = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(dstPath), { recursive: true });

  if (rel.startsWith("js/") && rel.endsWith(".js") && rel !== "js/config.example.js") {
    const code = fs.readFileSync(srcPath, "utf8");
    const res = babel.transformSync(code, {
      filename: rel,
      sourceType: "script",
      compact: false,
      comments: false,
      presets: [[presetEnv, { targets: { chrome: "38" }, modules: false }]],
    });
    const outCode = res.code;
    try {
      acorn.parse(outCode, { ecmaVersion: 5, sourceType: "script" });
    } catch (e) {
      console.error("ES5 CHECK FAILED:", rel, e.message);
      es5Failures++;
    }
    fs.writeFileSync(dstPath, outCode, "utf8");
    jsCount++;
  } else if (rel.startsWith("css/") && rel.endsWith(".css")) {
    const css = fs.readFileSync(srcPath, "utf8");
    fs.writeFileSync(dstPath, transformCss(css, rel), "utf8");
    cssCount++;
  } else if (rel === "config.xml") {
    const xml = fs.readFileSync(srcPath, "utf8");
    fs.writeFileSync(dstPath, transformConfigXml(xml), "utf8");
  } else if (rel === "index.html") {
    const html = transformIndexHtml(fs.readFileSync(srcPath, "utf8"));
    // Check inline scripts are ES5
    const inlineRe = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = inlineRe.exec(html)) !== null) {
      const body = m[1].trim();
      if (!body) continue;
      try {
        acorn.parse(body, { ecmaVersion: 5, sourceType: "script" });
      } catch (e) {
        console.error("ES5 INLINE SCRIPT FAILED:", e.message);
        es5Failures++;
      }
    }
    fs.writeFileSync(dstPath, html, "utf8");
  } else {
    fs.copyFileSync(srcPath, dstPath);
  }
}

console.log(JSON.stringify({ ok: es5Failures === 0, jsCount, cssCount, es5Failures, out: OUT }));
if (es5Failures > 0) process.exit(1);
