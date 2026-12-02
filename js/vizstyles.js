// v13 selectable visual styles (Visual mix > STYLE): 'waves' (formerly 'rings', the original page 1 / page 4 visuals),
// 'cymatics' (sand on a vibrating plate: grains settle on the nodal lines of a Chladni mode set by the
// carrier and beat; when the frequency moves, the figure dissolves and re-forms) and 'water' (v14.8-preview: Faraday-wave water cymatics in a round dish, lit from above). Gold only, no text.
// Continuity: dt capped at 50 ms, every target eased (second order), phases wrap at 20pi, modes are
// continuous (non-integer) so the field never switches discontinuously.
const VS_TAU20 = Math.PI * 20;
const VS_GOLD = [255, 199, 31];
function vsEase(o, k, target, dt, tau) {
  if (o[k] == null) { o[k] = target; o[k + '_v'] = target; return; }
  const a = 1 - Math.exp(-dt / tau);
  o[k + '_v'] += (target - o[k + '_v']) * a; o[k] += (o[k + '_v'] - o[k]) * a;
}
function vsInputs(f, dt) {
  const vi = f.vzIn || {}, S = f.vs || (f.vs = {});
  dt = Math.min(0.05, Math.max(0, dt || 0));
  const cu = isFinite(vi.cu) ? vi.cu : 0.5, bu = isFinite(vi.bu) ? vi.bu : 0.3;
  vsEase(S, 'cu', cu, dt, 0.12); vsEase(S, 'bu', bu, dt, 0.12);
  vsEase(S, 'en', Math.min(1, f.energy || 0.2), dt, 0.35);
  // Live engine values (set every frame by updateVisAudio): fast-attack second-order easing in log-Hz.
  const car = isFinite(f.car) && f.car > 0 ? f.car : 200, bt = isFinite(f.bt) ? Math.max(0, f.bt) : 0;
  vsEase(S, 'lcar', Math.log(car), dt, 0.06); vsEase(S, 'lbt', Math.log(bt + 0.25), dt, 0.06);
  S.car = Math.exp(S.lcar); S.bt = Math.max(0, Math.exp(S.lbt) - 0.25); S.eng = f.eng || 'binaural';
  const bhz = S.bt > 0.05 ? S.bt : 0.5 * Math.pow(90, S.bu);
  const sp = (typeof VP !== 'undefined' ? VP.get('spin') : 1);
  S.ph = ((S.ph || 0) + dt * TAU_VS * Math.min(bhz, 12) * 0.08) % VS_TAU20; // slow breath tied to the beat
  S.t = ((S.t || 0) + dt * (0.3 + 0.7 * sp)) % 1e5;
  return { S, dt, bhz, sp };
}
const TAU_VS = Math.PI * 2;
// v14.12: shared very-slow spin. Water turns counter-clockwise, sand clockwise, same speed.
// One revolution every 90 s. Advanced once per animation frame even if both pages draw.
const VS_DRIFT_PERIOD = 90;
const VS_DRIFT = TAU_VS / VS_DRIFT_PERIOD;
let VS_DRIFT_PH = 0, VS_DRIFT_TICK = -1, VS_LAST_STYLE = null, VS_SAND_GEN = 0;
function vsDrift(dt) {
  const tick = (typeof performance !== 'undefined') ? performance.now() : VS_DRIFT_TICK + 1;
  if (tick !== VS_DRIFT_TICK) {
    VS_DRIFT_PH = (VS_DRIFT_PH + Math.min(0.05, Math.max(0, dt || 0)) * VS_DRIFT) % VS_TAU20;
    VS_DRIFT_TICK = tick;
  }
  return VS_DRIFT_PH;
}
function cymSpreadFlat() {
  if (!CYM.x) cymInit();
  let s = 13; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < CYM.n; i++) {
    const r = Math.sqrt(rnd()) * 0.96, a = rnd() * TAU_VS;
    CYM.x[i] = r * Math.cos(a); CYM.y[i] = r * Math.sin(a);
  }
}
// v14.1: the Waves frame (same radius, centre and gold living edge as drawLivingRing), used by Cymatics.
function vsFrame(g, w, h, S) {
  const R = Math.min(w, h) * 0.5 - 8;
  g.save(); g.translate(w / 2, h / 2); g.globalCompositeOperation = 'lighter'; g.lineJoin = 'round';
  strokeLivingEdge(g, R, PAL[palIndex(0)], 0.8 + 0.15 * (S.en || 0), 0.5, 0, 0, S.t || 0);
  g.restore(); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  return R;
}
// --- Cymatics (physical, v13.1) -----------------------------------------------------------------------
// The plate (js/cymmodes.js) is driven by the real tones the engine is playing this frame: the carrier and
// the second tone at carrier + beat (binaural / monaural; isochronic and pure tones drive the carrier only).
// Each eigenmode responds with the damped-oscillator gain H = 1 / sqrt((1 - r^2)^2 + (r / Q)^2), r = f / f_mode,
// so a tone on a resonance excites that mode alone and a tone between resonances excites a weak mix. The
// grains feel the time-averaged vibration energy |W1|^2 + |W2|^2 + 2 W1 W2 cos(2 pi beat t): the two tones beat
// against each other at the beat rate (faded out above ~12 Hz, where the eye would only see the average).
// Grains are kicked in proportion to the local amplitude, so they random-walk off antinodes and pile up on
// the nodal lines; plus a small drift down the energy gradient.
const CYM = { n: 18000, x: null, y: null, G: 112, I: null, gx: null, gy: null, ang: null, rad: null, w1: null, w2: null };
const CYM_Q = 80; // modal quality factor of a sanded aluminium plate (order of magnitude)
function cymGain(f, fm) { const r = f / fm; return 1 / Math.sqrt((1 - r * r) * (1 - r * r) + (r / CYM_Q) * (r / CYM_Q)); }
function cymProfile(m, r) { const P = m[3], u = Math.min(1, r) * (P.length - 1), i = Math.min(P.length - 2, u | 0), t = u - i; return P[i] + (P[i + 1] - P[i]) * t; }
function cymInit() {
  const G = CYM.G, N = G * G;
  CYM.I = new Float32Array(N); CYM.gx = new Float32Array(N); CYM.gy = new Float32Array(N);
  CYM.ang = new Float32Array(N); CYM.rad = new Float32Array(N); CYM.w1 = new Float32Array(N); CYM.w2 = new Float32Array(N);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const x = i / (G - 1) * 2 - 1, y = j / (G - 1) * 2 - 1, k = j * G + i; CYM.rad[k] = Math.hypot(x, y); CYM.ang[k] = Math.atan2(y, x); }
  CYM.x = new Float32Array(CYM.n); CYM.y = new Float32Array(CYM.n);
  CYM.pgx = new Float32Array(CYM.n); CYM.pgy = new Float32Array(CYM.n);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < CYM.n; i += 4) { const r = Math.sqrt(rnd()) * 0.97, a = rnd() * TAU_VS, x = r * Math.cos(a), y = r * Math.sin(a); // mirrored in 4 (symmetric start)
    CYM.x[i] = x; CYM.y[i] = y; CYM.x[i + 1] = -x; CYM.y[i + 1] = y; CYM.x[i + 2] = x; CYM.y[i + 2] = -y; CYM.x[i + 3] = -x; CYM.y[i + 3] = -y; }
}
function cymSample(A, x, y) { // bilinear sample of a grid field at plate coords in [-1, 1]
  const G = CYM.G, u = (x + 1) * 0.5 * (G - 1), v = (y + 1) * 0.5 * (G - 1);
  const i = Math.max(0, Math.min(G - 2, u | 0)), j = Math.max(0, Math.min(G - 2, v | 0)), fu = u - i, fv = v - j, k = j * G + i;
  return (A[k] * (1 - fu) + A[k + 1] * fu) * (1 - fv) + (A[k + G] * (1 - fu) + A[k + G + 1] * fu) * fv;
}
// v14.3 Chladni figure selection, sound-first. Mode (n, s) of a free-edge circular plate:
//   n nodal diameters (2n rays / star points) <- MAIN frequency (beat, 1-45 Hz), distinct steps;
//   s nodal circles (rings, fineness)         <- carrier (60-400 Hz), distinct steps.
// W(r, th) = J_n(lambda r) cos(n th), lambda placed between the s-th and (s+1)-th zero of J_n so the figure has
// exactly s interior nodal circles. Each step is a plateau; neighbours morph (smoothstep over the middle 30%).
// Intensity is a sum of squared modes, so every figure is centred and mirror-symmetric. Low beats pulse the drive.
const CYM_NB = [[1, 2], [2, 3], [4, 4], [8, 5], [16, 6]]; // v14.5: capped at 6-fold
const CYM_SC = [[60, 0], [120, 1], [250, 2]];
const CYM_PC = {};
function cymJ(n, x) { let t = 0; const K = 64; for (let i = 0; i < K; i++) { const u = (i + 0.5) / K * Math.PI; t += Math.cos(n * u - x * Math.sin(u)); } return t / K; }
function cymProf(n, s) { // radial profile, 161 samples, max |W| = 1 (cached)
  const key = n + ',' + s; if (CYM_PC[key]) return CYM_PC[key];
  const z = []; const x0 = Math.max(0.5, n * 0.9); let pv = cymJ(n, x0);
  for (let x = x0 + 0.05; z.length < s + 2 && x < 90; x += 0.05) { const v = cymJ(n, x); if (pv * v < 0) z.push(x); pv = v; }
  const lam = s === 0 ? 0.82 * z[0] : z[s - 1] + 0.72 * (z[s] - z[s - 1]);
  const P = new Float32Array(161); let mx = 1e-9;
  for (let i = 0; i <= 160; i++) { P[i] = cymJ(n, lam * i / 160); mx = Math.max(mx, Math.abs(P[i])); }
  for (let i = 0; i <= 160; i++) P[i] /= mx;
  return (CYM_PC[key] = P);
}
function cymStep(T, v) { // [[lo index, hi index, weight of hi]] on a log ladder with 30% morph band
  const lv = Math.log(v); let i = 0; while (i < T.length - 2 && Math.log(T[i + 1][0]) < lv) i++;
  const t = Math.max(0, Math.min(1, (lv - Math.log(T[i][0])) / (Math.log(T[i + 1][0]) - Math.log(T[i][0]))));
  const sm = t * t * (3 - 2 * t); // v14.6: full-range smooth blend, no plateau: every slider move changes the mode weights
  return [T[i][1], T[i + 1][1], sm];
}
// v14.14 two-frequency split (Sand only). Beat (Moods: the mood's Hz line, e.g. Delta 2.00 Hz;
// Resonance: the main Resonance beat readout) drives overall behaviour. Carrier (Moods: "Binaural
// on N Hz"; Resonance: the CARRIER control, 60–400 Hz) drives grain-level detail.
// Log-mapped so mid values (≈ 7.83 Hz beat, ≈ 200 Hz carrier) sit near the shared 90 s / 1.0 s centre.
function cymBeatU(bt) {
  const x = Math.max(0.5, Math.min(45, bt));
  return (Math.log(x) - Math.log(0.5)) / (Math.log(45) - Math.log(0.5));
}
function cymCarU(car) {
  const x = Math.max(60, Math.min(400, car));
  return (Math.log(x) - Math.log(60)) / (Math.log(400) - Math.log(60));
}
function drawCymatics(cv, w, h, f, dt) {
  const g = setupCanvas(cv, w, h);
  const { S, dt: d } = vsInputs(f, dt);
  if (!CYM.x || CYM.x.length !== CYM.n) cymInit();
  const bt = S.bt > 0.05 ? S.bt : 1;
  const bu = cymBeatU(bt), cu = cymCarU(S.car);
  // Beat: gather 1.3 s at the low end of the Resonance beat range → 0.8 s at the high end; ~1.0 s mid.
  const formDur = 1.3 - 0.5 * bu;
  // Switch-in (picker or first load with Sand): even flat layer, then gather into the figure.
  if (S.sandGen !== VS_SAND_GEN) { S.sandGen = VS_SAND_GEN; S.formT = 0; cymSpreadFlat(); }
  S.formT = Math.min(formDur, (S.formT == null ? 0 : S.formT) + d);
  const formE = (function (u) { return u * u * (3 - 2 * u); })(S.formT / formDur);
  const [n0, n1, wn] = cymStep(CYM_NB, Math.max(1, Math.min(45, bt)));
  const [s0, s1, ws] = cymStep(CYM_SC, Math.max(60, Math.min(400, S.car)));
  S.bph = ((S.bph || 0) + d * TAU_VS * Math.min(bt, 12)) % VS_TAU20;
  vsEase(S, 'res', 1 - 0.25 * Math.max(Math.sin(Math.PI * wn), Math.sin(Math.PI * ws)), d, 0.15); // off-resonance: sand quiets
  // v14.5 round closed figures. Each figure is a SIGNED mix of a centre-driven ring mode and petal modes of the same
  // order n (n capped at 6, so there are never more than 6-fold petals and never a web of rays):
  //   F = J_n(l1 p) cos(n th) + A J_0(l0 p) + B J_n(l2 p) cos(n th),  p = r / 0.86
  // The ring term bends every diameter into a closed loop (petals / lobes), the second radial order of n nests a
  // smaller petal ring inside. A and B vary continuously with log(beat) and log(carrier), so the curves flow with
  // every slider move; n (beat) and s (carrier) step, and neighbours are blended as signed fields (no snapping).
  // Outside p = 1 the plate edge is an antinode zone, so sand never lines the rim or spans the plate.
  const lb = Math.log(bt), lc = Math.log(Math.max(60, S.car));
  const mixA = (n0 <= 2 ? 1.15 : 0.85) + 0.3 * Math.sin(2.3 * lb + 1.6 * lc), mixB = 0.45 + 0.3 * Math.cos(1.9 * lb - 1.4 * lc);
  // v14.6 continuous shape parameters, mapped smoothly to the exact beat and carrier (no buckets):
  const rsc = 0.86 * (0.9 + 0.1 * Math.sin(2.9 * lc + 0.9 * lb));          // ring radius breathes with carrier
  const tw = 0.3 * Math.sin(2.1 * lc - 1.3 * lb);                          // petal curvature (gentle swirl)
  // v14.7 micro-detuning (real plate near resonance: a tiny frequency change shifts the nodal lines). Phases in
  // absolute Hz so 0.1 Hz beat or 1 Hz carrier visibly moves the figure; continuous (no jumps).
  const fb = TAU_VS * bt / 0.8, fc = TAU_VS * S.car / 9;
  const rot = 0.06 * Math.sin(fb) + 0.05 * Math.sin(fc);                   // nodal lines rotate slightly
  const rdt = 1 + 0.035 * Math.sin(fc + 0.7) + 0.02 * Math.sin(fb + 1.9);  // rings breathe in/out
  const rk = 0.75 + 0.4 * (0.5 + 0.5 * Math.sin(1.7 * lb + 2.4 * lc));      // lobe roundness
  const MS = [];
  for (const [n, a] of [[n0, 1 - wn], [n1, wn]]) for (const [s, b] of [[s0, 1 - ws], [s1, ws]]) if (a * b >= 0.005)
    MS.push([a * b, n, cymProf(n, s), cymProf(0, s + 1), cymProf(n, s + 1)]);
  const fld = (x, y) => {
    const r = Math.hypot(x, y), q = r / (rsc * rdt), th = Math.atan2(y, x) + rot + tw * q * q, u = Math.min(1, q) * 160, i = Math.min(159, u | 0), t = u - i;
    const L = (P) => P[i] + (P[i + 1] - P[i]) * t;
    let W = 0;
    for (const [wg, n, P1, P0, P2] of MS) { const c0 = Math.cos(n * th), c = Math.sign(c0) * Math.pow(Math.abs(c0), rk); W += wg * (L(P1) * c + mixA * L(P0) + mixB * L(P2) * c); }
    W /= (1 + mixA + mixB) * 0.55;
    const e = Math.max(0, Math.min(1, (r - 0.8) / 0.15)), ee = e * e * (3 - 2 * e);
    return W * W * (1 - ee) + 0.5 * ee + 0.15 * Math.exp(-r * r / 0.0012);
  };
  const E = 0.004;
  // Sand physics (Klangfiguren / Gaspar & Mezic 2025 / Dorrestijn et al. 2010): a grain leaves the plate only where the
  // local acceleration Gamma = A w^2 / g exceeds 1; it hops a distance growing with Gamma - 1 in a random direction
  // with a slight lean down the amplitude slope, and lands. Inside the quiet band (Gamma < 1) it stays, creeping only
  // slightly downhill; louder drive narrows the band, so lines get thinner and crisper. Between resonances the plate
  // barely moves and the sand lies still; at the next resonance it bounces off the antinodes and re-forms.
  // Slider velocity (log-Hz per second, beat counts double): a slow move bends the figure continuously; a fast move
  // throws the sand up everywhere (scatter), and the next figure forms when the slider settles on its resonance.
  const lv = 2 * Math.log(bt) + Math.log(Math.max(30, S.car));
  const dlv = S.lv0 === undefined ? 0 : Math.abs(lv - S.lv0), vel = dlv / Math.max(1e-3, d); S.lv0 = lv;
  vsEase(S, 'stir', Math.min(1, dlv * 400), d, dlv > 1e-4 ? 0.04 : 0.7); // any micro move: sand near lines streams and shimmers
  vsEase(S, 'scat', Math.min(1, Math.max(0, (vel - 0.6) / 2.5)), d, vel > 0.6 ? 0.05 : 0.5);
  const pul = bt < 12 ? 0.8 + 0.2 * Math.cos(S.bph) : 1;
  const Gk = 9 * (0.2 + 0.8 * S.res) * (0.75 + 0.5 * S.en) * pul * (1 + 0.85 * (1 - formE)), fr = Math.min(1, d * 30);
  let seed = (S.seed || 1) | 0; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) - 0.5;
  const X = CYM.x, Y = CYM.y;
  // v14.7 settling clock (real footage: a figure streams in over ~1-2 s, lines keep tightening, a few stragglers linger)
  vsEase(S, 'set', S.scat > 0.15 || S.res < 0.85 ? 0 : 1, d, S.scat > 0.15 ? 0.1 : 1.6);
  const qj = 0.004 * (1 - 0.65 * S.set);
  for (let p = 0; p < CYM.n; p++) {
    let x = X[p], y = Y[p];
    const I0 = fld(x, y), amp = Math.sqrt(I0), Gm = amp * Gk * (1 + 0.5 * S.stir) + 0.5 * S.stir + 2.2 * S.scat + 0.6 * (1 - S.res); // off-resonance / fast move: whole plate jitters
    let gx = (Math.sqrt(fld(x + E, y)) - amp) / E, gy = (Math.sqrt(fld(x, y + E)) - amp) / E; const gm = Math.hypot(gx, gy) || 1; gx /= gm; gy /= gm;
    CYM.pgx[p] = gx; CYM.pgy[p] = gy;
    const mob = p % 9 === 0 ? 0.3 : 1; // stragglers: some grains are slow to leave the antinodes
    if (Gm > 1) { if (rnd() + 0.5 < (0.25 + 0.35 * Math.min(1, Gm - 1)) * mob * fr) { const L = 0.035 * Math.pow(Gm - 1, 0.6), an = (rnd() + 0.5) * TAU_VS; x += L * (Math.cos(an) - 0.6 * gx); y += L * (Math.sin(an) - 0.6 * gy); } } // hop
    else { const c = 0.0025 * Gm * fr; x += rnd() * qj * fr - gx * c; y += rnd() * qj * fr - gy * c; } // quiet band: creep
    // v14.12: while the switch-in gather is running, pull grains downhill into the existing nodal figure.
    if (formE < 0.999) { const pull = (1.15 / formDur) * (1 - formE) * d; x -= gx * pull * (0.35 + 0.65 * amp); y -= gy * pull * (0.35 + 0.65 * amp); }
    const rr = Math.hypot(x, y); if (rr > 0.975) { x *= 0.9 / rr; y *= 0.9 / rr; } // bounces back off the rim
    X[p] = x; Y[p] = y;
  }
  S.seed = seed;
  const R = vsFrame(g, w, h, S) * 0.96, cx = w / 2, cy = h / 2; // same frame as Waves
  const pg = g.createRadialGradient(cx, cy, 0, cx, cy, R); // faint plate glow
  pg.addColorStop(0, 'rgba(255,199,31,0.07)'); pg.addColorStop(1, 'rgba(255,199,31,0.025)');
  g.fillStyle = pg; g.beginPath(); g.arc(cx, cy, R, 0, TAU_VS); g.fill();
  g.globalCompositeOperation = 'lighter'; // piles brighten where grains accumulate
  const sz = Math.max(1.2, R / 150);
  // Clockwise spin, beat-scaled around the shared 90 s period (120 s at low beat → 60 s at high).
  const spinPeriod = 120 - 60 * bu;
  S.sandSpin = ((S.sandSpin || 0) + d * TAU_VS / spinPeriod) % VS_TAU20;
  const drift = S.sandSpin, ca = Math.cos(drift), sa = Math.sin(drift);
  const jt = S.t || 0;
  for (let p = 0; p < CYM.n; p++) {
    const amp = Math.sqrt(fld(X[p], Y[p])), sh = 0.82 + 0.36 * (((p * 2654435761 + (S.bph * 40 | 0)) >>> 0) % 997) / 997; // shimmer
    const rp = Math.hypot(X[p], Y[p]), a = sh * Math.max(0.22 + 0.25 * S.scat, 0.95 - amp * 2.4) * (rp > 0.82 ? Math.max(0, 1 - (rp - 0.82) / 0.12) : 1); // fade toward the edge
    // Carrier drives grain-level detail: vibration intensity/depth, wander distance/rate, line thickness.
    const jWid = 0.26 + 0.16 * cu;
    const jEdge = Math.max(0, 1 - Math.abs(amp - 0.16) / jWid);
    const deep = ((p * 1103515245) >>> 0) % 9 === 0 ? (1.4 + 0.5 * cu) : 1;
    const j = (0.012 + 0.014 * cu) * jEdge * (0.7 + 0.3 * S.en) * deep;
    const jx = j * Math.sin(jt * 23 + p * 2.399963), jy = j * Math.cos(jt * 19 + p * 1.324718);
    const gx = CYM.pgx[p], gy = CYM.pgy[p];
    const inn = deep > 1 ? (0.005 + 0.006 * cu) * jEdge * Math.max(0, Math.sin(jt * 11 + p * 0.73)) : 0;
    // A small, continuously cycling fraction eases a short way off the edge and back (carrier: how far / how often).
    // Held off during the switch-in gather so the form stays readable.
    let ox = jx - gx * inn, oy = jy - gy * inn;
    const wanderPct = (8 + 16 * cu) | 0;
    if (formE > 0.85 && ((p * 2654435761) >>> 0) % 100 < wanderPct) {
      const cyc = 0.5 + 0.5 * Math.sin(jt * (0.9 + 0.6 * cu) + p * 2.399963);
      const we = cyc * cyc * (3 - 2 * cyc);
      const wDist = 0.016 + 0.018 * cu;
      ox += gx * wDist * we; oy += gy * wDist * we;
    }
    const xr = (X[p] + ox) * ca - (Y[p] + oy) * sa, yr = (X[p] + ox) * sa + (Y[p] + oy) * ca;
    // Thickness variation along the ridge, more frequent and deeper as the carrier rises.
    const thick = 1 + (0.10 + 0.22 * cu) * Math.sin((3 + 8 * cu) * Math.atan2(Y[p], X[p]) + jt * (0.35 + 0.7 * cu));
    const szG = sz * Math.max(0.72, Math.min(1.38, thick));
    g.fillStyle = `rgba(255,${(190 + a * 40) | 0},${(31 + a * 60) | 0},${a.toFixed(3)})`;
    g.fillRect(cx + xr * R - szG / 2, cy + yr * R - szG / 2, szG, szG);
  }
  g.globalCompositeOperation = 'source-over';
}
// --- Water cymatics (v14.9) --------------------------------------------------------------------------
// Top-down view of a small round dish of black water. The look matches real footage (CymaScope /
// Faraday-wave clips): bright gold/amber light filaments and interference ridges on black — thin
// luminous lines with wispy veining and lens/teardrop lobes — not dots or solid fills. The pattern
// fills the circle; the existing gold living ring frames it. Gold only, no text.
//
// Mapping (a real dish has one frequency; here the beat is the forming driver and the carrier
// reshapes the surface; both are live every frame, with no plateaus):
//   beat     — continuous lobe/arm count (~2-fold rings at low beat, 4-fold mandala around 7.83 Hz,
//              7–8 pointed stars in the teens, 10–12 teardrop caps at high beat) and the pulse rate
//              of outward-travelling wavefronts
//   carrier  — capillary wavenumber / ring and filament density (k ~ f^(2/3)) and the fine tremor
//   both     — travel speed and how far a wavefront spreads; tiny moves (0.1 Hz beat, 1 Hz carrier)
//              immediately rotate, breathe and re-phase the filaments
//   energy   — analyser amplitude raises the tremble; a floor remains so it always shivers
// The starry sonar motes (same outward-pulsing layer as Waves) are drawn first; black troughs stay
// transparent so they stay visible. Canvas 2D interferogram, 192–224 cells, iPhone-safe.
const WAT = { G: 0, img: null, cv: null, ctx: null };
function watGrid(w, h) {
  const g = Math.min(w, h) < 420 ? 384 : 448;
  if (WAT.G === g && WAT.cv) return g;
  WAT.G = g; WAT.cv = document.createElement('canvas'); WAT.cv.width = WAT.cv.height = g;
  WAT.ctx = WAT.cv.getContext('2d', { alpha: true });
  WAT.img = WAT.ctx.createImageData(g, g);
  return g;
}
function vsSonar(g, R, f, d) {
  // Starry-dot layer only: small sharp motes, no soft bubble glows, kept off the inner-circle anchor.
  if (typeof ensureRingParticles !== 'function') return;
  ensureRingParticles();
  stepRingField(d, f.energy || 0, f.bands, f.pulseSpeed, f.pulsePh);
  const n = RINGP.n, t = RINGP.time || 0;
  if (!RINGP.sr || RINGP.sr.length !== n) { RINGP.sr = new Float32Array(n); for (let i = 0; i < n; i++) RINGP.sr[i] = 0.22 + 0.72 * RINGP.seed[i]; }
  const spd = EMIT.spd || 0.12;
  g.save(); g.globalCompositeOperation = 'lighter';
  for (let b = 0; b < VIS_BANDS; b++) {
    g.fillStyle = PAL[palIndex(b * 0.012)];
    for (let i = b; i < n; i += VIS_BANDS) {
      if (((i / VIS_BANDS) | 0) % 3) continue;
      let u = RINGP.sr[i] + d * spd * (0.55 + 0.6 * RINGP.seed[i]);
      if (u > 0.98) { u = 0.22; RINGP.ang[i] = (RINGP.ang[i] + 2.399963) % TAU; }
      RINGP.sr[i] = u;
      if (u < 0.20) continue; // do not rise out of the inner circle
      let fl = 0;
      for (let k = 0; k < EMIT.n; k++) if (EMIT.alive[k]) { const dd = Math.abs(EMIT.r[k] - u); if (dd < 0.05) fl = Math.max(fl, 1 - dd / 0.05); }
      const fade = Math.max(0, Math.min(1, (u - 0.20) / 0.10)) * Math.min(1, (0.98 - u) / 0.14);
      const br = (0.45 + 0.35 * RINGP.bright[i] + 0.4 * fl) * fade;
      const ang = RINGP.ang[i] + t * 0.02 * (i & 1 ? 1 : -1);
      const x = Math.cos(ang) * u * R, y = Math.sin(ang) * u * R, sz = Math.max(0.5, RINGP.sz[i] * 0.38);
      g.globalAlpha = 0.22 + 0.55 * br;
      g.beginPath(); g.arc(x, y, sz * 0.45, 0, TAU); g.fill();
    }
  }
  g.restore();
}
function drawWater(cv, w, h, f, dt) {
  const g = setupCanvas(cv, w, h);
  const { S, dt: d, bhz } = vsInputs(f, dt);
  const bt = S.bt > 0.05 ? S.bt : Math.max(0.5, bhz || 1);
  const car = Math.max(40, S.car);
  // v14.10: same rings (low beat) and cap-flower (high beat). Around 4–12 Hz, especially 7.83,
  // a dense 4-fold gold mandala: packed glassy veins, flower core, rim teardrops — no big oval cells.
  const n = 2 + 10 * Math.max(0, Math.min(1, (bt - 1.2) / 38.8));
  const n0 = Math.max(1, n | 0), n1 = n0 + 1, wn = Math.max(0, Math.min(1, n - n0));
  const k = 2.2 + 1.6 * Math.pow(car / 80, 2 / 3);
  const dens0 = 12 + 7 * Math.pow(Math.max(0.4, car / 80), 2 / 3) / 2.9;
  const petalW = Math.max(0, Math.min(1, (n - 2) / 2.4));
  const capAmt = Math.max(0, Math.min(1, (n - 2.6) / 1.8));
  // Peaks at 7.83 Hz, on through 4–12 Hz, nearly 0 at Sleep (2 Hz) and Active (20 Hz+).
  const mW = petalW * Math.exp(-Math.pow((bt - 7.83) / 4.6, 2));
  // Full mid-band (4–12 Hz) weight for packed radial veins; 0 at Sleep (~2 Hz) and Active (20 Hz+).
  const _up = Math.max(0, Math.min(1, (bt - 3.0) / 2.0));
  const _dn = Math.max(0, Math.min(1, (16.5 - bt) / 4.5));
  const packW = (_up * _up * (3 - 2 * _up)) * (_dn * _dn * (3 - 2 * _dn));
  S.wph = ((S.wph || 0) + d * TAU_VS * (10 + 12 * Math.min(1, (car - 60) / 400))) % VS_TAU20;
  S.bph = ((S.bph || 0) + d * TAU_VS * Math.min(Math.max(bt, 0.5), 16)) % VS_TAU20;
  S.wrot = ((S.wrot || 0) + d * 0.12 * (0.35 + 0.65 * Math.min(bt, 12) / 12)) % VS_TAU20;
  // v14.12 living surface clocks: slow domain warp, faster travelling ripples, sliding glints.
  S.flow = ((S.flow || 0) + d * 0.45) % VS_TAU20;
  S.rip = ((S.rip || 0) + d * (2.4 + 1.2 * Math.min(1, car / 400))) % VS_TAU20;
  S.slide = ((S.slide || 0) + d * 1.15) % VS_TAU20;
  const drift = vsDrift(d);
  const rot = S.wrot + 0.035 * Math.sin(TAU_VS * car / 9) + 0.025 * Math.sin(TAU_VS * bt / 0.8) + drift;
  const rsc = 1 + 0.018 * Math.sin(TAU_VS * car / 9 + 0.7) + 0.012 * Math.sin(TAU_VS * bt / 0.8 + 1.1);
  const tremPh = (0.10 + 0.16 * S.en) * Math.sin(S.wph) + 0.06 * Math.sin(S.wph * 2.5) + 0.025 * Math.sin(TAU_VS * car / 9);
  const pul = 0.90 + 0.10 * Math.cos(S.bph);
  const flow = S.flow, ripPh = S.rip, slide = S.slide;
  const G = watGrid(w, h), D = WAT.img.data, inv = 2 / (G - 1);
  for (let j = 0; j < G; j++) {
    const y = j * inv - 1;
    for (let i = 0; i < G; i++) {
      const x = i * inv - 1, r0 = Math.hypot(x, y), o = (j * G + i) * 4;
      if (r0 >= 0.999) { D[o] = D[o + 1] = D[o + 2] = D[o + 3] = 0; continue; }
      // Slow large-scale domain warp (the dish stays circular; only the surface is displaced).
      const xw = x + 0.028 * Math.sin(2.05 * y + flow) + 0.016 * Math.sin(3.15 * x + flow * 0.61 + 1.2);
      const yw = y + 0.028 * Math.cos(1.72 * x + flow * 0.83) + 0.016 * Math.cos(2.55 * y - flow * 0.47);
      const r = Math.hypot(xw, yw) / rsc, th = Math.atan2(yw, xw) + rot;
      const cn = (1 - wn) * Math.cos(n0 * th) + wn * Math.cos(n1 * th);
      const acn = Math.abs(cn);
      // Slow standing surface: rings + n-fold petals. Mid-range (mW) adds nested radial orders and a
      // weaker 2n lace so the 7.83 Hz figure is a packed filigree mandala, not four empty oval cells.
      const rim = r * r;
      const c2n = Math.cos((n0 + n1) * th); // ~2n, continuous with the n blend
      // Mid-range: packed rings warped by n-fold (gold mandala), not four empty bowls.
      const midGate = Math.exp(-((r - 0.48) * (r - 0.48)) / 0.11);
      const rimTap = Math.max(0, 1 - Math.max(0, (r - 0.70) / 0.28));
      let F = (1 - 0.7 * petalW + 0.38 * mW) * Math.cos(k * r + tremPh)
            + petalW * (1 - 0.42 * mW) * Math.cos(k * r + tremPh) * (0.2 + 0.8 * cn)
            + 0.32 * petalW * Math.cos(1.22 * k * r + 0.5 + tremPh * 0.4) * cn * (0.25 + 0.75 * rim);
      // High-k mid terms fade once packW takes over (fine veins come from the radial ramp).
      const hiK = mW * (1 - 0.85 * packW);
      F += hiK * 0.55 * Math.cos(1.58 * k * r + 0.35 + tremPh * 0.45) * cn;
      F += hiK * 0.38 * Math.cos(2.08 * k * r + 0.8) * cn * (0.3 + 0.7 * rim) * midGate;
      F += hiK * 0.22 * Math.cos(1.18 * k * r + 0.2) * c2n;
      F += hiK * 0.58 * midGate * Math.cos(2.15 * k * r + 0.6 + tremPh * 0.3);
      // Mid rounded-square frame and rim teardrop / mushroom caps — slow sculptors of the packed veins.
      F += (mW + 0.65 * packW) * 0.55 * Math.exp(-((r - 0.52) * (r - 0.52)) / 0.016) * (0.2 + 0.8 * cn);
      const capEnv = (capAmt + 0.55 * mW + 0.70 * packW) * Math.exp(-((r - 0.83) * (r - 0.83)) / 0.016) * Math.pow(acn, 0.4);
      F += capEnv * (0.70 * Math.cos(k * (r - 0.68) + tremPh) + 0.22 * Math.cos(1.15 * k * (r - 0.70)));
      // Density low in the core (resolved flower), packed in the mid disc, tapered at the rim.
      const densR = dens0
        * (0.42 + 0.58 * Math.min(1, Math.max(0, (r - 0.04) / 0.18)))
        * (1 + 0.90 * mW * midGate)
        * (0.55 + 0.45 * rimTap);
      // Interferogram. Across 4–12 Hz, packed radial fringes sculpted into a 4-fold mandala
      // (outward lobes and a rounded-square mid frame). Warp is mostly outward so nodes
      // never compress into a crease or moiré, and the ramp always advances with r.
      const nRings = 9 + 4.5 * Math.pow(car / 80, 2 / 3);
      const out = Math.pow(Math.max(0, cn), 1.15);
      const capS = Math.exp(-((r - 0.83) * (r - 0.83)) / 0.018) * Math.pow(acn, 0.7);
      const midS = Math.exp(-((r - 0.52) * (r - 0.52)) / 0.018) * cn;
      const rr = r * (1 - 0.05 * packW) + packW * (0.18 * out * r + 0.14 * capS + 0.08 * midS);
      const coreFade = Math.max(0, Math.min(1, (r - 0.13) / 0.12));
      const phase = (1 - 0.95 * packW) * (densR * F)
                  + 0.95 * packW * coreFade * (nRings * Math.PI * 2 * rr + 5 * Math.tanh(F))
                  + tremPh * 0.45
                  // Faster travelling ripples and a slower along-ridge flow (flat surface only).
                  + 0.50 * Math.sin(7.5 * r - ripPh * 2.0)
                  + 0.26 * Math.sin(13.0 * r - ripPh * 3.1 + 0.7 * cn)
                  + 0.28 * Math.sin(slide + 2.6 * r + 0.9 * th);
      const ss = Math.sin(phase), s2 = ss * ss;
      const fil = Math.pow(s2, 11);
      const glow = 0.22 * Math.pow(s2, 3.2);
      const skel = 0.28 * Math.exp(-F * F * 55);
      const inner = Math.exp(-((r - 0.15) * (r - 0.15)) / 0.00018);
      let I = (fil + glow + skel + 1.05 * inner) * pul;
      // Dense flower core inside the bright inner circle — resolved rosette, not a high-k interferogram.
      const coreEnv = Math.exp(-(r * r) / (packW > 0.25 ? 0.040 : (mW > 0.15 ? 0.030 : 0.022)));
      const coreAmt = Math.max(0, Math.min(1, 0.10 + 0.90 * Math.max(petalW, mW, packW * 0.9)));
      const nRose = 10 + 8 * Math.max(mW, packW) + 3 * petalW;
      const rose = Math.pow(Math.abs(Math.cos(nRose * th)), 2.4);
      const lace = Math.pow(Math.abs(Math.cos(2 * nRose * th)), 5);
      const ringsC = Math.pow(Math.sin((10 + 6 * Math.max(mW, packW)) * Math.PI * r + tremPh * 0.6), 2);
      const flower = 0.18 + 0.52 * rose + 0.32 * lace + 0.36 * ringsC + 0.45 * rose * ringsC;
      I = I * (1 - 0.92 * coreEnv * coreAmt) + flower * coreEnv * coreAmt * pul * 1.22;
      // Glints that slide along existing ridges (not particles): a travelling highlight on the filaments.
      I += 0.50 * pul * fil * Math.pow(Math.max(0, Math.sin(2.0 * r - slide * 1.6 + th * 1.2 + ripPh * 0.3)), 10);
      const edge = Math.min(1, (0.999 - r0) * 70);
      const hi = Math.min(1, Math.pow(Math.max(0, I), 1.15));
      const hi2 = hi * hi;
      D[o] = Math.min(255, 255 * hi);
      D[o + 1] = Math.min(255, 186 * hi + 52 * hi2);
      D[o + 2] = Math.min(255, 26 * hi + 72 * hi2 * hi2);
      D[o + 3] = Math.min(255, 255 * hi * edge);
    }
  }
  WAT.ctx.putImageData(WAT.img, 0, 0);
  const R = Math.min(w, h) * 0.5 - 8, Rw = R * 0.96, cx = w / 2, cy = h / 2;
  g.save(); g.translate(cx, cy);
  vsSonar(g, Rw, f, d);
  g.restore();
  g.save();
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.globalCompositeOperation = 'lighter';
  g.drawImage(WAT.cv, cx - Rw, cy - Rw, 2 * Rw, 2 * Rw);
  g.restore();
  vsFrame(g, w, h, S);
}
function drawVizStyle(style, cv, w, h, f, dt) {
  if (style !== VS_LAST_STYLE) {
    if (style === 'cymatics') VS_SAND_GEN++;
    VS_LAST_STYLE = style;
  }
  if (style === 'cymatics') { drawCymatics(cv, w, h, f, dt); return true; }
  if (style === 'water' || style === 'ripple' || style === 'liquid') { drawWater(cv, w, h, f, dt); return true; }
  return false;
}
