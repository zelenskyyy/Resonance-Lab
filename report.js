"use strict";

(() => {
  const VERSION = 1;
  const DEFAULT_TITLE = "Parallel RLC resonance";
  const MAX_PAYLOAD = 1600;
  const MAX_QR_URL = 760;
  const META_FIELDS = { student: 64, enrollment: 36, course: 64, title: 84 };
  const FIELD_LABELS = { student: "Student name", enrollment: "Enrollment number", course: "Course", title: "Experiment title" };
  const INK = "#232a28";
  const MUTED = "#58615c";
  const BLUE = "#315e72";
  const COPPER = "#9d5031";
  const TEAL = "#286e63";
  const LINE = "#dcd8ce";
  const PAPER = "#f5f2eb";
  const $ = id => document.getElementById(id);
  const configKeys = ["r", "l", "c", "v", "w", "mode", "axis", "range", "unit"];
  const options = { mode: ["RMS", "Peak"], axis: ["linear", "logarithmic"], range: ["near", "wide"], unit: ["Hz", "rad/s"] };
  const libs = {
    pdf: {
      url: "https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js",
      integrity: "sha384-qovJwSBbRDPP5cEjCp8S0UP66wrvnjaa60XMOGzTNanrThcrGfXfnZkvgY8N1KT3",
      get: () => window.jspdf?.jsPDF
    },
    qr: {
      url: "https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.js",
      integrity: "sha384-e9EFD6BGC90bkW9aDV5xbbBfzwN7G8YImHao2lfLVKV/hPB0E0go+H3I64h7oHtA",
      get: () => window.qrcode
    }
  };

  function loadLibrary(name) {
    const lib = libs[name];
    if (lib.get()) return Promise.resolve(lib.get());
    if (!lib.pending) {
      lib.pending = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        const fail = () => {
          script.remove();
          reject(new Error("Could not load the " + name.toUpperCase() + " library. Check your connection and retry."));
        };
        script.src = lib.url;
        script.integrity = lib.integrity;
        script.crossOrigin = "anonymous";
        script.referrerPolicy = "no-referrer";
        const timeout = setTimeout(fail, 12000);
        script.onload = () => {
          clearTimeout(timeout);
          if (lib.get()) resolve(lib.get());
          else fail();
        };
        script.onerror = () => { clearTimeout(timeout); fail(); };
        document.head.append(script);
      }).catch(error => { lib.pending = undefined; throw error; });
    }
    return lib.pending;
  }

  function metadata(values) {
    return Object.fromEntries(Object.entries(META_FIELDS).map(([key, limit]) => {
      const value = values[key] ?? "";
      if (typeof value !== "string" || value.length > limit ||
          /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value) ||
          /[\ud800-\udfff]/u.test(value)) {
        throw new Error("Invalid " + FIELD_LABELS[key].toLowerCase() + ".");
      }
      return [key, value.trim()];
    }));
  }

  function snapshot(config, student, date) {
    if (typeof date !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString() !== date) {
      throw new Error("Invalid report generation date.");
    }
    for (const [key, valid] of Object.entries(options)) {
      if (!valid.includes(config[key])) throw new Error("Invalid report display settings.");
    }
    const model = resonance(config);
    const drive = operatingPoint(model, config.w);
    return {
      version: VERSION, date, config: { ...config }, student: metadata(student),
      model, drive, rows: checkpoints(model, drive), samples: sweep(model, config.range)
    };
  }

  function encode(report, includeMetadata) {
    const values = [report.version, ...configKeys.map(key => report.config[key]), report.date];
    if (includeMetadata && Object.values(report.student).some(Boolean)) {
      values.push(Object.keys(META_FIELDS).map(key => report.student[key]));
    }
    const bytes = new TextEncoder().encode(JSON.stringify(values));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decode(fragment) {
    if (!fragment || fragment === "#") throw new Error("This URL is missing a report. Open the full link from Resonance Lab.");
    if (fragment.length > MAX_PAYLOAD + 3) throw new Error("This report link is too long.");
    if (!/^#r=[A-Za-z0-9_-]+$/.test(fragment)) throw new Error("This report link is corrupted.");
    try {
      const raw = fragment.slice(3).replace(/-/g, "+").replace(/_/g, "/");
      const bytes = Uint8Array.from(atob(raw), char => char.charCodeAt(0));
      const values = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      if (!Array.isArray(values)) throw new Error("Invalid shape");
      if (values[0] !== VERSION) return { error: "This report link uses an unsupported version." };
      if (values.length !== 11 && values.length !== 12) throw new Error("Invalid shape");
      const student = values[11];
      if (values.length === 12 && (!Array.isArray(student) || student.length !== 4 ||
          !student.every(value => typeof value === "string"))) throw new Error("Invalid metadata");
      const config = Object.fromEntries(configKeys.map((key, i) => [key, values[i + 1]]));
      const details = Object.fromEntries(Object.keys(META_FIELDS).map((key, i) => [key, student?.[i] ?? ""]));
      return { report: snapshot(config, details, values[10]) };
    } catch {
      throw new Error("This report link is corrupted or contains invalid circuit values.");
    }
  }

  function publicReportURL(report, includeMetadata) {
    const configured = window.RESONANCE_LAB_CONFIG?.productionBaseURL;
    if (!configured) return null;
    let base;
    try {
      base = new URL(configured);
    } catch {
      return null;
    }
    const host = base.hostname;
    if (base.protocol !== "https:" || base.username || base.password || base.port || base.search || base.hash ||
        !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(host) ||
        /\.(?:localhost|local|test|invalid|internal|lan|home|example|onion)$/i.test(host)) return null;
    if (!base.pathname.endsWith("/")) base.pathname += "/";
    const url = new URL("report.html", base);
    url.hash = "r=" + encode(report, includeMetadata);
    return url.href;
  }

  function n(value, digits = 9) {
    if (value === 0) return "0";
    return Number(value.toPrecision(digits)).toString();
  }

  const title = report => report.student.title || DEFAULT_TITLE;
  const generated = report => report.date.slice(0, 10) + " · " + report.date.slice(11, 19) + " UTC";
  const summary = report => {
    const { config, model, drive } = report;
    return `R ${n(config.r)} Ω · L ${n(config.l)} mH · C ${n(config.c)} µF · ${n(config.v)} V peak
Drive ${n(drive.w / TAU, 12)} Hz · Resonance ${n(model.w0 / TAU, 12)} Hz · ${config.mode} display`;
  };

  function buildPDF(PDF, report) {
    const doc = new PDF({ unit: "mm", format: "a4", compress: true, putOnlyUsedFonts: true, precision: 7 });
    const { config, model, drive, rows, samples } = report;
    const mult = config.mode === "Peak" ? ROOT2 : 1;
    const width = 174;
    const left = 18;
    const right = left + width;
    const rule = (x1, y1, x2, y2, color = LINE, weight = .25) => {
      doc.setDrawColor(color).setLineWidth(weight).line(x1, y1, x2, y2);
    };
    const text = (value, x, y, size = 10, color = INK, style = "normal", align = "left", font = "helvetica") => {
      doc.setFont(font, style).setFontSize(size).setTextColor(color).text(String(value), x, y, { align });
    };
    const block = (value, x, y, maxWidth = width, size = 10) => {
      doc.setFont("helvetica", "normal").setFontSize(size).setTextColor(INK);
      const lines = doc.splitTextToSize(value, maxWidth);
      doc.text(lines, x, y);
    };
    const label = (value, x, y) => text(value, x, y, 8.5, COPPER, "bold");
    const section = (name, y) => text(name, left, y, 15, INK, "bold");
    const page = (number, heading) => {
      if (number > 1) doc.addPage();
      label("RESONANCE LAB", left, 16);
      text("PARALLEL RLC  /  LAB REPORT V" + VERSION, right, 16, 8, MUTED, "normal", "right");
      rule(left, 20, right, 20);
      rule(left, 278, right, 278);
      text("IDEAL SINUSOIDAL STEADY STATE", left, 284, 8, MUTED);
      text(String(number).padStart(2, "0") + " / 04", right, 284, 8, MUTED, "normal", "right");
      if (heading) text(heading, left, 34, 21, INK, "bold");
    };

    function table(y, headers, data, widths, size = 9) {
      const rowHeight = 8;
      [headers, ...data].forEach((row, i) => {
        const top = y + i * rowHeight;
        if (i === 0 || i % 2 === 0) doc.setFillColor(PAPER).rect(left, top, width, rowHeight, "F");
        let x = left;
        row.forEach((value, col) => {
          const style = i === 0 ? "bold" : "normal";
          doc.setFont("helvetica", style).setFontSize(size);
          const available = widths[col] - 4;
          const measured = doc.getTextWidth(String(value));
          const fitted = measured > available ? size * available / measured : size;
          text(value, x + 2.5, top + 5.2, fitted, i === 0 ? BLUE : INK, style);
          x += widths[col];
        });
        rule(left, top + rowHeight, right, top + rowHeight);
      });
    }

    function coverField(value, x, y, available, size, bold = false) {
      if (/^[\u0020-\u007e\u00a0-\u00ff]+$/u.test(value)) {
        doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size);
        while (doc.getTextWidth(value) > available && size > 1) doc.setFontSize(--size);
        text(value, x, y, size, INK, bold ? "bold" : "normal");
        return;
      }
      // Preserve Unicode names in a print-resolution strip while the rest of the PDF stays vector.
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(available * 12);
      canvas.height = Math.ceil(size * .65 * 12);
      const ctx = canvas.getContext("2d");
      const pixels = Math.round(size * .3528 * 12);
      ctx.font = (bold ? "bold " : "") + pixels + "px sans-serif";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = INK;
      ctx.fillText(value, 0, pixels, canvas.width);
      doc.addImage(canvas, "PNG", x, y - pixels / 12, canvas.width / 12, canvas.height / 12);
    }

    function polyline(points, color = INK, weight = .55) {
      const [first, ...rest] = points;
      let previous = first;
      const offsets = rest.map(point => {
        const delta = [point[0] - previous[0], point[1] - previous[1]];
        previous = point;
        return delta;
      });
      doc.setDrawColor(color).setLineWidth(weight).lines(offsets, first[0], first[1]);
    }

    function arrow(x, y, toX, toY, color, dashed = false) {
      const dx = toX - x;
      const dy = toY - y;
      const length = Math.hypot(dx, dy);
      if (length < .4) return;
      const head = Math.min(2.2, length * .45);
      const ux = dx / length;
      const uy = dy / length;
      if (dashed) doc.setLineDashPattern([1.2, .85], 0);
      rule(x, y, toX, toY, color, .55);
      doc.setLineDashPattern([], 0);
      doc.setFillColor(color).triangle(toX, toY,
        toX - head * (ux - .45 * uy), toY - head * (uy + .45 * ux),
        toX - head * (ux + .45 * uy), toY - head * (uy - .45 * ux), "F");
    }

    function circuit() {
      const top = 182;
      const bottom = 229;
      const middle = 206;
      doc.setFillColor(PAPER).roundedRect(left, 174, width, 72, 2, 2, "F");
      polyline([[41, middle - 7], [41, top], [166, top], [166, 203]]);
      polyline([[166, 209], [166, bottom], [41, bottom], [41, middle + 7]]);
      doc.setDrawColor(INK).setLineWidth(.55).circle(41, middle, 7);
      polyline(Array.from({ length: 26 }, (_, i) =>
        [36 + i * .4, middle - 2.2 * Math.sin(i * TAU / 25)]), COPPER, .45);
      polyline([[83, top], [83, 195], [80, 198], [86, 201], [80, 204], [86, 207], [80, 210], [83, 213], [83, bottom]]);
      const coil = [[123, top], [123, 195]];
      for (let turn = 0; turn < 4; turn++) {
        for (let i = 1; i <= 10; i++) {
          const angle = Math.PI * i / 10;
          coil.push([123 + 3 * Math.sin(angle), 195 + turn * 4.5 + 2.25 * (1 - Math.cos(angle))]);
        }
      }
      polyline([...coil, [123, bottom]]);
      rule(160, 203, 172, 203, INK, .55);
      rule(160, 209, 172, 209, INK, .55);
      [83, 123].forEach(x => [top, bottom].forEach(y => doc.setFillColor(INK).circle(x, y, .8, "F")));
      arrow(51, 179, 66, 179, BLUE);
      text("Is", 58, 176.9, 8, BLUE, "bold", "center");
      [[83, "Ir"], [123, "Il"], [166, "Ic"]].forEach(([x, name]) => {
        arrow(x + 7, 186, x + 7, 193, BLUE);
        text(name, x + 10, 191, 8, BLUE);
      });
      [[41, "AC source"], [83, "R"], [123, "L"], [166, "C"]].forEach(([x, name]) => text(name, x, 239, 9, INK, "bold", "center"));
    }

    function responsePlot(y, name, value, yUnit, color, phase = false) {
      const x1 = 44, x2 = 185, y1 = y + 19, y2 = y + 55;
      const log = config.axis === "logarithmic";
      const divisor = config.unit === "Hz" ? TAU : 1;
      const minimum = samples[0].w / divisor;
      const maximum = samples.at(-1).w / divisor;
      const logSpan = Math.log(maximum) - Math.log(minimum);
      const useLog = log && logSpan > 0;
      const ratio = f => useLog ? (Math.log(f) - Math.log(minimum)) / logSpan : (f - minimum) / (maximum - minimum);
      const x = w => x1 + (x2 - x1) * ratio(w / divisor);
      const yMax = phase ? 90 : Math.max(...samples.map(value));
      const vertical = v => phase ? (v / yMax + 1) / 2 : v / yMax;
      const yy = v => y2 - (y2 - y1) * vertical(v);
      const digits = Math.max(6, Math.min(16, 3 + Math.ceil(Math.log10(maximum / (maximum - minimum)))));
      text(name, left, y, 12, INK, "bold");
      for (let i = 0; i <= 4; i++) {
        const fraction = i / 4;
        const py = y2 - fraction * (y2 - y1);
        rule(x1, py, x2, py);
        const tick = useLog ? Math.exp(Math.log(minimum) + fraction * logSpan)
          : minimum + fraction * (maximum - minimum);
        text(n(tick, digits), x1 + fraction * (x2 - x1), y2 + 4, 7.4, MUTED, "normal", "center");
        text(n(yMax * (phase ? 2 * fraction - 1 : fraction), 5), x1 - 2, py + 1, 7.4, MUTED, "normal", "right");
      }
      const markers = [[model.w1, "f1", BLUE], [model.w0, "f0", COPPER], [model.w2, "f2", BLUE]];
      markers.forEach(([w, mark, markColor], index) => {
        const px = x(w);
        doc.setLineDashPattern([.8, .85], 0);
        rule(px, y1, px, y2, markColor, .22);
        doc.setLineDashPattern([], 0);
        text(mark, px, y1 - 2 - index * 3, 8, markColor, "bold", "center");
      });
      polyline(samples.map(point => [x(point.w), yy(value(point))]), color, .52);
      markers.forEach(([w, , markColor], i) => {
        doc.setFillColor(markColor).circle(x(w), yy(value(rows[i][1])), .7, "F");
      });
      const driveValue = value(drive);
      if (drive.w >= samples[0].w && drive.w <= samples.at(-1).w) {
        doc.setDrawColor(INK).setLineWidth(.3).circle(x(drive.w), yy(driveValue), 1.2, "S");
      }
      text(yUnit, left, y1 - 1, 8, MUTED);
      text("Frequency (" + config.unit + ")", (x1 + x2) / 2, y2 + 9, 8, MUTED, "normal", "center");
    }

    function phasors() {
      const x = 51;
      const y = 80;
      const max = Math.max(drive.ir, drive.il, drive.ic, drive.current);
      const length = 23;
      const diagram = (ox, oy, scale, radius, branches) => {
        rule(ox - 12, oy, ox + radius + 8, oy);
        rule(ox, oy - radius - 2, ox, oy + radius + 2);
        if (branches) {
          arrow(ox, oy, ox, oy - drive.ic / scale * radius, TEAL);
          arrow(ox, oy, ox, oy + drive.il / scale * radius, BLUE);
        }
        const endX = ox + drive.ir / scale * radius;
        arrow(ox, oy, endX, oy, COPPER);
        arrow(ox, oy, endX, oy - drive.iy / scale * radius, INK, true);
        doc.setFillColor(INK).circle(ox, oy, .6, "F");
      };
      diagram(x, y, max, length, true);
      text("+j", x + 2, y - 24, 8, MUTED);
      text("V at 0°", x + length + 8, y + 2, 8, MUTED);
      if (drive.ir / max < .12 || drive.current / max < .2) {
        diagram(112, y + 10, drive.current, 10, false);
        text("Ir / Is detail", 98, y - 6, 8, MUTED);
      }
      const values = [
        ["Ir  In phase", drive.ir, COPPER],
        ["Il  Lags 90°", drive.il, BLUE],
        ["Ic  Leads 90°", drive.ic, TEAL],
        ["Is  Vector sum (dashed)", drive.current, INK]
      ];
      values.forEach(([name, value, color], i) => {
        const py = 61 + i * 10;
        rule(133, py - 1, 138, py - 1, color, .6);
        text(name, 141, py, 8, color, "bold");
        text(n(value * mult, 7) + " A", right, py + 4, 8, INK, "normal", "right");
      });
    }

    const pdfDate = "D:" + report.date.slice(0, 19).replace(/\D/g, "") + "+00'00'";
    doc.setCreationDate(pdfDate);
    doc.setDocumentProperties({ title: "Resonance Lab - Parallel RLC laboratory report", subject: "Ideal parallel RLC AC analysis", creator: "Resonance Lab" });

    page(1);
    doc.setFillColor(PAPER).roundedRect(left, 37, width, 74, 3, 3, "F");
    label("AC CIRCUIT ANALYSIS", 25, 53);
    text("Laboratory report", 25, 70, 29, INK, "bold");
    coverField(title(report), 25, 87, 158, 17, true);
    text(generated(report), 25, 101, 10, MUTED);
    const coverRows = ["student", "enrollment", "course"].filter(key => report.student[key]);
    coverRows.forEach((key, i) => {
      const y = 125 + i * 12;
      label(FIELD_LABELS[key].toUpperCase(), left, y);
      coverField(report.student[key], 67, y, 123, 11);
      rule(left, y + 4, right, y + 4);
    });
    section("Aim", 171);
    block("Investigate the sinusoidal steady-state response of an ideal parallel RLC circuit, identify resonance and the impedance -3 dB frequencies, and relate branch-current cancellation to the source current.", left, 178);
    section("Apparatus and software", 200);
    block("Ideal sinusoidal voltage source, resistor, inductor, and capacitor. Resonance Lab evaluates the circuit analytically in a web browser.", left, 207);
    section("Given circuit", 226);
    table(231, ["Resistance", "Inductance", "Capacitance", "Peak voltage", "RMS voltage"], [[
      n(config.r) + " ohm", n(config.l) + " mH", n(config.c) + " µF",
      n(config.v) + " V", n(model.rms) + " V"
    ]], [35, 35, 35, 35, 34]);
    block("Source: v(t) = " + n(config.v) + " sin(omega t) V, omega = " + n(drive.w, 12) + " rad/s.", left, 259);

    page(2, "Mathematical model");
    block("Use SI units: L = L(mH) × 10^-3 H and C = C(µF) × 10^-6 F. Each branch sees the same voltage, Vrms = Vpeak/sqrt(2). Positive source-current phase means current leads voltage.", left, 44);
    table(56, ["Quantity", "Relation", "At selected drive"], [
      ["Admittance", "G = 1/R,  B = omega C - 1/(omega L)", "Y = " + n(model.g, 6) + " + j(" + n(drive.b, 6) + ") S"],
      ["Impedance", "|Y| = sqrt(G² + B²),  |Z| = 1/|Y|", n(drive.z) + " ohm"],
      ["Branch currents", "Ir = Vrms/R,  Il = Vrms/(omega L),  Ic = Vrms omega C", "RMS magnitudes"],
      ["Source current", "Is = Vrms |Y|,  phasor = Ir + j(Ic - Il)", n(drive.current) + " A RMS"],
      ["Phase / power factor", "phase = atan2(B, G),  PF = |cos(phase)|", n(drive.angle, 6) + "° / " + n(drive.pf, 6)]
    ], [39, 92, 43], 8);
    section("Resonance and bandwidth", 116);
    table(121, ["Quantity", "Relation", "Calculated value"], [
      ["Natural frequency", "omega0 = 1/sqrt(LC),  f0 = omega0/(2 pi)", n(model.w0, 11) + " rad/s / " + n(model.w0 / TAU, 10) + " Hz"],
      ["Quality factor", "Q = R sqrt(C/L)", n(model.q, 9)],
      ["Bandwidth", "BW = 1/(RC),  BW(Hz) = BW/(2 pi)", n(model.bw, 10) + " rad/s / " + n(model.bw / TAU, 9) + " Hz"],
      ["Cutoff frequencies", "a = BW/2,  omega1,2 = sqrt(omega0² + a²) -/+ a", n(model.w1, 12) + " / " + n(model.w2, 12) + " rad/s"]
    ], [39, 82, 53], 8);
    section("Parallel RLC circuit", 169);
    circuit();
    block("The arrows indicate the branch-current reference directions. At resonance the reactive branch currents cancel in the source-current sum.", left, 255);

    page(3, "Frequency response");
    block((config.range === "near" ? "Near-resonance view" : "Wide sweep") + " · " + config.axis +
      " frequency axis. Vertical guides mark f1, f0, and f2. A ring marks the selected drive when it is within the plot.", left, 44, width, 9);
    responsePlot(60, "Source current", point => point.current * mult, "A " + config.mode, BLUE);
    responsePlot(131, "Impedance magnitude", point => point.z, "ohm", COPPER);
    responsePlot(202, "Current phase", point => point.angle, "deg", TEAL, true);

    page(4, "Verification and results");
    block("Current phasors use the source voltage as the 0° reference. Values below use the " + config.mode + " display.", left, 43);
    phasors();
    section("Model checkpoints", 118);
    table(123, ["Point", "Hz", "rad/s", "|Z| (ohm)", "Is (A)", "Phase (°)", "P (W)"],
      rows.map(([name, point]) => [name, n(point.w / TAU, 12), n(point.w, 12), n(point.z, 7),
        n(point.current * mult, 7), n(point.angle, 6), n(point.p, 7)]), [31, 29, 29, 22, 24, 21, 18], 7.5);
    const checks = verify(model, rows);
    const passed = checks.filter(([, pass]) => pass).length;
    text(passed + "/" + checks.length + " model checks passed (cutoff span, impedance, current, phase and real power).", left, 169, 8, passed === checks.length ? TEAL : COPPER);
    section("Power at the selected drive", 181);
    table(186, ["Real power (W)", "Reactive power (var)", "Apparent power (VA)"], [[
      n(drive.p) + "  |  Vrms²/R", n(drive.reactive) + "  |  -Vrms² B", n(drive.apparent) + "  |  Vrms Is(rms)"
    ]], [58, 58, 58], 9);
    section("Observations and conclusion", 213);
    block("At resonance, Il and Ic cancel. The source current reaches its minimum, impedance reaches R, and the current phase crosses 0°. The impedance -3 dB points occur at R/sqrt(2), where source current rises to sqrt(2) times its minimum.", left, 221);
    block("With the source voltage fixed, resistor power is Vrms²/R at every frequency. The cutoffs describe the impedance response. Below resonance current lags, and above resonance current leads.", left, 241);
    block("Assumptions: ideal parallel components, a fixed sinusoidal voltage source and steady-state operation. Values are analytical predictions.", left, 260, width, 9);
    return doc.output("blob");
  }

  function downloadPDF(blob) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "ResonanceLab_ParallelRLC_Report.pdf";
    anchor.hidden = true;
    document.body.append(anchor);
    try {
      anchor.click();
    } finally {
      anchor.remove();
      // Give the browser time to consume the Blob after the download starts.
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  }

  function setError(element, message) {
    element.textContent = message;
    element.hidden = !message;
  }

  function initDialog() {
    const dialog = $("report-dialog");
    const form = $("report-form");
    const status = $("report-status");
    const error = $("report-error");
    const download = $("download-report");
    const toggleQR = $("show-qr");
    const panel = $("report-qr-panel");
    const image = $("report-qr");
    const copy = $("copy-report");
    const link = $("report-link");
    const note = $("share-note");
    let activeReport;
    let PDF;
    let session = 0;
    let qrRequest = 0;

    function hideQR() {
      qrRequest++;
      panel.hidden = true;
      image.hidden = true;
      image.removeAttribute("src");
      copy.hidden = true;
      link.hidden = true;
      link.value = "";
      note.textContent = "";
      toggleQR.setAttribute("aria-expanded", "false");
      toggleQR.textContent = "Show QR Code";
    }

    async function loadPDF() {
      const request = session;
      download.disabled = true;
      status.textContent = "Loading PDF tools…";
      try {
        const library = await loadLibrary("pdf");
        if (request !== session || !dialog.open) return;
        PDF = library;
        status.textContent = "";
      } catch (problem) {
        if (request !== session || !dialog.open) return;
        status.textContent = problem.message;
      } finally {
        if (request === session && dialog.open) download.disabled = !activeReport;
      }
    }

    $("open-report").addEventListener("click", () => {
      session++;
      hideQR();
      setError(error, "");
      status.textContent = "";
      try {
        activeReport = snapshot(window.captureLabConfiguration(), {}, new Date().toISOString());
        $("report-summary").textContent = summary(activeReport);
      } catch (problem) {
        activeReport = undefined;
        $("report-summary").textContent = "";
        setError(error, problem.message);
      }
      toggleQR.disabled = !activeReport;
      download.disabled = !activeReport;
      dialog.showModal();
      if (activeReport && !PDF) loadPDF();
    });
    $("close-report").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => { session++; hideQR(); });
    form.addEventListener("submit", event => event.preventDefault());
    form.addEventListener("input", () => { hideQR(); setError(error, ""); });

    function withCover() {
      const details = new FormData(form);
      return { report: { ...activeReport, student: metadata(Object.fromEntries(details)) }, include: details.has("include") };
    }

    download.addEventListener("click", () => {
      if (!activeReport) return;
      setError(error, "");
      if (!PDF) {
        loadPDF();
        return;
      }
      try {
        // Build and dispatch within this gesture, including on mobile browsers.
        downloadPDF(buildPDF(PDF, withCover().report));
      } catch (problem) {
        setError(error, problem.message || "The report could not be generated.");
      }
    });

    toggleQR.addEventListener("click", async () => {
      if (!panel.hidden) { hideQR(); return; }
      const request = ++qrRequest;
      setError(error, "");
      panel.hidden = false;
      toggleQR.setAttribute("aria-expanded", "true");
      toggleQR.textContent = "Hide QR";
      try {
        const { report, include } = withCover();
        const fullURL = publicReportURL(report, include);
        const reduced = fullURL && fullURL.length > MAX_QR_URL;
        const url = reduced ? publicReportURL(report, false) : fullURL;
        if (!url || url.length > MAX_QR_URL) {
          note.textContent = url ? "This link is too long for a scannable QR. Download the PDF on this device."
            : "Phone transfer needs a configured production HTTPS URL. Download the PDF on this device.";
          return;
        }
        note.textContent = "Preparing QR…";
        link.value = url;
        copy.hidden = false;
        const privacy = reduced ? "The link omits cover details to keep the QR readable. Your PDF includes them."
          : !include && Object.values(report.student).some(Boolean) ? "The link excludes the optional cover details." : "";
        const makeQR = await loadLibrary("qr");
        if (request !== qrRequest || !dialog.open) return;
        const qr = makeQR(0, "M");
        qr.addData(url);
        qr.make();
        image.src = qr.createDataURL(5, 20);
        image.hidden = false;
        note.textContent = ["Scan with your phone camera, then tap Download PDF.", privacy].filter(Boolean).join(" ");
      } catch (problem) {
        if (request !== qrRequest || !dialog.open) return;
        note.textContent = link.value ? "The QR could not be generated. Copy the report link to open it on your phone."
          : problem.message || "The report link could not be generated.";
      }
    });

    copy.addEventListener("click", async () => {
      const request = qrRequest;
      try {
        await navigator.clipboard.writeText(link.value);
        if (request === qrRequest) status.textContent = "Report link copied.";
      } catch {
        if (request !== qrRequest) return;
        link.hidden = false;
        link.focus();
        link.select();
        status.textContent = "Copy the selected link manually.";
      }
    });
  }

  function initShared() {
    const error = $("shared-error");
    const status = $("shared-status");
    const download = $("shared-download");
    const retry = $("shared-retry");
    let run = 0;
    let blob;
    async function show() {
      const request = ++run;
      blob = undefined;
      download.hidden = true;
      retry.hidden = true;
      $("shared-title").textContent = "Report preview";
      $("shared-summary").textContent = "";
      $("shared-details").replaceChildren();
      status.textContent = "";
      setError(error, "");
      let report;
      try {
        const decoded = decode(location.hash);
        if (decoded.error) throw new Error(decoded.error);
        report = decoded.report;
      } catch (problem) {
        setError(error, problem.message);
        return;
      }
      $("shared-title").textContent = title(report);
      $("shared-summary").textContent = summary(report);
      const entries = [
        ["Generated", generated(report)],
        ...["student", "enrollment", "course"].filter(key => report.student[key]).map(key => [FIELD_LABELS[key], report.student[key]])
      ];
      entries.forEach(([name, value]) => {
        const row = document.createElement("div");
        const label = document.createElement("dt");
        const detail = document.createElement("dd");
        label.textContent = name;
        detail.textContent = value;
        row.append(label, detail);
        $("shared-details").append(row);
      });
      status.textContent = "Preparing A4 report…";
      try {
        const PDF = await loadLibrary("pdf");
        if (request !== run) return;
        blob = buildPDF(PDF, report);
        download.hidden = false;
        status.textContent = "";
      } catch (problem) {
        if (request !== run) return;
        status.textContent = "";
        setError(error, problem.message || "The report could not be prepared.");
        retry.hidden = false;
      }
    }
    download.addEventListener("click", () => { if (blob) downloadPDF(blob); });
    retry.addEventListener("click", show);
    window.addEventListener("hashchange", show);
    show();
  }

  if ($("report-dialog")) initDialog();
  if ($("shared-report")) initShared();
})();


