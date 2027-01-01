/**
 * TokiMenu — Holiday Roulette (Christmas, Lunar New Year, Galaxy).
 * Galaxy wall preview: ?sandbox=galaxy&closed=0&roulette=4&layout=row
 *
 * When Style Theme is Christmas and Holiday Roulette is On, all four
 * boards overlay a unified “Happy Holidays!” marquee at the top of every
 * Eastern minute. Three Fraunces Black Italic rows (Highlight / Secondary /
 * Special) scroll as one 4-board wall: top LTR, middle RTL, bottom LTR.
 * Toki Santa (boards 1+3) and Toki Rudolph (2+4) sit on the mascot plate.
 *
 * Sync (the Halloween stagger cannot happen here):
 *   Opacity and translateX are f(nowDate()) on every rAF — never a
 *   setTimeout that then runs a CSS animation on its own clock.
 *   nowDate() is Cloud Run nowMs + local offset (weather-widget). A late
 *   board joins at the current Eastern elapsed, so the wall seam stays
 *   aligned. Fade-in is simultaneous (no per-slot stagger). Font/art
 *   preload before the first paint; if the font is still loading, the
 *   overlay stays hidden and snaps on when ready.
 *
 * Overlay is a solid Main-color plate (Christmas green) plus CSS text and
 * a CSS-background mascot — never an <img>, so the food-image decoder
 * never sees it. While the plate is up, menu.js halts galaxy pan,
 * presentation, stripes, and soft-refresh (same hang as Closed Status).
 * The Stage stays painted during the fade-in. CSS hides it
 * (body.holiday-roulette-cover) only once the green is opaque, and shows
 * it again before the white lift so the return does not replay Punch-In.
 * The weather clock stays armed — roulette scroll is f(nowMs). Closed
 * Status still wins.
 *
 * Outlined Text (Style column P, default Off) swaps the Fraunces runs
 * for the flattened PDF phrase (assets/christmas/happy-holidays-outline.svg).
 * Each row clones the paths so currentColor is that row’s Highlight /
 * Secondary / Special. The dark ring stays #070607. Default is the live
 * type. ?outline=1/0 overrides the sheet for QA.
 *
 * Snow: halfway through the green scene, theme-white circles (Secondary,
 * Christmas cream — never pure #fff) start at the top and get denser.
 * Three canvases, one field across the 7680 wall: small behind the type,
 * medium between the type and the mascot, large in front. Positions are
 * f(elapsed) from the same nowMs clock. No shadow, no blur.
 *
 * Exit: the plate fades to that same theme white, holds, then the white
 * lifts and the menu plates show through. The stage is uncovered while
 * the overlay is still opaque (body.holiday-roulette-reveal is only a
 * snapshot flag). It does not fade the green plate away onto the black
 * stage, and resume does not Punch-In.
 *
 * Vertical: the PDF’s 9pt optical frames sit at -101 / 266 / 633. The
 * shipped 72pt Black Italic draws its ink higher, so those frames clip
 * the caps. CSS shifts that same 367px pitch down 88px and centers the
 * tight ink in the 1080 Stage.
 *
 * Fire Stick: each track is a few phrase copies (not a 50k-px run) and
 * translateX wraps inside one phrase. Eastern ms-into-minute caches the
 * timezone offset so the rAF does not build Intl every frame. Opacity is
 * written only while it is changing. Snow canvases are small bitmaps,
 * hidden until flakes exist, and skipped once the white veil covers them.
 * preview=all uses fewer flakes and smaller bitmaps.
 *
 * Sheet: Style and Theme Settings → Holiday Roulette (column O) and
 * Outlined Text (column P, default No). Menu Manager shows those rows
 * only when Theme is Christmas.
 *
 * QA on the Beta workbook (the theme override does not change the rest
 * of the sheet): ?beta&theme=Christmas&roulette=4
 *     ?roulette=1  on, once per Eastern minute (normal)
 *     ?roulette=2  on, every 30s. ?roulette=4 every 15s. The scene
 *                  length stays put; only the repeat divides.
 *     ?splash=1    play the scene once immediately. With roulette=2/4
 *                  the shortened clock keeps going after that play.
 *     ?splash=hold stay on the scene (Galaxy repeats its entrance over the sky)
 *     ?roulette=0  force off
 *     ?outline=1   flattened phrase + dark ring (overrides sheet)
 *     ?outline=0   force Fraunces type (sheet default is Off)
 */
(function (root) {
  "use strict";

  var TZ = "America/New_York";
  var FADE_IN_MS = 250;
  var HOLD_MS = 7000;
  // Green scene is the fade-in plus the hold. Snow starts halfway through
  // that scene, fills in before the end, then the exit is a fade to the
  // theme white (not a fade of the plate onto black).
  var SCENE_MS = FADE_IN_MS + HOLD_MS;
  var SNOW_START_MS = 3625;
  var SNOW_FULL_MS = 6800;
  var WHITE_IN_MS = 800;
  var WHITE_HOLD_MS = 200;
  var WHITE_OUT_MS = 500;
  var WHITE_AT = SCENE_MS;
  var WHITE_FULL = WHITE_AT + WHITE_IN_MS;
  var WHITE_LIFT = WHITE_FULL + WHITE_HOLD_MS;
  var END_MS = WHITE_LIFT + WHITE_OUT_MS;
  var BOARD_W = 1920;
  var WALL_W = 7680;
  var STAGE_H = 1080;
  var SPEED_PX_S = 192;
  var PHRASE = "Happy Holidays! ";
  var FONT_CSS = '900 italic 306px "Fraunces"';
  var OUTLINE_VER = "20261103hr7";
  var OUTLINE_URL = "assets/christmas/happy-holidays-outline.svg?v=" + OUTLINE_VER;
  var OUTLINE_W = 2574.16;
  var SVG_NS = "http://www.w3.org/2000/svg";

  var LAST_PAINT_KEY = "tokiLastPaint";
  var started = false;
  var overlay = null;
  var tracks = [];
  var mascotEl = null;
  var slot = 1;
  var sheetRoulette = false;
  var sheetOutline = false;
  var sheetChristmas = false;
  var frozenNow = null;
  var playing = false;
  var armTimer = 0;
  var rafId = 0;
  var lastMinuteKey = null;
  var phraseW = 0;
  var fontReady = false;
  var artReady = false;
  var preloaded = false;
  var haltOn = false;
  var easternFmt = null;
  var tzCacheAt = 0;
  var tzCacheOff = 0;
  var paintedOp = "";
  var paintedVis = "";
  var paintedVeil = "";
  var paintedPhase = "";
  var splashNowDone = false;
  var snowLayers = [];
  var whiteout = null;
  var themeWhite = "#FFF8F0";
  var revealOn = false;
  var coverOn = false;
  var outlineWanted = false;
  var outlineReady = false;
  var outlineFailed = false;
  var outlinePaths = [];
  var outlineViewBox = "120.6479 154.5286 2686.9862 330.4130";
  var lastSnowAmount = 0;
  var lastVeil = 0;
  var lastDrawn = [0, 0, 0];
  var frontWorld = [];

  // perBoard is how many flakes a 1920-wide screen shows at full density.
  // The sim is one 7680-wide field so a flake can cross the TV seam.
  // r is CSS px on the 1920×1080 stage. Speed is px/s. Drift is px/s.
  var SNOW_SPECS = [
    {
      name: "back",
      perBoard: 100,
      r0: 4,
      r1: 9,
      s0: 200,
      s1: 320,
      d0: -26,
      d1: 26,
      a0: 0.5,
      a1: 0.8,
      sway: 14,
      bw: 800,
      bh: 450,
    },
    {
      name: "mid",
      perBoard: 22,
      r0: 12,
      r1: 22,
      s0: 240,
      s1: 390,
      d0: -40,
      d1: 40,
      a0: 0.7,
      a1: 0.92,
      sway: 20,
      bw: 800,
      bh: 450,
    },
    {
      name: "front",
      perBoard: 6,
      r0: 26,
      r1: 40,
      s0: 150,
      s1: 260,
      d0: -56,
      d1: 56,
      a0: 0.84,
      a1: 0.97,
      sway: 28,
      bw: 960,
      bh: 540,
    },
  ];

  function $(id) {
    return document.getElementById(id);
  }

  function boardSlot() {
    var C = root.TOKI_CHRISTMAS;
    var cfg = root.TOKI_CONFIG;
    if (C && typeof C.layoutFromConfig === "function") {
      var n = C.layoutFromConfig(cfg);
      if (n >= 1 && n <= 4) return n;
    }
    var path = "";
    try {
      path = String(location.pathname || "");
    } catch (e) {
      path = "";
    }
    if (/index4/i.test(path)) return 4;
    if (/index3/i.test(path)) return 3;
    if (/index2/i.test(path)) return 2;
    return 1;
  }

  function query() {
    try {
      return new URLSearchParams(location.search);
    } catch (e) {
      return new URLSearchParams();
    }
  }

  function readFrozenNow() {
    try {
      var raw = query().get("splashAt") || query().get("wxNow") || query().get("hoursAt");
      if (!raw) return null;
      var d = new Date(raw);
      if (isNaN(d.getTime())) return null;
      return d;
    } catch (e) {
      return null;
    }
  }

  function readRouletteRaw() {
    try {
      var raw = query().get("roulette");
      if (raw == null || raw === "") return "";
      return String(raw).trim().toLowerCase();
    } catch (e) {
      return "";
    }
  }

  function readForceRoulette() {
    var raw = readRouletteRaw();
    if (!raw) return null;
    if (raw === "true" || raw === "yes" || raw === "on") return true;
    if (raw === "0" || raw === "false" || raw === "no" || raw === "off") return false;
    var n = Number(raw);
    if (isFinite(n) && n > 0) return true;
    return null;
  }

  // roulette=1 keeps the Eastern minute. roulette=2 plays every 30s,
  // roulette=4 every 15s. The scene length does not change.
  function lunarLoop() {
    return lunarOn && query().get("splash") === "loop";
  }

  function rouletteDivisor() {
    if (yearTheme && root.TOKI_STORE_CLOSED) return 2;
    if (lunarLoop() || (galaxyOn && newYearPreview() && query().get("splash") === "loop")) return 5;
    var n = Number(readRouletteRaw());
    if (!isFinite(n) || n <= 1) return 1;
    if (n > 60) n = 60;
    return n;
  }

  function slotPeriodMs() {
    return 60000 / rouletteDivisor();
  }

  function readSplashMode() {
    try {
      var raw = query().get("splash");
      if (raw == null || raw === "") return "";
      raw = String(raw).trim().toLowerCase();
      if (raw === "hold") return "hold";
      if (raw === "1" || raw === "true" || raw === "yes" || raw === "now" || raw === "on") {
        return "now";
      }
      if (raw === "0" || raw === "false" || raw === "no" || raw === "off") {
        return "off";
      }
    } catch (e) {}
    return "";
  }

  function readOutlineFlag() {
    try {
      var raw = query().get("outline");
      if (raw != null && raw !== "") {
        raw = String(raw).trim().toLowerCase();
        if (raw === "0" || raw === "false" || raw === "no" || raw === "off") return false;
        if (raw === "1" || raw === "true" || raw === "yes" || raw === "on") return true;
      }
    } catch (e) {}
    if (sheetOutline) return true;
    try {
      if (root.TOKI_HOLIDAY_OUTLINE) return true;
    } catch (e) {}
    var lp = readLastPaint();
    if (lp && lp.holidayOutline != null) return !!lp.holidayOutline;
    return false;
  }

  function nowDate() {
    if (lunarLoop()) return new Date();
    if (frozenNow) return frozenNow;
    // All four preview frames share one machine. Independent HTTP clock
    // samples can put a fast-moving letter on both sides of a seam.
    if (galaxyWall) return new Date();
    var wx = root.TOKI_WEATHER_WIDGET;
    if (wx && typeof wx.nowDate === "function") return wx.nowDate();
    return new Date();
  }

  function easternFormatter() {
    if (!easternFmt) {
      easternFmt = new Intl.DateTimeFormat("en-US", {
        timeZone: TZ,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      });
    }
    return easternFmt;
  }

  function easternParts(d) {
    var map = {};
    easternFormatter().formatToParts(d).forEach(function (p) {
      map[p.type] = p.value;
    });
    return {
      year: Number(map.year) || 0,
      month: Number(map.month) || 0,
      day: Number(map.day) || 0,
      hour: Number(map.hour) || 0,
      minute: Number(map.minute) || 0,
      second: Number(map.second) || 0,
    };
  }

  function minuteKey(d) {
    var p = easternParts(d);
    return p.year * 525600 + p.month * 44640 + p.day * 1440 + p.hour * 60 + p.minute;
  }

  // America/New_York offset is whole hours and changes only at DST.
  // Cache it so the scroll rAF does not call formatToParts every frame.
  function easternOffsetMs(d) {
    var t = d.getTime();
    if (tzCacheAt && Math.abs(t - tzCacheAt) < 30000) return tzCacheOff;
    var p = easternParts(d);
    var asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    var truncated = t - (t % 1000);
    tzCacheOff = asUTC - truncated;
    tzCacheAt = t;
    return tzCacheOff;
  }

  function msIntoMinute(d) {
    var ms = d.getTime() + easternOffsetMs(d);
    var m = ms % 60000;
    if (m < 0) m += 60000;
    return m;
  }

  // Same Eastern clock as the minute, folded into 60s/N. Every board
  // derives the slot from nowMs, so a late join still paints the shared phase.
  function msIntoSlot(d) {
    var period = slotPeriodMs();
    var m = msIntoMinute(d) % period;
    if (m < 0) m += period;
    return m;
  }

  function slotKey(d) {
    var period = slotPeriodMs();
    var idx = Math.floor(msIntoMinute(d) / period);
    return minuteKey(d) * 100 + idx;
  }

  function splashWindowMs() {
    return END_MS;
  }

  function hash01(i, salt) {
    var x = Math.imul(i + 1, 374761393) ^ Math.imul(salt + 1, 668265263);
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    x = x ^ (x >>> 16);
    return (x >>> 0) / 4294967295;
  }

  function isWallPreview() {
    try {
      if (query().get("preview") === "all") return true;
      if (document.body && document.body.classList.contains("preview-wall")) return true;
    } catch (e) {}
    return false;
  }

  function isPureWhite(raw) {
    var s = String(raw || "").replace(/\s+/g, "").toLowerCase();
    return (
      s === "#fff" ||
      s === "#ffffff" ||
      s === "white" ||
      s === "rgb(255,255,255)" ||
      s === "rgba(255,255,255,1)" ||
      s === "rgba(255,255,255,1.0)"
    );
  }

  function refreshThemeWhite() {
    var C = root.TOKI_CHRISTMAS;
    var fallback = (C && C.PALETTE && C.PALETTE.secondary) || "#FFF8F0";
    var raw = "";
    try {
      raw = getComputedStyle(document.documentElement).getPropertyValue("--secondary-color");
    } catch (e) {
      raw = "";
    }
    raw = String(raw || "").trim();
    if (!raw || isPureWhite(raw)) raw = fallback;
    themeWhite = raw;
    if (whiteout) whiteout.style.backgroundColor = themeWhite;
  }

  function smoothstep(u) {
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    return u * u * (3 - 2 * u);
  }

  function ensureSnow() {
    if (!overlay || snowLayers.length) return;
    var wall = isWallPreview();
    var countScale = wall ? 0.55 : 1;
    var resScale = wall ? 0.7 : 1;
    var rows = overlay.querySelector(".holiday-roulette-rows");
    var mascot = overlay.querySelector(".holiday-roulette-mascot");
    var i;
    for (i = 0; i < SNOW_SPECS.length; i++) {
      var spec = SNOW_SPECS[i];
      var canvas = document.createElement("canvas");
      canvas.className = "holiday-roulette-snow is-" + spec.name;
      canvas.setAttribute("aria-hidden", "true");
      var bw = Math.max(160, Math.round(spec.bw * resScale));
      var bh = Math.max(90, Math.round(spec.bh * resScale));
      canvas.width = bw;
      canvas.height = bh;
      var count = Math.max(4, Math.round(spec.perBoard * 4 * countScale));
      var list = [];
      var n;
      for (n = 0; n < count; n++) {
        var sizeT = hash01(n, i * 17 + 2);
        // Bias small-ward inside the class so a few larger ones read as variation.
        if (spec.name !== "front") sizeT = sizeT * sizeT;
        list.push({
          x0: ((n + hash01(n, i * 17 + 1)) / count) * WALL_W,
          r: spec.r0 + (spec.r1 - spec.r0) * sizeT,
          speed: spec.s0 + (spec.s1 - spec.s0) * hash01(n, i * 17 + 4),
          drift: spec.d0 + (spec.d1 - spec.d0) * hash01(n, i * 17 + 5),
          alpha: spec.a0 + (spec.a1 - spec.a0) * hash01(n, i * 17 + 6),
          sway: spec.sway * (0.55 + 0.9 * hash01(n, i * 17 + 8)),
          swayHz: 0.35 + 0.7 * hash01(n, i * 17 + 9),
          phase: hash01(n, i * 17 + 7) * Math.PI * 2,
          // Birth is shuffled, not tied to x0, so every board fills together.
          birthU: hash01(n, i * 17 + 11),
        });
      }
      snowLayers.push({
        spec: spec,
        canvas: canvas,
        ctx: canvas.getContext("2d"),
        flakes: list,
        visible: false,
      });
    }
    var back = snowLayers[0].canvas;
    var mid = snowLayers[1].canvas;
    var front = snowLayers[2].canvas;
    if (rows) overlay.insertBefore(back, rows);
    else overlay.appendChild(back);
    if (mascot) overlay.insertBefore(mid, mascot);
    else overlay.appendChild(mid);
    if (mascot && mascot.nextSibling) overlay.insertBefore(front, mascot.nextSibling);
    else overlay.appendChild(front);
    whiteout = overlay.querySelector(".holiday-roulette-whiteout");
    if (!whiteout) {
      whiteout = document.createElement("div");
      whiteout.className = "holiday-roulette-whiteout";
      whiteout.setAttribute("aria-hidden", "true");
    }
    overlay.appendChild(whiteout);
    refreshThemeWhite();
  }

  function hideSnow() {
    var i;
    for (i = 0; i < snowLayers.length; i++) {
      var layer = snowLayers[i];
      if (!layer.visible) continue;
      if (layer.ctx) layer.ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
      layer.canvas.style.visibility = "hidden";
      layer.visible = false;
    }
    lastDrawn = [0, 0, 0];
  }

  function flakeY(flake, age, loopAlways) {
    var loop = STAGE_H + flake.r * 2 + 48;
    var travel = flake.speed * (age / 1000);
    if (!loopAlways && travel < loop) return -flake.r - 12 + travel;
    var y = -flake.r - 12 + (travel % loop);
    return y;
  }

  function drawSnow(elapsed, mode) {
    if (!snowLayers.length) return;
    var hold = mode === "hold";
    if (!hold && elapsed < SNOW_START_MS) {
      lastSnowAmount = 0;
      hideSnow();
      return;
    }
    var span = SNOW_FULL_MS - SNOW_START_MS;
    var amount = 1;
    if (!hold) {
      amount = elapsed >= SNOW_FULL_MS ? 1 : (elapsed - SNOW_START_MS) / span;
      if (amount < 0) amount = 0;
    }
    lastSnowAmount = amount;
    var motionT = hold ? elapsed + 30000 : elapsed;
    var origin = (slot - 1) * BOARD_W;
    var li;
    frontWorld = [];
    for (li = 0; li < snowLayers.length; li++) {
      var layer = snowLayers[li];
      var ctx = layer.ctx;
      var canvas = layer.canvas;
      if (!ctx) continue;
      if (!layer.visible) {
        canvas.style.visibility = "visible";
        layer.visible = true;
      }
      var sx = canvas.width / BOARD_W;
      var sy = canvas.height / STAGE_H;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = themeWhite;
      var drawn = 0;
      var flakes = layer.flakes;
      var n;
      var isFront = layer.spec.name === "front";
      for (n = 0; n < flakes.length; n++) {
        var f = flakes[n];
        var age;
        if (hold) {
          age = motionT;
        } else {
          var bornAt = SNOW_START_MS + f.birthU * span;
          if (elapsed < bornAt) continue;
          age = elapsed - bornAt;
        }
        var world =
          f.x0 +
          f.drift * (motionT / 1000) +
          Math.sin(motionT / 1000 * f.swayHz + f.phase) * f.sway;
        world = wrapMod(world, WALL_W);
        if (isFront) frontWorld.push(Math.round(world * 10) / 10);
        var x = world - origin;
        if (x < -f.r) x += WALL_W;
        else if (x > BOARD_W + f.r) x -= WALL_W;
        if (x < -f.r || x > BOARD_W + f.r) continue;
        var y = flakeY(f, age, hold);
        if (y < -f.r || y > STAGE_H + f.r) continue;
        var fadeIn = hold ? 1 : Math.min(1, age / 420);
        if (fadeIn <= 0.01) continue;
        ctx.globalAlpha = f.alpha * fadeIn;
        ctx.beginPath();
        ctx.arc(x * sx, y * sy, Math.max(0.6, f.r * sx), 0, Math.PI * 2);
        ctx.fill();
        drawn += 1;
      }
      ctx.globalAlpha = 1;
      lastDrawn[li] = drawn;
    }
  }

  function readLastPaint() {
    try {
      var raw = localStorage.getItem(LAST_PAINT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function christmasOn() {
    var C = root.TOKI_CHRISTMAS;
    if (C && typeof C.urlThemeOverride === "function" && C.isChristmas(C.urlThemeOverride())) {
      return true;
    }
    if (document.body && document.body.classList.contains("theme-christmas")) {
      return true;
    }
    if (sheetChristmas) return true;
    var lp = readLastPaint();
    if (C && lp && C.isChristmas(lp.themeName)) return true;
    return false;
  }

  function rouletteOn() {
    var force = readForceRoulette();
    if (force != null) return force;
    if (sheetRoulette) return true;
    try {
      if (root.TOKI_HOLIDAY_ROULETTE) return true;
    } catch (e) {}
    var lp = readLastPaint();
    if (lp && lp.holidayRoulette != null) return !!lp.holidayRoulette;
    return false;
  }

  let lunarOn = false, lunarPanel, blockedMinute;
  const wishes = [
    ["Happy", "New Year!"],
    ["Wishing you", "prosperity", "and good", "fortune!"],
    ["May everything", "", "go your way!"],
    ["Wishing you", "", "good health!"],
    ["May the", "new year", "bring you many", "blessings!"],
    ["May wealth", "flow in", "like water", "this new year!"]
  ];

  function wishFor(minute) {
    // Shared six-minute bags. Even openers and odd closers keep boundaries distinct.
    const bag = wishes.map((_, i) => i);
    let seed = Math.floor(minute / bag.length);
    for (let i = bag.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = Math.floor(seed / 4294967296 * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    for (const end of [0, bag.length - 1]) {
      const j = bag.findIndex(n => n % 2 === end % 2);
      if (bag[end] % 2 !== end % 2) [bag[end], bag[j]] = [bag[j], bag[end]];
    }
    return wishes[bag[minute % bag.length]];
  }

  // Straight star links sampled in assets/olitoki-sheep.svg coordinates.
  function sheepConstellation() {
    const links = [
      // Left ear
      "138,334 138,278 143,239 151,202 162,168 176,137 192,109 210,83 229,60 250,40 282,20 313,13 342,17 367,31 386,51 397,75 398,97 394,119 384,141 371,165 357,193 344,225 333,262 326,306 326,344",
      // Right ear
      "489,344 491,327 498,287 508,250 522,214 539,181 558,151 579,125 601,102 625,83 649,68 685,59 718,65 746,82 766,107 775,134 772,156 762,178 747,202 728,229 707,261 687,300 673,334",
      // Fleece
      "59,572 50,598 55,623 35,647 27,676 31,705 48,730 38,766 42,799 59,826 84,844 89,876 106,903 132,923 166,931 184,960 210,975 245,977 270,1002 300,1011 337,1006 365,1025 402,1035 441,1036 479,1028 510,1010 546,1016 578,1008 606,984 640,983 669,968 691,938 723,930 750,910 768,881 774,848 800,827 815,797 819,763 810,730 826,704 829,674 821,644 802,620 805,595 795,569",
      // Face
      "164,682 178,653 185,621 217,600 235,560 268,556 295,540 317,513 351,524 384,520 414,500 444,520 477,524 513,511 548,540 591,542 611,578 648,597 659,635 687,661 687,675 691,693 697,731 697,766 691,798 680,828 665,855 645,880 622,902 595,920 566,936 534,948 500,957 464,963 428,964 394,963 361,958 329,950 299,938 270,924 244,907 220,888 199,865 182,840 169,813 160,784 156,752 157,718 164,682",
      // Left horn
      "277,418 264,393 246,372 225,356 201,344 174,337 146,336 118,341 90,352 65,368 45,388 29,409 19,433 12,457 10,481 12,504 18,526 28,545 42,561 60,572 86,581 112,581 135,574 155,560 170,541 178,516 178,487 173,471 165,458 155,449 143,444 131,442 119,444 108,449 98,457 92,468 89,486 94,499 104,505 114,505 123,497",
      // Right horn
      "575,418 587,393 605,372 626,356 651,344 677,337 705,336 733,341 762,352 786,368 807,388 822,409 833,433 839,457 841,481 839,504 833,526 823,545 809,561 792,572 765,581 739,581 716,574 696,560 681,541 673,516 674,487 679,471 686,458 697,449 708,444 721,442 733,444 744,449 753,457 760,468 762,486 757,499 748,505 737,505 729,497",
      // Fringe
      "179,491 197,472 223,468 240,432 278,418 271,400 259,381 286,361 317,357 340,335 375,337 400,320 430,316 460,325 484,346 513,341 537,350 557,373 577,373 593,382 581,400 574,418 609,433 625,468 654,472 673,491"
    ];
    return starFigure(links, ["299,732", "557,732"], 960, 540);
  }

  // Feedback 8 star maps in reference image coordinates (450px wide).
  function foodConstellation(board) {
    const [cx, cy, scale, outlines] = {
      2: [1350, 405, 2.05, [
        "64,220 79,205 100,195 104,187 122,177 146,167 173,155 223,132 250,121 267,116 286,114 306,117 342,134 362,144 369,154 384,169 394,185 393,254 348,277 317,293 291,306 252,325 223,340 198,354 166,354 143,347 108,327 65,303 65,268 64,220",
        "64,220 93,238 138,265 166,283 195,281 224,268 252,252 289,236 317,224 344,211 394,185",
        "166,283 166,354",
        "146,167 242,222 252,252 252,325",
        "223,132 270,158 317,187 317,224 317,293",
        "100,195 105,209 132,224 164,241 199,242 224,231 242,222",
        "100,195 100,222 133,243 164,259 199,260 224,249 247,238",
        "164,241 164,259", "199,242 199,260",
        "317,187 342,175 364,162 369,154 369,180 342,194 317,206"
      ]],
      3: [640, 480, 2.28, [
        "134,58 154,61 179,65 207,69 249,75 274,78 298,81 322,84 325,109 327,127 319,123 309,130 287,127 270,124 246,121 224,118 200,115 174,111 163,109 144,106 128,102 128,93 132,72 134,58",
        "179,65 177,85 174,111 166,132 162,150 158,171 153,197 150,236 150,280 150,320 170,324 200,331 230,337 254,341 254,303 254,256 259,199 265,169 270,144 270,124 272,104 274,78",
        "162,150 200,157 231,163 265,169",
        "176,203 202,208 229,213", "184,225 218,231",
        "135,104 131,117 126,138 119,167 113,191 112,223 112,254 112,294 112,330 112,354 133,358 159,363 184,369 210,375 261,387 285,392 306,374 326,357 345,341 345,318 345,279 345,248 345,223 345,189 340,176 333,156 326,138 319,123 322,84",
        "322,84 314,109 309,130 305,151 301,171 295,199 285,240 285,267 285,302 285,328 285,363 285,392",
        "285,240 305,222 326,204 345,189","305,222 306,269 307,299 299,341 285,392","307,299 345,341"
      ]],
      4: [1340, 393, 1.52, [
        "38,145 60,136 87,129 116,121 148,112 180,104 212,95 243,87 273,79 290,75 304,82 325,94 347,107 369,121 392,134 417,151 413,178 408,217 404,253 399,286 364,299 329,312 293,325 255,339 219,353 178,368 143,345 112,323 84,302 55,282 51,251 47,214 42,177 38,145",
        "38,145 64,162 88,178 112,194 137,209 163,231 198,220 238,208 282,194 320,182 359,169 392,158 417,151",
        "38,145 92,150 127,153 167,155 197,146 227,138 260,129 283,122 312,128 343,135 379,143 417,151",
        "137,209 156,175 167,155","283,122 304,82",
        "163,231 167,279 171,320 178,368 190,338 204,304 217,272 233,233 204,234 163,231",
        "417,151 354,192 369,224 383,252 399,286"
      ]]
    }[board];
    const links = outlines.map(line => line.split(" ").map(pair => {
      const [x, y] = pair.split(",");
      return [Math.round((x - 225) * scale), Math.round((y - 225) * scale)];
    }).join(" "));
    return starFigure(links, [], cx, cy, true);
  }

  function starFigure(links, details, cx, cy, food = false) {
    const dots = new Set(links.join(" ").split(" "));
    const lines = links.map(points => '<polyline points="' + points + '"/>').join("");
    const stars = [...dots, ...details].map(point => {
      const [x,y] = point.split(",");
      return `<circle cx="${x}" cy="${y}" r="${food ? 3.25 : 2.5}"/>`;
    }).join("");
    return `<svg style="position:absolute;left:${cx-960}px;top:${cy-475}px;width:1920px;height:950px" viewBox="${food ? "-960 -475 1920 950" : "0 0 851 1046"}" fill="currentColor">
      <g fill="none" stroke="currentColor" stroke-width="${food ? 1.4 : 1.25}" opacity=".55">${lines}</g>${stars}</svg>`;
  }

  function startLunar(elapsed, mode) {
    const panel = lunarPanel = document.createElement("div");
    panel.className = "lunar-trace";
    const track = document.getElementById("bg-pattern-track");
    track.insertBefore(panel, track.querySelector(".lunar-gallery"));
    document.body.classList.add("lunar-wish");
    overlay.classList.add("lunar-playing");
    const period = parseFloat(track.style.getPropertyValue("--sky-period"));
    const drift = track.style.animationPlayState === "running" && period ? 1920 / period : 0;
    const lines = wishFor(Math.floor(nowDate().getTime() / (lunarLoop() ? 12000 : 60000)));
    const message = lines.filter(Boolean).join(" ");
    const offset = (slot - 1) * 1920;
    const copy = document.createElement("div");
    panel.innerHTML = (slot === 1 ? sheepConstellation() : foodConstellation(slot)) +
      `<svg width="0" height="0"><path d="M0 440 Q3840 -190 7680 440"/></svg>
       <div class="lunar-flight" style="left:${-offset}px;width:1920px"><i></i></div>`;
    const spark = panel.querySelector("i");
    const path = panel.querySelector("path");
    const length = path.getTotalLength();
    copy.style.cssText = `position:absolute;top:0;left:${-offset}px;width:7680px;height:1080px;display:grid;place-items:center;text-shadow:0 0 8px #060e24,0 6px 16px #060e24;white-space:nowrap`;
    copy.textContent = message;
    copy.style.fontSize = Math.min(820, 12900/message.length) + "px";
    copy.className = "lunar-copy";
    overlay.appendChild(copy);
    panel.paint = ms => {
      const t = mode === "hold" ? 3000 : ms;
      const figure = panel.firstElementChild;
      figure.style.transform = `translate3d(${-drift*t/1000}px,0,0)`;
      figure.style.opacity = Math.max(0, Math.min(1, (t-1000)/1800));
      if (!panel.spent) {
        const progress = Math.max(0, Math.min(1,(t-150)/2800));
        const p = path.getPointAtLength(progress*length);
        const behind = path.getPointAtLength(Math.max(0, progress*length-16));
        const angle = Math.atan2(behind.y-p.y, behind.x-p.x);
        spark.style.transform = `translate(${p.x}px,${p.y}px) rotate(${angle}rad)`;
        spark.style.opacity = Math.min(1,progress*8,(1-progress)*8);
        panel.spent = progress === 1;
      }
      copy.style.opacity = Math.max(0,Math.min(1,(t-1050)/200,(7850-t)/600));
      const opacity = Math.max(0,Math.min(1,t/650,(END_MS-t)/900));
      panel.style.opacity = opacity;
      overlay.style.visibility = "visible";
      overlay.style.opacity = opacity;
      document.body.style.setProperty("--menu-visibility", 1-opacity);
    };
  }

  // Galaxy Welcome Splash.pdf, pages 2–3 and 5–6. Gold is outline only.
  let galaxyOn = false, galaxyWall = false, welcome;
  const welcomeColors = ["#000", "var(--secondary-color)", "var(--highlight)"];
  const welcomeGlyphs = 17; // Includes the exclamation point.
  const lockStep = 21; // A multiple of three so W lands on black first.

  function welcomeStep(ms) {
    // Integrate 8 → 5 steps/s over 3s, then hold 5. Use the shared scene
    // clock so a late board joins the chase without replaying missed steps.
    const seconds = ms / 1000;
    const lead = Math.min(seconds, 3);
    return Math.min(lockStep + welcomeGlyphs - 1,
      Math.floor(5 * seconds + lead * (3 - lead / 2)));
  }

  // The regular Galaxy rotation always plays Welcome. Preview the separate
  // New Year scene with ?sandbox=galaxy&galaxyMessage=2027&roulette=1&splash=loop.
  let yearTheme = false;
  function newYearPreview() {
    if (yearTheme) return true;
    return query().get("sandbox") === "galaxy" && query().get("galaxyMessage") === "2027";
  }

  function createNewYear() {
    const panel = document.createElement("div");
    panel.className = "galaxy-welcome";
    const backgrounds = ["#fff", "#26bbcb", "#000", "#ffb703"];
    panel.style.backgroundColor = backgrounds[slot - 1];
    // New Year 2027 Splash.ai includes bezel gaps. Repeat the first full
    // phrase at its Illustrator spacing on the continuous wall.
    const pitch = 3538.28;
    const offset = (slot - 1) * BOARD_W;
    function layer(viewBox, width, height, top, left) {
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("viewBox", viewBox);
      svg.setAttribute("width", width);
      svg.setAttribute("height", height);
      svg.style.top = top + "px";
      svg.style.left = left + "px";
      panel.appendChild(svg);
      return svg;
    }
    function add(svg, id, fill) {
      const use = document.createElementNS(SVG_NS, "use");
      use.setAttribute("href", "assets/bgs/Galaxy/new-year.svg?v=20261222ai#" + id);
      use.setAttribute("fill", fill);
      svg.appendChild(use);
    }
    const rows = [];
    const outline = slot === 3 ? "#fff" : "#000";
    [5.62, 390.62, 772.4].forEach((top, i) => {
      const svg = layer("3050 149 3538.28 345", pitch, 345, top, 0);
      add(svg, "edge", outline);
      // Lay out a continuous strip for the complete finite roulette. A
      // modulo wrap previously moved both large SVG layers by a whole pitch
      // during the digit descent (especially on board 3). Keep the same wall
      // phase, but let each tile travel monotonically instead.
      const origin = [-643, -172, -567][i] - offset;
      const initial = origin - Math.ceil(origin / pitch) * pitch;
      const direction = i === 1 ? -1 : 1;
      const tiles = [svg, svg.cloneNode(true), svg.cloneNode(true)];
      for (const copy of tiles.slice(1)) panel.appendChild(copy);
      rows.push({ initial, direction, tiles });
    });
    const digit = layer("0 0 1920 1080", 1920, 1080, 0, 0);
    const shape = slot === 3 ? 1 : slot;
    add(digit, "digit" + shape, ["#26bbcb", "#000", "#ffb703", "#fff"][slot - 1]);
    add(digit, "rim" + shape, slot === 2 ? "#fff" : outline);
    overlay.appendChild(panel);

    let lastDigitY;
    function paint(ms, mode) {
      const hold = mode === "hold";
      // The production sequence lasts less than one 10s phrase period. Only
      // the indefinite QA hold loops; the actual roulette never jumps a tile.
      const phase = hold ? ms % 10000 : ms;
      for (const { initial, direction, tiles } of rows) {
        const x = initial + direction * phase * pitch / 10000;
        const first = direction > 0 ? -1 : 0;
        for (let j = 0; j < tiles.length; j++) {
          tiles[j].style.transform = "translate3d(" + (x + (first + j) * pitch) + "px,0,0)";
        }
      }
      // Compute the stepped descent from wall time so late boards join in place.
      const start = 300 + (slot - 1) * 950;
      const landed = hold ? 1 : Math.floor(Math.max(0, Math.min(1, (ms - start) / 800)) * 10) / 10;
      const exit = hold ? 0 : Math.max(0, (ms - END_MS + 1100) / 950);
      const y = (landed - 1 + exit * exit) * STAGE_H;
      if (lastDigitY !== y) {
        digit.style.transform = "translate3d(0," + y + "px,0)";
        lastDigitY = y;
      }
      const opacity = hold ? 1 : Math.max(0, Math.min(1, ms / FADE_IN_MS, (END_MS - ms) / 900));
      overlay.style.opacity = opacity;
      overlay.style.visibility = "visible";
      setCover(opacity === 1);
    }
    return { panel, paint };
  }

  function createWelcome() {
    const panel = document.createElement("div");
    panel.className = "galaxy-welcome";
    const sky = document.createElement("div");
    sky.className = "welcome-sky";
    panel.appendChild(sky);
    const artwork = document.createElement("div");
    artwork.className = "welcome-art";
    panel.appendChild(artwork);
    // Page 5 includes physical gaps between screens. Center the 3319px
    // outline on the continuous wall and retain the PDF's stagger and crop.
    const scale = 3318.9 / 4231.06;
    const pitch = 3376;
    const restingX = (WALL_W - 3318.9) / 2;
    const offset = (slot - 1) * BOARD_W;
    function lettering(top, layer) {
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("viewBox", "0 0 4232 347");
      svg.setAttribute("width", 4232 * scale);
      svg.setAttribute("height", 347 * scale);
      svg.style.top = top + "px";
      const use = document.createElementNS(SVG_NS, "use");
      use.setAttribute("href", "assets/bgs/Galaxy/welcome.svg?v=20261221welcome4#" + layer);
      svg.appendChild(use);
      artwork.appendChild(svg);
      return svg;
    }
    // The constellation crosses the colored ink, underneath every outline.
    const face = lettering(411.02, "fill");
    face.classList.add("welcome-face");
    const ink = face.firstChild;
    let lastStep = -1, lastChange = -Infinity;
    function colorLetters(ms) {
      const step = welcomeStep(ms);
      if (step === lastStep) return;
      // A dropped frame can put two boundaries close together. Keep at
      // least 1/14 second between changes even when catching up.
      if (ms >= lastChange && ms - lastChange < 1000 / 14) return;
      // From 3.3s onward each black beat locks the next glyph. By 6.5s
      // the whole phrase is black. A new loop repaints every glyph.
      const start = step > lastStep ? Math.max(0, lastStep - lockStep + 1) : 0;
      for (let i = start; i < welcomeGlyphs; i++) {
        const color = step >= lockStep + i ? 0 : (i + 3 - step % 3) % 3;
        ink.style.setProperty("--ink-" + i, welcomeColors[color]);
      }
      lastStep = step;
      lastChange = ms;
    }
    const stars = document.createElement("div");
    stars.className = "welcome-stars";
    stars.style.backgroundImage = "url(assets/bgs/Galaxy/welcome-" + slot + ".webp)";
    artwork.appendChild(stars);
    const rows = [-151.66, 134.37, 411.02, 685.56, 963.59].map(top =>
      [lettering(top, "shadow"), lettering(top, "shadow")]);
    overlay.appendChild(panel);

    function move(el, x, extra = "") {
      el.style.transform = "translate3d(" + x.toFixed(3) + "px,0,0)" + extra;
    }
    function row(index, origin) {
      const local = origin - offset;
      const first = Math.floor(-local / pitch);
      for (let k = first; k <= first + 1; k++) {
        const el = rows[index][k & 1];
        if (index === 2) el.classList.toggle("welcome-gold", k === 0);
        move(el, local + k * pitch);
      }
    }
    function paint(ms, mode) {
      const hold = mode === "hold";
      // Held previews repeat on a common ten-second clock. Only the artwork
      // fades between passes, so the menu stays covered and the sky keeps moving.
      const duration = hold ? 10000 : END_MS;
      if (hold) ms %= duration;
      const u = 1 - ms / duration;
      // Cubic Bézier (.12, 1, .45333…, 1). Its time axis reduces to
      // x = .36t + .64t². Invert it for a quick launch and a 6.6s ease
      // into the 37.5 px/s crawl, still crossing the wall center at 7s.
      const x = Math.min(1, ms / 6600);
      const t = (Math.sqrt(.36 ** 2 + 2.56 * x) - .36) / 1.28;
      const travel = .958 * (1 - t) ** 3 + .006 * ((7000 - ms) / 1000);
      const center = restingX + 6250 * travel;
      colorLetters(ms);
      row(0, restingX + 7.59 + 4100 * travel);
      row(1, restingX - 310.87 - 4800 * travel);
      row(2, center);
      row(3, restingX - 310.87 - 5550 * travel);
      row(4, restingX + 21.96 + 4650 * travel);
      move(face, center - offset);
      move(stars, (slot % 2 ? 1 : -1) * (110 * u ** 3 + 60 * u), " rotate(var(--tilt))");
      const pan = hold ? .5 - .5 * Math.cos(2 * Math.PI * u) : u;
      sky.style.transform = "translateY(" + (slot % 2 ? 1 : -1) * 90 * pan + "px)";
      const opacity = Math.max(0, Math.min(1, ms / FADE_IN_MS, (duration - ms) / 650));
      if (hold) artwork.style.opacity = opacity;
      overlay.style.opacity = hold ? 1 : opacity;
      overlay.style.visibility = "visible";
      setCover(hold || opacity === 1);
    }
    return { panel, paint };
  }

  function enabled() {
    if (readSplashMode() === "off") return false;
    if (root.TOKI_STORE_CLOSED) return yearTheme && readForceRoulette() !== false;
    if (galaxyOn) return readForceRoulette() ?? sheetRoulette;
    // A cached Christmas paint must not start the wrong one-shot before Style arrives.
    if (query().get("sandbox") === "galaxy") return false;
    return (lunarOn || christmasOn()) && rouletteOn();
  }

  function ensureOverlay() {
    var stage = $("stage");
    if (!stage) return null;
    overlay = $("holiday-roulette");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "holiday-roulette";
      overlay.hidden = true;
      overlay.setAttribute("aria-hidden", "true");
      overlay.setAttribute("role", "img");
      overlay.setAttribute("aria-label", "Holiday roulette");
      var rows = document.createElement("div");
      rows.className = "holiday-roulette-rows";
      var dirs = ["ltr", "rtl", "ltr"];
      var kinds = ["top", "mid", "bot"];
      var i;
      tracks = [];
      for (i = 0; i < 3; i++) {
        var row = document.createElement("div");
        row.className = "holiday-roulette-row is-" + kinds[i];
        row.setAttribute("data-dir", dirs[i]);
        var track = document.createElement("div");
        track.className = "holiday-roulette-track";
        var run = document.createElement("span");
        run.className = "holiday-roulette-run";
        run.textContent = PHRASE.repeat(4);
        run.setAttribute("data-n", "4");
        track.appendChild(run);
        row.appendChild(track);
        rows.appendChild(row);
        tracks.push({ el: track, dir: dirs[i] });
      }
      mascotEl = document.createElement("div");
      mascotEl.className = "holiday-roulette-mascot";
      mascotEl.setAttribute("aria-hidden", "true");
      overlay.appendChild(rows);
      overlay.appendChild(mascotEl);
      stage.appendChild(overlay);
    } else if (!tracks.length) {
      var found = overlay.querySelectorAll(".holiday-roulette-track");
      tracks = [];
      var d;
      for (d = 0; d < found.length; d++) {
        tracks.push({
          el: found[d],
          dir: found[d].parentNode.getAttribute("data-dir") || (d === 1 ? "rtl" : "ltr"),
        });
      }
      mascotEl = overlay.querySelector(".holiday-roulette-mascot");
    }
    overlay.setAttribute("data-board", String(slot));
    ensureSnow();
    return overlay;
  }

  function applyMascot() {
    var C = root.TOKI_CHRISTMAS;
    if (!mascotEl || !C) return;
    var src = C.mascotUrl(slot);
    var label = C.mascotLabel(slot);
    mascotEl.style.backgroundImage = "url(" + JSON.stringify(src) + ")";
    overlay.setAttribute("aria-label", "Holiday roulette " + label);
    overlay.setAttribute("data-mascot", label);
  }

  function trackRun(track) {
    var run = track.querySelector(".holiday-roulette-run");
    if (run) return run;
    var probe = track.querySelector(".holiday-roulette-probe");
    run = document.createElement("span");
    run.className = "holiday-roulette-run";
    run.textContent = PHRASE.repeat(4);
    run.setAttribute("data-n", "4");
    track.textContent = "";
    track.appendChild(run);
    if (probe) track.appendChild(probe);
    return run;
  }

  // One board shows 1920px. translateX wraps inside a phrase, so the track
  // only needs one phrase plus one board, plus a spare copy.
  function copiesNeeded() {
    var w = phraseW;
    if (!w || w < 32) return 4;
    var n = Math.ceil((w + BOARD_W) / w) + 1;
    if (n < 3) n = 3;
    if (n > 8) n = 8;
    return n;
  }

  function useOutline() {
    return outlineWanted && outlineReady && outlinePaths.length >= 2;
  }

  function makeOutlineTile() {
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "holiday-roulette-outline");
    svg.setAttribute("viewBox", outlineViewBox);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    var i;
    for (i = 0; i < outlinePaths.length; i++) {
      svg.appendChild(document.importNode(outlinePaths[i], true));
    }
    return svg;
  }

  function fillOutlineRun(run, n) {
    var have = run.querySelectorAll(".holiday-roulette-outline").length;
    if (
      run.classList.contains("is-outline") &&
      run.getAttribute("data-n") === String(n) &&
      have === n
    ) {
      return;
    }
    run.textContent = "";
    run.classList.add("is-outline");
    var i;
    for (i = 0; i < n; i++) run.appendChild(makeOutlineTile());
    run.setAttribute("data-n", String(n));
  }

  function fillTextRun(run, n) {
    if (run.classList.contains("is-outline") || run.querySelector(".holiday-roulette-outline")) {
      run.classList.remove("is-outline");
      run.textContent = "";
      run.removeAttribute("data-n");
    }
    if (run.getAttribute("data-n") === String(n)) return;
    run.textContent = PHRASE.repeat(n);
    run.setAttribute("data-n", String(n));
  }

  function fitCopies() {
    if (!tracks.length) return 0;
    var n = copiesNeeded();
    var outlined = useOutline();
    var i;
    for (i = 0; i < tracks.length; i++) {
      var run = trackRun(tracks[i].el);
      if (outlined) fillOutlineRun(run, n);
      else fillTextRun(run, n);
    }
    return n;
  }

  function stageScaleWidth(px) {
    var stage = $("stage");
    var stageW = stage ? stage.getBoundingClientRect().width : 0;
    if (stageW > 0 && BOARD_W > 0) return px * (BOARD_W / stageW);
    return px;
  }

  function measurePhrase() {
    if (!overlay || !tracks.length) return 0;
    if (useOutline()) {
      var tile = tracks[0].el.querySelector(".holiday-roulette-outline");
      var tw = tile ? tile.getBoundingClientRect().width : 0;
      if (tw > 0) tw = stageScaleWidth(tw);
      if (!isFinite(tw) || tw < 32) return OUTLINE_W;
      return tw;
    }
    var track = tracks[0].el;
    var probe = track.querySelector(".holiday-roulette-probe");
    if (!probe) {
      probe = document.createElement("span");
      probe.className = "holiday-roulette-probe";
      probe.textContent = PHRASE;
      track.appendChild(probe);
    }
    var w = stageScaleWidth(probe.getBoundingClientRect().width);
    if (!isFinite(w) || w < 32) return 0;
    return w;
  }

  function loadOutline() {
    if (!readOutlineFlag()) {
      outlineWanted = false;
      return Promise.resolve();
    }
    outlineWanted = true;
    if (outlineReady || outlineFailed) return Promise.resolve();
    return fetch(OUTLINE_URL)
      .then(function (res) {
        if (!res.ok) throw new Error("outline");
        return res.text();
      })
      .then(function (text) {
        var doc = new DOMParser().parseFromString(text, "image/svg+xml");
        var paths = doc.querySelectorAll("path");
        var svg = doc.querySelector("svg");
        if (svg && svg.getAttribute("viewBox")) outlineViewBox = svg.getAttribute("viewBox");
        outlinePaths = [];
        var i;
        for (i = 0; i < paths.length; i++) outlinePaths.push(paths[i]);
        if (outlinePaths.length < 2) throw new Error("outline paths");
        outlineReady = true;
      })
      .catch(function () {
        outlineFailed = true;
        outlineWanted = false;
      });
  }

  function loadFont() {
    if (fontReady) return Promise.resolve();
    var fonts = document.fonts;
    if (!fonts || typeof fonts.load !== "function") {
      fontReady = true;
      return Promise.resolve();
    }
    return fonts
      .load(FONT_CSS)
      .then(function () {
        fontReady = true;
      })
      .catch(function () {
        fontReady = true;
      });
  }

  function preloadArt() {
    if (preloaded) return Promise.resolve();
    preloaded = true;
    var C = root.TOKI_CHRISTMAS;
    var urls = C ? [C.mascotUrl(1), C.mascotUrl(2)] : [];
    var left = urls.length;
    return new Promise(function (resolve) {
      function one() {
        left -= 1;
        if (left <= 0) {
          artReady = true;
          resolve();
        }
      }
      if (!urls.length) {
        artReady = true;
        resolve();
        return;
      }
      window.setTimeout(function () {
        if (!artReady) {
          artReady = true;
          resolve();
        }
      }, 2000);
      urls.forEach(function (src) {
        var img = new Image();
        img.onload = one;
        img.onerror = one;
        img.src = src;
      });
    });
  }

  function plateOpacity(elapsed, mode) {
    if (mode === "hold") return 1;
    if (elapsed <= 0) return 0;
    if (elapsed < FADE_IN_MS) return elapsed / FADE_IN_MS;
    if (elapsed < WHITE_LIFT) return 1;
    if (elapsed >= END_MS) return 0;
    return 1 - smoothstep((elapsed - WHITE_LIFT) / WHITE_OUT_MS);
  }

  function veilOpacity(elapsed, mode) {
    if (mode === "hold") return 0;
    if (elapsed < WHITE_AT) return 0;
    if (elapsed >= WHITE_FULL) return 1;
    return smoothstep((elapsed - WHITE_AT) / WHITE_IN_MS);
  }

  function phaseName(elapsed, mode) {
    if (mode === "hold") return "hold";
    if (elapsed < FADE_IN_MS) return "in";
    if (elapsed < SNOW_START_MS) return "plate";
    if (elapsed < WHITE_AT) return "snow";
    if (elapsed < WHITE_FULL) return "white";
    if (elapsed < WHITE_LIFT) return "white-hold";
    if (elapsed < END_MS) return "lift";
    return "done";
  }

  function wrapMod(n, period) {
    if (!period) return 0;
    var x = n % period;
    if (x < 0) x += period;
    return x;
  }

  function paintVeil(veil) {
    if (!whiteout) return;
    var veilStr = veil >= 0.999 ? "1" : veil <= 0.001 ? "0" : veil.toFixed(3);
    if (veilStr !== paintedVeil) {
      whiteout.style.opacity = veilStr;
      whiteout.style.visibility = veil > 0.001 ? "visible" : "hidden";
      paintedVeil = veilStr;
    }
    lastVeil = veil;
  }

  function paintFrame(elapsed, mode) {
    if (welcome) return welcome.paint(elapsed, mode);
    if (lunarPanel) return lunarPanel.paint(elapsed);
    if (!overlay || !tracks.length) return;
    ensureSnow();
    if (!phraseW) phraseW = measurePhrase();
    var veil = veilOpacity(elapsed, mode);
    var covered = mode !== "hold" && veil >= 0.985;
    // Once the theme-white veil is opaque the type and flakes are covered.
    // Skip those paints until the plates return.
    if (!covered) {
      var period = phraseW || 1;
      var raw = (elapsed / 1000) * SPEED_PX_S;
      var scrolled = wrapMod(raw, period);
      var slotOff = (slot - 1) * BOARD_W;
      var i;
      for (i = 0; i < tracks.length; i++) {
        var dir = tracks[i].dir === "rtl" ? -1 : 1;
        // Same wall phase as the unwrapped lead formula, folded into one phrase
        // so the layer stays a few copies wide. Keep subpixel (do not round per
        // board) or the seam between sticks drifts by a pixel.
        var x = wrapMod(dir * scrolled - slotOff, period) - period;
        var next = "translate3d(" + x.toFixed(3) + "px,0,0)";
        if (tracks[i].x !== next) {
          tracks[i].el.style.transform = next;
          tracks[i].x = next;
        }
      }
      drawSnow(elapsed, mode);
    } else {
      hideSnow();
      lastSnowAmount = 1;
    }
    setReveal(mode !== "hold" && elapsed >= WHITE_LIFT && elapsed < END_MS);
    paintVeil(veil);
    var phase = phaseName(elapsed, mode);
    if (phase !== paintedPhase) {
      overlay.setAttribute("data-phase", phase);
      paintedPhase = phase;
    }
    var op = plateOpacity(elapsed, mode);
    var opStr = op >= 0.999 ? "1" : op <= 0.001 ? "0" : op.toFixed(3);
    if (opStr !== paintedOp) {
      overlay.style.opacity = opStr;
      paintedOp = opStr;
    }
    var vis = op > 0.001 ? "visible" : "hidden";
    if (vis !== paintedVis) {
      overlay.style.visibility = vis;
      paintedVis = vis;
    }
    // Cover only while the green plate can hide the stage. Uncover at the
    // white so the plates are already painted under an opaque overlay.
    setCover(shouldCoverStage(elapsed, mode, op));
  }

  function shouldCoverStage(elapsed, mode, op) {
    if (op < 0.992) return false;
    if (mode === "hold") return true;
    return elapsed < WHITE_AT;
  }

  function parkPlatesFull() {
    var ids = ["hero-plate", "family-portrait-stage"];
    var i;
    for (i = 0; i < ids.length; i++) {
      var el = $(ids[i]);
      if (!el) continue;
      el.style.transition = "none";
      el.style.opacity = "1";
    }
  }

  function setCover(on) {
    on = !!on;
    if (coverOn === on) return;
    coverOn = on;
    try {
      if (document.body) document.body.classList.toggle("holiday-roulette-cover", on);
    } catch (e) {}
    if (on) parkPlatesFull();
  }

  function setReveal(on) {
    on = !!on;
    if (revealOn === on) return;
    revealOn = on;
    try {
      if (document.body) document.body.classList.toggle("holiday-roulette-reveal", on);
    } catch (e) {}
  }

  function stopRaf() {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function setMenuHalt(on) {
    on = !!on;
    if (haltOn === on) return;
    haltOn = on;
    try {
      if (document.body) {
        document.body.classList.toggle("holiday-roulette-on", on);
      }
    } catch (e) {}
    try {
      window.dispatchEvent(
        new CustomEvent("toki:holiday-roulette-change", {
          detail: { playing: on, board: slot },
        })
      );
    } catch (e) {}
  }

  function hideOverlay() {
    if (welcome) {
      welcome.panel.remove();
      welcome = null;
      overlay.classList.remove("galaxy-playing");
      overlay.setAttribute("aria-label", "Holiday roulette");
    }
    if (lunarPanel) {
      document.body.classList.remove("lunar-wish");
      document.body.style.removeProperty("--menu-visibility");
      overlay.classList.remove("lunar-playing");
      overlay.querySelector(".lunar-copy").remove();
      lunarPanel.remove();
      lunarPanel = null;
    }
    stopRaf();
    playing = false;
    // Uncover first, then drop the halt. Resume snaps the current pose
    // (no Punch-In) onto plates that are already opacity 1.
    setCover(false);
    setMenuHalt(false);
    setReveal(false);
    hideSnow();
    paintedOp = "";
    paintedVis = "";
    paintedVeil = "";
    paintedPhase = "";
    lastVeil = 0;
    if (whiteout) {
      whiteout.style.opacity = "0";
      whiteout.style.visibility = "hidden";
    }
    if (!overlay) return;
    overlay.style.opacity = "0";
    overlay.style.visibility = "hidden";
    overlay.classList.remove("is-visible");
    overlay.hidden = true;
    overlay.removeAttribute("data-phase");
    overlay.setAttribute("aria-hidden", "true");
  }

  function rafLoop(mode) {
    stopRaf();
    let wall = window;
    if (galaxyWall) {
      try {
        if (window.parent.document.timeline) wall = window.parent;
      } catch (e) { /* Cross-origin embed keeps the board clock. */ }
    }
    function frame(timestamp) {
      rafId = 0;
      if (!playing || !overlay) return;
      if (document.hidden) return;
      if (!enabled()) {
        hideOverlay();
        return;
      }
      var elapsed;
      if (mode === "now") {
        elapsed = Date.now() - playStartedAt;
        if (elapsed > splashWindowMs()) {
          splashNowDone = true;
          // This one-shot already covered the current slot. The next
          // shortened repeat starts on the following boundary.
          lastMinuteKey = slotKey(nowDate());
          hideOverlay();
          return;
        }
      } else {
        // Use the preview's single timeline. Rounding each iframe's own
        // time origin can put adjacent boards on opposite color steps.
        let clock;
        if (galaxyWall && !frozenNow) {
          const wallTime = wall.document.timeline?.currentTime;
          clock = new Date(Math.round(wallTime == null
            ? performance.timeOrigin + timestamp : wall.performance.timeOrigin + wallTime));
        } else {
          clock = nowDate();
        }
        if (mode === "hold") {
          paintFrame(msIntoMinute(clock), mode);
          if (!frozenNow) rafId = window.requestAnimationFrame(frame);
          return;
        }
        elapsed = msIntoSlot(clock);
        if (elapsed > splashWindowMs()) {
          hideOverlay();
          return;
        }
      }
      paintFrame(elapsed, mode);
      rafId = window.requestAnimationFrame(frame);
    }
    rafId = window.requestAnimationFrame(frame);
  }

  var playStartedAt = 0;
  var playPending = false;

  function runPlay(key, mode) {
    if (!enabled()) {
      hideOverlay();
      return;
    }
    ensureOverlay();
    if (!overlay) return;
    slot = boardSlot();
    if (galaxyOn) {
      const newYear = newYearPreview();
      if (!welcome) welcome = newYear ? createNewYear() : createWelcome();
      overlay.classList.add("galaxy-playing");
      overlay.setAttribute("aria-label", newYear ? "Happy New Year! 2027" : "Welcome to OliToki!");
      overlay.hidden = false;
    } else if (lunarOn) {
      if (lunarPanel || !document.querySelector("#bg-pattern-track .lunar-gallery")) return;
      overlay.hidden = false;
      startLunar(mode === "tick" ? msIntoSlot(nowDate()) : 0, mode);
    } else {
      if (!fontReady) return;
      applyMascot();
      refreshThemeWhite();
      overlay.hidden = false;
      // Force a blank frame before the measured paint. The skip-cache must
      // match these writes or a second play() leaves the plate at opacity 0.
      overlay.style.opacity = "0";
      overlay.style.visibility = "hidden";
      paintedOp = "0";
      paintedVis = "hidden";
      void overlay.offsetWidth;
      if (useOutline()) {
        fitCopies();
        if (!phraseW) phraseW = measurePhrase();
        fitCopies();
      } else {
        if (!phraseW) phraseW = measurePhrase();
        fitCopies();
      }
      if (overlay) overlay.setAttribute("data-outline", useOutline() ? "1" : "0");
      if (!phraseW) {
        window.setTimeout(function () {
          if (playing && overlay && !phraseW) {
            if (useOutline()) fitCopies();
            phraseW = measurePhrase();
            if (phraseW) {
              fitCopies();
              paintFrame(
                mode === "now" ? 0 : mode === "hold" ? msIntoMinute(nowDate()) : msIntoSlot(nowDate()),
                mode
              );
            }
          }
        }, 50);
      }
    }
    var elapsed =
      mode === "now" ? 0 : mode === "hold" ? msIntoMinute(nowDate()) : msIntoSlot(nowDate());
    if (mode !== "now" && mode !== "hold") {
      if (elapsed >= splashWindowMs()) {
        lastMinuteKey = key;
        hideOverlay();
        return;
      }
    }
    lastMinuteKey = key;
    playing = true;
    if (!lunarOn) setMenuHalt(true);
    overlay.setAttribute("aria-hidden", "false");
    overlay.classList.add("is-visible");
    if (mode === "now") playStartedAt = Date.now();
    paintFrame(mode === "now" ? 0 : elapsed, mode);
    console.info(
      "[TokiMenu holiday-roulette] board",
      slot,
      "minute",
      key,
      mode || "tick",
      "rate",
      rouletteDivisor(),
      "phraseW",
      Math.round(phraseW)
    );
    if (overlay) overlay.setAttribute("data-rate", String(rouletteDivisor()));
    rafLoop(mode);
  }

  function play(key, mode) {
    if (!enabled()) {
      hideOverlay();
      return;
    }
    if (mode === "now" && (playing || splashNowDone || playPending)) return;
    if (mode !== "now" && mode !== "hold" && (playing || playPending) && lastMinuteKey === key) {
      return;
    }
    ensureOverlay();
    if (!overlay) return;
    slot = boardSlot();
    if (lunarOn || galaxyOn) return runPlay(key, mode);
    playPending = true;
    Promise.all([loadFont(), preloadArt(), loadOutline()]).then(function () {
      playPending = false;
      if (!enabled()) {
        hideOverlay();
        return;
      }
      runPlay(key, mode || "tick");
    });
  }

  function tickRoulette() {
    if (!enabled()) {
      if (playing) hideOverlay();
      return;
    }
    var splashMode = readSplashMode();
    if (splashMode === "hold") {
      if (!playing) play(minuteKey(nowDate()), "hold");
      return;
    }
    // ?splash=1 owns one immediate play. The slot tick must not cut it
    // off, and must not start a second copy until that play finishes.
    // roulette=2/4 keep the shortened clock going after that one play.
    if (splashMode === "now") {
      if (!splashNowDone && !playing && !playPending) play(slotKey(nowDate()), "now");
      if (!splashNowDone || playing || playPending || rouletteDivisor() <= 1) return;
    }
    var now = nowDate();
    if (lunarOn && minuteKey(now) === blockedMinute) return;
    var key = slotKey(now);
    var elapsed = msIntoSlot(now);
    if (!galaxyWall && !lunarLoop()) maybeSyncClock(elapsed);
    // After ?splash=1, do not restart the slot that one-shot just covered.
    var skipSlot = splashNowDone && splashMode === "now" && key === lastMinuteKey && !playing;
    if (elapsed <= splashWindowMs()) {
      if (!skipSlot && (key !== lastMinuteKey || !playing)) play(key, "tick");
    } else if (playing && elapsed > splashWindowMs()) {
      hideOverlay();
    }
  }

  var lastSyncKey = null;
  function maybeSyncClock(elapsed) {
    if (frozenNow) return;
    var period = slotPeriodMs();
    var tail = Math.min(5000, period * 0.25);
    var start = period - tail;
    var end = period - Math.min(500, tail * 0.1);
    if (end <= start) return;
    if (elapsed < start || elapsed > end) return;
    var key = slotKey(nowDate());
    if (lastSyncKey === key) return;
    lastSyncKey = key;
    var wx = root.TOKI_WEATHER_WIDGET;
    if (wx && typeof wx.syncNow === "function") {
      try {
        wx.syncNow();
      } catch (e) {}
    }
  }

  function onClockTick() {
    tickRoulette();
  }

  function msUntilNextSecond(d) {
    var wait = 1000 - d.getMilliseconds();
    if (wait < 1) wait = 1000;
    return wait;
  }

  function fallbackClock() {
    if (armTimer) window.clearTimeout(armTimer);
    armTimer = 0;
    tickRoulette();
    if (frozenNow) return;
    armTimer = window.setTimeout(function () {
      armTimer = 0;
      fallbackClock();
    }, msUntilNextSecond(nowDate()));
  }

  function arm() {
    if (!enabled()) return;
    tickRoulette();
    if (frozenNow) return;
    window.removeEventListener("toki:clock-tick", onClockTick);
    if (galaxyWall || lunarLoop()) return fallbackClock();
    window.addEventListener("toki:clock-tick", onClockTick);
    var wx = root.TOKI_WEATHER_WIDGET;
    if (wx && typeof wx.startClock === "function") {
      wx.startClock();
      if (armTimer) window.clearTimeout(armTimer);
      armTimer = 0;
      return;
    }
    fallbackClock();
  }

  function syncEnabled() {
    if (!enabled()) {
      hideOverlay();
      window.removeEventListener("toki:clock-tick", onClockTick);
      if (armTimer) window.clearTimeout(armTimer);
      armTimer = 0;
      return;
    }
    if (!lunarOn && !galaxyOn) { loadFont(); preloadArt(); }
    var mode = readSplashMode();
    if (mode === "hold") {
      play(minuteKey(nowDate()), "hold");
      return;
    }
    arm();
  }

  function onThemeChange(ev) {
    var d = ev && ev.detail;
    var C = root.TOKI_CHRISTMAS;
    if (d && d.themeName != null) {
      const year = !!root.TOKI_THEME_PATTERN?.isNewYear(d.themeName);
      const next = !year && !!root.TOKI_THEME_PATTERN?.fixedColors("theme", d.themeName);
      const nextGalaxy = !next && (year || !!d.galaxy);
      if ((year !== yearTheme || next !== lunarOn || nextGalaxy !== galaxyOn) && playing) hideOverlay();
      yearTheme = year;
      galaxyOn = nextGalaxy;
      galaxyWall = nextGalaxy && isWallPreview();
      lunarOn = next;
    }
    if (d && d.themeName && C) sheetChristmas = C.isChristmas(d.themeName);
    if (d && d.christmas != null) sheetChristmas = !!d.christmas;
    if (d && d.holidayRoulette != null) sheetRoulette = !!d.holidayRoulette;
    if (d && d.holidayOutline != null) sheetOutline = !!d.holidayOutline;
    syncEnabled();
    if (!lunarOn && !galaxyOn && playing && overlay && !overlay.hidden) {
      applyMascot();
      refreshThemeWhite();
      loadOutline().then(function () {
        phraseW = 0;
        fitCopies();
        phraseW = measurePhrase();
      });
    }
  }

  function start() {
    if (started) return;
    if (!$("stage")) return;
    started = true;
    slot = boardSlot();
    frozenNow = readFrozenNow();
    ensureOverlay();
    if (root.TOKI_HOLIDAY_ROULETTE) sheetRoulette = true;
    if (root.TOKI_HOLIDAY_OUTLINE) sheetOutline = true;
    var mode = readSplashMode();
    if (mode === "hold" || mode === "now") {
      if (enabled()) {
        play(
          mode === "hold" ? minuteKey(nowDate()) : slotKey(nowDate()),
          mode === "hold" ? "hold" : "now"
        );
      }
    }
    syncEnabled();
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        stopRaf();
        return;
      }
      if (playing && overlay && !overlay.hidden) {
        var mode = readSplashMode();
        rafLoop(mode === "hold" ? "hold" : mode === "now" ? "now" : "tick");
      }
      syncEnabled();
    });
    window.addEventListener("toki:theme-change", onThemeChange);
    window.addEventListener("toki:closed-change", function () {
      if (!root.TOKI_STORE_CLOSED) blockedMinute = minuteKey(nowDate());
      syncEnabled();
    });
  }

  function stop() {
    window.removeEventListener("toki:clock-tick", onClockTick);
    if (armTimer) window.clearTimeout(armTimer);
    armTimer = 0;
    hideOverlay();
    started = false;
  }

  root.TOKI_HOLIDAY_ROULETTE_UI = {
    start: start,
    stop: stop,
    play: function () {
      play(minuteKey(nowDate()), "now");
    },
    boardSlot: function () {
      return slot;
    },
    enabled: enabled,
    playing: function () {
      return !!playing;
    },
    snapshot: function () {
      var el = overlay || $("holiday-roulette");
      var cs = el ? window.getComputedStyle(el) : null;
      var op = cs ? parseFloat(cs.opacity) : 0;
      return {
        slot: slot,
        enabled: enabled(),
        playing: playing,
        haltOn: haltOn,
        opacity: isFinite(op) ? op : 0,
        hidden: !el || !!el.hidden,
        phraseW: phraseW,
        copies: tracks.length ? Number(trackRun(tracks[0].el).getAttribute("data-n")) || 0 : 0,
        phase: paintedPhase,
        snowAmount: lastSnowAmount,
        veil: lastVeil,
        reveal: revealOn,
        cover: coverOn,
        outline: useOutline(),
        themeWhite: themeWhite,
        snowDrawn: lastDrawn.slice(),
        frontWorld: frontWorld.slice(),
        rate: rouletteDivisor(),
        periodMs: slotPeriodMs(),
      };
    },
  };

  if ($("stage")) {
    start();
  } else if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})(window);
