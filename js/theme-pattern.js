// Full-stage SVG tiles. The second copy scrolls into place over one period.
window.TOKI_THEME_PATTERN = (function () {
  function lunar(still) {
    const paper = "#ff993e", railing = "#081127";
    function lantern(x, y, width, height, shape) {
      const ribs = shape === "barrel"
        ? Array.from({ length: 8 }, (_, i) => '<path d="M-100 ' + (i * 25 - 88) + 'h200"/>').join("")
        : [-86, -53, -18, 18, 53, 86].map(r =>
            `<path d="M${r * .27} -100 C${r * 1.23} -60 ${r * 1.23} 60 ${r * .27} 100"/>`).join("");
      const body = shape === "barrel" ? '<rect x="-90" y="-100" width="180" height="200"/>'
        : shape === "round" ? '<ellipse rx="100" ry="100"/>'
        : '<path d="M-28 -100 Q-113 -20 -88 28 Q-74 73 -28 100 H28 Q74 73 88 28 Q113 -20 28 -100Z"/>';
      return `<g class="lamp" style="transform-origin:${x}px 0"><g transform="translate(${x} ${y}) scale(.78)">
        <path stroke="${railing}" stroke-width="5" d="M0 -900V${height + 144}"/>
        <g transform="scale(${width / 100} ${height / 100})">
          <clipPath id="shell${x}">${body}</clipPath>
          ${body}
          <g clip-path="url(#shell${x})" fill="none" stroke="${railing}" stroke-width="4">${ribs}</g>
          <g fill="${railing}"><ellipse cy="-98" rx="29" ry="17"/><ellipse cy="98" rx="29" ry="17"/></g>
        </g>
        <g fill="${railing}" transform="translate(0 ${height + 135})"><circle r="22"/><path d="M-10 10L-29 112Q0 126 29 112L10 10Z"/></g>
      </g></g>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="none" fill="${paper}">
      <defs>
        <pattern id="gallery" patternTransform="scale(${still ? 2 : 1} 1)" width="960" height="1080" patternUnits="userSpaceOnUse">
          <path fill="${railing}" d="M0 0H960V78H0ZM0 890H960V913H0ZM0 1036H960V1080H0Z"/>
          <path fill="#101b35" d="M0 65H960V75H0ZM0 890H960V895H0ZM0 1024H960V1036H0Z"/>
          <path fill="none" stroke="${railing}" stroke-width="16" d="M0 940H960M0 1000H960${Array.from({length:7}, (_,i) => 'M'+120*(i+1)+' 906V1036').join('')}"/>
          <path fill="${railing}" d="M0 70H138V93H88V118H60V152H34V1080H0ZM960 70H822V93H872V118H900V152H926V1080H960Z"/>
        </pattern>
      </defs>
      <rect width="1920" height="1080" fill="url(#gallery)"/>
      ${still ? lantern(196, 434, 146, 119, "round") + lantern(1730, 303, 95, 135, "barrel") : `
      ${lantern(230, 490, 146, 119, "round")}
      ${lantern(735, 294, 95, 135, "barrel")}
      ${lantern(1190, 530, 137, 166, "pear")}
      ${lantern(1660, 345, 158, 124, "round")}
      `}
    </svg>`;
  }

  // Seeded so neighboring displays repeat the same sky without a visible seam.
  function sky() {
    let seed = 27;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    let stars = "";
    for (let i = 0; i < 94; i++) {
      const x = 5 + Math.floor(random()*1910), y = 90 + Math.floor(random()*795);
      stars += `<circle cx="${x}" cy="${y}" r="${(1+random()*2).toFixed(1)}" opacity="${(.35+random()*.6).toFixed(2)}"/>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="none" fill="#ffeac8">${stars}</svg>`;
  }

  function tile(svg) {
    return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
  }

  // 2027 Theme Reel Vid Treatment, page 3. The complete title SVG is fixed
  // per board, even with the pattern off. Drinks uses the original yellow art.
  const newYearBoards = {
    bowls:     { background: "white",   shades: "-white", ink: "black", offsetX: 0, offsetY: 0 },
    handhelds: { background: "#26bbcb", shades: "-blue",  ink: "black", offsetX: 226.57, offsetY: 1.13 },
    munchies:  { background: "black",   shades: "-slate", ink: "white", offsetX: 226.57, offsetY: -21.54 },
    drinks:    { background: "#ffb703", shades: "",       ink: "black", offsetX: 226.57, offsetY: -28.14 }
  };

  function newYearBoard() {
    return newYearBoards[window.TOKI_CONFIG?.layout] || newYearBoards.bowls;
  }

  function render(track, type, name) {
    const still = track.classList.contains("lunar-closed");
    const year = render.isNewYear(name) && render.fixedColors(type, name);
    const active = !year && render.fixedColors(type, name);
    const old = track.querySelector(".year-scroll");
    if (!year && old) old.remove();
    if (year && !old) {
      const board = newYearBoard();
      const panel = document.createElement("div");
      panel.className = "year-scroll";
      panel.style.background = board.background;
      // New Year Theme.ai, H baseline positions in 1920 × 1080 artboard units.
      const rows = [[137,100],[593,240],[163,449],[619,588],[187,759],[642,899],[211,1080],[667,1219]];
      rows.forEach(([x,y],i) => {
        const axis = document.createElement("div");
        axis.style.left = (x + board.offsetX) / 19.2 + "%";
        axis.style.top = (y + board.offsetY) / 10.8 + "%";
        const row = document.createElement("div");
        if (i % 2 === 0) row.style.animationDirection = "reverse";
        row.innerHTML = ('<svg viewBox="3050 149 3538.28 345"><use href="assets/bgs/Galaxy/new-year.svg?v=20261222ai#edge" fill="' +
          board.ink + '"/></svg>').repeat(4);
        axis.appendChild(row);
        panel.appendChild(axis);
      });
      track.appendChild(panel);
    }
    track.classList.toggle("theme-tile", active || year);
    const scene = track.querySelector(".lunar-scene");
    if (!active && scene) { scene.remove(); track.querySelector(".lunar-gallery").remove(); }
    if (active && !scene) {
      if (!document.getElementById("yuji-font")) {
        const font = document.createElement("link");
        font.id = "yuji-font";
        font.rel = "stylesheet";
        font.href = "https://fonts.googleapis.com/css2?family=Yuji+Syuku&display=swap&text=ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!0123456789AMPM%3A%20%E2%80%93";
        document.head.appendChild(font);
      }
      const layer = document.createElement("div");
      layer.className = "lunar-scene";
      layer.setAttribute("aria-hidden", "true");
      layer.style.backgroundImage = tile(sky());
      const points = "12,79 7,51 16,23 35,5 50,11 39,34 35,56 57,53 65,30 86,10 101,19 87,42 84,68 101,97 94,123 72,138 44,141 17,129 3,105";
      function constellation(outline, detail) {
        const dots = (outline + " " + detail).split(" ").map(pair => {
          const [x,y] = pair.split(",");
          return `<circle cx="${x}" cy="${y}" r="2.2" fill="currentColor"/>`;
        }).join("");
        return `<svg viewBox="0 0 110 150"><polygon points="${outline}" fill="none" stroke="currentColor" opacity=".55"/>${dots}</svg>`;
      }
      const bunny = constellation(points, "35,101 75,101");
      const events = document.createElement("div");
      events.className = "lunar-events";
      events.setAttribute("aria-hidden", "true");
      events.innerHTML = bunny + "<i></i>";
      // Repeat across the sky seam. Aim each event at the open sky at mid-flight.
      const repeat = events.cloneNode(true);
      repeat.style.left = "50%";
      layer.append(events, repeat);
      function schedule() {
        const pan = layer.getAnimations().find(a => a.animationName === "theme-pan");
        if (still) {
          if (track.closest(".lunar-playing")) return;
          for (const start of [2000 + Math.random()*16000, 32000 + Math.random()*16000]) {
            const wind = Math.random() < .5 ? -1 : 1;
            front.querySelectorAll(".lamp").forEach((lamp, i) => {
              lamp.animate([0, 10, -5, 3, -1, 0].map(angle => ({
                rotate: angle * wind + "deg", easing: "ease-in-out"
              })), {delay: start + i*350, duration: 5400 + i*400});
            });
          }
        } else if (!pan) return;
        function position(x, time) {
          if (still) return x*100 + "%";
          const {progress, duration} = pan.effect.getComputedTiming();
          const drift = pan.playState === "paused" ? 0 : time / duration;
          return ((x + (progress || 0) + drift) % 1) * 100 + "%";
        }
        const delay = Math.random()*44000;
        const left = position(.69 + Math.random()*.09, delay + 7500);
        for (const tile of [events, repeat]) {
          const rabbit = tile.firstElementChild;
          rabbit.style.left = left;
          rabbit.animate([0, 1, 1, 1, 0].map(opacity => ({opacity})), {delay, duration: 15000});
        }
        for (let i = 0; i < 4; i++) {
          const start = i*15000 + Math.random()*13000;
          const top = 10 + Math.random()*17 + "%";
          const origin = position(.83 + Math.random()*.12, start + 500);
          const angle = 21 + Math.random()*17;
          const flight = [[0,0,.05], [.15,1,.48], [.52,1,1], [.82,.75,.64], [1,0,.02]];
          const frames = flight.map(([offset,opacity,length]) => ({
            offset, opacity, top, left: origin,
            transform: `rotate(-${angle}deg) translateX(${-210*offset}%) scaleX(${length})`
          }));
          for (const tile of [events, repeat]) {
            tile.lastElementChild.animate(frames, {delay: start, duration: 1150});
          }
        }
      }
      events.addEventListener("animationiteration", event => {
        if (event.animationName === "sky-minute") schedule();
      });
      const front = document.createElement("div");
      front.className = "lunar-gallery";
      if (still) front.innerHTML = lunar(true);
      else front.style.backgroundImage = render.foreground || (render.foreground = tile(lunar()));
      track.appendChild(layer);
      requestAnimationFrame(() => { if (layer.isConnected) schedule(); });
      track.appendChild(front);
    }
    return active || year;
  }
  render.yearSpeed = (track, speed) => {
    const panel = track.querySelector(".year-scroll");
    if (!panel || panel.dataset.speed === String(speed)) return;
    panel.dataset.speed = speed;
    const duration = 10000 / (speed || 1);
    const phase = Date.now() % duration;
    for (const row of panel.children) {
      row.style.animationDuration = duration + "ms";
      row.style.animationTimingFunction = "steps(" + Math.round(duration / 80) + ")";
      for (const animation of row.getAnimations()) animation.currentTime = phase;
    }
  };
  render.isNewYear = name => /^(?:2027[ _-]+)?new[ _-]*year(?:[ _-]*galaxy)?$/i.test(String(name).trim());
  render.newYearCostumeUrl = name => render.isNewYear(name)
    ? "assets/bgs/Galaxy/Toki Shudder Shades" + newYearBoard().shades + ".svg"
    : "";
  render.fixedColors = (type, name) => /^theme$/i.test(String(type).trim()) && (render.isNewYear(name) || /lunar[\s_-]*new[\s_-]*year/i.test(name));
  return render;
})();

// Galaxy shares Lunar's bunny and the holiday food outlines. Keep the small
// SVGs independent so a four-screen bitmap never needs to be composited.
window.tokiGalaxySky = function (host, enabled) {
  host.classList.toggle("galaxy-stars", enabled);
  const old = host.querySelector(".galaxy-chart");
  if (!enabled) {
    if (old) old.remove();
    delete host.advanceSky;
    return;
  }
  if (old || document.body.classList.contains("preview-wall")) return;
  const params = new URLSearchParams(location.search);
  const demo = params.get("sandbox") === "galaxy" && params.get("sky") === "demo";
  const shapes = [
    ["0 0 110 150", ["12,79 7,51 16,23 35,5 50,11 39,34 35,56 57,53 65,30 86,10 101,19 87,42 84,68 101,97 94,123 72,138 44,141 17,129 3,105 12,79"], "35,101 75,101"],
    ["100 42 265 365", [
        "134,58 154,61 179,65 207,69 249,75 274,78 298,81 322,84 325,109 327,127 319,123 309,130 287,127 270,124 246,121 224,118 200,115 174,111 163,109 144,106 128,102 128,93 132,72 134,58",
        "179,65 177,85 174,111 166,132 162,150 158,171 153,197 150,236 150,280 150,320 170,324 200,331 230,337 254,341 254,303 254,256 259,199 265,169 270,144 270,124 272,104 274,78",
        "162,150 200,157 231,163 265,169",
        "176,203 202,208 229,213", "184,225 218,231",
        "135,104 131,117 126,138 119,167 113,191 112,223 112,254 112,294 112,330 112,354 133,358 159,363 184,369 210,375 261,387 285,392 306,374 326,357 345,341 345,318 345,279 345,248 345,223 345,189 340,176 333,156 326,138 319,123 322,84",
        "322,84 314,109 309,130 305,151 301,171 295,199 285,240 285,267 285,302 285,328 285,363 285,392",
        "285,240 305,222 326,204 345,189","305,222 306,269 307,299 299,341 285,392","307,299 345,341"
    ]],
    ["45 95 370 280", [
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
    ["20 55 415 335", [
        "38,145 60,136 87,129 116,121 148,112 180,104 212,95 243,87 273,79 290,75 304,82 325,94 347,107 369,121 392,134 417,151 413,178 408,217 404,253 399,286 364,299 329,312 293,325 255,339 219,353 178,368 143,345 112,323 84,302 55,282 51,251 47,214 42,177 38,145",
        "38,145 64,162 88,178 112,194 137,209 163,231 198,220 238,208 282,194 320,182 359,169 392,158 417,151",
        "38,145 92,150 127,153 167,155 197,146 227,138 260,129 283,122 312,128 343,135 379,143 417,151",
        "137,209 156,175 167,155","283,122 304,82",
        "163,231 167,279 171,320 178,368 190,338 204,304 217,272 233,233 204,234 163,231",
        "417,151 354,192 369,224 383,252 399,286"
    ]]
  ];
  const chart = document.createElement("div");
  chart.className = demo ? "galaxy-chart sky-demo" : "galaxy-chart";
  chart.setAttribute("aria-hidden", "true");
  const board = Number((location.pathname.match(/index([234])\.html/) || [])[1] || 1);
  host.style.setProperty("--flight-start", board === 4 ? "32%" : "89%");
  // Match the wallpaper delta even across image crossfades. Wrap each
  // constellation only offscreen, with the same layout on adjacent boards.
  const day = Math.floor(Date.now() / 86400000);
  function random(seed) {
    const n = Math.sin(seed * 12.9898) * 43758.5453;
    return n - Math.floor(n);
  }
  const stars = shapes.map(([view, lines, eyes], i) => {
    const groups = ["", "", ""];
    const [, , w, h] = view.split(" ").map(Number);
    const unit = Math.max(w / 230, h / 194);
    [...new Set(lines.join(" ").split(" "))].forEach((pair, j) => {
      const [x,y] = pair.split(",");
      const radius = unit * (0.9 + random(j + 1) * 0.85);
      groups[j % 3] += `<circle cx="${x}" cy="${y}" r="${radius}"/>`;
    });
    const links = lines.map(line => `<polyline points="${line}"/>`).join("");
    chart.insertAdjacentHTML("beforeend", `<svg viewBox="${view}">
      <g fill="none" stroke="#aceaff" stroke-opacity=".62" stroke-width="${unit * .95}">${links}</g>
      ${groups.map((dots, k) => `<g class="sky-spark" style="animation-delay:-${i + k * 1.3}s">${dots}</g>`).join("")}
      ${eyes ? '<circle cx="35" cy="101" r="4"/><circle cx="75" cy="101" r="4"/>' : ""}
    </svg>`);
    return chart.lastElementChild;
  });
  host.appendChild(chart);
  // Start in exposed gaps for the read-only demo.
  const start = demo ? [.70, .69, .68, .105][board - 1] : .79;
  let distance = 0;
  const laps = [];
  host.advanceSky = (dx, width) => {
    if (!width) return;
    distance += dx / width;
    stars.forEach((svg, i) => {
      const position = distance + i + 1 - board + start;
      const lap = Math.floor((position + .12) / stars.length);
      if (laps[i] !== lap) {
        laps[i] = lap;
        const seed = day * 37 + lap * 11 + i;
        const angle = random(seed) * 50 - 25;
        // Rotated half-height in a 16:9 stage, plus room for the glow.
        const rad = Math.abs(angle) * Math.PI / 180;
        const pad = .09 * Math.cos(rad) + .06 * 16 / 9 * Math.sin(rad) + .009;
        const band = ([0, 2, 3, 1][i] + Math.abs(lap)) % 4;
        const y = demo && !lap ? [.02, .05, .95, .10][i] : (band + random(seed + 5)) / 4;
        svg.style.top = (pad + y * (1 - 2 * pad)) * 100 + "%";
        svg.style.setProperty("--tilt", angle + "deg");
      }
      const x = position - lap * stars.length;
      svg.style.transform = `translate3d(${(x / .12 - .5) * 100}%, -50%, 0) rotate(var(--tilt))`;
    });
  };
  host.advanceSky(0, 1);
};
