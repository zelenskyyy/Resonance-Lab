"use strict";

(() => {
  const canvas = document.getElementById("hero-wave");
  const ctx = canvas?.getContext("2d", { alpha: true });
  if (!ctx) return;

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let width, height, compact, strands, steps, x, y, inks;
  let visible = true;
  let frame = 0;
  let last = 0;
  let time = 0;

  function resize() {
    ({ width, height } = canvas.getBoundingClientRect());
    if (!width || !height) return;
    compact = width < 640;
    const density = Math.min(devicePixelRatio || 1, compact ? 1.35 : 1.65, Math.sqrt(1900000 / (width * height)));
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    strands = compact ? 29 : 49;
    steps = compact ? 84 : 132;
    x = new Float32Array(strands * (steps + 1));
    y = new Float32Array(x.length);
    inks = Array.from({ length: strands }, (_, j) => {
      const depth = j / (strands - 1);
      const alpha = .25 + .55 * Math.pow(Math.sin(Math.PI * depth), 1.3) + .16 * (j % 7 === 0);
      const ink = ctx.createLinearGradient(0, 0, width, 0);
      const aqua = opacity => `rgba(${Math.round(65 + depth * 66)},${Math.round(150 + depth * 64)},${Math.round(184 + depth * 53)},${opacity})`;
      ink.addColorStop(0, aqua(0));
      ink.addColorStop(compact ? .14 : .32, aqua(compact ? alpha * .48 : alpha * .06));
      ink.addColorStop(compact ? .37 : .53, aqua(alpha * .87));
      ink.addColorStop(.77, aqua(alpha));
      ink.addColorStop(1, aqua(alpha * .22));
      return ink;
    });
    draw();
  }

  function draw() {
    if (!x) return;
    ctx.clearRect(0, 0, width, height);
    const origin = compact ? -.22 : .18;
    const span = compact ? 1.43 : .9;
    const center = compact ? .65 : .52;
    const amplitude = Math.min(height * (compact ? .23 : .30), width * (compact ? .34 : .18));

    for (let j = 0; j < strands; j++) {
      const z = j / (strands - 1) - .5;
      const offset = j * (steps + 1);
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const envelope = Math.sin(Math.PI * u) ** .72;
        const p = u * 7.7 - time;
        const front = Math.sin(p + z * 2.1);
        const fold = Math.sin(u * 11.2 + time * .31 + z * 2.9);
        x[offset + i] = width * (origin + span * u + z * (.061 + .036 * fold) * envelope);
        y[offset + i] = height * center + amplitude *
          (envelope * (.92 * front + .21 * fold + z * (.66 + .45 * Math.cos(p - .42))) - .36 * (u - .5));
      }
    }

    const crossInk = inks[Math.round(strands * .24)];
    ctx.strokeStyle = crossInk;
    ctx.lineWidth = .55;
    ctx.globalAlpha = .29;
    ctx.beginPath();
    for (let i = 4; i < steps; i += compact ? 4 : 3) {
      ctx.moveTo(x[i], y[i]);
      for (let j = 1; j < strands; j++) {
        const index = j * (steps + 1) + i;
        ctx.lineTo(x[index], y[index]);
      }
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    for (let j = 0; j < strands; j++) {
      const start = j * (steps + 1);
      ctx.strokeStyle = inks[j];
      ctx.lineWidth = j % 9 === 0 ? 1.12 : .66;
      ctx.beginPath();
      ctx.moveTo(x[start], y[start]);
      for (let i = 1; i <= steps; i++) ctx.lineTo(x[start + i], y[start + i]);
      if (j % 9 === 0) {
        ctx.globalAlpha = .17;
        ctx.lineWidth = 3.4;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1.12;
      }
      ctx.stroke();
    }

    const count = compact ? 33 : 64;
    for (let k = 0; k < count; k++) {
      const u = (k * .618034 + time * (.034 + (k % 5) * .008)) % 1;
      const col = u * steps;
      const index = (k * 19 % strands) * (steps + 1) + Math.floor(col);
      const delta = col % 1;
      const px = x[index] + (x[index + 1] - x[index]) * delta;
      const py = y[index] + (y[index + 1] - y[index]) * delta;
      const intensity = Math.sin(Math.PI * u) ** 2 * Math.min(1, Math.max(0, (px / width - (compact ? .08 : .36)) * 3.5));
      ctx.fillStyle = `rgba(177,231,247,${intensity * (.31 + .14 * (k % 4))})`;
      ctx.beginPath();
      ctx.arc(px, py, k % 9 === 0 ? 1.52 : .86, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function tick(now) {
    frame = 0;
    if (!visible || document.hidden || reduced.matches) return;
    if (now - last >= (compact ? 39 : 28)) {
      if (last) time += Math.min(65, now - last) * .00036;
      last = now;
      draw();
    }
    frame = requestAnimationFrame(tick);
  }

  function sync() {
    if (!visible || document.hidden || reduced.matches) {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
      if (reduced.matches) { time = 0; draw(); }
    } else if (!frame) {
      frame = requestAnimationFrame(tick);
    }
  }

  resize();
  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(canvas);
  else window.addEventListener("resize", resize, { passive: true });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }).observe(canvas);
  }
  document.addEventListener("visibilitychange", sync);
  reduced.addEventListener("change", sync);
  sync();
})();

