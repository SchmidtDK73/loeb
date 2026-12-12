// Træningsplaner: 3 træninger om ugen, hver med 5 min opvarmning og 5 min nedkøling.
(function () {
  const m = 60;
  const r = (s) => ({ kind: "run", sec: s });
  const w = (s) => ({ kind: "walk", sec: s });
  const rep = (n, block) => Array.from({ length: n }, () => block).flat();
  const same = (n, block) => Array.from({ length: n }, () => block);

  function build(planID, weeks) {
    const out = [];
    weeks.forEach((days, wi) => days.forEach((main, di) => {
      main = main.slice();
      // En afsluttende gå-periode droppes; nedkølingen tager over
      if (main.length && main[main.length - 1].kind === "walk") main.pop();
      const segments = [{ kind: "warmup", sec: 5 * m }, ...main, { kind: "cooldown", sec: 5 * m }];
      const week = wi + 1, day = di + 1;
      out.push({
        planID, week, day, segments,
        // 5 km-planen bruger de samme id'er som iPhone-appen
        id: planID === "5k" ? `u${week}d${day}` : `${planID}-u${week}d${day}`,
        title: `Uge ${week} · Træning ${day}`,
        total: segments.reduce((a, s) => a + s.sec, 0),
        runSec: segments.filter((s) => s.kind === "run").reduce((a, s) => a + s.sec, 0),
      });
    }));
    return out;
  }

  const plans = [
    {
      id: "5k", name: "5 km", spoken: "5 K", subtitle: "Fra 0 til 5 km · 9 uger", grad: "gRun",
      description: "Du skifter mellem løb og gang og løber lidt længere hver uge. Til sidst kan du løbe 30 minutter i træk, ca. 5 km.",
      workouts: build("5k", [
        same(3, rep(8, [r(60), w(90)])),
        same(3, rep(6, [r(90), w(120)])),
        same(3, rep(2, [r(90), w(90), r(3 * m), w(3 * m)])),
        same(3, [r(3 * m), w(90), r(5 * m), w(150), r(3 * m), w(90), r(5 * m)]),
        [rep(3, [r(5 * m), w(3 * m)]), [r(8 * m), w(5 * m), r(8 * m)], [r(20 * m)]],
        [[r(5 * m), w(3 * m), r(8 * m), w(3 * m), r(5 * m)], [r(10 * m), w(3 * m), r(10 * m)], [r(22 * m)]],
        same(3, [r(25 * m)]),
        same(3, [r(28 * m)]),
        same(3, [r(30 * m)]),
      ]),
    },
    {
      id: "10k", name: "10 km", spoken: "10 K", subtitle: "Fra 5 til 10 km · 8 uger", grad: "gTen",
      description: "Til dig, der kan løbe 5 km. Hver uge har en rolig tur, en tur med korte gå-pauser og en lang tur, der bliver lidt længere hver uge. Til sidst løber du ca. 65 minutter i træk, ca. 10 km.",
      workouts: build("10k", [
        [[r(30 * m)], [r(10 * m), w(m), r(10 * m), w(m), r(10 * m)], [r(33 * m)]],
        [[r(32 * m)], [r(12 * m), w(m), r(12 * m), w(m), r(12 * m)], [r(37 * m)]],
        [[r(34 * m)], [r(15 * m), w(m), r(15 * m), w(m), r(10 * m)], [r(41 * m)]],
        [[r(35 * m)], [r(20 * m), w(m), r(20 * m)], [r(45 * m)]],
        [[r(38 * m)], [r(20 * m), w(m), r(20 * m), w(m), r(8 * m)], [r(50 * m)]],
        [[r(40 * m)], [r(25 * m), w(m), r(25 * m)], [r(55 * m)]],
        [[r(40 * m)], [r(30 * m), w(m), r(25 * m)], [r(60 * m)]],
        [[r(35 * m)], [r(30 * m)], [r(65 * m)]],
      ]),
    },
  ];

  plans.forEach((p) => {
    p.weekCount = Math.max(...p.workouts.map((x) => x.week));
    p.workouts.forEach((x) => { x.fullTitle = `${p.name} · ${x.title}`; x.plan = p; });
  });

  window.PLANS = plans;
})();
