/*
 * KickballBall, metres, seconds and radians. +y is up and yaw zero faces -z.
 * Advance at DT = 1/120. The CommonJS and window exports are the same API.
 *
 * makeTune(overrides) / makeT(overrides) returns a writable flat tune. Pass
 * that object as the last argument to use live dials (ball is diameter in cm).
 * plainBall(b, tune) restores the house sheet, letting an existing ball keep
 * its position, velocity and spin. An empty object starts at rest on the floor.
 * Ball fields: x,y,z, vx,vy,vz, wx,wy,wz (world angular velocity), m (kg),
 * keep (normal rebound multiplier), dead (rolling loss in m/s/s, 0 = house),
 * age,rot,ph (flight seconds, accumulated angle, seam phase), plain,card.
 *
 * fly(b,h,tune) advances air motion. bounce(b,nx,ny,nz,e,bite,mu,tune)
 * returns incoming normal speed against a unit outward normal. groundHit(b,tune)
 * does the same for asphalt. roll(b,h,tune) applies ground friction and returns
 * whether the ball stopped. fenceHit(b,from,heavy,edges,tune) takes [x,y,z]
 * and inward unit edge normals {ax,az,nx,nz,tall}. Returns null, {over,x,z}
 * or {into,x,y,z,nx,nz}. freeStep(b,h,edges,tune) runs a full airborne or
 * grounded step, checks optional edges, sets b.stopped, returns impact speed
 * (0 for no bounce, -1 for over the fence). copyBall(b,know,tune) copies a
 * trajectory, optionally substituting a fielder's plain-ball read of a card.
 *
 * footHit(b,U,pa,pe,a,d,bs,bu,foot,tw,tune) strikes a moving, spinning ball.
 * U is swing speed, pa/pe swing yaw/elevation, a/d contact right/up in radii,
 * bs/bu right/up brushing relative to forward swing. foot = {M,e,bite,mu}.
 * tw is sole rotation about the contact normal (rad/s). Returns normal impulse
 * per unit ball mass. aimFoot(ref,U,az,el,tech,foot,tune) points the swing for
 * a desired exit direction; bendAim(ref,b,U,az,el,tech,foot,ux,uz,tune) aims
 * for the first landing on the look line. Both return [swingYaw,swingElevation].
 * ref is the expected incoming velocities/spin/mass. tech = {a,d,bs,bu,tw}.
 * Clock modes (applyClock(tune, 'house'|'heavy')): house is Lab 06.4 (g 9.8,
 * drag 0.18, scale 1). Heavy uses g 20 (four square's clock), the same drag,
 * and scales kick, pitch and throw speeds by sqrt(20/9.8) so a flight keeps
 * its place and peak while hanging for less time. Default tune is house.
 * thrown(from,ux,uz,rise,speed,tune) returns position, velocity and backspin
 * for a throw along a horizontal unit direction. solve(from,to,speed,h,tune)
 * returns the same launch fields after fitting elevation with trial flights.
 * Endpoints are [x,y,z]. Unreachable targets get the bounded best effort.
 *
 * kickOut(k,b,err,card,tap,charge,tune) and pitchOut(k,b,card,charge,tune)
 * mutate b. The actor supplies x,z,yaw,pitch,vx,vz and an explicit aim point
 * k.in.at=[worldX,worldY,worldZ]. Without a point the actor aims along yaw.
 * Set k.hand=-1 for the opposite plant or throwing hand. err={f,s,h} in metres
 * (reach, right, ball height above ground). charge runs from 0 to 1. Supply an
 * id, a strike/pitch record, or 'plain'. An unknown id uses the plain profile.
 * KICKS and PITCHES contain the built-in physical records. Use their ids to
 * select these profiles when the page also has its own deck display records.
 * kickOut returns {q,qe,speed,elev,ux,uz,turn,key,a,d,U,paceIn,spinIn};
 * pitchOut returns {speed,hop,ux,uz}. Capture game events in the caller.
 * Lab 06.6: withHeight(id,'ground'|'medium'|'high'[,tap]) and withSpeed(id,'slow'|
 * 'medium'|'fast') return a record for kickOut / pitchOut (HEIGHTS, SPEEDS). Lab 06.7: a
 * speed sets the pitch's time to the plate (bands that never overlap; SPEED_PLACE).
 * Lab 06.8: the asteroid fall. A kicked ball (kickOut sets b.astro = 1) counts the
 * seconds it has been falling in flight (b.fall, from the top of its arc); the pull
 * on it is grav x fallG(b, tune) = 1 + (fallPull - 1) x smoothstep(fall / fallRamp),
 * the ramp shortened by the clock's launch scale so the heavy clock keeps its path.
 * fallPull 1 is Lab 06.7. The first ground contact makes it an ordinary ball again
 * (freeStep; the page's own step does the same); off the fence or a kid its fall
 * starts over (fall = 0). Throws and pitches never have it.
 * dropTime(b, tune) and dropTrack(b, seconds, tune) read the fall with no air, for
 * the quick reads that used the closed form with constant gravity.
 */
(function () {
  'use strict';

  var DT = 1 / 120;
  var PI = Math.PI;
  var defaults = {
    ball: 48, mass: .40, shell: 2 / 3, grav: 9.8, drag: .18, magnus: .35,
    clock: 'house', speedScale: 1,
    spinBack: .06, spinFade: .08, spinAir: .012, knuckle: 1, knuckleS: .035, knuckleC: .4,
    knuckleT: 1, knuckleOn: .3, knuckleUp: .35, bounce: .8, soft: 40,
    grip: .8, bite: .65, roll: .5, pivot: .8, board: .3, boardKeep: .6, fenceKeep: .25,
    footM: 2, footE: .7, footBite: .15, footGrip: .6, buntE: .3, patch: .12,
    sideHit: 1.1, reachUnder: 1.2, hopUnder: 2, kickTap: 7, kickFull: 24,
    lift: 17, step: 1, sweet: .45, sweetSide: .2, sweetW: .7, weak: .5, sweetOn: 1,
    walk: 4.2, sprint: 8.4, pitchSlow: 4.5, pitchFast: 11, pitchHop: 4, bendPitch: 1,
    fallPull: 1, fallRamp: .6
  };
  var plainKick = { pace: 1, e0: 0, eL: 1, lo: -.2, hi: 1.25, d: -.18, w: 1 };
  var plainPitch = { speed: 1, hop: 1 };
  var KICKS = [
    { id: 'boot', pace: 1.15, e0: 0, eL: 1, lo: -.2, hi: 1.25, d: .06, w: 1.2 },
    { id: 'liner', pace: .95, e0: .08, eL: .25, lo: .02, hi: .26, d: .08, foot: { M: 2.6 }, w: .95 },
    { id: 'moon', pace: 1.1, e0: .72, eL: .4, lo: .7, hi: 1.3, d: -.45, bu: .2, w: .9 },
    { id: 'cannon', pace: 1, e0: .12, eL: .45, lo: 0, hi: .42, d: -.1, ball: { m: 1.6, keep: .35, dead: 9 }, w: .95 },
    { id: 'hook', pace: 1.1, e0: .28, eL: 1, lo: -.1, hi: .8, a: .45, d: -.3, bs: .55, bu: .08, w: .7, bend: 1 },
    { id: 'slice', pace: 1.1, e0: .28, eL: 1, lo: -.1, hi: .8, a: -.45, d: -.3, bs: -.55, bu: .08, w: .7, bend: -1 },
    { id: 'wobbler', pace: .8, e0: .3, eL: .6, lo: .2, hi: .9, foot: { mu: .3, bite: 0 }, w: .75, still: true },
    { id: 'chip', pace: .52, e0: .5, eL: .3, lo: .38, hi: .85, d: -.45, w: .85 },
    { id: 'skitter', pace: .9, e0: -.45, eL: .1, lo: -.55, hi: -.35, a: .3, d: .1, bu: 1.2, tw: 48, cross: -.3, w: .8, flip: true },
    { id: 'worm', pace: .85, e0: -.04, eL: 0, lo: -.06, hi: -.02, d: .3, w: .85 },
    { id: 'dead', pace: .72, e0: .4, eL: .3, lo: .3, hi: .8, d: -.65, bu: -.15, w: .6 },
    { id: 'hopper', pace: .8, e0: -.45, eL: .2, lo: -.6, hi: -.3, d: .35, w: .8 }
  ];
  var PITCHES = [
    { id: 'roller', speed: 1, hop: .5, top: 1 },
    { id: 'heater', speed: 1.45, hop: 0, top: 1 },
    { id: 'change', speed: 1.45, hop: 0, top: -.35 },
    { id: 'bouncer', speed: .95, hop: .3, up: 3.4, top: 1.6 },
    { id: 'latehop', speed: .95, hop: 0, top: -.3, lob: 1.4 },
    { id: 'stall', speed: 1, hop: 0, top: -1, stall: 1.8 },
    { id: 'jitter', speed: .9, hop: .2, up: 1.8, top: 1, gyro: 15, jink: true },
    { id: 'incurve', speed: 1.05, hop: 0, up: 1.6, top: .5, bend: -1 },
    { id: 'outcurve', speed: 1.05, hop: 0, up: 1.6, top: .5, bend: 1 },
    { id: 'spinner', speed: .85, hop: 0, top: 1, side: 45 }
  ];

  // Lab 06.6: the second card. A HEIGHT (the kicker's) replaces the kick card's
  // elevation band only. Each height has a centre `at` (rad, at REF: traceKick's
  // look 0.05 plus the house lift of 17 degrees), or one per card in `ats`, a
  // band from at - below to at + above, and a slope eL: elev = e0 + eL * (look +
  // lift) with e0 = at - eL * REF, so the look still fine-tunes inside the band.
  // Its swing is the card's pace times h.paces[card] where a card needs its own
  // (a fly must come down inside the yard). With h.keep, a card whose own band
  // is already under this one keeps its own (SKITTER and HOPPER are chopped
  // down). A SPEED (the pitcher's) sets the pitch's time to the plate (Lab 06.7,
  // at SPEEDS, below; Lab 06.6 scaled the card's pace by 0.7 / 1 / 1.3, capped).
  // Neither given: exactly Lab 06.5.
  // Lab 06.6 part 2 (the bigger yard: 20 m bases, a 50 m fence): a full kick
  // (not a tap) at MEDIUM or HIGH is swung harder still, by h.far[card], so a
  // full BOOT reaches the deep field; HIGH is centred lower (at; a tap keeps the
  // first centre, tapAt, and no far), because with this ball's drag a 49 degree
  // fly comes down short whatever its pace. A bunt is as part 1 had it.
  var REF = .05 + 17 * PI / 180;
  var HEIGHTS = [
    { id: 'ground', at: -.07, below: .05, above: .05, eL: .2, keep: true },
    { id: 'medium', at: .14, below: .08, above: .08, eL: .3,
      ats: { boot: .17, liner: .17, moon: .1, cannon: .3, hook: .26, slice: .26, wobbler: .22, chip: .33, skitter: .36, worm: .25, dead: .3, hopper: .26 },
      far: { boot: 1.35, liner: 1.35, moon: 1.15, cannon: 1.15, hook: 1.35, slice: 1.35, wobbler: 1.35, chip: 1.35, skitter: 1.35, worm: 1.35, dead: 1.35, hopper: 1.35 } },
    { id: 'high', at: .66, tapAt: .858, below: .24, above: .19, eL: .6,
      paces: { boot: .92, chip: 1.3, dead: 1.32, skitter: 1.22 },
      far: { boot: 1.6, liner: 1.45, moon: 1.4, cannon: 1.12, hook: 1.4, slice: 1.4, wobbler: 1.35, chip: 1.2, skitter: 1.35, worm: 1.35, dead: 1.21, hopper: 1.35 } }
  ];
  // Lab 06.7: a SPEED sets the TIME the pitch takes to the plate, which is what a kicker feels. Each speed owns a band
  // of times (s, a full hold aimed at the plate's middle, look level, house clock, the 14.1 m circle), and each card sits
  // at its own place in every band (PLACE: 0 the quickest end, 1 the slowest; a HEATER is always the quickest, a STALL
  // the slowest), so time = band[0] x (band[1] / band[0]) ^ place. The bands never overlap: the slowest FAST beats
  // the quickest MEDIUM, and so on. `paces` is each card's full-hold pace (a share of the charged pitch, in place of the
  // card's own `speed`), fitted with kbLab.tracePitch to those times; a card not listed is scaled by `speed`. `hop`
  // scales the card's own hop and the look's hop, so a quicker pitch still bounces about as often on its shorter way
  // in. A STALL brakes to `creep` m/s `stall` m short of the plate (Lab 06.6's 1.6 m/s, 1.8 m short could not reach
  // the plate inside any band). A tap or partial hold is softer, scaled as ever (pitchSlow to pitchFast).
  var PLACE = { heater: 0, bouncer: .2, roller: .3, jitter: .4, incurve: .5, outcurve: .5, spinner: .55, change: .7, latehop: .9, stall: 1 };
  var SPEEDS = [
    { id: 'slow', band: [1.85, 2.9], speed: .62, hop: 1, stall: .9, creep: 2.2, lob: 2,
      paces: { roller: 0.802, heater: 0.929, change: 1.379, bouncer: 0.68, latehop: 1.034, stall: 1.436, jitter: 0.745, incurve: 0.911, outcurve: 0.911, spinner: 0.759 } },
    { id: 'medium', band: [1, 1.4], speed: 1.3, hop: 1, stall: .4, creep: 4,
      paces: { roller: 1.472, heater: 1.634, change: 2.044, bouncer: 1.329, latehop: 1.504, stall: 1.969, jitter: 1.412, incurve: 1.672, outcurve: 1.672, spinner: 1.375 } },
    { id: 'fast', band: [.55, .75], speed: 2.4, hop: .5, tops: { latehop: .05 },
      paces: { roller: 2.739, heater: 2.988, change: 2.937, bouncer: 2.44, latehop: 2.626, stall: 2.74, jitter: 2.607, incurve: 3.043, outcurve: 3.043, spinner: 2.486 } }
  ];
  function withHeight(card, height, tap) {
    var id = card && typeof card === 'object' ? card.id : card;
    var base = findCard(KICKS, id), h = findCard(HEIGHTS, height);
    if (!base || !h) return card;
    var c = assign(assign({}, base), typeof card === 'object' ? card : null);
    var at = h.ats && h.ats[c.id] !== undefined ? h.ats[c.id] : tap && h.tapAt !== undefined ? h.tapAt : h.at;
    if (!(h.keep && c.hi <= at + h.above + 1e-9)) { c.e0 = at - h.eL * REF; c.eL = h.eL; c.lo = at - h.below; c.hi = at + h.above; }
    c.pace = c.pace * ((h.paces && h.paces[c.id]) || 1) * (!tap && h.far && h.far[c.id] || 1);
    c.height = h.id;
    return c;
  }
  function withSpeed(card, speed) {
    var id = card && typeof card === 'object' ? card.id : card;
    var base = findCard(PITCHES, id), s = findCard(SPEEDS, speed);
    if (!base || !s) return card;
    var c = assign(assign({}, base), typeof card === 'object' ? card : null);
    c.speed = s.paces && s.paces[c.id] !== undefined ? s.paces[c.id] : c.speed * s.speed;
    if (s.hop !== undefined) { c.hop = (c.hop || 0) * s.hop; if (c.up) c.up *= s.hop; }
    if (c.stall && s.stall) { c.stall = s.stall; c.creep = s.creep; }
    if (s.tops && s.tops[c.id] !== undefined) c.top = s.tops[c.id];
    if (c.lob && s.lob) c.lob = s.lob;
    c.speedCard = s.id;
    return c;
  }

  function assign(target, source) {
    if (source) Object.keys(source).forEach(function (key) { target[key] = source[key]; });
    return target;
  }
  function makeTune(overrides) { return assign(assign({}, defaults), overrides); }
  // Lab 06.5: a heavier clock behind a switch. House (the default) is exactly
  // Lab 06.4. Heavy takes four square's g = 20 and keeps this ball's drag, then
  // scales every launch speed by sqrt(g_heavy / g_house). In the air, gravity
  // and quadratic drag then scale together, so the path stays put and hang drops.
  var HOUSE_SPIN_FADE = defaults.spinFade;
  var CLOCKS = {
    house: { id: 'house', label: 'House clock', grav: 9.8, drag: .18, scale: 1 },
    heavy: { id: 'heavy', label: 'Heavy clock', grav: 20, drag: .18, scale: Math.sqrt(20 / 9.8) }
  };
  function clockOf(id) { return CLOCKS[id] || CLOCKS.house; }
  function applyClock(t, id) {
    t = t || defaults;
    var clock = clockOf(id);
    t.clock = clock.id;
    t.speedScale = clock.scale;
    if (clock.id === 'heavy') {
      t.grav = clock.grav;
      t.drag = clock.drag;
      t.spinFade = HOUSE_SPIN_FADE * clock.scale;
    } else {
      t.spinFade = HOUSE_SPIN_FADE;
    }
    return t;
  }
  function speedOfTune(t) { return (t && t.speedScale) || 1; }
  function length2(x, y) { return Math.sqrt(x * x + y * y); }
  function length3(x, y, z) { return Math.sqrt(x * x + y * y + z * z); }
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

  function plainBall(b, t) {
    t = t || defaults;
    b = b || {};
    var fields = ['x', 'z', 'vx', 'vy', 'vz', 'wx', 'wy', 'wz'];
    for (var i = 0; i < fields.length; i++) {
      if (b[fields[i]] === undefined) b[fields[i]] = 0;
    }
    if (b.y === undefined) b.y = t.ball / 200;
    b.m = t.mass;
    b.keep = 1;
    b.dead = b.age = b.rot = b.ph = 0;
    b.plain = false;
    b.card = null;
    b.stopped = false;
    b.astro = 0; b.fall = 0;
    return b;
  }

  // Lab 06.8: how many times gravity pulls on this ball just now (1 unless it is a kicked ball falling in flight).
  function fallG(b, t) {
    t = t || defaults;
    if (!b.astro || !(t.fallPull > 1)) return 1;
    var u = clamp((b.fall || 0) * speedOfTune(t) / Math.max(.01, t.fallRamp), 0, 1);
    return 1 + (t.fallPull - 1) * u * u * (3 - 2 * u);
  }
  // One step of the vertical fall alone, with no air: for the reads that used to take gravity as constant.
  function dropStep(f, h, t) {
    if (f.astro && f.vy < 0) f.fall += h;
    f.vy -= t.grav * fallG(f, t) * h; f.y += f.vy * h;
  }
  // Seconds until a ball in flight is down (its middle at its radius), with no air.
  function dropTime(b, t) {
    t = t || defaults;
    var r = t.ball / 200, f = { y: b.y, vy: b.vy, astro: b.astro, fall: b.fall || 0 }, s = 0;
    while ((f.y > r || f.vy > 0) && s < 1800) { dropStep(f, DT, t); s++; }
    return s * DT;
  }
  // The ball's height and climb every DT for `seconds`, with no air: [[y, vy], ...], starting now.
  function dropTrack(b, seconds, t) {
    t = t || defaults;
    var f = { y: b.y, vy: b.vy, astro: b.astro, fall: b.fall || 0 }, out = [[f.y, f.vy]];
    for (var s = 0; s < Math.ceil(seconds / DT); s++) { dropStep(f, DT, t); out.push([f.y, f.vy]); }
    return out;
  }

  function fly(b, h, t) {
    t = t || defaults;
    var r = t.ball / 200, air = .5 * 1.2 * PI * r * r / (b.m || t.mass);
    var v = length3(b.vx, b.vy, b.vz), w = length3(b.wx, b.wy, b.wz);
    var age = b.age || 0, rot = b.rot || 0;
    var drag = air * t.drag * v, clear = b.y > r + .01;
    if (b.astro && clear && b.vy < 0) b.fall = (b.fall || 0) + h;      // Lab 06.8: falling in flight
    var ax = -drag * b.vx, ay = -t.grav * fallG(b, t) - drag * b.vy, az = -drag * b.vz;
    var spinRatio = v > .01 ? r * w / v : 0;
    if (clear && v > .01 && w > .01) {
      var lift = air * t.magnus * spinRatio / (.4 + 2.32 * spinRatio) * v / w;
      ax += lift * (b.wy * b.vz - b.wz * b.vy);
      ay += lift * (b.wz * b.vx - b.wx * b.vz);
      az += lift * (b.wx * b.vy - b.wy * b.vx);
    }
    if (clear && v > 3 && !b.plain && t.knuckle > 0 && spinRatio < t.knuckleS) {
      var horizontal = length2(b.vx, b.vz);
      var sx = horizontal ? -b.vz / horizontal : 1, sz = horizontal ? b.vx / horizontal : 0;
      var ux = -sz * b.vy / v, uy = horizontal / v, uz = sx * b.vy / v;
      // The wake lags the seam. The incoming roll supplies its phase on a
      // toe poke, so a different delivery can start the flutter on either side.
      var phase = (b.ph || 0) + 2 * rot + 2 * PI * age / t.knuckleT - 2 * PI / 3;
      var calm = 1 - spinRatio / t.knuckleS;
      var force = air * t.knuckleC * t.knuckle * calm * calm * v * v * (1 - Math.exp(-age / t.knuckleOn));
      var side = Math.sin(phase) * force, up = Math.cos(phase) * t.knuckleUp * force;
      ax += sx * side + ux * up;
      ay += uy * up;
      az += sz * side + uz * up;
    }
    b.vx += ax * h; b.vy += ay * h; b.vz += az * h;
    b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
    var keep = Math.max(0, 1 - (t.spinFade + t.spinAir * v) * h);
    b.wx *= keep; b.wy *= keep; b.wz *= keep;
    b.rot = rot + w * h; b.age = age + h;
  }

  // Impulses here are divided by ball mass. invWeight is ball mass / obstacle
  // mass, zero for a fixed surface. For a hollow shell I/m = shell * r*r.
  function contact(b, nx, ny, nz, fx, fy, fz, invWeight, e, bite, mu, twist, t) {
    var r = t.ball / 200, ox = -nx * r, oy = -ny * r, oz = -nz * r;
    var sx = b.vx - fx + b.wy * oz - b.wz * oy;
    var sy = b.vy - fy + b.wz * ox - b.wx * oz;
    var sz = b.vz - fz + b.wx * oy - b.wy * ox;
    var vn = sx * nx + sy * ny + sz * nz;
    if (vn >= 0) return 0;
    var push = -(1 + e) * vn / (1 + invWeight);
    sx -= vn * nx; sy -= vn * ny; sz -= vn * nz;
    var slide = length3(sx, sy, sz), inertia = t.shell * r * r;
    var rub = (1 + bite) * slide / (1 + 1 / t.shell + invWeight);
    var dw = twist ? twist - (b.wx * nx + b.wy * ny + b.wz * nz) : 0;
    // Normal-axis torque needs a contact patch. Linear and twisting slip
    // draw on the same friction limit; its effective moment arm is patch.
    var budget = mu * push, twistCost = t.patch > 0 ? dw * inertia / t.patch : 0;
    var demand = length2(rub, twistCost), grip = demand > budget ? budget / demand : 1;
    var scale = slide > 1e-9 ? -rub * grip / slide : 0;
    var tx = sx * scale, ty = sy * scale, tz = sz * scale;
    b.vx += push * nx + tx; b.vy += push * ny + ty; b.vz += push * nz + tz;
    dw = t.patch > 0 ? dw * grip : 0;
    b.wx += (oy * tz - oz * ty) / inertia + dw * nx;
    b.wy += (oz * tx - ox * tz) / inertia + dw * ny;
    b.wz += (ox * ty - oy * tx) / inertia + dw * nz;
    return push;
  }

  function bounce(b, nx, ny, nz, e, bite, mu, t) {
    t = t || defaults;
    var into = -(b.vx * nx + b.vy * ny + b.vz * nz);
    if (into <= 0) return 0;
    var hardness = into / t.soft;
    var rebound = e * (b.keep === undefined ? 1 : b.keep) / (1 + hardness * hardness);
    contact(b, nx, ny, nz, 0, 0, 0, 0, rebound, bite, mu, 0, t);
    return into;
  }
  function groundHit(b, t) {
    t = t || defaults;
    return bounce(b, 0, 1, 0, t.bounce, t.bite, t.grip, t);
  }
  function roll(b, h, t) {
    t = t || defaults;
    var r = t.ball / 200, sx = b.vx + b.wz * r, sz = b.vz - b.wx * r;
    var slip = length2(sx, sz);
    if (slip > 1e-9) {
      var rub = Math.min(t.grip * t.grav * h, slip / (1 + 1 / t.shell));
      var tx = -sx / slip * rub, tz = -sz / slip * rub;
      b.vx += tx; b.vz += tz;
      b.wx -= tz / (t.shell * r); b.wz += tx / (t.shell * r);
    }
    b.wy *= Math.max(0, 1 - t.pivot * h);
    var v = length2(b.vx, b.vz), loss = (b.dead || t.roll) * h;
    if (v <= loss + .05 && length2(b.wx, b.wz) * r < .5 && Math.abs(b.wy) < 1.5) {
      b.vx = b.vz = b.wx = b.wy = b.wz = 0;
      return true;
    }
    var keep = v > loss ? (v - loss) / v : 0;
    b.vx *= keep; b.vz *= keep; b.wx *= keep; b.wz *= keep;
    return false;
  }

  function fenceHit(b, from, heavy, edges, t) {
    t = t || defaults;
    var r = t.ball / 200, hit = null;
    for (var i = 0; edges && i < edges.length; i++) {
      var e = edges[i], s1 = (b.x - e.ax) * e.nx + (b.z - e.az) * e.nz;
      if (s1 >= r) continue;
      var s0 = (from[0] - e.ax) * e.nx + (from[2] - e.az) * e.nz;
      var f = s0 > s1 ? clamp((s0 - r) / (s0 - s1), 0, 1) : 0;
      var hy = from[1] + (b.y - from[1]) * f;
      if (hy - r > e.tall && !heavy) {
        return { over: true, x: from[0] + (b.x - from[0]) * f, z: from[2] + (b.z - from[2]) * f };
      }
      b.x += e.nx * (r - s1); b.z += e.nz * (r - s1);
      var board = hy < t.board;
      var into = bounce(b, e.nx, 0, e.nz, board ? t.boardKeep : t.fenceKeep, board ? .2 : 0, board ? .6 : .3, t);
      if (into > 0) { hit = { into: into, x: b.x, y: hy, z: b.z, nx: e.nx, nz: e.nz }; b.fall = 0; }      // Lab 06.8: off the fence its fall starts over
    }
    return hit;
  }
  function freeStep(b, h, edges, t) {
    t = t || defaults;
    var r = t.ball / 200, from = edges ? [b.x, b.y, b.z] : null;
    b.stopped = false;
    fly(b, h, t);
    if (from) {
      var wall = fenceHit(b, from, b.m > t.mass, edges, t);
      if (wall && wall.over) return -1;
    }
    var hit = 0;
    if (b.y < r) {
      b.y = r; b.astro = 0; b.fall = 0;      // Lab 06.8: down once, an ordinary ball
      if (b.vy < -1) hit = groundHit(b, t);
      else b.vy = 0;
    }
    if (b.y <= r && b.vy === 0) b.stopped = roll(b, h, t);
    return hit;
  }
  function findCard(cards, id) {
    for (var i = 0; i < cards.length; i++) if (cards[i].id === id) return cards[i];
    return null;
  }
  function copyBall(b, know, t) {
    t = t || defaults;
    var f = { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz,
      wx: b.wx, wy: b.wy, wz: b.wz, m: b.m, keep: b.keep, dead: b.dead,
      age: b.age, rot: b.rot, ph: b.ph, plain: b.plain, card: b.card && assign({}, b.card), stopped: b.stopped, astro: b.astro || 0, fall: b.fall || 0 };
    if (!know && b.card) {
      plainBall(f, t);
      f.card = assign({}, b.card); f.age = b.age; f.plain = true; f.astro = b.astro || 0; f.fall = b.fall || 0;      // the fall is the world's, not the card's
      var r = t.ball / 200, v = length2(b.vx, b.vz), spin = 0;
      if (b.y <= r + .02) spin = v / r;
      else if (b.card.role === 'kick' || findCard(KICKS, b.card.id)) spin = -.06 * length3(b.vx, b.vy, b.vz) / r;
      f.wx = v ? b.vz * spin / v : 0; f.wy = 0; f.wz = v ? -b.vx * spin / v : 0;
    }
    return f;
  }

  function footHit(b, U, pa, pe, a, d, bs, bu, foot, tw, t) {
    t = t || defaults;
    a = a || 0; d = d || 0; bs = bs || 0; bu = bu || 0;
    var sa = Math.sin(pa), ca = Math.cos(pa), sp = Math.sin(pe), cp = Math.cos(pe);
    var px = sa * cp, py = sp, pz = -ca * cp;
    var ux = -sa * sp, uy = cp, uz = ca * sp;
    var offset = length2(a, d);
    if (offset > 1) { a /= offset; d /= offset; }
    var c = Math.sqrt(Math.max(0, 1 - a * a - d * d));
    var nx = c * px - a * ca - d * ux, ny = c * py - d * uy, nz = c * pz - a * sa - d * uz;
    var swing = U / Math.sqrt(1 + bs * bs + bu * bu);
    var fx = swing * (px + bs * ca + bu * ux), fy = swing * (py + bu * uy), fz = swing * (pz + bs * sa + bu * uz);
    return contact(b, nx, ny, nz, fx, fy, fz, (b.m || t.mass) / foot.M, foot.e, foot.bite, foot.mu, tw, t);
  }

  function aimFoot(ref, U, az, el, tech, foot, t) {
    var pa = az, pe = el, dx = Math.sin(az), dz = -Math.cos(az);
    for (var n = 0; n < 24; n++) {
      var f = assign({}, ref);
      footHit(f, U, pa, pe, tech.a, tech.d, tech.bs, tech.bu, foot, tech.tw, t);
      var forward = f.vx * dx + f.vz * dz, right = -f.vx * dz + f.vz * dx;
      var de = el - Math.atan2(f.vy, forward), da = forward > .5 ? -Math.atan2(right, forward) : 0;
      if (Math.abs(da) < .0002 && Math.abs(de) < .0002) break;
      pa += da; pe = clamp(pe + .8 * de, -1.45, 1.5);
    }
    return [pa, pe];
  }
  function fit(lo, hi, residual) {
    var left = residual(lo), right = residual(hi);
    if (left === 0) return lo;
    if (right === 0) return hi;
    if ((left < 0) === (right < 0)) return Math.abs(left) < Math.abs(right) ? lo : hi;
    for (var i = 0; i < 20; i++) {
      var mid = (lo + hi) / 2, value = residual(mid);
      if (value === 0) return mid;
      if ((value < 0) === (left < 0)) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }
  function thrown(from, ux, uz, rise, speed, t) {
    t = t || defaults;
    speed = speed * speedOfTune(t);
    var back = t.spinBack * speed / (t.ball / 200), horizontal = Math.cos(rise) * speed;
    return { x: from[0], y: from[1], z: from[2], vx: ux * horizontal, vy: Math.sin(rise) * speed,
      vz: uz * horizontal, wx: -uz * back, wy: 0, wz: ux * back };
  }
  function solve(from, to, speed, h, t) {
    var dx = to[0] - from[0], dz = to[2] - from[2], distance = length2(dx, dz) || .01;
    var ux = dx / distance, uz = dz / distance, rise = Math.atan2(to[1] - from[1], distance);
    h = h || DT;
    for (var i = 0; i < 7; i++) {
      var f = thrown(from, ux, uz, rise, speed, t);
      for (var s = 0; s < 500 && length2(f.x - from[0], f.z - from[2]) < distance && f.y > -40; s++) {
        fly(f, h, t);
      }
      var off = to[1] - f.y;
      if (Math.abs(off) < .01) break;
      rise = clamp(rise + .9 * Math.atan2(off, distance), -1.45, .8);
    }
    return thrown(from, ux, uz, rise, speed, t);
  }
  function bendAim(ref, b, U, az, el, tech, foot, ux, uz, t) {
    t = t || defaults;
    var r = t.ball / 200;
    function landingSide(a) {
      var p = aimFoot(ref, U, a, el, tech, foot, t);
      var f = plainBall({}, t);
      assign(f, ref); f.x = b.x; f.y = Math.max(b.y, r); f.z = b.z; f.astro = 1; f.fall = 0;      // a kick: it falls as one (Lab 06.8)
      footHit(f, U, p[0], p[1], tech.a, tech.d, tech.bs, tech.bu, foot, tech.tw, t);
      for (var s = 0; s < 720; s++) {
        fly(f, DT, t);
        if (f.y <= r) break;
      }
      return ux * (f.z - b.z) - uz * (f.x - b.x);
    }
    var exitYaw = fit(az - .7, az + .7, landingSide);
    return aimFoot(ref, U, exitYaw, el, tech, foot, t);
  }

  // A toe poke can cancel incoming roll and sidespin by changing the two
  // brush directions. Probe the same impulse to find those sole velocities.
  function stillTech(b, U, path, tech, foot, t) {
    var rightX = Math.cos(path[0]), rightZ = Math.sin(path[0]);
    function spin(bs, bu) {
      var f = assign({}, b);
      footHit(f, U, path[0], path[1], tech.a, tech.d, bs, bu, foot, tech.tw, t);
      return [f.wx * rightX + f.wz * rightZ, f.wy];
    }
    for (var i = 0; i < 6; i++) {
      var s = spin(tech.bs, tech.bu);
      if (length2(s[0], s[1]) < .05) break;
      var a = spin(tech.bs + .01, tech.bu), u = spin(tech.bs, tech.bu + .01);
      var j11 = (a[0] - s[0]) / .01, j21 = (a[1] - s[1]) / .01;
      var j12 = (u[0] - s[0]) / .01, j22 = (u[1] - s[1]) / .01;
      var det = j11 * j22 - j12 * j21;
      if (Math.abs(det) < 1e-9) break;
      tech.bs = clamp(tech.bs - (j22 * s[0] - j12 * s[1]) / det, -1.5, 1.5);
      tech.bu = clamp(tech.bu - (j11 * s[1] - j21 * s[0]) / det, -1.5, 1.5);
    }
  }

  function profile(cards, value, fallback) {
    if (!value || value === 'plain') return fallback;
    if (typeof value === 'string') return findCard(cards, value) || fallback;
    var base = findCard(cards, value.id);
    if (!base && value[cards === KICKS ? 'pace' : 'speed'] === undefined) return fallback;
    return assign(assign({}, base || fallback), value);
  }
  function aim(k, x, z, near) {
    var at = k.in && k.in.at;
    var dx = at ? at[0] - x : 0, dz = at ? at[2] - z : 0, distance = length2(dx, dz);
    if (distance < near) return { x: Math.sin(k.yaw || 0), z: -Math.cos(k.yaw || 0), distance: at ? distance : 12 };
    return { x: dx / distance, z: dz / distance, distance: distance };
  }

  function kickOut(k, b, err, card, tap, charge, t) {
    t = t || defaults;
    var c = profile(KICKS, card, plainKick), direction = aim(k, b.x, b.z, 2);
    var ux = direction.x, uz = direction.z, r = t.ball / 200;
    var reach = err && err.f || 0, side = err && err.s || 0;
    var height = err && err.h !== undefined ? err.h : Math.max(0, b.y - r);
    var gap = length3(reach, side * 1.2, Math.max(0, height - .2));
    var sweet = Math.cos(PI * .5 * Math.min(1, gap / Math.max(.05, t.sweetW * c.w)));
    var q = sweet * sweet, qe = 1 - t.sweetOn * (1 - q);
    var elev = clamp(c.e0 + c.eL * ((k.pitch || 0) + t.lift * PI / 180), c.lo, c.hi);
    var seam = (b.ph || 0) + (b.rot || 0);
    plainBall(b, t); assign(b, c.ball);
    b.astro = 1; b.fall = 0;      // Lab 06.8: a kicked ball falls like an asteroid (fallPull)
    var foot = assign({ M: t.footM, e: tap ? t.buntE : t.footE, bite: t.footBite, mu: t.footGrip }, c.foot);
    var run = clamp((k.vx || 0) * ux + (k.vz || 0) * uz, -t.walk, t.sprint) * t.step;
    var base = t.kickTap + (tap ? 0 : (t.kickFull - t.kickTap) * clamp(charge || 0, 0, 1));
    var speedScale = 1 + t.sweetOn * (t.weak + (1.1 - t.weak) * q - 1);
    var U = Math.max(1.5, (base + run) * speedScale * c.pace / ((1 + t.footE) * t.footM / (t.footM + t.mass))) * speedOfTune(t);
    var key = Math.round(U * 100) * 7 + Math.round(q * 1000), turn = c.flip && k.hand === -1 ? -1 : 1;
    var tech = { a: (c.a || 0) * turn, d: c.d || 0, bs: (c.bs || 0) * turn, bu: c.bu || 0, tw: (c.tw || 0) * turn };
    var ref = { vx: b.vx, vy: 0, vz: b.vz, wx: b.vz / r, wy: 0, wz: -b.vx / r, m: b.m };
    // Planting across the ankle roll centers successive elastic skips on the
    // look line. Only the swing yaw changes. The ground sees an ordinary ball.
    var az = Math.atan2(ux, -uz) + (c.cross || 0) * turn * qe;
    var path = c.bend ? bendAim(ref, b, U, az, elev, tech, foot, ux, uz, t) : aimFoot(ref, U, az, elev, tech, foot, t);
    if (c.still) {
      for (var i = 0; i < 3; i++) {
        stillTech(b, U, path, tech, foot, t);
        path = aimFoot(ref, U, az, elev, tech, foot, t);
      }
    }
    var a = tech.a * qe - t.sweetOn * side * t.sideHit;
    var d = tech.d * qe - t.sweetOn * (reach * t.reachUnder + height * t.hopUnder);
    var offset = length2(a, d);
    if (offset > .85) { a *= .85 / offset; d *= .85 / offset; }
    var spinIn = [b.wx, b.wy, b.wz], paceIn = length2(b.vx, b.vz);
    footHit(b, U, path[0], path[1], a, d, tech.bs * qe, tech.bu * qe, foot, tech.tw * qe, t);
    b.ph = (seam + a * PI) % (2 * PI);
    b.card = c === plainKick ? null : { id: c.id, role: 'kick', key: key, turn: turn };
    return { q: q, qe: qe, speed: length3(b.vx, b.vy, b.vz), elev: Math.atan2(b.vy, length2(b.vx, b.vz)),
      ux: ux, uz: uz, turn: turn, key: key, a: a, d: d, U: U, paceIn: paceIn, spinIn: spinIn };
  }

  function pitchOut(k, b, card, charge, t) {
    t = t || defaults;
    var c = profile(PITCHES, card, plainPitch), r = t.ball / 200, direction = aim(k, k.x, k.z, .5);
    var ux = direction.x, uz = direction.z;
    var scale = speedOfTune(t);
    var speed = (t.pitchSlow + (t.pitchFast - t.pitchSlow) * clamp(charge || 0, 0, 1)) * c.speed * scale;
    var up = clamp(((k.pitch || 0) + .25) / .6, 0, 1);
    var x0 = k.x + ux * .55, z0 = k.z + uz * .55, far = clamp(direction.distance - .55, 3, 24);
    var key = Math.round(speed * 100) * 5 + Math.round(x0 * 100), turn = k.hand === -1 ? 1 : -1;
    var hop = (t.pitchHop * up * c.hop + (c.up || 0)) * scale, top = c.top === undefined ? 1 - up : c.top;
    var gyro = (c.gyro || 0) * turn * scale, side = (c.side || 0) * turn * scale;
    function put(f, v, topspin, axial, angle) {
      var co = Math.cos(angle || 0), si = Math.sin(angle || 0);
      var dx = ux * co - uz * si, dz = uz * co + ux * si;
      plainBall(f, t);
      f.x = x0; f.y = v > .5 ? Math.max(.35, r) : r; f.z = z0;
      f.vx = dx * speed; f.vy = v; f.vz = dz * speed;
      f.wx = dz * speed / r * topspin + dx * axial; f.wy = side; f.wz = -dx * speed / r * topspin + dz * axial;
      return f;
    }
    function along(f) { return (f.x - x0) * ux + (f.z - z0) * uz; }
    if (c.lob) {
      hop = fit(0, 12, function (v) {
        var f = put({}, v, top, gyro);
        for (var i = 0; i < 600; i++) {
          freeStep(f, DT, null, t);
          if (f.y <= r && i > 2) break;
        }
        return along(f) - (far - c.lob);
      });
    }
    if (c.stall) {
      top = fit(-4, 1, function (spin) {
        var f = put({}, hop, spin, gyro);
        for (var i = 0; i < 900; i++) {
          freeStep(f, DT, null, t);
          if (length2(f.vx, f.vz) < (c.creep || 1.6) || f.stopped) break;
        }
        return along(f) - (far - c.stall);
      });
    }
    var plate = -x0 * ux - z0 * uz;
    function across(f) {
      for (var i = 0; i < 900; i++) {
        freeStep(f, DT, null, t);
        if (along(f) >= plate || f.stopped) break;
      }
      return (f.x - x0) * uz - (f.z - z0) * ux;
    }
    if (c.bend) gyro = fit(-160, 160, function (g) { return across(put({}, hop, top, g)) - c.bend * t.bendPitch; });
    var angle = c.jink ? fit(-.5, .5, function (a) { return across(put({}, hop, top, gyro, a)); }) : 0;
    put(b, hop, top, gyro, angle);
    b.ph = ((k.yaw || 0) + (k.pitch || 0) + (charge || 0) * PI) % (2 * PI);
    b.card = c === plainPitch ? null : { id: c.id, role: 'pitch', key: key, turn: turn };
    return { speed: speed, hop: hop, ux: ux, uz: uz };
  }

  var api = {
    DT: DT, makeTune: makeTune, makeT: makeTune, KICKS: KICKS, PITCHES: PITCHES, CLOCKS: CLOCKS, clockOf: clockOf, applyClock: applyClock,
    plainBall: plainBall, fly: fly, bounce: bounce, groundHit: groundHit, roll: roll,
    fenceHit: fenceHit, freeStep: freeStep, copyBall: copyBall, footHit: footHit,
    aimFoot: aimFoot, bendAim: bendAim, thrown: thrown, solve: solve, kickOut: kickOut, pitchOut: pitchOut,
    HEIGHTS: HEIGHTS, SPEEDS: SPEEDS, SPEED_PLACE: PLACE, withHeight: withHeight, withSpeed: withSpeed,
    fallG: fallG, dropTime: dropTime, dropTrack: dropTrack
  };
  if (typeof window !== 'undefined') window.KickballBall = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
}());
