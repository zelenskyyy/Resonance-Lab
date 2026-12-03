"use strict";

const TAU = 2 * Math.PI;
const ROOT2 = Math.SQRT2;
const DEFAULTS = { r: 8000, l: 0.2, c: 8, v: 10 };
const positive = value => Number.isFinite(value) && value > 0;

function resonance({ r, l, c, v }) {
  if (![r, l, c, v].every(positive)) throw new RangeError("Enter a positive finite value in each field.");
  const L = l * 1e-3;
  const C = c * 1e-6;
  const rms = v / ROOT2;
  const w0 = 1 / (Math.sqrt(L) * Math.sqrt(C));
  const bw = 1 / (r * C);
  const q = w0 / bw;
  const g = 1 / r;
  const p = rms * (rms * g);
  const a = bw / 2;
  const w2 = Math.hypot(w0, a) + a;
  // Rationalized form of hypot(w0, a) − a avoids cancellation at low Q.
  const w1 = (w0 / w2) * w0;
  if (![L, C, rms, w0, bw, q, g, p, w1 / TAU, w2].every(positive)
      || !(w1 < w0 && w0 < w2)) {
    throw new RangeError("The resonance and cutoffs are outside numeric resolution. Adjust the component values.");
  }
  return { r, L, C, rms, w0, w1, w2, bw, q, g, p };
}

function operatingPoint(model, w) {
  const { C, L, w0, rms, g, p } = model;
  // Factored susceptance preserves small detunings and gives exact zero at w0.
  const bl = 1 / (w * L);
  const bc = w * C;
  const b = Math.abs(w - w0) < w0 / 2
    ? ((w - w0) * C) * (1 + w0 / w)
    : bc - bl;
  const y = Math.hypot(g, b);
  const current = rms * y;
  const angle = Math.atan2(b, g) * 180 / Math.PI;
  const point = { w, b, y, z: 1 / y, current, angle, pf: g / y, p,
    reactive: -rms * (rms * b), apparent: rms * current,
    ir: rms * g, il: rms * bl, ic: rms * bc, iy: rms * b };
  if (!positive(w) || !Object.values(point).every(Number.isFinite)
      || ![point.z, current, point.ir, point.il, point.ic, point.apparent].every(positive)
      || ![current, point.ir, point.il, point.ic].every(value => positive(value * ROOT2))) {
    throw new RangeError("The selected values exceed the calculation range. Adjust the inputs.");
  }
  return point;
}

function sweep(model, range) {
  const { w0, w1, w2, bw } = model;
  const min = range === "wide" ? Math.min(w0 / 4, w1 * .8) : Math.max(w1 * .5, w1 - 2 * bw);
  const max = range === "wide" ? Math.max(w0 * 4, w2 * 1.25) : w2 + 2 * bw;
  const frequencies = new Set([min, w1, w0, w2, max]);
  // Add global linear and geometric samples, plus dense local samples on
  // each side of every landmark. All three landmarks are exact samples.
  for (let index = 1; index < 300; index++) {
    const t = index / 300;
    frequencies.add(min + (max - min) * t);
    frequencies.add(Math.exp(Math.log(min) * (1 - t) + Math.log(max) * t));
  }
  for (const landmark of [w1, w0, w2]) {
    for (let index = -96; index <= 96; index++) {
      const w = landmark + bw * (index / 96);
      if (w > min && w < max) frequencies.add(w);
    }
  }
  return [...frequencies].sort((left, right) => left - right).map(w => operatingPoint(model, w));
}

function checkpoints(model, drive) {
  return [
    ["Lower cutoff", operatingPoint(model, model.w1), "f₁"],
    ["Resonance", operatingPoint(model, model.w0), "f₀"],
    ["Upper cutoff", operatingPoint(model, model.w2), "f₂"],
    ["Drive", drive, "Drive"]
  ];
}

const close = (actual, expected, tolerance = 1e-9) =>
  Math.abs(actual - expected) <= tolerance * Math.max(Math.abs(expected), Number.MIN_VALUE);

function verify(model, rows) {
  const [lower, center, upper] = rows.map(row => row[1]);
  return [
    ["Cutoff span = bandwidth", close(model.w2 - model.w1, model.bw, Math.max(1e-9, 4 * Number.EPSILON * model.q))],
    ["Impedance peak and −3 dB points", close(center.z, model.r) &&
      [lower, upper].every(point => close(point.z, model.r / ROOT2, 1e-7))],
    ["Current minimum and cutoff ratio", close(center.current, center.ir) &&
      [lower, upper].every(point => close(point.current, ROOT2 * center.current, 1e-7))],
    ["Phase crossing and cutoff phases", center.angle === 0 &&
      close(lower.angle, -45, 1e-7) && close(upper.angle, 45, 1e-7)],
    ["Constant resistor power", [lower, center, upper, rows[3][1]].every(point => point.p === model.p)]
  ];
}

function defaultChecks() {
  const model = resonance(DEFAULTS);
  const drive = operatingPoint(model, model.w0);
  return [
    ["ω₀ = 25000 rad/s", close(model.w0, 25000)],
    ["f₀ ≈ 3978.8736 Hz", close(model.w0 / TAU, 3978.8736, 1e-8)],
    ["Q = 1600", close(model.q, 1600)],
    ["Bandwidth = 15.625 rad/s", close(model.bw, 15.625)],
    ["P = 0.00625 W", close(model.p, .00625)],
    ...verify(model, checkpoints(model, drive))
  ];
}

function init() {
  const $ = id => document.getElementById(id);
  const set = (id, value) => { $(id).textContent = value; };
  const textNumber = (value, digits = 7) => {
    if (!Number.isFinite(value)) return "—";
    if (value === 0) return "0";
    const size = Math.abs(value);
    if (size && (size < .0001 || size >= 1e8)) return value.toExponential(digits - 1);
    return new Intl.NumberFormat("en-US", { maximumSignificantDigits: digits }).format(value);
  };
  const eng = (value, unit, digits = 5) => {
    if (!value || !Number.isFinite(value)) return textNumber(value) + " " + unit;
    const group = Math.floor(Math.log10(Math.abs(value)) / 3);
    const prefixes = { "-4": "p", "-3": "n", "-2": "µ", "-1": "m", 0: "", 1: "k", 2: "M", 3: "G", 4: "T" };
    return group in prefixes
      ? textNumber(value / (1000 ** group), digits) + " " + prefixes[group] + unit
      : textNumber(value, digits) + " " + unit;
  };
  const ids = ["r", "l", "c", "v", "f"];
  const charts = [];
  const theme = getComputedStyle(document.documentElement);
  const color = name => theme.getPropertyValue("--" + name).trim();
  const colors = {
    accent: color("accent"), blue: color("blue"), mint: color("mint"), ink: color("ink"),
    muted: color("muted"), grid: color("grid"), line: color("line"), paper: color("paper")
  };
  let unit = "Hz";
  let currentState;
  let rows;
  let frame;
  let exactDrive;
  let sweepCache;
  let hasRun = false;
  const factor = () => $("amplitude").value === "Peak" ? ROOT2 : 1;
  const frequencyFactor = () => unit === "Hz" ? TAU : 1;

  function setDrive(w) {
    exactDrive = w;
    $("f").value = Number((w / frequencyFactor()).toPrecision(15));
  }

  function tune(w) {
    setDrive(w);
    update();
  }

  function renderPhasor(point, multiplier) {
    const vectors = [
      { label: "Iᵣ", x: point.ir, y: 0, color: colors.accent, value: point.ir },
      { label: "Iₗ", x: 0, y: -point.il, color: colors.blue, value: point.il },
      { label: "I꜀", x: 0, y: point.ic, color: colors.mint, value: point.ic },
      { label: "Iₛ", x: point.ir, y: point.iy, color: colors.ink, value: point.current }
    ];
    const max = Math.max(point.ir, point.il, point.ic, point.current);
    const svg = $("phasor");
    const defs = vectors.map(({ color }, i) =>
      `<marker id="p${i}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="${color}"/></marker>`).join("");
    const arrow = (vector, i, ox, oy, scale, length) => {
      const dx = vector.x / scale * length;
      const dy = vector.y / scale * length;
      if (Math.hypot(dx, dy) < 1) return "";
      return `<line x1="${ox}" y1="${oy}" x2="${ox + dx}" y2="${oy - dy}" stroke="${vector.color}" stroke-width="${i === 3 ? 2 : 3}" ${i === 3 ? 'stroke-dasharray="4 2"' : ""} marker-end="url(#p${i})"/>`;
    };
    const main = vectors.map((vector, i) => arrow(vector, i, 100, 117, max, 82)).join("");
    const magnify = point.current / max < .18 || point.ir / max < .05;
    const inset = magnify
      ? `<rect x="159" y="143" width="110" height="80" rx="4" fill="${colors.paper}" stroke="${colors.line}"/>
         <text x="168" y="157" fill="${colors.muted}" font-size="9">Iᵣ / Iₛ detail</text>
         <path d="M178 190h75m-63-26v51" stroke="${colors.line}"/>
         ${arrow(vectors[0], 0, 190, 190, point.current, 23)}
         ${arrow(vectors[3], 3, 190, 190, point.current, 23)}`
      : "";
    const branchLabel = (vector, direction) =>
      `<text x="87" y="${121 + direction * Math.max(16, Math.abs(vector.y / max) * 82)}" text-anchor="end" fill="${vector.color}">${vector.label}</text>`;
    const horizontalLabels = magnify ? "" :
      `<text x="126" y="132" fill="${colors.accent}">Iᵣ</text>
       <text x="${112 + point.ir / max * 82}" y="${Math.min(210, 111 - point.iy / max * 82)}" fill="${colors.ink}">Iₛ</text>`;
    svg.innerHTML = `<defs>${defs}</defs>
      <path d="M20 117H264M100 18V214" stroke="${colors.muted}" opacity=".6" stroke-dasharray="3 4"/>
      <circle cx="100" cy="117" r="41" fill="none" stroke="${colors.line}"/>
      <circle cx="100" cy="117" r="82" fill="none" stroke="${colors.line}"/>
      ${main}<circle cx="100" cy="117" r="2.5" fill="${colors.ink}"/>
      <g font-family="Consolas, monospace" font-size="11" fill="${colors.muted}">
        <text x="109" y="23">+j</text><text x="109" y="215">−j</text>
        <text x="222" y="122">V ∠0°</text>
        ${branchLabel(vectors[1], 1)}${branchLabel(vectors[2], -1)}${horizontalLabels}${inset}
      </g>`;
    $("phasor-key").innerHTML = vectors.map(({ label, color, value }) =>
      `<div><b style="color:${color}">${label}</b><span>${eng(value * multiplier, "A")}</span></div>`).join("");
    svg.setAttribute("aria-label", `Current phasors relative to source voltage. ${vectors.map(vector =>
      vector.label + " " + eng(vector.value * multiplier, "A")).join(", ")}.`);
    set("phasor-scale", magnify
      ? "Detail uses a separate scale. Coincident vectors overlap."
      : "Shared linear scale. Dashed vector shows source current.");
  }

  function renderReadings(model, point, multiplier) {
    const { w0, bw, q, rms, g } = model;
    const regime = point.angle === 0 ? "At resonance" : point.angle > 0 ? "Capacitive · current leads" : "Inductive · current lags";
    set("regime", regime);
    set("hero-f", textNumber(w0 / TAU, 9) + " Hz");
    set("hero-w", textNumber(w0, 9) + " rad/s");
    set("svg-v", eng(rms * multiplier, "V"));
    set("source-waveform", "v(t) = " + textNumber(rms * ROOT2) + " sin(ωt) V");
    set("svg-r", eng(model.r, "Ω"));
    set("svg-l", eng(model.L, "H"));
    set("svg-c", eng(model.C, "F"));
    const metrics = [
      ["Source current · " + $("amplitude").value, eng(point.current * multiplier, "A")],
      ["Impedance |Z|", eng(point.z, "Ω")],
      ["Current phase", textNumber(point.angle, 5) + "°"],
      ["Power factor", textNumber(point.pf, 5)],
      ["Quality factor", textNumber(q, 6)],
      ["Bandwidth", eng(bw / TAU, "Hz", 6)],
      ["Angular bandwidth", textNumber(bw, 8) + " rad/s"],
      ["Resonant frequency", textNumber(w0 / TAU, 10) + " Hz"],
      ["Resonant angular frequency", textNumber(w0, 10) + " rad/s"],
      ["Lower cutoff ω₁", textNumber(model.w1, 11) + " rad/s"],
      ["Upper cutoff ω₂", textNumber(model.w2, 11) + " rad/s"],
      ["Resistor current · " + $("amplitude").value, eng(point.ir * multiplier, "A")],
      ["Inductor current · " + $("amplitude").value, eng(point.il * multiplier, "A")],
      ["Capacitor current · " + $("amplitude").value, eng(point.ic * multiplier, "A")],
      ["Real power", eng(point.p, "W")],
      ["Reactive power", eng(point.reactive, "var")],
      ["Apparent power", eng(point.apparent, "VA")]
    ];
    $("readings").innerHTML = metrics.map(([label, value]) =>
      `<div class="metric"><span>${label}</span><strong>${value}</strong></div>`).join("");
    const formulas = [
      ["ω = 2πf", textNumber(point.w, 9) + " rad/s"],
      ["Vᵣₘₛ = Vₚₑₐₖ / √2", eng(rms, "V")],
      ["G = 1 / R", eng(g, "S")],
      ["B = ωC − 1 / (ωL)", eng(point.b, "S")],
      ["|Y| = hypot(G, B)", eng(point.y, "S")],
      ["|Z| = 1 / |Y|", eng(point.z, "Ω")],
      ["Iᵣₘₛ = Vᵣₘₛ |Y|", eng(point.current, "A")],
      ["φ = atan2(B, G)", textNumber(point.angle, 6) + "°"],
      ["PF = |cos φ|", textNumber(point.pf, 6)],
      ["P = Vᵣₘₛ² / R", eng(point.p, "W")],
      ["Qᵣₑₐ꜀ = −Vᵣₘₛ² B", eng(point.reactive, "var")],
      ["S = Vᵣₘₛ Iᵣₘₛ", eng(point.apparent, "VA")],
      ["ω₀ = 1 / √(LC)", textNumber(w0, 9) + " rad/s"],
      ["Quality factor = R √(C/L)", textNumber(q, 7)],
      ["Δω = 1 / (RC) = ω₂ − ω₁", eng(bw, "rad/s", 7)],
      ["a = Δω / 2", eng(bw / 2, "rad/s", 7)],
      ["ω₁,₂ = √(ω₀² + a²) ∓ a", textNumber(model.w1, 10) + " / " + textNumber(model.w2, 10) + " rad/s"]
    ];
    $("formulas").innerHTML = formulas.map(([formula, value]) => `<div><dt>${formula}</dt><dd>${value}</dd></div>`).join("");
  }

  function cells(point, multiplier) {
    return [point.w / TAU, point.w, point.z, point.current * multiplier, point.angle, point.p];
  }

  function renderTable(model, multiplier) {
    const baseChecks = defaultChecks();
    const live = verify(model, rows);
    const allPass = [...baseChecks, ...live].every(([, pass]) => pass);
    set("table-i", "I " + $("amplitude").value + " (A)");
    $("points").innerHTML = rows.map(([name, point]) =>
      `<tr><th scope="row">${name}</th>${cells(point, multiplier).map((value, i) =>
        `<td>${textNumber(value, i < 2 ? 10 : 6)}</td>`).join("")}</tr>`).join("");
    set("checks", allPass
      ? `✓ ${baseChecks.length} default checks and ${live.length} current-model checks passed.`
      : "Check flagged: " + [...baseChecks, ...live].filter(([, pass]) => !pass).map(([label]) => label).join(", "));
    const buttons = $("landmarks");
    rows.slice(0, 3).forEach(([name, point, label], index) => {
      let button = buttons.children[index];
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.dataset.index = index;
        button.title = "Set drive to " + name.toLowerCase();
        buttons.append(button);
      }
      button.textContent = label + " · " + textNumber(point.w / frequencyFactor(), 10) + " " + unit;
    });
  }

  const guidePlugin = {
    id: "frequencyGuides",
    beforeDatasetsDraw(chart) {
      const { ctx, chartArea: area, scales: { x } } = chart;
      if (!area) return;
      ctx.save();
      const guides = (chart.$guides ?? []).filter(guide => guide.x >= x.min && guide.x <= x.max);
      guides.forEach(({ x: value, color, name }, i) => {
        const px = x.getPixelForValue(value);
        ctx.strokeStyle = color;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(px, area.top);
        ctx.lineTo(px, area.bottom);
        ctx.stroke();
        if (!name) return;
        ctx.fillStyle = color;
        ctx.font = "11px Consolas, monospace";
        ctx.textAlign = "center";
        const labelX = Math.max(area.left + 8, Math.min(area.right - 8, px));
        ctx.fillText(name, labelX, area.top - 5 - (i % 3) * 11);
      });
      ctx.restore();
    }
  };

  function renderCharts(samples, multiplier) {
    if (typeof Chart === "undefined") {
      $("chart-error").hidden = false;
      return;
    }
    const divisor = frequencyFactor();
    const axis = $("axis").value;
    const min = samples[0].w / divisor;
    const max = samples.at(-1).w / divisor;
    const definitions = [
      ["current-chart", point => point.current * multiplier, "Iₛ (" + $("amplitude").value + " A)", "A", colors.accent],
      ["impedance-chart", point => point.z, "|Z| (Ω)", "Ω", colors.mint],
      ["phase-chart", point => point.angle, "φ (°)", "°", colors.blue]
    ];
    definitions.forEach(([id, valueOf, label, symbol, color], index) => {
      const data = samples.map(point => ({ x: point.w / divisor, y: valueOf(point) }));
      const landmarks = rows.map(([name, point, short], i) => ({
        x: point.w / divisor, y: valueOf(point), name, short,
        color: [colors.blue, colors.accent, colors.blue, colors.ink][i]
      })).filter(point => point.x >= min && point.x <= max);
      const datasets = [
        { label, data, borderColor: color, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0 },
        { label: "Checkpoints", data: landmarks, showLine: false, pointRadius: 3, pointHoverRadius: 6,
          pointBackgroundColor: landmarks.map(point => point.color), pointBorderColor: colors.paper, pointBorderWidth: 1 }
      ];
      const scales = {
        x: {
          type: axis, min, max,
          title: { display: true, text: "Frequency (" + unit + ")", color: colors.muted },
          grid: { color: colors.grid }, border: { color: colors.line },
          ticks: { color: colors.muted, maxRotation: 0, autoSkip: true, maxTicksLimit: 5,
            callback: number => textNumber(number, Math.max(6, Math.min(14, 3 + Math.ceil(Math.log10(max / (max - min)))))) },
          afterBuildTicks(scale) {
            scale.ticks = Array.from({ length: 5 }, (_, i) => {
              const t = i / 4;
              const value = axis === "logarithmic"
                ? Math.exp(Math.log(min) * (1 - t) + Math.log(max) * t)
                : min + (max - min) * t;
              return { value };
            });
          }
        },
        y: { title: { display: true, text: label, color: colors.muted },
          grid: { color: colors.grid }, border: { color: colors.line },
          ticks: { color: colors.muted, maxTicksLimit: 6, callback: number => textNumber(number, 4) } }
      };
      if (!charts[index]) {
        charts[index] = new Chart($(id), {
          type: "line", data: { datasets }, plugins: [guidePlugin],
          options: {
            responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
            layout: { padding: { top: 32, right: 6 } },
            interaction: { mode: "nearest", axis: "x", intersect: false },
            plugins: { legend: { display: false }, tooltip: {
              backgroundColor: colors.paper, titleColor: colors.ink, bodyColor: colors.ink,
              borderColor: colors.line, borderWidth: 1, callbacks: {
              title: items => textNumber(items[0].raw.x, 12) + " " + unit,
              label: item => (item.raw.name ? item.raw.name + " · " : "") +
                (symbol === "°" ? textNumber(item.raw.y, 6) + "°" : eng(item.raw.y, symbol, 6))
            } } },
            onClick(event, elements, chart) {
              const hit = elements.find(item => item.datasetIndex === 1);
              if (hit) {
                const marker = chart.data.datasets[1].data[hit.index];
                const row = rows.find(([name]) => name === marker.name);
                tune(row[1].w);
              } else if (chart.isPointInArea(event)) {
                tune(chart.scales.x.getValueForPixel(event.x) * frequencyFactor());
              }
            },
            scales
          }
        });
      }
      const chart = charts[index];
      chart.$guides = landmarks.map(point => ({ x: point.x, color: point.color, name: point.short === "Drive" ? "" : point.short }));
      chart.data.datasets = datasets;
      chart.options.scales = scales;
      chart.update("none");
    });
  }

  function update() {
    const input = Object.fromEntries(ids.map(id => [id, $(id).valueAsNumber]));
    const invalid = ids.filter(id => !positive(input[id]));
    ids.forEach(id => $(id).setAttribute("aria-invalid", String(invalid.includes(id))));
    const alert = $("input-error");
    try {
      if (invalid.length) throw new RangeError("Enter a positive finite value in each field.");
      const model = resonance(input);
      const drive = operatingPoint(model, exactDrive ?? input.f * frequencyFactor());
      const range = $("range").value;
      const key = [input.r, input.l, input.c, input.v, range].join("/");
      if (sweepCache?.key !== key) sweepCache = { key, samples: sweep(model, range) };
      currentState = { model, drive };
      rows = checkpoints(model, drive);
    } catch (error) {
      alert.textContent = error.message + (currentState ? " Showing the last valid calculation." : "");
      alert.hidden = false;
      $("tune").disabled = true;
      $("export").disabled = true;
      $("open-report").disabled = true;
      set("regime", "Check inputs");
      return false;
    }
    alert.hidden = true;
    $("tune").disabled = false;
    $("export").disabled = false;
    $("open-report").disabled = false;
    const { model, drive } = currentState;
    const multiplier = factor();
    renderReadings(model, drive, multiplier);
    renderPhasor(drive, multiplier);
    renderTable(model, multiplier);
    if (hasRun) renderCharts(sweepCache.samples, multiplier);
    return true;
  }

  function reset() {
    for (const [id, value] of Object.entries(DEFAULTS)) $(id).value = value;
    $("unit").value = unit = "Hz";
    $("amplitude").value = "RMS";
    $("range").value = "near";
    $("axis").value = "linear";
    tune(resonance(DEFAULTS).w0);
  }

  $("controls").addEventListener("submit", event => {
    event.preventDefault();
    if (!update()) {
      const invalidInput = ids.map($).find(input => input.getAttribute("aria-invalid") === "true");
      (invalidInput || $("input-error")).focus();
      return;
    }
    hasRun = true;
    ["simulation-results", "response", "current-vectors", "theory"].forEach(id => { $(id).hidden = false; });
    document.querySelectorAll("[data-after-run]").forEach(link => { link.hidden = false; });
    renderCharts(sweepCache.samples, factor());
    set("run-status", "Simulation results are ready.");
    $("results-heading").focus({ preventScroll: true });
    $("results-heading").scrollIntoView({ block: "start" });
  });
  ids.forEach(id => $(id).addEventListener("input", () => {
    if (id === "f") exactDrive = undefined;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  }));
  $("unit").addEventListener("change", () => {
    const w = exactDrive ?? $("f").valueAsNumber * frequencyFactor();
    unit = $("unit").value;
    if (positive(w)) setDrive(w);
    update();
  });
  ["amplitude", "range", "axis"].forEach(id => $(id).addEventListener("change", update));
  $("reset").addEventListener("click", reset);
  $("tune").addEventListener("click", () => tune(currentState.model.w0));
  $("landmarks").addEventListener("click", event => {
    const button = event.target.closest("button");
    if (button) tune(rows[Number(button.dataset.index)][1].w);
  });
  $("export").addEventListener("click", () => {
    const header = "point,frequency_hz,omega_rad_s,impedance_ohm,current_" +
      $("amplitude").value.toLowerCase() + "_a,phase_deg,real_power_w";
    const csv = [header, ...rows.map(([name, point]) => [name, ...cells(point, factor())].join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "resonance-lab-checkpoints.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  reset();
  // Capture source inputs and preserve the workbench's exact drive frequency.
  window.captureLabConfiguration = () => {
    return {
      r: $("r").valueAsNumber, l: $("l").valueAsNumber, c: $("c").valueAsNumber,
      v: $("v").valueAsNumber, w: exactDrive ?? $("f").valueAsNumber * frequencyFactor(),
      mode: $("amplitude").value, axis: $("axis").value, range: $("range").value, unit
    };
  };
}

if (typeof document !== "undefined" && document.getElementById("controls")) init();
if (typeof module !== "undefined") {
  module.exports = { DEFAULTS, resonance, operatingPoint, sweep, checkpoints, verify, defaultChecks };
  if (require.main === module) {
    const checks = defaultChecks();
    for (const [label, pass] of checks) console.log((pass ? "PASS " : "FAIL ") + label);
    if (checks.some(([, pass]) => !pass)) process.exitCode = 1;
  }
}


