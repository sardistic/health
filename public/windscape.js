(() => {
  "use strict";

  /* ------------------------------------------------------------------ *
   * Wind over the Foothills                                            *
   * An ambient pixel-art storm landscape. A painted terrain plate is   *
   * lit, hazed and weathered by a fully procedural atmosphere rendered *
   * at low internal resolution with ordered dithering.                 *
   * ------------------------------------------------------------------ */

  const canvas = document.querySelector("#windscape");
  const display = canvas.getContext("2d", { alpha: false });
  const world = document.createElement("canvas");
  const ctx = world.getContext("2d", { alpha: false });
  const glowCanvas = document.createElement("canvas");
  const glowCtx = glowCanvas.getContext("2d");
  const auroraCanvas = document.createElement("canvas");
  const auroraCtx = auroraCanvas.getContext("2d");
  const artwork = new Image();
  const BACKGROUND_STORAGE_KEY = "health:animated-background";
  let backgroundEnabled = true;
  try {
    backgroundEnabled = localStorage.getItem(BACKGROUND_STORAGE_KEY) !== "off";
  } catch {}

  const WORLD_HEIGHT = 240;
  const MODEST_DEVICE = (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 4) <= 4 || matchMedia("(max-width: 760px)").matches;
  /* Ambient motion should never compete with foreground media. Twelve FPS
     still reads as intentional pixel animation, while modest devices get a
     lighter eight-frame budget. The loop stops entirely when unfocused. */
  const FRAME_INTERVAL = 1000 / (MODEST_DEVICE ? 8 : 12);
  const TAU = Math.PI * 2;
  const NOON = 12.65;
  const DAY_HALF = 6.75;
  const TILT = Math.cos((TAU * DAY_HALF) / 24);
  const HORIZON = 0.47;
  /* Fraction of the canvas the zenith-to-horizon ramp is spread across. */
  const SKY_RAMP = 0.5;

  /* Ridge traced over the painted plate, in artwork-normalised space. */
  const SKYLINE = [
    [0, 0.405], [0.055, 0.424], [0.11, 0.43], [0.16, 0.448],
    [0.225, 0.42], [0.29, 0.405], [0.36, 0.438], [0.43, 0.468],
    [0.51, 0.48], [0.59, 0.49], [0.66, 0.476], [0.72, 0.45],
    [0.755, 0.418], [0.785, 0.36], [0.81, 0.41], [0.86, 0.426],
    [0.92, 0.412], [1, 0.424],
  ];

  /* A coarse classification of the painted ground, baked from the plate
     itself: 'w' water, 't' trail, '.' everything else, run-length coded
     as pairs of [kind][length-in-base36]. Reading the artwork back at
     runtime would need pixel access the file:// origin will not give us,
     and hand-traced curves drift off the painting; this does not. */
  const GROUND_MASK_W = 128;
  const GROUND_MASK_H = 72;
  const GROUND_MASK =
    ".z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z" +
    ".z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z" +
    ".z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z.z" +
    ".z.z.z.z.z.z.z.z.z.ow8.1w4.3w6.4wg.jw6.z.nw2.5w8.4w6.4wq.3w2.z.xw3.4w7.5w5.5wf.bw3.z.zw8.3w2.5w3" +
    ".8w2.1w3.gw3.ot2.z.dw3.2w1.1w1.z.8w3.ot3.z.1t1.tt2.1t2.dwb.wt2.yt3.ut2.ewa.yt3.st2.z.4w2.3wc.z.6" +
    "t4.pt1.1w2.z.3w8.1w1.z.ft4.1t2.z.sw8.z.it1.gt2.z.ew1.1w8.z.gt4.z.6w2.lwd.z.ct7.z.rwc.1w1.z.9t9.1" +
    "t2.z.nwg.z.5t9.1t1.z.lwo.vt2.4t8.kt3.yw3.3wh.2w2.z.1ta.it1.z.2wm.ht2.lta.z.hwm.2w4.z.3t7.z.ewr.z" +
    ".6tb.yw3.5w5.2wu.7w2.6t1.bw1.ate.vw4.4wn.1w8.2w1.1w3.ct2.bw1.atd.1t3.tw4.1wx.3w4.z.3ta.z.1w1.2wc" +
    ".3wi.z.9t3.1t2.1t2.z.4wf.4we.1w3.z.7ta.z.3wv.6w4.z.4t4w2t8.zwt.1w2.6w1.z.4ta.1t1.z.1ww.z.ft6.1t5" +
    ".ywl.1w1.2w8.z.et3.z.8wh.1w3.4w4.z.8w2.4t6.z.9wj.1w7.z.ht4.z.a";

  const WEATHER = {
    clear:    { cloudiness: 0.10, rain: 0,    wind: 0.22, storm: 0,    haze: 0.06, duration: [26, 46] },
    breeze:   { cloudiness: 0.31, rain: 0,    wind: 0.56, storm: 0.04, haze: 0.08, duration: [22, 40] },
    overcast: { cloudiness: 0.72, rain: 0,    wind: 0.48, storm: 0.28, haze: 0.26, duration: [20, 34] },
    fog:      { cloudiness: 0.54, rain: 0,    wind: 0.12, storm: 0.04, haze: 1,    duration: [20, 32] },
    shower:   { cloudiness: 0.78, rain: 0,    wind: 0.70, storm: 0.45, haze: 0.40, duration: [18, 30] },
    storm:    { cloudiness: 1,    rain: 1,    wind: 1.12, storm: 1,    haze: 0.58, duration: [16, 28] },
    clearing: { cloudiness: 0.40, rain: 0,    wind: 0.60, storm: 0.14, haze: 0.30, duration: [18, 32] },
  };

  const TRANSITIONS = {
    clear:    ["breeze", "breeze", "overcast"],
    breeze:   ["clear", "overcast", "shower"],
    overcast: ["shower", "storm", "clearing", "fog"],
    fog:      ["clearing", "overcast", "clear"],
    shower:   ["storm", "clearing", "overcast"],
    storm:    ["shower", "shower", "clearing"],
    clearing: ["clear", "breeze", "overcast", "fog"],
  };

  /* Three-stop sky ramps: zenith, band, horizon. */
  const SKY_KEYS = [
    { hour: 0.0,  top: [6, 10, 28],    mid: [11, 19, 42],    bottom: [19, 32, 54] },
    { hour: 3.6,  top: [7, 13, 33],    mid: [14, 24, 49],    bottom: [26, 42, 66] },
    { hour: 5.0,  top: [15, 23, 52],   mid: [37, 45, 80],    bottom: [88, 74, 98] },
    { hour: 6.0,  top: [33, 57, 101],  mid: [104, 87, 124],  bottom: [214, 133, 110] },
    { hour: 6.9,  top: [57, 104, 150], mid: [158, 147, 151], bottom: [248, 177, 121] },
    { hour: 8.2,  top: [45, 110, 166], mid: [120, 168, 196], bottom: [196, 216, 214] },
    { hour: 12.0, top: [33, 103, 176], mid: [86, 158, 204],  bottom: [176, 212, 216] },
    { hour: 16.0, top: [39, 115, 178], mid: [104, 170, 206], bottom: [190, 214, 208] },
    { hour: 18.3, top: [55, 96, 158],  mid: [152, 132, 150], bottom: [242, 159, 105] },
    { hour: 19.3, top: [39, 58, 116],  mid: [124, 86, 116],  bottom: [228, 117, 92] },
    { hour: 20.3, top: [21, 34, 78],   mid: [58, 52, 94],    bottom: [126, 75, 96] },
    { hour: 21.4, top: [10, 18, 48],   mid: [22, 32, 64],    bottom: [47, 50, 81] },
    { hour: 24.0, top: [6, 10, 28],    mid: [11, 19, 42],    bottom: [19, 32, 54] },
  ];

  /* The plate paints its conifers as static pixels. To animate them they
     have to go: each patch is a region of the painting containing trees,
     with a ten-stop vertical ramp of the background behind them, taken
     as the median of the non-foliage pixels on each row. The region is
     repainted with that ramp and animated conifers are drawn in their
     place. Covering the painted trees instead never quite works — the
     crowns are wide and irregular, and anything wide enough to hide them
     reads as a fin rather than a tree. */
  const TREE_PATCH_GX = 20;
  const TREE_PATCH_GY = 14;
  const TREE_PATCHES = [
    {
      u0: 0.045, u1: 0.276, v0: 0.532, v1: 0.66,
      grid:
        "35688d31658c2d618c2d628e2e64902e63922d62922c62942d63962e659830689c326b9e336ba1346da43772a63872a4" +
        "346ea3316ca2336ea23872a3386b8d35688c30658c2f658e3066903066922f64922d63932d63942e6597316899346b9c" +
        "346c9f346ea33872a53873a3346ea2316ca2336ea23873a3396b8c376a8c34688c33688e336990336992326792306592" +
        "316592316695336996356b98356c9c366e9f3972a139729f336d9f306ca1336ea23873a336698c36698c35688c366a8e" +
        "376b90366b92356a92356992366992356993356a94366b95356b97356d993a709a397097336c9a306b9d326da03872a1" +
        "32678c32668b32658b34688d376b8f386d92386c92386c91396c91396c93386c94376c93346a94336a93366b90386c90" +
        "336b95316b9b336d9e37719f33678b31658b30638b33668c366a8f386d91396d91396d8c3b6d8e3b6e923b6e93396d93" +
        "356b9231668b306382356787356a93346c99356d9c37709d366a8b34678b32668c34678c366a8e386c90396c8b386a80" +
        "3a6c873c6e903c6f923a6e92366b903062812b596f32627d356a90366c98366e9b376f9c386a8a376a8b36698c36698c" +
        "376a8e386c8e36688333617237667f3b6d8e3c6f923b6e92386b8e315e78284f63305e78366b90376e97376e9a386f9b" +
        "36678936688a376a8b376a8b386b8c386b8a3362792c5466335f79396b8d3b6e923b6e92396b89315c6d264b5b315e76" +
        "396d8f3b71973b719a3b719b37678836678936678a36678a3769893769822f5b6a264b5a2f5a75396a8c3b6f923b6e90" +
        "3869832e5660244753315e733b6f8f3e73963e73993e729a3f6d873c6b8839698937678836678634627728505a214351" +
        "2d5872386a8b3b6f913b6e8f36667e2a4f5922424f315d703c708d4074954275984275984b7485457187416e873f6d85" +
        "3d6a80355e6c24444e1d3c4c2c566e3769893a6e8e3a6d8b3765782b4d5522424c305c6c3c6f8a417592457694487794" +
        "5777815275834e73814d727a4b6f7341605d2741451e3b472e5868376984396c883a6b8139656e30515224434a2f5966" +
        "3b6d8441748a47768a4d78895f797d5d787e5b76775c756b5a72634d64512e4440223f43315c603a6c7d3b6c7f396876" +
        "39626531505123414a2c536238697e40738248768052797f",
    },
    {
      u0: 0.736, u1: 0.806, v0: 0.5, v1: 0.65,
      grid:
        "5e93bc5e93bd5e94be5d93bd5f92bc6792ba7292b179919c7a8e7e77896676865674854f70824d657b5651726d446e81" +
        "4574974b7ba54f7ea6507e9f5b8fb55b90b75b91b95b90b95b8fb75f8eb0678ea06d8b8970877071835d72835273834d" +
        "6f804c6077564c6e6c40697e416f9148789f4d7ca14f7c9b5989a8598cae5a8eb2598db0598caa5b8b9e5f898a658575" +
        "6880636b7d556e7f4c70804868794652684c3c5b5d325669355d783f6c8b4876944b789259839359879c5a8aa15a8a9f" +
        "5a89945c87865f8375637f68657a5c6779516b7b496b7b445a6b3f374c3e223b431d3848234255345a6f436e854a768c" +
        "597c7e5a80855b83895c84865e827c618070637c6664795e63765765764e69794768784250623d2a3e38162c38142b39" +
        "1a34422b4c5c3e65774972845b776f5c7a725e7d72607e70647d68677b5f69795968775565765166764b687846607141" +
        "46583b223737142a36122836152c3a1f3a492f4e5d3c5c695f7764617964637c64667e616a7e5a6d7d526e7c4e6c7a4c" +
        "66764a6576465e70434c5e3e2e4239182e36122735122835122836142c3a1a3341203a4663795f647b5f677e5e6b815a" +
        "6e825271804b707e476674445869424f604045573e2e423a1b2f36112634112634112734112735112735112836122937" +
        "657a5d677c5c697f5a6c81546e814c6f7e466472414e5e3e35453a2a3b39223538192d36122535112534112534112533" +
        "112634112634102634102634677a58687b57697c536a7c4c6b7b456372404f5d3c3241391d2d36152635142634122434" +
        "122434112434102433102433102533102634102634102534687a51697a506a7a4c69794663724054623d384539202f36" +
        "1424341223341223331123331123341123341023331023331024331025331026341025346a7a4a697949667645606f41" +
        "51603c3d4b39273437182735132334122233112233112333112333112333102333102333102433102533122834122834" +
        "69794462734254643e44553b314138233237182736142435132334122333112233112333112333112333102333102333" +
        "10243315293420343426393564744054653d394a3a2737371a2a36152535142435132434122334112333112233112233" +
        "1123331123331023331023331226332033343c4c354c5b36",
    },
    {
      u0: 0.636, u1: 0.714, v0: 0.576, v1: 0.656,
      grid:
        "3a6e7b396d753c6e714471704d7472547775587978597b7d5a7d805b7e815c7d805e7a7b5e77725e75675f755f61765c" +
        "63775a63775c61775f5f77613e6e77406e73456f6f4e736d56766d5a786f5c7a715c7b765c7c795d7c785f7b76607970" +
        "60776860756060755c62775964785864785a61775d6077604970744c707052716c5974695e77675f7967607a685f7a6b" +
        "5f7b6d607a6b617a6861796361775f60765a61765863775764785764785962785c60785f57727159726d5d7368607664" +
        "627861627860627960627a62627a62637a6163795e62785c61765960755761755763775765785865795a63795c62795e" +
        "5f746e60756a62766464775f65785c64785b64785a64795b647a5c637a5b637959627758617556607555627656647857" +
        "667a58677b5a657a5c647a5d64776a65786566785f66795b667959657858647858647959647959637959637858627756" +
        "617655617554637755667a57687b58687c59667b5a657a5b667965677960677a5b677a59667958657858647758637858" +
        "647958647a57647956637855637754637654657854687a56697c56697c58687c58687b58677a60687a5c677a59677959" +
        "657858647757637656647756657a55667b55667b55657a54657853667852697a536b7c546c7e556d7e566d7e566d7e57" +
        "687a5f687a5b677959667858657757647655647654677953697b526a7c53687b53687a536879526a7a516e7d52718053" +
        "738254748355748355738355697a6369795d6879596879576778556678536778526a7a516d7d516d7d526b7c526a7a52" +
        "6c7b50717e507682507a86517d88527e8a537c89537b89536c7b676b7a5f6a7a596a7b566a7a54697a526b7a506e7d50" +
        "707f50707f516e7d526e7d5172804f79854f808a4f848d4f868f50868f50838d50818c506f7d696e7d616e7d596e7d56" +
        "6e7d536e7c51707d4f74804f76824f7482507381517481507a854f828b4d888f4d8a914d8a914e89914e868f4e838d4d" +
        "72806b72806372805c738058727f54727e5175804e79844d7a854e7a854f7884507a854f7f894e858d4c8a904b8a914c" +
        "89914d88904e868f4d848e4c75816d75826677836077835a77815676805278814e7b854d7d874d7d874e7c864e7d874e" +
        "828a4c878e4b8a904a8a904b88904c87904d868f4d858e4c",
    },
  ];

  const AURORA_TONES = [[64, 214, 148], [96, 226, 190], [128, 118, 226]];

  /* 8x8 ordered dither. Sky, haze and water gradients are quantised
     through this so they read as painted pixels, not canvas gradients. */
  const BAYER = new Uint8Array([
     0, 32,  8, 40,  2, 34, 10, 42,
    48, 16, 56, 24, 50, 18, 58, 26,
    12, 44,  4, 36, 14, 46,  6, 38,
    60, 28, 52, 20, 62, 30, 54, 22,
     3, 35, 11, 43,  1, 33,  9, 41,
    51, 19, 59, 27, 49, 17, 57, 25,
    15, 47,  7, 39, 13, 45,  5, 37,
    63, 31, 55, 23, 61, 29, 53, 21,
  ]);
  const BAND = 10;

  let seed = 0x51f15e;
  function random() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let value = seed;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const lerp = (a, b, amount) => a + (b - a) * amount;
  const smooth = (value) => value * value * (3 - 2 * value);
  const between = (edge0, edge1, value) => {
    const t = clamp((value - edge0) / (edge1 - edge0 || 1), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const mixColor = (a, b, amount) => [
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
  ];
  const color = (values, alpha = 1) =>
    "rgba(" + (values[0] | 0) + "," + (values[1] | 0) + "," + (values[2] | 0) + "," + alpha + ")";

  const state = {
    width: 426,
    height: WORLD_HEIGHT,
    ready: false,
    revealed: false,
    enabled: backgroundEnabled,
    running: backgroundEnabled,
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    time: 9.2,
    secondsPerDay: 240,
    timePaused: false,
    elapsed: 0,
    lastTime: 0,
    lastPaint: 0,
    pointer: { x: 0.5, y: 0.5, active: false },
    camera: { x: 0, y: 0 },
    weatherName: "overcast",
    weather: { cloudiness: 0.72, rain: 0, wind: 0.48, storm: 0.28, haze: 0.26 },
    weatherTarget: { ...WEATHER.overcast },
    weatherTimer: 22,
    crop: null,
    autoWeather: true,
    manualWind: null,
    manualRain: null,
    wind: 0.48,
    accumulation: 0,
    flash: 0,
    groundFlash: 0,
    lightningTimer: 6 + random() * 9,
    bolts: [],
    auroraNight: false,
    auroraSettled: 0,
    auroraTimer: 0,
    settled: false,
    rainbow: 0,
    moonPhase: 0.35,
    skyTimer: 0,
    skyImage: null,
    grainPattern: null,
    grainTimer: 0,
    glowTimer: 0,
    grainX: 0,
    grainY: 0,
    birdTimer: 9,
    lastHour: 9.2,
    ridge: null,
    clouds: [],
    cirrus: [],
    bank: [],
    drops: [],
    sheets: [],
    splashes: [],
    grass: [],
    fringe: [],
    trees: [],
    flow: [],
    puddles: [],
    ripples: [],
    gusts: [],
    stars: [],
    motes: [],
    fireflies: [],
    birds: [],
  };

  /* ------------------------------------------------------------------ *
   * Celestial geometry                                                 *
   * ------------------------------------------------------------------ */

  function sunElevation() {
    return (Math.cos((TAU * (state.time - NOON)) / 24) - TILT) / (1 - TILT);
  }

  function moonElevation() {
    return (Math.cos((TAU * (state.time - NOON + 12)) / 24) - TILT) / (1 - TILT);
  }

  function daylight() {
    return between(-0.02, 0.24, sunElevation());
  }

  function nightAmount() {
    return 1 - between(-0.14, 0.1, sunElevation());
  }

  /* Peaks while the sun sits on the horizon: drives every warm tint. */
  function goldenAmount() {
    const elevation = sunElevation();
    return between(-0.12, 0.02, elevation) * (1 - between(0.02, 0.26, elevation));
  }

  function sunScreenX() {
    return state.width * clamp(0.5 + 0.46 * ((state.time - NOON) / DAY_HALF), -0.5, 1.5);
  }

  function sunScreenY() {
    return state.height * (HORIZON - sunElevation() * 0.42);
  }

  /* Hours either side of the moon's meridian, which is midnight. Measuring
     from sunrise instead put the moon on the same horizon as the sun at
     dawn, so the two discs sat on top of each other. */
  function moonScreenX() {
    const midnight = NOON - 12;
    const hour = ((((state.time - midnight + 12) % 24) + 24) % 24) - 12;
    return state.width * clamp(0.5 + 0.46 * (hour / DAY_HALF), -0.5, 1.5);
  }

  function moonScreenY() {
    return state.height * (HORIZON - moonElevation() * 0.38);
  }

  function interpolateSky(hour) {
    const wrapped = ((hour % 24) + 24) % 24;
    let left = SKY_KEYS[0];
    let right = SKY_KEYS[SKY_KEYS.length - 1];
    for (let index = 0; index < SKY_KEYS.length - 1; index += 1) {
      if (wrapped >= SKY_KEYS[index].hour && wrapped <= SKY_KEYS[index + 1].hour) {
        left = SKY_KEYS[index];
        right = SKY_KEYS[index + 1];
        break;
      }
    }
    const amount = smooth((wrapped - left.hour) / (right.hour - left.hour || 1));
    return {
      top: mixColor(left.top, right.top, amount),
      mid: mixColor(left.mid, right.mid, amount),
      bottom: mixColor(left.bottom, right.bottom, amount),
    };
  }

  /* The horizon tone is the scene's single source of atmospheric truth:
     far mountains, mist, water and silhouettes all borrow from it. */
  function atmosphere() {
    const sky = interpolateSky(state.time);
    const overcast = state.weather.cloudiness * (0.4 + state.weather.storm * 0.5);
    /* Humid air, not alpine air: the horizon tone is pulled toward a
       warm pale grey so the distance reads hazy rather than icy. */
    const haze = mixColor(
      mixColor(sky.bottom, [188, 186, 176], 0.2 + daylight() * 0.16),
      [112, 122, 130],
      overcast * 0.55,
    );
    return { sky, haze, overcast };
  }

  /* ------------------------------------------------------------------ *
   * View transform                                                     *
   * Everything anchored to the painted plate — creek, trail, puddles,   *
   * trees, grass — lives in artwork-normalised space and is projected   *
   * through the same crop the plate is drawn with. Placing features in  *
   * screen space instead only agrees with the painting at one aspect    *
   * ratio, and drifts off it at every other.                            *
   * ------------------------------------------------------------------ */

  /* ------------------------------------------------------------------ *
   * Painted ground                                                     *
   * ------------------------------------------------------------------ */

  const ground = { data: null, creek: null, trail: null };
  const feature = { u: 0, half: 0 };

  function decodeGround() {
    const digits = "0123456789abcdefghijklmnopqrstuvwxyz";
    const data = new Uint8Array(GROUND_MASK_W * GROUND_MASK_H);
    let at = 0;
    for (let index = 0; index < GROUND_MASK.length; index += 2) {
      const symbol = GROUND_MASK[index];
      const kind = symbol === "w" ? 1 : symbol === "t" ? 2 : 0;
      const run = digits.indexOf(GROUND_MASK[index + 1]);
      for (let n = 0; n < run && at < data.length; n += 1) data[at++] = kind;
    }
    ground.data = data;
    ground.creek = buildProfile(data, 1, creekHalf);
    ground.trail = buildProfile(data, 2, trailHalf);
  }

  /* Centre and half-width of a feature on each mask row.
     Two passes. The first takes the widest plausible run on each row —
     the creek is far and away the widest water in the painting. The
     second throws away rows that disagree with a median-filtered trend,
     which is what removes the stray left-edge runs that a simple
     bottom-up tracker latches onto and then never recovers from. */
  function buildProfile(data, kind, maxHalfAt) {
    const centres = new Float32Array(GROUND_MASK_H).fill(-1);
    const halves = new Float32Array(GROUND_MASK_H).fill(0);

    for (let y = 0; y < GROUND_MASK_H; y += 1) {
      const maxHalf = maxHalfAt((y + 0.5) / GROUND_MASK_H);
      let bestLength = 0;
      let bestCentre = -1;
      let start = -1;
      for (let x = 0; x <= GROUND_MASK_W; x += 1) {
        const on = x < GROUND_MASK_W && data[y * GROUND_MASK_W + x] === kind;
        if (on && start < 0) start = x;
        if (on || start < 0) continue;
        const length = x - start;
        const centre = (start + length / 2) / GROUND_MASK_W;
        start = -1;
        if (length < 2) continue;
        if (length / 2 / GROUND_MASK_W > maxHalf * 1.9) continue;
        if (length > bestLength) {
          bestLength = length;
          bestCentre = centre;
        }
      }
      if (bestCentre >= 0) {
        centres[y] = bestCentre;
        halves[y] = Math.min(bestLength / 2 / GROUND_MASK_W, maxHalf);
      }
    }

    const rows = new Float32Array(GROUND_MASK_H * 2).fill(-1);
    const window = [];
    for (let y = 0; y < GROUND_MASK_H; y += 1) {
      if (centres[y] < 0) continue;
      window.length = 0;
      for (let k = -4; k <= 4; k += 1) {
        const at = y + k;
        if (at >= 0 && at < GROUND_MASK_H && centres[at] >= 0) window.push(centres[at]);
      }
      if (window.length < 3) continue;
      window.sort((a, b) => a - b);
      const trend = window[window.length >> 1];
      if (Math.abs(centres[y] - trend) > 0.05) continue;
      rows[y * 2] = centres[y];
      rows[y * 2 + 1] = halves[y];
    }

    /* Three-tap smoothing over the surviving rows, so the line reads as
       a watercourse rather than a staircase. */
    const smoothed = rows.slice();
    for (let y = 1; y < GROUND_MASK_H - 1; y += 1) {
      if (rows[y * 2] < 0 || rows[(y - 1) * 2] < 0 || rows[(y + 1) * 2] < 0) continue;
      smoothed[y * 2] = (rows[(y - 1) * 2] + rows[y * 2] * 2 + rows[(y + 1) * 2]) / 4;
      smoothed[y * 2 + 1] =
        (rows[(y - 1) * 2 + 1] + rows[y * 2 + 1] * 2 + rows[(y + 1) * 2 + 1]) / 4;
    }
    return smoothed;
  }

  /* Plausible half-widths by depth, in artwork units. */
  const creekHalf = (v) => 0.014 + Math.max(0, v - 0.58) * 0.30;
  const trailHalf = (v) => 0.006 + Math.max(0, v - 0.55) * 0.09;

  function groundKind(u, v) {
    if (!ground.data) return 0;
    const x = Math.floor(u * GROUND_MASK_W);
    const y = Math.floor(v * GROUND_MASK_H);
    if (x < 0 || y < 0 || x >= GROUND_MASK_W || y >= GROUND_MASK_H) return 0;
    return ground.data[y * GROUND_MASK_W + x];
  }

  /* Where a feature sits at a given depth. Above the masked region the
     creek is continued along its own slope so flow still runs up the
     valley into the distance. */
  function featureAt(profile, v) {
    const exact = v * GROUND_MASK_H - 0.5;
    let low = Math.floor(exact);
    let high = low + 1;
    while (low >= 0 && profile[low * 2] < 0) low -= 1;
    while (high < GROUND_MASK_H && profile[high * 2] < 0) high += 1;

    if (low < 0 && high >= GROUND_MASK_H) {
      feature.u = 0.5;
      feature.half = 0.01;
      return feature;
    }
    if (low < 0) {
      let next = high + 1;
      while (next < GROUND_MASK_H && profile[next * 2] < 0) next += 1;
      if (next >= GROUND_MASK_H) {
        feature.u = profile[high * 2];
        feature.half = profile[high * 2 + 1];
        return feature;
      }
      const slope = (profile[next * 2] - profile[high * 2]) / (next - high);
      const reach = high - exact;
      feature.u = profile[high * 2] + slope * -reach;
      feature.half = Math.max(0.004, profile[high * 2 + 1] - reach * 0.004);
      return feature;
    }
    if (high >= GROUND_MASK_H) {
      feature.u = profile[low * 2];
      feature.half = profile[low * 2 + 1];
      return feature;
    }
    const t = (exact - low) / (high - low || 1);
    feature.u = lerp(profile[low * 2], profile[high * 2], t);
    feature.half = lerp(profile[low * 2 + 1], profile[high * 2 + 1], t);
    return feature;
  }

  const view = { sx: 1, ox: 0, sy: 1, oy: 0, scale: 1 };
  let treePatchCanvases = null;
  let treePatchScale = -1;

  function updateView(crop) {
    if (!crop) {
      view.sx = state.width;
      view.ox = 0;
      view.sy = state.height;
      view.oy = 0;
      view.scale = 1;
      return;
    }
    view.sx = (artwork.naturalWidth / crop.width) * state.width;
    view.ox = -(crop.x / crop.width) * state.width;
    view.sy = (artwork.naturalHeight / crop.height) * state.height;
    view.oy = -(crop.y / crop.height) * state.height;
    view.scale = view.sy / state.height;
  }

  const artX = (u) => u * view.sx + view.ox;
  const artY = (v) => v * view.sy + view.oy;

  /* ------------------------------------------------------------------ *
   * Far line                                                           *
   * The plate is an alpine painting: pointed peaks, snowcaps. Inside a  *
   * central window the plate is clipped well below its own skyline so   *
   * those peaks are cut away entirely, and procedural ridges drawn      *
   * behind it become the horizon. The window closes at both edges,      *
   * where the plate's own near hillsides are the skyline and should be  *
   * left alone.                                                         *
   * ------------------------------------------------------------------ */

  const FAR_WINDOW = [0.12, 0.88];
  const FAR_FEATHER = 0.07;

  function farWindow(u) {
    return Math.min(
      between(FAR_WINDOW[0], FAR_WINDOW[0] + FAR_FEATHER, u),
      1 - between(FAR_WINDOW[1] - FAR_FEATHER, FAR_WINDOW[1], u),
    );
  }

  /* A shallow arch: deepest in the middle of the valley, shelving up
     toward the hillsides that frame it. */
  function farlineV(u) {
    const span = FAR_WINDOW[1] - FAR_WINDOW[0];
    const t = clamp((u - FAR_WINDOW[0]) / span, 0, 1);
    return 0.468 + Math.sin(t * Math.PI) * 0.098;
  }

  /* Where the painted plate is allowed to start. */
  function plateTopV(u) {
    const sky = skylineY(u);
    const weight = farWindow(u);
    if (weight <= 0) return sky;
    return lerp(sky, Math.max(sky, farlineV(u)), weight);
  }

  function skylineY(normalizedX) {
    const x = clamp(normalizedX, 0, 1);
    for (let index = 0; index < SKYLINE.length - 1; index += 1) {
      const left = SKYLINE[index];
      const right = SKYLINE[index + 1];
      if (x >= left[0] && x <= right[0]) {
        return lerp(left[1], right[1], (x - left[0]) / (right[0] - left[0] || 1));
      }
    }
    return SKYLINE[SKYLINE.length - 1][1];
  }

  /* ------------------------------------------------------------------ *
   * Wind field                                                         *
   * Travelling waves so gusts visibly cross the meadow instead of the  *
   * whole field leaning as one.                                        *
   * ------------------------------------------------------------------ */

  function localGust(x, y) {
    let force = 0;
    for (const gust of state.gusts) {
      const dx = x - gust.x;
      const dy = y - gust.y;
      const radius = 36 + gust.strength * 22;
      const distance = Math.hypot(dx, dy);
      if (distance < radius) force += (1 - distance / radius) * gust.strength;
    }
    if (state.pointer.active) {
      const dx = x - state.pointer.x * state.width;
      const dy = y - state.pointer.y * state.height;
      const distance = Math.hypot(dx, dy);
      if (distance < 76) force += (1 - distance / 76) * 0.7;
    }
    return force;
  }

  function windAt(x, y) {
    const t = state.elapsed;
    const wave =
      Math.sin(x * 0.043 - t * 2.3 + y * 0.02) * 0.3 +
      Math.sin(x * 0.017 + y * 0.031 - t * 1.15) * 0.24 +
      Math.sin(x * 0.091 - t * 3.7) * 0.1;
    const squall = 1 + state.weather.storm * 0.35 * Math.sin(t * 0.9 + x * 0.006);
    return state.wind * squall * (1 + wave * (0.4 + state.wind * 0.5));
  }

  /* ------------------------------------------------------------------ *
   * World construction                                                 *
   * ------------------------------------------------------------------ */

  function resize() {
    const aspect = clamp(innerWidth / innerHeight, 0.72, 2.7);
    state.width = Math.round(WORLD_HEIGHT * aspect);
    state.height = WORLD_HEIGHT;
    world.width = state.width;
    world.height = state.height;

    glowCanvas.width = Math.max(1, Math.round(state.width / 3));
    glowCanvas.height = Math.max(1, Math.round(state.height / 3));
    auroraCanvas.width = state.width;
    auroraCanvas.height = state.height;
    auroraCtx.imageSmoothingEnabled = false;
    state.auroraTimer = 0;

    /* The world is already deliberately low-resolution pixel art. Keeping
       the display buffer at world resolution lets CSS perform the nearest-
       neighbour upscale instead of copying millions of device pixels every
       frame on high-DPI screens. */
    canvas.width = state.width;
    canvas.height = state.height;
    display.imageSmoothingEnabled = false;
    ctx.imageSmoothingEnabled = false;

    state.skyImage = ctx.createImageData(state.width, state.height);
    state.ridge = new Float32Array(state.width + 1);
    state.skyTimer = 0;
    createWorldObjects();
    buildGrain();
  }

  function buildGrain() {
    const size = 64;
    const noise = document.createElement("canvas");
    noise.width = size;
    noise.height = size;
    const noiseCtx = noise.getContext("2d");
    const image = noiseCtx.createImageData(size, size);
    for (let index = 0; index < size * size; index += 1) {
      const value = 118 + Math.round(random() * 20);
      image.data[index * 4] = value;
      image.data[index * 4 + 1] = value;
      image.data[index * 4 + 2] = value;
      image.data[index * 4 + 3] = 255;
    }
    noiseCtx.putImageData(image, 0, 0);
    state.grainPattern = ctx.createPattern(noise, "repeat");
  }

  function createWorldObjects() {
    if (!ground.data) decodeGround();

    state.stars = Array.from({ length: Math.round(state.width * 0.36) }, () => {
      const band = random();
      /* A third of the stars cluster into a soft galactic band. */
      const galactic = band > 0.66;
      const x = random() * state.width;
      const drift = Math.sin((x / state.width) * 2.4 - 0.6) * state.height * 0.06;
      return {
        x,
        y: galactic
          ? clamp(state.height * 0.17 + drift + (random() - 0.5) * state.height * 0.1, 2, state.height * 0.44)
          : 2 + random() * state.height * 0.42,
        size: random() > 0.93 ? 2 : 1,
        phase: random() * TAU,
        brightness: galactic ? 0.25 + random() * 0.45 : 0.35 + random() * 0.65,
      };
    });

    state.clouds = [];
    const initialClouds = 6 + Math.round(state.weather.cloudiness * 12);
    for (let index = 0; index < initialClouds; index += 1) {
      state.clouds.push(makeCloud(random() * state.width, random() * 0.9 + 0.1));
    }

    state.bank = makeBank();

    state.cirrus = Array.from({ length: 22 }, () => ({
      x: random() * state.width,
      y: 4 + random() * state.height * 0.24,
      length: 18 + random() * 62,
      thickness: random() > 0.7 ? 2 : 1,
      speed: 0.6 + random() * 1.4,
      wave: random() * TAU,
      opacity: 0.1 + random() * 0.24,
    }));

    state.drops = Array.from({ length: Math.round(state.width * 1.7) }, () => ({
      x: random() * (state.width + 60) - 30,
      y: random() * state.height,
      speed: 46 + random() * 96,
      length: 2 + Math.floor(random() * 8),
      depth: random(),
      phase: random() * TAU,
    }));

    state.sheets = Array.from({ length: 5 }, (unused, index) => ({
      x: (index / 5) * (state.width + 220) - 110,
      width: 44 + random() * 96,
      speed: 26 + random() * 40,
      opacity: 0.05 + random() * 0.07,
    }));

    state.grass = [];
    for (let index = 0; index < Math.round(state.width * 1.15); index += 1) {
      const v = 0.57 + Math.pow(random(), 0.75) * 0.45;
      const u = random() * 1.06 - 0.03;
      const depth = clamp((v - 0.5) * 2, 0, 1);
      const tone = random();
      /* Nothing grows in the creek or on the packed trail. */
      const kind = groundKind(u, v);
      if (kind === 1) continue;
      if (kind === 2 && random() > 0.12) continue;
      state.grass.push({
        u,
        v,
        depth,
        height: 1.5 + depth * (3 + random() * 5),
        phase: random() * TAU,
        bucket: tone > 0.7 ? 0 : tone > 0.35 ? 1 : 2,
        bloom: random() > 0.94,
      });
    }

    /* Near-camera silhouette blades that frame the shot and take the
       full force of the wind. Depth cue, and they read as pure pixels. */
    /* Grown in clumps rather than evenly scattered — isolated stalks read
       as debris, tufts read as a meadow edge. */
    state.fringe = [];
    const clumps = Math.round(state.width * 0.08);
    for (let clump = 0; clump < clumps; clump += 1) {
      const centerU = random() * 1.1 - 0.05;
      const vigour = 0.35 + Math.pow(random(), 1.4) * 0.9;
      const blades = 4 + Math.floor(random() * 8);
      for (let index = 0; index < blades; index += 1) {
        const u = centerU + (random() - 0.5) * 0.035;
        const v = 1.004 + random() * 0.016;
        /* Blades standing mid-creek read as debris, so they are sampled
           against the painting a little above their base, where the
           water actually is behind them. */
        if (groundKind(u, 0.995) === 1) continue;
        if (groundKind(u, 0.965) === 1 && random() > 0.25) continue;
        state.fringe.push({
          u,
          v,
          height: (10 + Math.pow(random(), 1.5) * 30) * vigour,
          lean: (random() - 0.5) * 7,
          phase: random() * TAU,
          thickness: random() > 0.8 ? 2 : 1,
          seed: random() > 0.8,
        });
      }
    }

    /* The first four stand exactly where the plate paints a conifer, and
       are sized to cover it: the painting's trees are static, so they are
       replaced by animated ones rather than having sprites set down next
       to them. `lean` is a fraction of the windswept set the painting
       gives them — carried in full it reads as a fin, not a tree.
       Heights are in artwork-v, half-widths in artwork-u, so both track
       the crop at any aspect. The rest are new, and only on ground where
       the painting already has scrub; dropped into open meadow they read
       as sprites set down on grass. */
    state.trees = [
      { u: 0.098, v: 0.664, hv: 0.112, halfU: 0.0196, lean: 0.005, phase: 0.3 },
      { u: 0.157, v: 0.668, hv: 0.086, halfU: 0.0150, lean: 0.004, phase: 1.7 },
      { u: 0.212, v: 0.664, hv: 0.120, halfU: 0.0209, lean: 0.005, phase: 2.5 },
      { u: 0.768, v: 0.650, hv: 0.222, halfU: 0.0395, lean: 0.009, phase: 0.9 },
      { u: 0.066, v: 0.660, hv: 0.062, halfU: 0.0108, lean: 0.003, phase: 3.1 },
      { u: 0.135, v: 0.658, hv: 0.058, halfU: 0.0101, lean: 0.003, phase: 5.4 },
      { u: 0.185, v: 0.660, hv: 0.052, halfU: 0.0091, lean: 0.003, phase: 4.2 },
      { u: 0.243, v: 0.660, hv: 0.074, halfU: 0.0129, lean: 0.004, phase: 5.0 },
      { u: 0.660, v: 0.646, hv: 0.056, halfU: 0.0098, lean: 0.003, phase: 1.1 },
      { u: 0.686, v: 0.650, hv: 0.046, halfU: 0.0080, lean: 0.003, phase: 2.2 },
    ];

    state.flow = Array.from({ length: Math.round(state.width * 0.2) }, () => ({
      t: random(),
      speed: 0.055 + random() * 0.075,
      offset: random() * 2 - 1,
      length: 1 + Math.floor(random() * 4),
      phase: random() * TAU,
    }));

    /* Water pools on the bare trail, not out in the meadow. Positions
       and sizes come from where the plate actually paints the trail. */
    state.puddles = [0.68, 0.75, 0.82, 0.885, 0.95].map((v, index) => {
      const at = featureAt(ground.trail, v);
      return {
        u: at.u + (index % 2 ? 0.3 : -0.3) * at.half,
        v,
        threshold: 0.4 - index * 0.075,
        size: Math.max(0.006, at.half * (0.85 + (index % 3) * 0.3)),
      };
    });

    /* Pollen and dust suspended in the air. Nearly invisible until the
       low sun backlights them. */
    state.motes = Array.from({ length: 80 }, () => ({
      x: random() * state.width,
      y: state.height * (0.42 + random() * 0.58),
      depth: random(),
      phase: random() * TAU,
      bob: 0.4 + random() * 1.6,
      size: random() > 0.88 ? 2 : 1,
    }));

    state.fireflies = Array.from({ length: 34 }, () => ({
      x: random() * state.width,
      y: state.height * (0.6 + random() * 0.38),
      phase: random() * TAU,
      rate: 0.5 + random() * 1.1,
      drift: random() * TAU,
      speed: 2 + random() * 5,
    }));
  }

  /* Puffs are laid along an arc — a wide flat base with a rounded crown —
     so the silhouette reads as a cumulus mound rather than scattered
     blobs. `tower` drives vertical development, which storms crank up. */
  function makeCloud(x = -120, depth = random()) {
    const storm = clamp(state.weather.storm + (random() - 0.5) * 0.25, 0, 1);
    const tower = 0.6 + random() * 0.35 + storm * 0.45;
    const width = 34 + depth * 40 + random() * 26;
    const height = 20 + depth * 18 + random() * 12 + storm * 16;
    const count = 6 + Math.floor(random() * 5);
    const puffs = [];
    for (let index = 0; index < count; index += 1) {
      const t = count > 1 ? index / (count - 1) : 0.5;
      const arc = Math.sin(t * Math.PI);
      /* The crown rises only far enough that neighbouring puffs still
         overlap. Spread them further and the silhouette breaks into
         separate blobs, which the per-row span then bridges into a bar. */
      puffs.push({
        x: 0.09 + t * 0.82 + (random() - 0.5) * 0.05,
        y: 0.62 - arc * 0.26 * tower + (random() - 0.5) * 0.05,
        size: 0.075 + arc * 0.055 * tower + random() * 0.03,
        round: 0.56 + random() * 0.26,
      });
    }
    /* A run of puffs along the base keeps the underside continuous. */
    for (let index = 0; index < 3; index += 1) {
      puffs.push({
        x: 0.18 + index * 0.32 + (random() - 0.5) * 0.08,
        y: 0.63 + random() * 0.03,
        size: 0.085 + random() * 0.04,
        round: 0.5 + random() * 0.2,
      });
    }
    const cloud = {
      x,
      y: 8 + random() * (74 - depth * 20),
      width,
      height,
      depth,
      puffs,
      tower,
      speed: 1.1 + random() * 1.9,
      opacity: 0.26 + depth * 0.34,
      storm,
      virga: random(),
    };
    buildCloudMask(cloud);
    return cloud;
  }

  /* Clouds are rasterised into per-row spans once, then filled as flat
     bands of colour. Canvas ellipse fills anti-alias, and a soft fringe
     on every puff is exactly what stops a 240px scene reading as pixel
     art; scanline spans give hard edges and cost less to draw. */
  function buildCloudMask(cloud) {
    const height = Math.ceil(cloud.height * 1.25) + 2;
    const rows = new Int16Array(height * 2).fill(-1);
    for (const puff of cloud.puffs) {
      const cx = puff.x * cloud.width;
      const cy = puff.y * cloud.height + cloud.height * 0.25;
      const rx = Math.max(1, puff.size * cloud.width);
      const ry = Math.max(2, puff.size * cloud.width * puff.round);
      const top = Math.round(cy - ry);
      const bottom = Math.round(cy + ry);
      for (let y = top; y <= bottom; y += 1) {
        if (y < 0 || y >= height) continue;
        const t = (y - cy) / ry;
        const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - t * t)));
        if (half <= 0) continue;
        const x0 = Math.round(cx) - half;
        const x1 = Math.round(cx) + half;
        if (rows[y * 2] < 0 || x0 < rows[y * 2]) rows[y * 2] = x0;
        if (x1 > rows[y * 2 + 1]) rows[y * 2 + 1] = x1;
      }
    }
    /* Rows are stored as a single span, so gaps between puffs close up
       and the cloud reads as one solid body rather than a bead string. */
    cloud.rows = rows;
    cloud.maskHeight = height;
    let first = 0;
    while (first < height && rows[first * 2] < 0) first += 1;
    let last = height - 1;
    while (last > first && rows[last * 2] < 0) last -= 1;

    /* Cumulus sit flat on their condensation level, so the silhouette is
       cut a row or two below its widest point rather than tapering away
       into whatever stragglers the puff ring left behind. */
    let widest = first;
    let widestSpan = -1;
    for (let y = first; y <= last; y += 1) {
      if (rows[y * 2] < 0) continue;
      const span = rows[y * 2 + 1] - rows[y * 2];
      if (span >= widestSpan) {
        widestSpan = span;
        widest = y;
      }
    }
    const base = Math.min(last, widest + 1 + Math.round(cloud.storm * 3));
    cloud.maskTop = first;
    cloud.maskBottom = base;
  }

  /* Flat distant cloud lenses stacked just above the ridge. Real skies
     compress toward the horizon; without these the band between the
     cumulus deck and the mountains reads as empty paint. */
  function makeBank() {
    return Array.from({ length: 16 }, () => ({
      x: random() * state.width,
      y: state.height * (0.37 + random() * 0.1),
      width: 24 + random() * 70,
      height: 1 + Math.floor(random() * 2),
      speed: 0.25 + random() * 0.7,
      opacity: 0.2 + random() * 0.45,
    }));
  }

  /* ------------------------------------------------------------------ *
   * Sky                                                                *
   * Built as raw pixels so the gradient can be ordered-dithered. The   *
   * buffer only changes with the clock, so it is rebuilt on a slow     *
   * cadence and blitted every frame.                                   *
   * ------------------------------------------------------------------ */

  function buildSky() {
    const width = state.width;
    const height = state.height;
    const image = state.skyImage;
    if (!image) return;
    const data = image.data;

    const { sky, overcast } = atmosphere();
    const day = daylight();
    const golden = goldenAmount();

    const top = mixColor(sky.top, [44, 52, 62], overcast * 0.58);
    const mid = mixColor(sky.mid, [76, 86, 96], overcast * 0.52);
    const bottom = mixColor(sky.bottom, [124, 132, 138], overcast * 0.4);

    const sunX = sunScreenX();
    const sunY = sunScreenY();
    const glowTone = mixColor([255, 232, 178], [255, 146, 82], golden);
    const glowPower = (0.42 * day + 0.95 * golden) * (1 - overcast * 0.6);
    const glowRadius = width * (0.19 + golden * 0.26);
    const invGlow = 3 / (glowRadius * glowRadius);

    const moonX = moonScreenX();
    const moonY = moonScreenY();
    const moonPower = nightAmount() * between(-0.05, 0.14, moonElevation()) * 0.34 * (1 - overcast * 0.65);
    const moonRadius = width * 0.12;
    const invMoon = 3 / (moonRadius * moonRadius);
    const moonTone = [176, 202, 226];

    const warmTone = mixColor([255, 168, 104], [255, 108, 78], golden * 0.6);
    const horizonPx = height * HORIZON;
    const bandFall = height * 0.4;

    const columnWarm = new Float32Array(width);
    for (let x = 0; x < width; x += 1) {
      const dx = (x - sunX) / (width * 0.6);
      columnWarm[x] = 1 / (1 + dx * dx);
    }

    let index = 0;
    for (let y = 0; y < height; y += 1) {
      /* The ramp is mapped to the horizon, not to the canvas. Spread over
         the full height, the zenith-to-horizon transition finishes below
         the ridge line where nothing can see it, and the visible sky is
         left as a near-flat wash of the top two stops. */
      const t = clamp(y / (height * SKY_RAMP), 0, 1);
      let baseR;
      let baseG;
      let baseB;
      if (t < 0.55) {
        const a = smooth(t / 0.55);
        baseR = top[0] + (mid[0] - top[0]) * a;
        baseG = top[1] + (mid[1] - top[1]) * a;
        baseB = top[2] + (mid[2] - top[2]) * a;
      } else {
        const a = smooth((t - 0.55) / 0.45);
        baseR = mid[0] + (bottom[0] - mid[0]) * a;
        baseG = mid[1] + (bottom[1] - mid[1]) * a;
        baseB = mid[2] + (bottom[2] - mid[2]) * a;
      }

      const bandRaw = 1 - Math.abs(y - horizonPx) / bandFall;
      const rowBand = bandRaw > 0 ? bandRaw * bandRaw * golden * 0.82 : 0;

      const dySun = y - sunY;
      const dySun2 = dySun * dySun;
      const dyMoon = y - moonY;
      const dyMoon2 = dyMoon * dyMoon;
      const bayerRow = (y & 7) * 8;

      for (let x = 0; x < width; x += 1) {
        let r = baseR;
        let g = baseG;
        let b = baseB;

        const warm = rowBand * columnWarm[x];
        if (warm > 0.002) {
          const a = warm > 0.92 ? 0.92 : warm;
          r += (warmTone[0] - r) * a;
          g += (warmTone[1] - g) * a;
          b += (warmTone[2] - b) * a;
        }

        if (glowPower > 0.004) {
          const dx = x - sunX;
          const glow = glowPower / (1 + (dx * dx + dySun2) * invGlow);
          if (glow > 0.003) {
            const a = glow > 0.9 ? 0.9 : glow;
            r += (glowTone[0] - r) * a;
            g += (glowTone[1] - g) * a;
            b += (glowTone[2] - b) * a;
          }
        }

        if (moonPower > 0.004) {
          const dx = x - moonX;
          const glow = moonPower / (1 + (dx * dx + dyMoon2) * invMoon);
          if (glow > 0.003) {
            r += (moonTone[0] - r) * glow;
            g += (moonTone[1] - g) * glow;
            b += (moonTone[2] - b) * glow;
          }
        }

        const threshold = (BAYER[bayerRow + (x & 7)] / 64 - 0.5) * BAND;
        const qr = Math.round((r + threshold) / BAND) * BAND;
        const qg = Math.round((g + threshold) / BAND) * BAND;
        const qb = Math.round((b + threshold) / BAND) * BAND;
        data[index] = qr < 0 ? 0 : qr > 255 ? 255 : qr;
        data[index + 1] = qg < 0 ? 0 : qg > 255 ? 255 : qg;
        data[index + 2] = qb < 0 ? 0 : qb > 255 ? 255 : qb;
        data[index + 3] = 255;
        index += 4;
      }
    }
  }

  function drawSky() {
    if (!state.skyImage) return;
    ctx.putImageData(state.skyImage, 0, 0);
  }

  /* ------------------------------------------------------------------ *
   * Aurora                                                             *
   * ------------------------------------------------------------------ */

  /* Curtains cost thousands of fills, but they drift slowly enough that
     nobody can tell they are only redrawn a dozen times a second. Baked
     at full strength into a buffer; the fade is applied at blit time so
     it still ramps smoothly every frame. */
  function drawAurora(dt) {
    const strength = state.auroraSettled;
    if (strength < 0.015 || !auroraCanvas.width) return;
    state.auroraTimer -= dt;
    if (state.auroraTimer <= 0) {
      state.auroraTimer = 0.07;
      buildAurora();
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = strength;
    ctx.drawImage(auroraCanvas, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  function buildAurora() {
    const ctx = auroraCtx;
    ctx.clearRect(0, 0, auroraCanvas.width, auroraCanvas.height);
    const strength = 1;
    const t = state.elapsed * 0.11;
    for (let band = 0; band < 3; band += 1) {
      const style = color(AURORA_TONES[band]);
      const phase = band * 1.9;
      ctx.fillStyle = style;
      for (let x = 0; x < state.width; x += 2) {
        const curtain =
          Math.sin(x * 0.021 + t + phase) * 0.5 +
          Math.sin(x * 0.047 - t * 1.7 + phase * 2) * 0.3 +
          Math.sin(x * 0.0083 + t * 0.6) * 0.2;
        const startY = state.height * (0.11 + band * 0.05) + curtain * 13;
        const span = 42 + band * 15 + Math.sin(x * 0.031 + t * 2.2 + phase) * 12;
        /* Patchy along the sky, and striated across it: the fine vertical
           rays are what separate a drapery from a wavy ribbon. */
        const envelope = clamp(0.35 + 0.9 * Math.sin(x * 0.0061 + t * 0.32 + phase), 0, 1);
        /* Two incommensurate frequencies at low contrast. A single
           frequency sampled every 2px beat against the row spacing and
           wove the whole curtain into a visible grid. */
        const rays =
          0.72 +
          0.16 * Math.sin(x * 0.31 + t * 1.1 + phase * 3) +
          0.12 * Math.sin(x * 0.113 - t * 0.7);
        const peak = strength * envelope * rays * (0.24 - band * 0.045);
        if (peak <= 0.004) continue;
        const segments = Math.max(10, Math.round(span / 2.2));
        const step = span / segments;
        for (let s = 0; s < segments; s += 1) {
          const f = (s + 0.5) / segments;
          /* Bright along the top edge, trailing away underneath. */
          const falloff = Math.pow(1 - f, 1.5) * (f < 0.12 ? 0.55 + f * 3.7 : 1);
          ctx.globalAlpha = peak * falloff;
          ctx.fillRect(x, Math.round(startY + s * step), 2, Math.ceil(step) + 1);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ *
   * Stars, sun and moon                                                *
   * ------------------------------------------------------------------ */

  let meteor = null;
  let meteorTimer = 12 + random() * 30;

  function drawStars(dt) {
    const visibility = nightAmount() * clamp(1 - state.weather.cloudiness * 0.85, 0, 1);
    if (visibility <= 0.02) return;

    for (const star of state.stars) {
      const twinkle = 0.6 + Math.sin(state.elapsed * 1.8 + star.phase) * 0.32;
      ctx.globalAlpha = visibility * star.brightness * twinkle;
      ctx.fillStyle = star.brightness > 0.82 ? "#e8f0f4" : "#c3d4dd";
      ctx.fillRect(Math.round(star.x), Math.round(star.y), star.size, star.size);
    }
    ctx.globalAlpha = 1;

    meteorTimer -= dt;
    if (!meteor && meteorTimer <= 0 && visibility > 0.5) {
      meteorTimer = 16 + random() * 46;
      meteor = {
        x: random() * state.width,
        y: random() * state.height * 0.22,
        vx: -70 - random() * 90,
        vy: 42 + random() * 46,
        age: 0,
        life: 0.5 + random() * 0.4,
      };
    }
    if (meteor) {
      meteor.age += dt;
      meteor.x += meteor.vx * dt;
      meteor.y += meteor.vy * dt;
      const remaining = 1 - meteor.age / meteor.life;
      if (remaining <= 0) {
        meteor = null;
      } else {
        for (let tail = 0; tail < 9; tail += 1) {
          ctx.globalAlpha = visibility * remaining * (1 - tail / 9) * 0.85;
          ctx.fillStyle = tail < 2 ? "#f2f7f6" : "#a9c8d6";
          ctx.fillRect(
            Math.round(meteor.x - meteor.vx * tail * 0.006),
            Math.round(meteor.y - meteor.vy * tail * 0.006),
            1,
            1,
          );
        }
        ctx.globalAlpha = 1;
      }
    }
  }

  /* Concentric rings of falling alpha. A single flat-filled circle in
     'lighter' shows its own hard rim, which reads as a pale disc pasted
     on the sky rather than as glow. */
  function drawGlow(x, y, radius, tone, alpha, rings = 7) {
    if (alpha <= 0.004) return;
    const style = color(tone);
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = style;
    for (let ring = rings; ring >= 1; ring -= 1) {
      const f = ring / rings;
      const step = alpha * Math.pow(1 - f, 1.7) * 0.55;
      if (step <= 0.003) continue;
      ctx.globalAlpha = Math.round(step * 40) / 40;
      ctx.beginPath();
      ctx.arc(Math.round(x), Math.round(y), Math.max(1, Math.round(radius * f)), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  function drawDisc(x, y, radius, tone, alpha) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color(tone);
    ctx.beginPath();
    ctx.arc(Math.round(x), Math.round(y), radius, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawCelestials() {
    const elevation = sunElevation();
    const overcast = state.weather.cloudiness;
    const golden = goldenAmount();

    if (elevation > -0.08) {
      const visible = between(-0.08, 0.02, elevation) * (1 - between(0.3, 0.92, overcast));
      if (visible > 0.02) {
        const x = sunScreenX();
        const y = sunScreenY();
        const radius = 5 + golden * 2;
        const tone = mixColor([255, 246, 214], [255, 152, 88], golden);
        drawGlow(x, y, radius * 4.2, tone, visible * (1 - overcast * 0.5) * 0.9);
        drawDisc(x, y, radius, tone, visible);
        drawDisc(x, y - 1, Math.max(1, radius - 2), mixColor(tone, [255, 255, 246], 0.7), visible * 0.9);
      }
    }

    const moonUp = between(-0.06, 0.08, moonElevation());
    const moonVisible = moonUp * (1 - between(0.28, 0.88, overcast)) * clamp(nightAmount() + 0.25, 0, 1);
    if (moonVisible > 0.03) {
      const x = moonScreenX();
      const y = moonScreenY();
      const tone = mixColor([214, 228, 232], [255, 214, 178], golden * 0.7);
      /* Illuminated fraction: 0 at new moon, 1 at full. A crescent should
         not throw the same halo as a full moon. */
      const illuminated = (1 - Math.cos(state.moonPhase * TAU)) / 2;
      drawGlow(x, y, 16, tone, moonVisible * (0.25 + illuminated * 0.75) * 0.8);
      drawDisc(x, y, 4, tone, moonVisible);
      ctx.globalAlpha = moonVisible * 0.35;
      ctx.fillStyle = color(mixColor(tone, [90, 108, 128], 0.7));
      ctx.fillRect(Math.round(x) - 2, Math.round(y) - 1, 2, 2);
      ctx.fillRect(Math.round(x) + 1, Math.round(y) + 1, 1, 1);
      ctx.globalAlpha = 1;

      /* The unlit limb is clipped to the disc. Filling it unclipped
         punched a hole straight through the moon's own halo. */
      const shadowOffset = (1 - 2 * illuminated) * 8.8;
      if (illuminated < 0.94) {
        const sky = interpolateSky(state.time);
        ctx.save();
        ctx.beginPath();
        ctx.arc(Math.round(x), Math.round(y), 4.6, 0, TAU);
        ctx.clip();
        ctx.globalAlpha = moonVisible;
        ctx.fillStyle = color(mixColor(sky.top, sky.mid, 0.4));
        ctx.beginPath();
        ctx.arc(Math.round(x + shadowOffset), Math.round(y), 4.4, 0, TAU);
        ctx.fill();
        ctx.restore();
        ctx.globalAlpha = 1;
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * Cirrus and cumulus                                                 *
   * ------------------------------------------------------------------ */

  function updateCirrus(dt) {
    for (const streak of state.cirrus) {
      streak.x += streak.speed * (0.4 + state.wind * 0.9) * dt * 6;
      if (streak.x > state.width + streak.length) {
        streak.x = -streak.length - random() * 40;
        streak.y = 4 + random() * state.height * 0.24;
      }
    }
  }

  function drawCirrus() {
    const clarity = 1 - between(0.4, 0.85, state.weather.cloudiness);
    if (clarity <= 0.03) return;
    const day = daylight();
    const tone = mixColor(
      mixColor([70, 92, 122], [232, 240, 240], day),
      [255, 186, 138],
      goldenAmount() * 0.8,
    );
    const style = color(tone);
    ctx.fillStyle = style;
    for (const streak of state.cirrus) {
      const wobble = Math.sin(state.elapsed * 0.4 + streak.wave) * 1.5;
      const alpha = streak.opacity * clarity * (0.35 + day * 0.65);
      const y = streak.y + wobble;
      /* Broken into dashes of drifting length and weight: one unbroken
         rule across the sky reads as a scanline, not as ice cloud. */
      const dashes = Math.max(2, Math.round(streak.length / 9));
      for (let index = 0; index < dashes; index += 1) {
        const f = index / dashes;
        const taper = Math.sin(Math.PI * (0.15 + f * 0.85));
        const jitter = Math.sin(index * 2.7 + streak.wave * 3);
        const run = Math.max(1, Math.round((4 + jitter * 3) * taper));
        if (run <= 1 && jitter < 0) continue;
        ctx.globalAlpha = alpha * taper * (0.6 + 0.4 * jitter);
        ctx.fillRect(
          Math.round(streak.x + f * streak.length),
          Math.round(y + jitter * 0.8),
          run,
          streak.thickness,
        );
      }
    }
    ctx.globalAlpha = 1;
  }

  function updateClouds(dt) {
    const desired = Math.round(5 + state.weather.cloudiness * 20);
    while (state.clouds.length < desired) {
      state.clouds.push(makeCloud(-80 - random() * 200, 0.2 + random() * 0.8));
    }
    for (const cloud of state.clouds) {
      cloud.x += cloud.speed * (0.3 + state.wind) * (0.42 + cloud.depth * 0.7) * dt;
      cloud.storm = lerp(cloud.storm, state.weather.storm, 0.0035);
    }
    state.clouds = state.clouds.filter((cloud) => cloud.x < state.width + cloud.width * 1.2);
    if (state.clouds.length > desired + 6) {
      state.clouds.splice(0, state.clouds.length - desired - 6);
    }
  }

  /* Once cover is high the sky should be a lid, not a scattering of
     lumps with blue between them. This lays a lowering ceiling under the
     cumulus so the deck reads as continuous. */
  function drawOvercastDeck() {
    const cover = state.weather.cloudiness;
    const deck = between(0.42, 0.95, cover);
    if (deck <= 0.02) return;
    const { sky } = atmosphere();
    const storm = state.weather.storm;
    const tone = mixColor(mixColor(sky.mid, [78, 88, 102], 0.55), [30, 38, 52], storm * 0.6);
    const base = state.height * (0.3 + 0.08 * (1 - cover));
    const peak = deck * (0.4 + storm * 0.3);
    const style = color(tone);
    for (let y = 0; y < base; y += 1) {
      const f = y / base;
      bandedFill(0, y, state.width, 1, style, peak * Math.pow(1 - f, 1.5));
    }
    ctx.globalAlpha = 1;
  }

  /* Distant lenses sitting on the ridge, most of them buried by the
     terrain drawn later so only their tops survive. Heavily hazed, since
     anything crisp at this distance reads as a rendering artefact. */
  function drawCloudBank() {
    const { haze, sky } = atmosphere();
    const day = daylight();
    const tone = mixColor(mixColor(sky.bottom, haze, 0.65), [255, 255, 255], 0.06 + day * 0.1);
    for (const lens of state.bank) {
      lens.x += lens.speed * (0.2 + state.wind * 0.5) * 0.25;
      if (lens.x > state.width + lens.width) lens.x = -lens.width - random() * 60;
      const alpha = lens.opacity * (0.14 + state.weather.cloudiness * 0.2);
      if (alpha <= 0.01) continue;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color(tone);
      ctx.beginPath();
      ctx.ellipse(
        Math.round(lens.x),
        Math.round(lens.y),
        Math.round(lens.width * 0.5),
        lens.height,
        0,
        0,
        TAU,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawClouds() {
    const { sky } = atmosphere();
    const day = daylight();
    const golden = goldenAmount();
    const sunX = sunScreenX();
    const sunY = sunScreenY();
    const cover = state.weather.cloudiness;

    /* Clouds are lit by two sources: direct sun on the side facing it,
       and the sky itself everywhere else. Borrowing the sky's own tone
       is what makes them belong to the sunset instead of sitting on it. */
    const ambient = mixColor(sky.mid, sky.bottom, 0.5);
    const sunLight = mixColor([255, 250, 240], [255, 156, 96], golden);
    const dayTone = mixColor([234, 239, 240], [152, 166, 178], cover * 0.6);
    const nightTone = mixColor(sky.mid, [28, 36, 54], 0.5);
    const litTone = sunLight;

    const ordered = state.clouds.slice().sort((a, b) => a.depth - b.depth);
    for (const cloud of ordered) {
      /* Fronts spawn well off the left edge and drift in; drawing their
         ellipses while they are still outside the frame was most of the
         cloud cost during heavy weather. */
      if (cloud.x + cloud.width < -2 || cloud.x > state.width + 2) continue;
      const centerX = cloud.x + cloud.width * 0.5;
      const centerY = cloud.y + cloud.height * 0.5;
      let dirX = sunX - centerX;
      let dirY = sunY - centerY;
      const length = Math.hypot(dirX, dirY) || 1;
      dirX /= length;
      dirY /= length;

      let body = mixColor(mixColor(nightTone, dayTone, day), ambient, 0.16);
      body = mixColor(body, sunLight, golden * 0.42 * (1 - cloud.storm * 0.7));
      body = mixColor(body, [46, 56, 70], cloud.storm * 0.7);
      const shadowTone = mixColor(mixColor(ambient, [26, 32, 50], 0.62), body, 0.25);

      /* Four flat bands, top lit to bottom shadowed. Flat steps are what
         make a pixel cloud read as a pixel cloud. */
      const tones = [
        color(mixColor(body, litTone, (0.3 + golden * 0.4) * (1 - cloud.storm * 0.6) * (0.2 + day * 0.8))),
        color(body),
        color(mixColor(body, shadowTone, 0.45)),
        color(mixColor(body, shadowTone, 0.82)),
      ];
      ctx.globalAlpha = clamp(cloud.opacity * (0.55 + cover * 0.8) + cover * cloud.storm * 0.28, 0, 1);

      const rows = cloud.rows;
      const originX = Math.round(cloud.x);
      const originY = Math.round(cloud.y - cloud.height * 0.25);
      const span = Math.max(1, cloud.maskBottom - cloud.maskTop);
      const sunLeft = dirX < 0;

      for (let ry = cloud.maskTop; ry <= cloud.maskBottom; ry += 1) {
        const x0 = rows[ry * 2];
        if (x0 < 0) continue;
        const x1 = rows[ry * 2 + 1];
        const width = x1 - x0 + 1;
        const f = (ry - cloud.maskTop) / span;
        const band = f < 0.2 ? 0 : f < 0.52 ? 1 : f < 0.78 ? 2 : 3;
        ctx.fillStyle = tones[band];
        ctx.fillRect(originX + x0, originY + ry, width, 1);

        /* One step brighter along the edge that faces the sun. */
        if (band > 0 && f < 0.72 && width > 3) {
          const lift = Math.max(1, Math.round(width * 0.26));
          ctx.fillStyle = tones[band - 1];
          ctx.fillRect(originX + (sunLeft ? x0 : x1 - lift + 1), originY + ry, lift, 1);
        }
      }

      /* Virga: rain that leaves the cloud base and dies in mid air. */
      if (cloud.storm > 0.4 && state.weather.rain > 0.1) {
        const streaks = Math.round(cloud.width * 0.08);
        ctx.fillStyle = color(mixColor(mixColor(shadowTone, ambient, 0.5), [186, 202, 212], 0.4));
        ctx.globalAlpha *= 0.3 * cloud.storm * state.weather.rain;
        for (let index = 0; index < streaks; index += 1) {
          const f = (index + cloud.virga) / streaks;
          const px = cloud.x + f * cloud.width;
          const baseRow = Math.min(cloud.maskBottom, Math.round(cloud.maskTop + span * 0.92));
          const py = originY + baseRow;
          const drop = 4 + Math.sin(f * 12 + state.elapsed * 0.8 + cloud.virga * 9) * 3 + cloud.storm * 9;
          ctx.fillRect(Math.round(px), py, 1, Math.round(drop));
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ *
   * Crepuscular rays                                                   *
   * ------------------------------------------------------------------ */

  function drawGodRays() {
    const cover = state.weather.cloudiness;
    const elevation = sunElevation();
    const gap = between(0.16, 0.42, cover) * (1 - between(0.66, 0.92, cover));
    /* Rays only survive a low, raking sun. High noon shafts look like a
       bicycle wheel, so the window closes as the sun climbs. */
    const strength =
      gap *
      between(0.01, 0.11, elevation) *
      (1 - between(0.16, 0.42, elevation)) *
      (1 - state.weather.rain * 0.5) *
      (0.35 + goldenAmount() * 0.65) *
      0.5;
    if (strength <= 0.008) return;

    const x = sunScreenX();
    const y = sunScreenY();
    const reach = state.height * 1.5;
    const tone = mixColor([255, 244, 206], [255, 176, 116], goldenAmount());
    /* Dark at the disc, peaking a little way out, so the shafts fade in
       rather than radiating from a hard point. */
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, reach);
    gradient.addColorStop(0, color(tone, 0));
    gradient.addColorStop(0.14, color(tone, 0.2));
    gradient.addColorStop(0.5, color(tone, 0.08));
    gradient.addColorStop(1, color(tone, 0));

    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = gradient;
    const count = 6;
    for (let index = 0; index < count; index += 1) {
      const drift = Math.sin(state.elapsed * 0.09 + index * 1.7) * 0.05;
      const angle = lerp(0.26, 0.74, (index + 0.5) / count) * Math.PI + drift;
      const spread = 0.018 + 0.016 * Math.abs(Math.sin(state.elapsed * 0.13 + index * 2.3));
      ctx.globalAlpha = strength * (0.35 + 0.65 * Math.abs(Math.sin(state.elapsed * 0.17 + index)));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle - spread) * reach, y + Math.sin(angle - spread) * reach);
      ctx.lineTo(x + Math.cos(angle + spread) * reach, y + Math.sin(angle + spread) * reach);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /* ------------------------------------------------------------------ *
   * Rainbow: the reward for sitting through a shower                   *
   * ------------------------------------------------------------------ */

  const RAINBOW_BANDS = [
    [232, 120, 96], [236, 172, 104], [232, 224, 132],
    [140, 212, 140], [116, 178, 226], [148, 132, 216],
  ];

  function drawRainbow() {
    if (state.rainbow <= 0.02) return;
    const centerX = state.width - sunScreenX();
    const centerY = sunScreenY() + state.height * 0.62;
    const radius = state.height * 0.62;
    ctx.globalCompositeOperation = "lighter";
    ctx.lineWidth = 2;
    for (let index = 0; index < RAINBOW_BANDS.length; index += 1) {
      ctx.strokeStyle = color(RAINBOW_BANDS[index]);
      ctx.globalAlpha = state.rainbow * 0.13 * (1 - index * 0.06);
      ctx.beginPath();
      ctx.arc(centerX, centerY, radius + index * 2, Math.PI, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /* ------------------------------------------------------------------ *
   * Terrain plate                                                      *
   * The painted landscape is clipped to the traced ridge, then graded  *
   * so it belongs to whatever sky is currently overhead.               *
   * ------------------------------------------------------------------ */

  function artworkCrop() {
    const imageAspect = artwork.naturalWidth / artwork.naturalHeight;
    const viewAspect = state.width / state.height;
    const zoom = 1.018;
    let width;
    let height;
    if (imageAspect > viewAspect) {
      height = artwork.naturalHeight / zoom;
      width = height * viewAspect;
    } else {
      width = artwork.naturalWidth / zoom;
      height = width / viewAspect;
    }
    const centerX = (artwork.naturalWidth - width) * 0.5;
    const centerY = (artwork.naturalHeight - height) * 0.5;
    /* Offsets are snapped to whole source pixels so the nearest-neighbour
       downscale keeps a stable sampling grid and never shimmers. */
    return {
      width,
      height,
      x: clamp(Math.round(centerX + state.camera.x * 4), 0, artwork.naturalWidth - width),
      y: clamp(Math.round(centerY + state.camera.y * 2.5), 0, artwork.naturalHeight - height),
    };
  }

  let ridgeMin = 0;

  function computeRidge(crop) {
    const ridge = state.ridge;
    if (!ridge) return;
    ridgeMin = state.height;
    if (!state.ready || !crop) {
      const flat = state.height * HORIZON;
      ridge.fill(flat);
      ridgeMin = flat;
      return;
    }
    for (let x = 0; x <= state.width; x += 1) {
      const sourceX = crop.x + (x / state.width) * crop.width;
      const sourceY = plateTopV(sourceX / artwork.naturalWidth) * artwork.naturalHeight;
      const y = ((sourceY - crop.y) / crop.height) * state.height;
      ridge[x] = y;
      if (y < ridgeMin) ridgeMin = y;
    }
  }

  function terrainClip() {
    const ridge = state.ridge;
    ctx.beginPath();
    ctx.moveTo(0, state.height);
    for (let x = 0; x <= state.width; x += 1) ctx.lineTo(x, ridge[x]);
    ctx.lineTo(state.width, state.height);
    ctx.closePath();
  }

  /* Alpha is quantised so overlays band like painted pixels instead of
     laying a smooth photographic gradient over the plate. Takes an
     already-serialised style: these run per row, and rebuilding an
     rgba() string per call was costing more than the fill itself. */
  function bandedFill(x, y, width, height, style, alpha) {
    const stepped = Math.round(alpha * 24) / 24;
    if (stepped <= 0) return;
    ctx.globalAlpha = stepped;
    ctx.fillStyle = style;
    ctx.fillRect(x, y, width, height);
  }

  function drawCloudShadows() {
    const day = daylight();
    if (day < 0.12) return;
    const sunX = sunScreenX();
    const power = day * (0.35 + state.weather.cloudiness * 0.65) * (1 - state.weather.storm * 0.35);
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = color([46, 58, 74]);
    for (const cloud of state.clouds) {
      if (cloud.depth < 0.25) continue;
      const centerX = cloud.x + cloud.width * 0.5;
      const groundY = state.height * (0.54 + cloud.depth * 0.4);
      const shadowX = centerX + (centerX - sunX) * 0.22;
      if (shadowX < -cloud.width || shadowX > state.width + cloud.width) continue;
      ctx.globalAlpha = clamp(0.05 + cloud.opacity * 0.16, 0, 0.24) * power;
      ctx.beginPath();
      ctx.ellipse(
        Math.round(shadowX),
        Math.round(groundY),
        Math.round(cloud.width * (0.6 + cloud.depth * 0.6)),
        Math.max(2, Math.round(3 + cloud.depth * 7)),
        0,
        0,
        TAU,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /* Crop, view transform and ridge are resolved once per frame, before
     anything draws, because the sky, the plate and every feature pinned
     to the plate all need to agree on the same projection. */
  function updateGeometry() {
    const crop = state.ready ? artworkCrop() : null;
    state.crop = crop;
    updateView(crop);
    computeRidge(crop);
  }

  function drawTerrain() {
    const crop = state.crop;
    if (!state.ready || !crop) return;

    const { haze, sky } = atmosphere();
    const day = daylight();
    const night = nightAmount();
    const golden = goldenAmount();
    const fog = state.weather.haze;

    ctx.save();
    terrainClip();
    ctx.clip();
    ctx.drawImage(artwork, crop.x, crop.y, crop.width, crop.height, 0, 0, state.width, state.height);
    stampTreePatches();

    drawCloudShadows();

    /* Night: cool multiply, with the sky's own tone folded in so
       moonlit nights stay blue and stormy ones go slate. */
    if (night > 0.02) {
      const nightTone = mixColor([18, 30, 62], sky.top, 0.35);
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = color(nightTone, 0.72 * night);
      ctx.fillRect(0, 0, state.width, state.height);
      ctx.globalCompositeOperation = "source-over";
    }

    /* Storm gloom: multiplying by a desaturated slate pulls the painted
       plate's daylight blue down without crushing it to black. */
    const gloom = state.weather.storm * state.weather.cloudiness;
    if (gloom > 0.02) {
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = color([104, 118, 134], gloom * 0.44);
      ctx.fillRect(0, 0, state.width, state.height);
      ctx.globalCompositeOperation = "source-over";
    }

    /* Low sun rakes the land from whichever side it is on. */
    if (golden > 0.03 && day > 0.02) {
      const sunX = sunScreenX();
      const warm = mixColor([255, 188, 122], [255, 132, 92], golden * 0.5);
      const gradient = ctx.createLinearGradient(
        clamp(sunX, -state.width * 0.3, state.width * 1.3),
        0,
        sunX > state.width * 0.5 ? -state.width * 0.2 : state.width * 1.2,
        state.height,
      );
      gradient.addColorStop(0, color(warm, 0.85 * golden));
      gradient.addColorStop(1, color(warm, 0));
      ctx.globalCompositeOperation = "soft-light";
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, state.width, state.height);
      /* Soft-light alone is too polite to carry a sunset onto green
         grass, so a light wash follows it. */
      ctx.globalCompositeOperation = "overlay";
      ctx.globalAlpha = golden * 0.34;
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, state.width, state.height);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = golden * 0.1;
      ctx.fillStyle = color(warm);
      ctx.fillRect(0, 0, state.width, state.height);
      ctx.globalAlpha = 1;
    }

    /* Aerial perspective. Strongest at the ridge, gone by mid-meadow,
       which is what welds the painted plate to the generated sky. */
    const hazeTop = Math.max(0, ridgeMin - 2);
    const reach = state.height * (0.34 + fog * 0.46);
    const peak = 0.46 + fog * 0.3 + state.weather.rain * 0.12;
    /* Snowcaps are the least Appalachian thing on the plate. Additive
       haze only keeps white white, so the distance is multiplied down
       first: that crushes the bright caps toward the haze tone while
       leaving the already-dark forest almost untouched. */
    const capBand = state.height * 0.26;
    const capTone = mixColor(haze, [116, 130, 140], 0.6);
    ctx.globalCompositeOperation = "multiply";
    const capStyle = color(capTone);
    for (let y = Math.max(0, ridgeMin - 2); y < Math.min(state.height, ridgeMin + capBand); y += 1) {
      const f = (y - (ridgeMin - 2)) / capBand;
      bandedFill(0, y, state.width, 1, capStyle, 0.88 * Math.pow(1 - f, 0.85));
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;

    const hazeStyle = color(haze);
    for (let y = hazeTop; y < Math.min(state.height, hazeTop + reach); y += 1) {
      const f = (y - hazeTop) / reach;
      bandedFill(0, y, state.width, 1, hazeStyle, peak * Math.pow(1 - f, 1.5));
    }

    /* A tighter band hugging the ridge hides the mask seam entirely. */
    const ridge = state.ridge;
    const seam = 0.18 + fog * 0.2;
    ctx.fillStyle = hazeStyle;
    for (let k = 0; k < 5; k += 1) {
      const alpha = Math.round(seam * (1 - k / 5) * 24) / 24;
      if (alpha <= 0) continue;
      ctx.globalAlpha = alpha;
      for (let x = 0; x < state.width; x += 1) {
        ctx.fillRect(x, Math.round(ridge[x]) + k, 1, 1);
      }
    }
    ctx.globalAlpha = 1;

    /* Saturated ground goes darker and cooler, then throws back light. */
    if (state.accumulation > 0.02) {
      ctx.fillStyle = color([10, 34, 50], state.accumulation * 0.17);
      ctx.fillRect(0, state.height * 0.5, state.width, state.height * 0.5);
      const sheen = mixColor(sky.bottom, [255, 255, 255], 0.2);
      ctx.globalAlpha = state.accumulation * 0.1 * (0.3 + day * 0.7);
      ctx.fillStyle = color(sheen);
      for (let index = 0; index < 7; index += 1) {
        const y = state.height * (0.6 + index * 0.055);
        const drift = (state.elapsed * 3 + index * 47) % (state.width + 120);
        ctx.fillRect(Math.round(drift - 60), Math.round(y), 34 + index * 6, 1);
      }
      ctx.globalAlpha = 1;
    }

    if (state.groundFlash > 0.01) {
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = color([150, 178, 214], state.groundFlash * 0.16);
      ctx.fillRect(0, 0, state.width, state.height);
      ctx.globalCompositeOperation = "source-over";
    }

    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /* ------------------------------------------------------------------ *
   * Blue Ridge                                                         *
   * Layered ridgelines stacked into the valley, each one hazier than    *
   * the one in front, with smoke lying in the gaps between them. This   *
   * is the Appalachian read: not one alpine wall but rank after rank of *
   * low forested ridges dissolving into humid air.                      *
   * ------------------------------------------------------------------ */

  const RIDGE_RANKS = 3;
  let ridgeShapes = null;

  /* Value noise with cubic interpolation, summed over four octaves.
     Sums of gaussian bumps were the first attempt and they saturate:
     overlapping bumps hold the profile near its maximum most of the way
     across, so the crest comes out nearly straight with occasional
     dips. Fractal noise rolls. */
  function ridgeHash(i, seed) {
    let h = Math.imul(i + seed * 374761393, 668265263);
    h = (h ^ (h >>> 13)) >>> 0;
    h = Math.imul(h, 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function ridgeNoise(x, seed) {
    const i = Math.floor(x);
    const f = x - i;
    const a = ridgeHash(i, seed);
    const b = ridgeHash(i + 1, seed);
    return a + (b - a) * (f * f * (3 - 2 * f));
  }

  function ridgeFbm(x, seed) {
    let sum = 0;
    let amplitude = 0.5;
    let frequency = 1;
    for (let octave = 0; octave < 4; octave += 1) {
      sum += ridgeNoise(x * frequency, seed + octave * 31) * amplitude;
      amplitude *= 0.5;
      frequency *= 2.13;
    }
    return sum;
  }

  function buildRidges() {
    ridgeShapes = [];
    for (let rank = 0; rank < RIDGE_RANKS; rank += 1) {
      /* Nearer ranks subtend more, so their features are broader. */
      const shape = {
        seed: 7 + rank * 53,
        frequency: 5.6 - rank * 1.2,
        treeline: random(),
        min: 0,
        scale: 1,
      };
      let min = Infinity;
      let max = -Infinity;
      for (let sample = 0; sample <= 256; sample += 1) {
        const height = ridgeFbm((sample / 256) * shape.frequency, shape.seed);
        if (height < min) min = height;
        if (height > max) max = height;
      }
      shape.min = min;
      shape.scale = max - min > 0.001 ? 1 / (max - min) : 1;
      ridgeShapes.push(shape);
    }
  }

  function ridgeHeight(rank, u) {
    const shape = ridgeShapes[rank];
    return clamp((ridgeFbm(u * shape.frequency, shape.seed) - shape.min) * shape.scale, 0, 1);
  }

  /* Drawn behind the plate, so the ranks supply the horizon and the
     painting supplies only the near ground. */
  function drawRidges() {
    if (!ridgeShapes) buildRidges();
    const { haze, sky } = atmosphere();
    const day = daylight();
    const golden = goldenAmount();
    const width = state.width;

    const forest = mixColor(
      mixColor([46, 66, 58], [19, 28, 42], 1 - day),
      mixColor([104, 90, 74], [58, 70, 74], 0.5),
      golden * 0.5,
    );
    const air = mixColor(haze, sky.bottom, 0.35);
    const smokeStyle = color(mixColor(haze, [240, 242, 238], 0.28 + day * 0.22));
    const humidity = clamp(0.45 + state.weather.haze * 0.34 + state.weather.rain * 0.18, 0, 0.86);

    for (let rank = 0; rank < RIDGE_RANKS; rank += 1) {
      const near = rank / (RIDGE_RANKS - 1);
      /* Three ranks, not five. The room between the horizon and the
         plate's top edge is about a tenth of the artwork's height, and
         crowding more ranks into it just averages them into haze. One
         dark near ridge to anchor the view, two hazy ones behind. */
      const baseV = 0.425 + rank * 0.050;
      const amplitude = 0.038 + rank * 0.009;
      /* Aerial perspective does the heavy lifting: the farthest rank is
         barely separable from the air, the nearest is nearly forest. */
      const tone = mixColor(air, forest, 0.04 + Math.pow(near, 0.6) * 0.92);
      const style = color(tone);
      const crestLight = color(mixColor(tone, mixColor([150, 168, 150], [226, 178, 128], golden), 0.16 + near * 0.1));
      const canopyDark = color(mixColor(tone, [16, 26, 30], 0.4));
      const shape = ridgeShapes[rank];
      const bottom = artY(0.63);
      const treeDepth = Math.max(1, Math.round((1 + near * 2.4) * view.scale));

      for (let x = 0; x < width; x += 1) {
        const u = (x - view.ox) / view.sx;
        const weight = farWindow(u);
        if (weight <= 0.01) continue;
        const v = baseV - ridgeHeight(rank, u) * amplitude;
        let y = Math.round(artY(v));

        /* Ragged treeline: the crest of a forested ridge is never a
           clean line, it is a few pixels of broken canopy. */
        if (near > 0.25) {
          const notch =
            Math.sin(u * 210 + shape.treeline * 40) + Math.sin(u * 97 + shape.treeline * 13) * 0.7;
          y += notch > 0.55 ? -1 : notch < -0.9 ? 1 : 0;
        }
        if (y >= bottom) continue;

        ctx.globalAlpha = weight;
        ctx.fillStyle = style;
        ctx.fillRect(x, y, 1, Math.ceil(bottom - y));

        /* A touch of light caught on the canopy just under the crest. */
        if (near > 0.2) {
          ctx.globalAlpha = weight * (0.09 + day * 0.13);
          ctx.fillStyle = crestLight;
          ctx.fillRect(x, y + treeDepth, 1, treeDepth);
        }

        /* Canopy texture: broken vertical grain down the near slope, so
           the rank reads as forest rather than as a flat cut-out. */
        if (near > 0.55) {
          const grain = Math.sin(u * 151 + shape.treeline * 27) + Math.sin(u * 63 + shape.treeline * 9) * 0.8;
          if (grain > 0.7) {
            ctx.globalAlpha = weight * 0.22;
            ctx.fillStyle = canopyDark;
            ctx.fillRect(x, y + treeDepth * 2, 1, Math.max(1, Math.round(4 * view.scale)));
          } else if (grain < -1.3) {
            ctx.globalAlpha = weight * 0.16;
            ctx.fillStyle = crestLight;
            ctx.fillRect(x, y + treeDepth * 3, 1, Math.max(1, Math.round(3 * view.scale)));
          }
        }

        /* Smoke caught against the back of the rank. It has to be drawn
           after this rank's fill and above its crest: laid in the hollow
           instead, the next rank forward simply paints over it. */
        if (rank > 0) {
          const swell =
            0.5 +
            0.32 * Math.sin(u * 5.3 + state.elapsed * 0.05 + rank * 1.7) +
            0.18 * Math.sin(u * 12.7 - state.elapsed * 0.03);
          const mist = (0.2 + near * 0.22) * humidity * swell * weight;
          if (mist > 0.02) {
            ctx.globalAlpha = Math.round(mist * 24) / 24;
            ctx.fillStyle = smokeStyle;
            const depth = Math.max(1, Math.round((1.4 + near * 2.2) * view.scale));
            ctx.fillRect(x, y - depth, 1, depth);
            ctx.globalAlpha = Math.round(mist * 0.45 * 24) / 24;
            ctx.fillRect(x, y - depth * 2, 1, depth);
          }
        }
      }
    }

    /* The plate's clipped top edge is a hard horizontal join, and the
       nearest rank is far darker than the meadow below it, so the join
       reads as a floating island. A bank of mist rising off the valley
       floor drowns the base of the ranks and dissolves it — which is
       also exactly what these mountains do at this hour. */
    const seamStyle = color(mixColor(haze, [246, 248, 244], 0.36 + day * 0.2));
    ctx.fillStyle = seamStyle;
    const steps = 7;
    const stepHeight = Math.max(1, Math.round(2.2 * view.scale));
    for (let x = 0; x < width; x += 1) {
      const u = (x - view.ox) / view.sx;
      const weight = farWindow(u);
      if (weight <= 0.01) continue;
      const swell =
        0.6 + 0.26 * Math.sin(u * 7.9 + state.elapsed * 0.05) + 0.14 * Math.sin(u * 17.3 - state.elapsed * 0.04);
      const base = Math.round(artY(farlineV(u)));
      const peak = (0.3 + humidity * 0.3) * swell * weight;
      for (let step = 0; step < steps; step += 1) {
        const f = step / steps;
        const alpha = peak * Math.pow(1 - f, 1.8);
        if (alpha <= 0.02) break;
        ctx.globalAlpha = Math.round(alpha * 24) / 24;
        ctx.fillRect(x, base - (step + 1) * stepHeight, 1, stepHeight);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ *
   * Mist and fog banks                                                 *
   * ------------------------------------------------------------------ */

  function drawMist() {
    const { haze } = atmosphere();
    const fog = state.weather.haze;
    const amount = state.weather.cloudiness * 0.16 + state.weather.rain * 0.16 + fog * 0.5;
    if (amount <= 0.02) return;
    const tone = color(mixColor(haze, [226, 234, 234], 0.3));

    for (let index = 0; index < 14; index += 1) {
      const band = index / 14;
      const speed = 2 + index * 0.6 + state.wind * 5;
      const x = ((index * 83 + state.elapsed * speed) % (state.width + 160)) - 80;
      const y = state.height * (0.46 + band * 0.24 * (0.4 + fog));
      const width = 30 + (index % 5) * 22 + fog * 40;
      const alpha = amount * (0.5 - band * 0.28) * (0.6 + 0.4 * Math.sin(state.elapsed * 0.4 + index));
      if (alpha <= 0.01) continue;
      bandedFill(Math.round(x), Math.round(y), width, 1, tone, alpha);
      bandedFill(Math.round(x + width * 0.2), Math.round(y) + 1, Math.round(width * 0.55), 1, tone, alpha * 0.6);
    }
    ctx.globalAlpha = 1;
  }

  let fogColumns = null;

  /* A body of fog lying in the valley rather than a few mist streaks.
     Density is shaped vertically by a lobe that peaks below the ridge,
     and horizontally by drifting waves so the edges stay ragged. */
  function drawFogBank() {
    const density = between(0.3, 1, state.weather.haze);
    if (density <= 0.02) return;
    const { haze } = atmosphere();
    const day = daylight();
    const tone = mixColor(haze, [238, 242, 240], 0.3 + day * 0.28);
    const top = state.height * 0.4;
    const bottom = state.height * 0.82;
    const span = bottom - top;
    const t = state.elapsed * 0.08;
    const width = state.width;

    /* One column profile per frame, sampled at a per-row offset so the
       texture runs diagonally. Evaluating the waves per segment instead
       left hard vertical seams where neighbouring segments disagreed. */
    if (!fogColumns || fogColumns.length !== width) fogColumns = new Float32Array(width);
    for (let x = 0; x < width; x += 1) {
      fogColumns[x] =
        0.62 + 0.24 * Math.sin(x * 0.021 + t * 2.1) + 0.16 * Math.sin(x * 0.047 - t * 1.3);
    }

    const style = color(tone, 1);
    for (let y = Math.round(top); y < bottom; y += 1) {
      const f = (y - top) / span;
      const rowAlpha = density * Math.sin(Math.pow(f, 0.62) * Math.PI) * 0.5;
      if (rowAlpha <= 0.012) continue;
      const shift = Math.round(f * 46) % width;

      /* Runs of equal quantised alpha are filled in one go, which keeps
         the dithered banding without a fillRect per pixel. */
      let runStart = 0;
      let runAlpha = Math.round(rowAlpha * fogColumns[shift] * 24) / 24;
      for (let x = 1; x < width; x += 1) {
        const sample = fogColumns[(x + shift) % width];
        const alpha = Math.round(rowAlpha * sample * 24) / 24;
        if (alpha !== runAlpha) {
          if (runAlpha > 0) {
            ctx.globalAlpha = runAlpha;
            ctx.fillStyle = style;
            ctx.fillRect(runStart, y, x - runStart, 1);
          }
          runStart = x;
          runAlpha = alpha;
        }
      }
      if (runAlpha > 0) {
        ctx.globalAlpha = runAlpha;
        ctx.fillStyle = style;
        ctx.fillRect(runStart, y, width - runStart, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ *
   * Water                                                              *
   * ------------------------------------------------------------------ */

  function updateStream(dt) {
    for (const particle of state.flow) {
      particle.t += particle.speed * (0.72 + state.accumulation * 0.8) * dt;
      if (particle.t > 1) {
        particle.t -= 1;
        particle.offset = random() * 2 - 1;
      }
    }
  }

  function drawStream() {
    const { sky } = atmosphere();
    const day = daylight();
    /* The stream mirrors the sky, so sunsets run orange down the valley. */
    const mirror = mixColor(sky.bottom, [255, 255, 255], 0.22);
    const deep = mixColor(sky.mid, [20, 40, 56], 0.45);
    const crest = color(mixColor(mirror, [255, 255, 255], 0.35 + state.flash * 0.5));
    const body = color(mixColor(deep, mirror, 0.35 + day * 0.35));

    for (const particle of state.flow) {
      /* t walks the creek by depth, so a particle always sits on the
         water the plate actually paints at that height. */
      const v = lerp(0.66, 1.01, particle.t);
      const at = featureAt(ground.creek, v);
      const x = artX(at.u + particle.offset * at.half * 0.8);
      if (x < -8 || x > state.width + 8) continue;
      const depth = particle.t;
      const y = artY(v) + Math.sin(state.elapsed * 3 + particle.phase) * (0.3 + depth);
      ctx.globalAlpha = (0.16 + depth * 0.5) * (0.4 + day * 0.6) + state.flash * 0.14;
      ctx.fillStyle = Math.abs(particle.offset) > 0.55 ? crest : body;
      ctx.fillRect(
        Math.round(x),
        Math.round(y),
        Math.max(1, Math.round(particle.length * (0.5 + depth) * view.scale)),
        1,
      );
    }
    ctx.globalAlpha = 1;
  }

  function updateWater(dt) {
    const sunHeat = daylight() * (1 - state.weather.cloudiness * 0.65);
    state.accumulation = clamp(
      state.accumulation + state.weather.rain * dt * 0.01 - (0.00045 + sunHeat * 0.0012) * dt,
      0,
      1,
    );

    if (state.weather.rain > 0.18 && random() < state.weather.rain * dt * 4) {
      const puddle = state.puddles[Math.floor(random() * state.puddles.length)];
      if (state.accumulation > puddle.threshold) {
        state.ripples.push({
          u: puddle.u + (random() - 0.5) * puddle.size * 1.4,
          v: puddle.v + (random() - 0.5) * 0.004,
          age: 0,
          life: 0.45 + random() * 0.35,
        });
      }
    }
  }

  function drawPuddles(dt) {
    const { sky } = atmosphere();
    const day = daylight();
    const reflection = mixColor(sky.bottom, sky.mid, 0.4);

    for (const puddle of state.puddles) {
      const amount = clamp((state.accumulation - puddle.threshold) / (1 - puddle.threshold), 0, 1);
      if (amount <= 0) continue;
      const width = Math.max(1, puddle.size * amount * view.sx);
      const x = Math.round(artX(puddle.u));
      const y = Math.round(artY(puddle.v));

      ctx.globalAlpha = 0.2 + amount * 0.34;
      ctx.fillStyle = color(mixColor(reflection, [18, 38, 54], 0.35 * (1 - day)));
      ctx.beginPath();
      ctx.ellipse(x, y, Math.round(width), Math.max(1, Math.round(width * 0.2)), 0, 0, TAU);
      ctx.fill();

      ctx.globalAlpha = amount * (0.3 + state.flash * 0.6);
      ctx.fillStyle = color(mixColor(reflection, [255, 255, 255], 0.45));
      ctx.fillRect(
        Math.round(x - width * 0.35),
        y - 1,
        Math.max(1, Math.round(width * 0.36)),
        1,
      );
    }

    state.ripples = state.ripples.filter((ripple) => {
      ripple.age += dt;
      const remaining = 1 - ripple.age / ripple.life;
      if (remaining <= 0) return false;
      const radius = 1 + ripple.age * 9;
      ctx.globalAlpha = remaining * 0.42;
      ctx.strokeStyle = color(mixColor(reflection, [255, 255, 255], 0.5));
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(Math.round(artX(ripple.u)), Math.round(artY(ripple.v)), radius, Math.max(1, radius * 0.28), 0, 0, TAU);
      ctx.stroke();
      return true;
    });
    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ *
   * Vegetation                                                         *
   * ------------------------------------------------------------------ */

  const GRASS_TONES = [[138, 152, 90], [74, 114, 70], [46, 84, 60]];

  function drawGrass() {
    const day = daylight();
    const golden = goldenAmount();
    const shade = mixColor([26, 44, 52], interpolateSky(state.time).mid, 0.25);

    /* Three palette entries built once a frame. Mixing and serialising a
       colour per blade meant hundreds of string builds and style parses
       every frame for what is only ever one of three greens. */
    const palette = GRASS_TONES.map((tone) =>
      color(mixColor(mixColor(tone, [255, 206, 140], golden * 0.35), shade, 1 - day)),
    );
    const bloomStyle = color(mixColor([190, 176, 226], [246, 240, 220], golden * 0.6));

    const scale = view.scale;
    for (const blade of state.grass) {
      const baseX = artX(blade.u);
      if (baseX < -6 || baseX > state.width + 6) continue;
      const baseY = artY(blade.v);
      if (baseY < -4 || baseY > state.height + 30) continue;
      const height = blade.height * scale;
      const gust = localGust(baseX, baseY);
      const sway = windAt(baseX, baseY) * (2 + blade.depth * 4.4) + gust * 5;
      ctx.globalAlpha = 0.26 + blade.depth * 0.58;
      ctx.fillStyle = palette[blade.bucket];

      /* Rasterised as pixels rather than stroked: a stroked hairline at
         this resolution anti-aliases into grey mush, and the quadratic
         lean gives the blade a curve a straight segment cannot. */
      const steps = Math.max(1, Math.round(height));
      let tipX = baseX;
      let tipY = baseY;
      for (let index = 0; index <= steps; index += 1) {
        const t = index / steps;
        tipX = baseX + sway * t * t;
        tipY = baseY - height * t;
        ctx.fillRect(Math.round(tipX), Math.round(tipY), 1, 1);
      }

      if (blade.bloom && blade.depth > 0.35) {
        ctx.globalAlpha = (0.3 + blade.depth * 0.5) * (0.35 + day * 0.65);
        ctx.fillStyle = bloomStyle;
        ctx.fillRect(Math.round(tipX), Math.round(tipY) - 1, 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* Anything drawn outside the terrain clip misses the grades applied to
     the plate, so it has to reproduce them or it floats above the scene
     as an obviously pasted-on sprite. */
  function surfaceTone(tone) {
    const gloom = state.weather.storm * state.weather.cloudiness;
    const night = nightAmount();
    const nightTone = mixColor([18, 30, 62], interpolateSky(state.time).top, 0.35);
    const dimmed = [tone[0] * (1 - gloom * 0.42), tone[1] * (1 - gloom * 0.42), tone[2] * (1 - gloom * 0.36)];
    const m = 0.72 * night;
    return [
      dimmed[0] * (1 - m + (m * nightTone[0]) / 255),
      dimmed[1] * (1 - m + (m * nightTone[1]) / 255),
      dimmed[2] * (1 - m + (m * nightTone[2]) / 255),
    ];
  }

  /* The patches are prebuilt into their own canvases at world resolution
     with a bilinear read of the baked grid, and an alpha falloff at the
     border so the join dissolves. They are stamped inside drawTerrain,
     before the grades, so night and weather colour them exactly as they
     colour the rest of the plate. */
  function buildTreePatches() {
    treePatchCanvases = TREE_PATCHES.map((patch) => {
      const width = Math.max(1, Math.round((patch.u1 - patch.u0) * view.sx));
      const height = Math.max(1, Math.round((patch.v1 - patch.v0) * view.sy));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const patchCtx = canvas.getContext("2d");
      const image = patchCtx.createImageData(width, height);
      const data = image.data;
      const grid = patch.grid;
      const featherX = Math.max(2, width * 0.1);
      const featherY = Math.max(2, height * 0.08);

      for (let y = 0; y < height; y += 1) {
        const gy = clamp((y / height) * TREE_PATCH_GY - 0.5, 0, TREE_PATCH_GY - 1);
        const y0 = Math.floor(gy);
        const y1 = Math.min(TREE_PATCH_GY - 1, y0 + 1);
        const fy = gy - y0;
        for (let x = 0; x < width; x += 1) {
          const gx = clamp((x / width) * TREE_PATCH_GX - 0.5, 0, TREE_PATCH_GX - 1);
          const x0 = Math.floor(gx);
          const x1 = Math.min(TREE_PATCH_GX - 1, x0 + 1);
          const fx = gx - x0;
          let r = 0;
          let g = 0;
          let b = 0;
          for (let corner = 0; corner < 4; corner += 1) {
            const cx = corner & 1 ? x1 : x0;
            const cy = corner & 2 ? y1 : y0;
            const weight = (corner & 1 ? fx : 1 - fx) * (corner & 2 ? fy : 1 - fy);
            if (weight <= 0) continue;
            const at = (cy * TREE_PATCH_GX + cx) * 6;
            r += parseInt(grid.substr(at, 2), 16) * weight;
            g += parseInt(grid.substr(at + 2, 2), 16) * weight;
            b += parseInt(grid.substr(at + 4, 2), 16) * weight;
          }
          const edge = Math.min(
            1,
            Math.min(x, width - 1 - x) / featherX,
            Math.min(y, height - 1 - y) / featherY,
          );
          const index = (y * width + x) * 4;
          data[index] = r;
          data[index + 1] = g;
          data[index + 2] = b;
          data[index + 3] = Math.round(255 * Math.max(0, edge));
        }
      }
      patchCtx.putImageData(image, 0, 0);
      return canvas;
    });
    treePatchScale = view.sx;
  }

  function stampTreePatches() {
    if (!TREE_PATCHES.length) return;
    if (!treePatchCanvases || treePatchScale !== view.sx) buildTreePatches();
    for (let index = 0; index < TREE_PATCHES.length; index += 1) {
      const patch = TREE_PATCHES[index];
      const canvas = treePatchCanvases[index];
      const x = Math.round(artX(patch.u0));
      const y = Math.round(artY(patch.v0));
      if (x > state.width || x + canvas.width < 0) continue;
      ctx.drawImage(canvas, x, y);
    }
  }

  /* A pixel conifer, drawn as discrete tiers rather than a smooth taper.
     Each tier flares wider at its base than the next tier down begins,
     so the silhouette steps inward at every boundary — that notched
     outline is what separates a conifer from a cone. Shaded in flat
     tones with the sunward side lit, and bent by the wind with the top
     swinging furthest. */
  function drawConifer(baseX, baseY, height, halfWidth, bend, tones, sunLeft, seed) {
    if (height < 3 || baseX < -30 || baseX > state.width + 30) return;

    const trunkHeight = Math.max(1, Math.round(height * 0.15));
    const swayAt = (t) => bend * Math.pow(1 - t, 1.6);

    ctx.fillStyle = tones.trunk;
    ctx.fillRect(
      Math.round(baseX + swayAt(1) - (height > 26 ? 1 : 0)),
      Math.round(baseY - trunkHeight),
      height > 26 ? 2 : 1,
      trunkHeight,
    );

    const canopyBase = baseY - trunkHeight * 0.6;
    const tiers = Math.max(3, Math.round(height / 5.5));

    for (let tier = 0; tier < tiers; tier += 1) {
      const t0 = tier / tiers;
      const t1 = (tier + 1) / tiers;
      const y0 = Math.round(canopyBase - height * (1 - t0));
      const y1 = Math.round(canopyBase - height * (1 - t1));
      /* Ragged: each tier flares a little differently. */
      const flare = 1.16 + ((seed + tier * 7) % 5) * 0.04;
      const topWidth = halfWidth * Math.pow(t0, 0.78);
      const baseWidth = halfWidth * Math.pow(t1, 0.78) * flare;
      const rows = Math.max(1, y1 - y0);

      for (let y = y0; y <= y1; y += 1) {
        const f = (y - y0) / rows;
        const t = t0 + (t1 - t0) * f;
        const width = Math.max(0.5, topWidth + (baseWidth - topWidth) * f);
        const centre = baseX + swayAt(t);
        const x0 = Math.round(centre - width);
        const x1 = Math.round(centre + width);
        const span = x1 - x0 + 1;
        const last = y === y1;

        ctx.fillStyle = last && span > 2 ? tones.shade : tones.mid;
        ctx.fillRect(x0, y, span, 1);

        /* Light catches the upper sunward face of each tier. */
        if (!last && span > 2 && f < 0.34) {
          const lit = Math.max(1, Math.round(span * 0.3));
          ctx.fillStyle = tones.lit;
          ctx.fillRect(sunLeft ? x0 : x1 - lit + 1, y, lit, 1);
        }
        /* Branch tips pick out the widest row of the tier. */
        if (last && span > 3) {
          ctx.fillStyle = tones.dark;
          ctx.fillRect(x0, y, 1, 1);
          ctx.fillRect(x1, y, 1, 1);
        }
      }
    }
  }

  function coniferTones(leaf, golden, day) {
    const lit = mixColor(leaf, surfaceTone(mixColor([132, 168, 104], [232, 176, 112], golden)), 0.18 + day * 0.18);
    return {
      lit: color(lit),
      mid: color(leaf),
      shade: color(mixColor(leaf, [9, 16, 22], 0.2)),
      dark: color(mixColor(leaf, [9, 16, 22], 0.42)),
      trunk: color(mixColor(leaf, [46, 34, 26], 0.35)),
    };
  }

  function drawTrees() {
    const day = daylight();
    const golden = goldenAmount();
    const { haze } = atmosphere();
    const base = surfaceTone(mixColor([28, 52, 40], [12, 24, 34], 1 - day));
    const sunLeft = sunScreenX() < state.width * 0.5;
    /* Cached per depth band: the tones only change with distance, and
       rebuilding four colour strings per tree is wasted work. */
    const toneCache = new Map();
    const tonesFor = (v) => {
      const band = Math.round(clamp((v - 0.55) / 0.15, 0, 1) * 4);
      let entry = toneCache.get(band);
      if (!entry) {
        entry = coniferTones(mixColor(haze, base, 0.35 + band * 0.16), golden, day);
        toneCache.set(band, entry);
      }
      return entry;
    };

    let seed = 3;
    for (const tree of state.trees) {
      const tones = tonesFor(tree.v);
      const baseX = artX(tree.u);
      const baseY = artY(tree.v);
      const height = tree.hv * view.sy;
      const halfWidth = tree.halfU * view.sx;
      const gust = localGust(baseX, baseY - height * 0.6);
      const wind = windAt(baseX, baseY - height * 0.5);
      /* The painting already gives these trees a windswept set; the
         simulated wind swings them around that resting lean. */
      /* Kept well under the crown's half-width: a tip offset approaching
         the base radius stops reading as lean and starts reading as a
         wedge with one vertical edge. */
      const swayLimit = halfWidth * 0.55;
      const bend = clamp(
        tree.lean * view.sx +
          wind * height * 0.028 +
          gust * 2 +
          Math.sin(state.elapsed * 1.7 + tree.phase) * (0.3 + height * 0.012),
        -swayLimit,
        swayLimit,
      );
      drawConifer(baseX, baseY, height, halfWidth, bend, tones, sunLeft, (seed += 5));
    }
    ctx.globalAlpha = 1;
  }

  /* Near-camera blades. Almost silhouettes, and they take the full
     force of the wind, which is what sells the depth of the shot. */
  function drawFringe() {
    const { haze } = atmosphere();
    const day = daylight();
    /* Silhouettes. The horizon tone is cooled hard before it is mixed in,
       otherwise a warm sunset turns these blades into straw. */
    const cooled = mixColor(haze, [38, 58, 78], 0.72);
    const tone = mixColor([7, 12, 17], cooled, 0.12 + day * 0.1);
    const style = color(tone);
    const tipStyle = color(mixColor(tone, cooled, 0.28));
    ctx.fillStyle = style;

    const scale = view.scale;
    for (const blade of state.fringe) {
      const baseX = artX(blade.u);
      if (baseX < -14 || baseX > state.width + 14) continue;
      const baseY = artY(blade.v);
      const height = blade.height * scale;
      const gust = localGust(baseX, state.height * 0.9);
      const wind = windAt(baseX, state.height) + gust * 1.6;
      const flutter = Math.sin(state.elapsed * 2.1 + blade.phase) * 0.5;
      const segments = Math.max(4, Math.round(height / 3));
      const segHeight = Math.ceil(height / segments) + 1;
      for (let index = 0; index < segments; index += 1) {
        const t = (index + 1) / segments;
        const lean = blade.lean * t + (wind * 7 + flutter) * Math.pow(t, 1.9);
        const x = Math.round(baseX + lean);
        const y = Math.round(baseY - height * t);
        ctx.fillStyle = index === segments - 1 ? tipStyle : style;
        ctx.fillRect(x, y, t > 0.7 ? 1 : blade.thickness, segHeight);
      }
      if (blade.seed) {
        const t = 1.02;
        const lean = blade.lean * t + (wind * 7 + flutter) * Math.pow(t, 1.9);
        ctx.fillStyle = tipStyle;
        ctx.fillRect(Math.round(baseX + lean), Math.round(baseY - height * t) - 2, 2, 3);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ *
   * Rain                                                               *
   * ------------------------------------------------------------------ */

  function rainAmount() {
    return state.manualRain === null ? state.weather.rain : state.manualRain;
  }

  function groundAt(x, depth) {
    const ridge = state.ridge;
    const index = clamp(Math.round(x), 0, state.width);
    const top = ridge ? ridge[index] : state.height * HORIZON;
    return top + (state.height - top) * (0.12 + depth * 0.92);
  }

  function drawRain(dt) {
    const intensity = rainAmount();
    if (intensity <= 0.01 || state.reducedMotion) return;
    const { haze } = atmosphere();
    const day = daylight();
    const active = Math.round(state.drops.length * clamp(intensity, 0, 1));
    const pointerX = state.pointer.x * state.width;
    const pointerY = state.pointer.y * state.height;
    const nearTone = color(mixColor(haze, [235, 244, 244], 0.5 + state.flash * 0.4));
    const farTone = color(mixColor(haze, [190, 212, 220], 0.25));

    for (let index = 0; index < active; index += 1) {
      const drop = state.drops[index];
      const distance = Math.hypot(drop.x - pointerX, drop.y - pointerY);
      const pull = state.pointer.active ? clamp(1 - distance / 74, 0, 1) : 0;
      const speed = drop.speed * (0.55 + drop.depth * 0.75);
      drop.y += speed * dt;
      drop.x += (state.wind * speed * 0.32 + pull * 16) * dt;

      const floor = groundAt(drop.x, drop.depth);
      if (drop.y > floor || drop.x > state.width + 20) {
        if (drop.y > floor && drop.depth > 0.35 && random() < 0.5) {
          state.splashes.push({
            x: drop.x,
            y: floor,
            age: 0,
            life: 0.16 + random() * 0.16,
            depth: drop.depth,
          });
        }
        drop.y = -drop.length - random() * 40;
        drop.x = -24 + random() * (state.width + 30);
        continue;
      }

      const bend = state.wind * drop.length * 0.6 + pull * 3;
      ctx.fillStyle = drop.depth > 0.74 ? nearTone : farTone;
      ctx.globalAlpha = (0.07 + drop.depth * 0.34) * (0.5 + intensity * 0.5) * (0.55 + day * 0.45);
      const length = Math.max(1, Math.round(drop.length * (0.5 + drop.depth)));
      for (let pixel = 0; pixel < length; pixel += 1) {
        if (pixel > 0 && pixel < length - 1 && (pixel + index) % 3 === 0) continue;
        ctx.fillRect(
          Math.round(drop.x + (pixel / length) * bend),
          Math.round(drop.y + pixel),
          1,
          1,
        );
      }
    }

    state.splashes = state.splashes.filter((splash) => {
      splash.age += dt;
      const remaining = 1 - splash.age / splash.life;
      if (remaining <= 0) return false;
      const spread = 1 + splash.age * 22;
      ctx.globalAlpha = remaining * 0.5 * splash.depth;
      ctx.fillStyle = nearTone;
      ctx.fillRect(Math.round(splash.x - spread), Math.round(splash.y), 1, 1);
      ctx.fillRect(Math.round(splash.x + spread), Math.round(splash.y), 1, 1);
      ctx.fillRect(Math.round(splash.x), Math.round(splash.y - spread * 0.7), 1, 1);
      return true;
    });
    ctx.globalAlpha = 1;
  }

  /* Sheets of rain crossing the valley: the thing that actually reads as
     weather from across the room. */
  function drawRainSheets(dt) {
    const intensity = rainAmount();
    if (intensity <= 0.08) return;
    const { haze } = atmosphere();
    const hazeTone = mixColor(haze, [214, 228, 232], 0.45);
    const slant = state.wind * state.height * 0.42;

    for (const sheet of state.sheets) {
      sheet.x += (sheet.speed + state.wind * 60) * dt;
      if (sheet.x - slant > state.width + 140) {
        sheet.x = -sheet.width - 120 - random() * 120;
        sheet.width = 44 + random() * 96;
        sheet.opacity = 0.05 + random() * 0.07;
      }
      const alpha = sheet.opacity * intensity * (0.7 + 0.3 * Math.sin(state.elapsed * 0.6 + sheet.x * 0.01));
      if (alpha <= 0.006) continue;
      /* Faded in from nothing at the top, or the sheet shows a hard
         horizontal seam across the sky. */
      const top = state.height * 0.28;
      const fade = ctx.createLinearGradient(0, top, 0, state.height);
      fade.addColorStop(0, color(hazeTone, 0));
      fade.addColorStop(0.45, color(hazeTone, 1));
      fade.addColorStop(1, color(hazeTone, 1));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fade;
      ctx.beginPath();
      ctx.moveTo(sheet.x, top);
      ctx.lineTo(sheet.x + sheet.width, top);
      ctx.lineTo(sheet.x + sheet.width - slant, state.height);
      ctx.lineTo(sheet.x - slant, state.height);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ *
   * Lightning                                                          *
   * ------------------------------------------------------------------ */

  function makeBolt() {
    const candidates = state.clouds.filter((cloud) => cloud.storm > 0.5 && cloud.x > -40 && cloud.x < state.width);
    const source = candidates.length
      ? candidates[Math.floor(random() * candidates.length)]
      : { x: random() * state.width, y: state.height * 0.16, width: 60, height: 14 };

    const startX = source.x + source.width * (0.25 + random() * 0.5);
    const startY = source.y + source.height * 0.8;
    const endX = startX + (random() - 0.5) * state.width * 0.28;
    const endY = state.height * (HORIZON - 0.03 + random() * 0.08);

    let points = [
      { x: startX, y: startY },
      { x: endX, y: endY },
    ];
    for (let pass = 0; pass < 5; pass += 1) {
      const next = [points[0]];
      const jitter = (endY - startY) * 0.16 * Math.pow(0.62, pass);
      for (let index = 1; index < points.length; index += 1) {
        const a = points[index - 1];
        const b = points[index];
        next.push({
          x: (a.x + b.x) * 0.5 + (random() - 0.5) * jitter * 2.4,
          y: (a.y + b.y) * 0.5 + (random() - 0.5) * jitter * 0.3,
        });
        next.push(b);
      }
      points = next;
    }

    const branches = [];
    for (let index = 4; index < points.length - 4; index += 3) {
      if (random() > 0.22) continue;
      const origin = points[index];
      const length = 6 + random() * 26;
      const angle = (random() - 0.5) * 1.5 + Math.PI / 2;
      const fork = [origin];
      let x = origin.x;
      let y = origin.y;
      const steps = 3 + Math.floor(random() * 4);
      for (let step = 0; step < steps; step += 1) {
        x += Math.cos(angle) * (length / steps) + (random() - 0.5) * 5;
        y += Math.sin(angle) * (length / steps);
        fork.push({ x, y });
      }
      branches.push(fork);
    }

    return { points, branches, age: 0, life: 0.55 + random() * 0.3, seedOffset: random() * 6 };
  }

  function strokePolyline(points, width, style, alpha) {
    if (alpha <= 0.004) return;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(Math.round(points[0].x) + 0.5, Math.round(points[0].y) + 0.5);
    for (let index = 1; index < points.length; index += 1) {
      ctx.lineTo(Math.round(points[index].x) + 0.5, Math.round(points[index].y) + 0.5);
    }
    ctx.stroke();
  }

  function updateLightning(dt) {
    state.lightningTimer -= dt;
    const storm = state.weather.storm;
    if (storm > 0.55 && state.lightningTimer <= 0) {
      const burst = 1 + (random() < 0.35 * storm ? 1 : 0);
      for (let index = 0; index < burst; index += 1) state.bolts.push(makeBolt());
      state.lightningTimer = lerp(9, 2.4, storm) + random() * lerp(14, 5, storm);
      const strike = state.bolts[state.bolts.length - 1];
      addGust(clamp(strike.points[strike.points.length - 1].x / state.width, 0, 1), 0.62, 0.8 * storm);
    }

    let flash = 0;
    state.bolts = state.bolts.filter((bolt) => {
      bolt.age += dt;
      if (bolt.age > bolt.life) return false;
      flash = Math.max(flash, boltIntensity(bolt));
      return true;
    });
    state.flash = lerp(state.flash, flash, 0.65);
    state.groundFlash = lerp(state.groundFlash, flash * 0.85, 0.5);
  }

  /* Real strikes stutter: a hot leader, a dropout, then return strokes. */
  function boltIntensity(bolt) {
    const t = bolt.age / bolt.life;
    if (t >= 1) return 0;
    const decay = Math.pow(1 - t, 1.6);
    const stutter = 0.55 + 0.45 * Math.sin(bolt.age * 46 + bolt.seedOffset) * Math.sin(bolt.age * 17);
    return clamp(decay * (0.45 + stutter * 0.75), 0, 1);
  }

  function drawLightning() {
    if (!state.bolts.length) return;
    for (const bolt of state.bolts) {
      const intensity = boltIntensity(bolt);
      if (intensity <= 0.02) continue;
      ctx.globalCompositeOperation = "lighter";
      strokePolyline(bolt.points, 7, "rgba(96,140,220,1)", intensity * 0.1);
      strokePolyline(bolt.points, 3, "rgba(168,204,255,1)", intensity * 0.34);
      ctx.globalCompositeOperation = "source-over";
      strokePolyline(bolt.points, 1, "rgba(244,250,255,1)", intensity * 0.95);
      for (const fork of bolt.branches) {
        strokePolyline(fork, 1, "rgba(214,232,255,1)", intensity * 0.6);
      }
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  function drawFlash() {
    if (state.flash <= 0.01) return;
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = color([132, 164, 208], state.flash * 0.13);
    ctx.fillRect(0, 0, state.width, state.height);
    ctx.globalCompositeOperation = "source-over";
  }

  /* ------------------------------------------------------------------ *
   * Gusts                                                              *
   * ------------------------------------------------------------------ */

  function updateGusts(dt) {
    state.gusts = state.gusts.filter((gust) => {
      gust.age += dt;
      gust.x += (20 + state.wind * 34) * dt;
      return gust.age < gust.life && gust.x < state.width + 60;
    });
  }

  function drawGusts() {
    const { haze } = atmosphere();
    const style = color(mixColor(haze, [230, 240, 238], 0.55));
    for (const gust of state.gusts) {
      const remaining = 1 - gust.age / gust.life;
      const wave = Math.sin(gust.age * 9 + gust.phase) * 2;
      ctx.fillStyle = style;
      ctx.globalAlpha = remaining * 0.24;
      ctx.fillRect(Math.round(gust.x), Math.round(gust.y + wave), gust.length, 1);
      ctx.fillRect(
        Math.round(gust.x + gust.length + 3),
        Math.round(gust.y + wave + 2),
        Math.round(gust.length * 0.4),
        1,
      );
    }
    ctx.globalAlpha = 1;
  }

  function addGust(x, y, strength = 1) {
    for (let index = 0; index < 4; index += 1) {
      state.gusts.push({
        x: x * state.width - 24 - index * 9,
        y: y * state.height - 5 + index * 3,
        length: Math.round((10 + index * 5) * strength),
        strength,
        phase: index * 0.8,
        age: 0,
        life: 0.8 + index * 0.12,
      });
    }
  }

  /* ------------------------------------------------------------------ *
   * Living things and suspended dust                                   *
   * ------------------------------------------------------------------ */

  function drawMotes(dt) {
    const day = daylight();
    const golden = goldenAmount();
    const visibility = (0.25 + golden * 0.9) * (1 - state.weather.rain * 0.8) * (0.25 + day * 0.75);
    if (visibility <= 0.03) return;
    const tone = color(mixColor([226, 236, 232], [255, 214, 158], golden));
    ctx.fillStyle = tone;

    for (const mote of state.motes) {
      mote.x += (windAt(mote.x, mote.y) * (4 + mote.depth * 16) + 2) * dt;
      mote.y += Math.sin(state.elapsed * mote.bob + mote.phase) * dt * 4 - dt * 1.5;
      if (mote.x > state.width + 6) {
        mote.x = -6;
        mote.y = state.height * (0.42 + random() * 0.58);
      }
      if (mote.y < state.height * 0.4) mote.y = state.height * (0.9 + random() * 0.1);
      ctx.globalAlpha = visibility * (0.1 + mote.depth * 0.4) * (0.55 + 0.45 * Math.sin(state.elapsed * 2 + mote.phase));
      ctx.fillRect(Math.round(mote.x), Math.round(mote.y), mote.size, mote.size);
    }
    ctx.globalAlpha = 1;
  }

  function drawFireflies(dt) {
    const visibility = nightAmount() * (1 - clamp(state.weather.rain * 3, 0, 1)) * (1 - state.weather.storm * 0.6);
    if (visibility <= 0.04) return;
    ctx.fillStyle = "#cfe98a";
    for (const fly of state.fireflies) {
      fly.drift += dt * 0.6;
      fly.x += (Math.cos(fly.drift) * fly.speed + windAt(fly.x, fly.y) * 5) * dt;
      fly.y += Math.sin(fly.drift * 1.7) * fly.speed * 0.5 * dt;
      if (fly.x > state.width + 4) fly.x = -4;
      if (fly.x < -4) fly.x = state.width + 4;
      const pulse = Math.pow(clamp(Math.sin(state.elapsed * fly.rate + fly.phase), 0, 1), 6);
      if (pulse <= 0.02) continue;
      const x = Math.round(fly.x);
      const y = Math.round(fly.y);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = visibility * pulse * 0.22;
      ctx.fillRect(x - 1, y - 1, 3, 3);
      ctx.globalAlpha = visibility * pulse;
      ctx.fillRect(x, y, 1, 1);
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.globalAlpha = 1;
  }

  function spawnFlock() {
    const heading = random() > 0.5 ? 1 : -1;
    const size = 4 + Math.floor(random() * 6);
    const baseY = state.height * (0.12 + random() * 0.2);
    const speed = 14 + random() * 16;
    const flock = [];
    for (let index = 0; index < size; index += 1) {
      flock.push({
        offsetX: index * 5 * -heading + (random() - 0.5) * 3,
        offsetY: Math.abs(index - size * 0.5) * 2.2 + (random() - 0.5) * 2,
        flap: random() * TAU,
        rate: 7 + random() * 4,
      });
    }
    state.birds.push({
      x: heading > 0 ? -30 : state.width + 30,
      y: baseY,
      heading,
      speed,
      birds: flock,
      wave: random() * TAU,
    });
  }

  function drawBirds(dt) {
    state.birdTimer -= dt;
    const day = daylight();
    if (state.birdTimer <= 0) {
      state.birdTimer = 22 + random() * 45;
      if (day > 0.25 && state.weather.storm < 0.6 && state.birds.length < 2) spawnFlock();
    }

    if (!state.birds.length) return;
    const tone = color(mixColor([46, 58, 72], [16, 22, 34], 1 - day));
    ctx.fillStyle = tone;
    ctx.globalAlpha = 0.42 + day * 0.42;

    state.birds = state.birds.filter((flock) => {
      flock.x += flock.speed * flock.heading * dt * (1 + state.wind * 0.4);
      flock.y += Math.sin(state.elapsed * 0.4 + flock.wave) * dt * 3;
      if (flock.heading > 0 && flock.x > state.width + 60) return false;
      if (flock.heading < 0 && flock.x < -60) return false;
      for (const bird of flock.birds) {
        const x = Math.round(flock.x + bird.offsetX);
        const y = Math.round(flock.y + bird.offsetY);
        const lift = Math.sin(state.elapsed * bird.rate + bird.flap);
        const wing = lift > 0.2 ? 1 : lift < -0.2 ? -1 : 0;
        ctx.fillRect(x, y, 1, 1);
        ctx.fillRect(x - 1, y - wing, 1, 1);
        ctx.fillRect(x + 1, y - wing, 1, 1);
      }
      return true;
    });
    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ *
   * Weather machine                                                    *
   * ------------------------------------------------------------------ */

  function setWeather(name, immediate = false) {
    if (!WEATHER[name]) return false;
    const profile = WEATHER[name];
    state.weatherName = name;
    state.weatherTarget = { ...profile };
    state.weatherTimer = lerp(profile.duration[0], profile.duration[1], random());
    if (immediate) {
      for (const key of ["cloudiness", "rain", "wind", "storm", "haze"]) {
        state.weather[key] = profile[key];
      }
      state.skyTimer = 0;
    }

    const frontSize = Math.round(3 + profile.cloudiness * 8);
    for (let index = 0; index < frontSize; index += 1) {
      const cloud = makeCloud(-80 - index * (18 + random() * 25), 0.35 + random() * 0.65);
      cloud.storm = profile.storm;
      cloud.opacity = 0.48 + profile.cloudiness * 0.36;
      state.clouds.push(cloud);
    }
    return true;
  }

  function nextWeatherFront() {
    const options = TRANSITIONS[state.weatherName] || TRANSITIONS.clear;
    let choice = options[Math.floor(random() * options.length)];
    /* Valley fog only ever settles in the dark or just after dawn. */
    if (choice === "fog" && daylight() > 0.35) choice = "overcast";
    setWeather(choice);
  }

  function updateWeather(dt) {
    if (state.autoWeather) {
      state.weatherTimer -= dt;
      if (state.weatherTimer <= 0) nextWeatherFront();
    }

    const rate = 1 - Math.pow(0.985, dt * 60);
    for (const key of ["cloudiness", "rain", "wind", "storm", "haze"]) {
      const target = state.weatherTarget[key] === undefined ? 0 : state.weatherTarget[key];
      state.weather[key] = lerp(state.weather[key], target, rate * (key === "rain" ? 0.42 : 0.24));
    }

    const pointerWind = state.pointer.active ? (state.pointer.x - 0.5) * 0.22 : 0;
    const targetWind = state.manualWind === null ? state.weather.wind + pointerWind : state.manualWind;
    state.wind = lerp(state.wind, clamp(targetWind, 0.04, 1.5), 1 - Math.pow(0.97, dt * 60));

    /* A bow needs sun low behind you and rain still falling ahead. */
    const elevation = sunElevation();
    const bow =
      between(0.02, 0.1, elevation) *
      (1 - between(0.34, 0.5, elevation)) *
      between(0.04, 0.2, state.weather.rain) *
      (1 - between(0.7, 0.95, state.weather.cloudiness));
    state.rainbow = lerp(state.rainbow, bow, dt * 0.9);

    /* Decide once per night whether the sky puts on a show. */
    if (state.lastHour > 19 && state.time < state.lastHour) state.auroraNight = false;
    if (state.lastHour < 20.4 && state.time >= 20.4) state.auroraNight = random() < 0.4;
    state.lastHour = state.time;
    const auroraTarget = state.auroraNight
      ? nightAmount() * clamp(1 - state.weather.cloudiness * 1.5, 0, 1)
      : 0;
    /* On the first tick everything snaps to its steady state, so a page
       opened at night starts under an aurora instead of fading one up. */
    if (!state.settled) {
      state.settled = true;
      state.auroraSettled = auroraTarget;
      state.rainbow = bow;
    }
    state.auroraSettled = lerp(state.auroraSettled, auroraTarget, dt * 0.9);

    state.moonPhase = (state.moonPhase + dt / (state.secondsPerDay * 29.5)) % 1;
  }

  /* ------------------------------------------------------------------ *
   * Post                                                               *
   * ------------------------------------------------------------------ */

  function drawPost(dt) {
    const { haze } = atmosphere();
    const day = daylight();

    /* Atmospheric lift: distant air is never truly black. */
    const lift = 0.03 + state.weather.haze * 0.05 + state.weather.rain * 0.03;
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = color(mixColor(haze, [40, 52, 62], 0.5), lift);
    ctx.fillRect(0, 0, state.width, state.height);
    ctx.globalCompositeOperation = "source-over";

    /* Grade toward the mood of the current front. */
    const grade = mixColor(
      mixColor([255, 236, 208], [176, 196, 210], state.weather.cloudiness),
      [96, 116, 140],
      state.weather.storm * 0.6,
    );
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = color(grade, 0.1 + state.weather.storm * 0.07);
    ctx.fillRect(0, 0, state.width, state.height);
    ctx.globalCompositeOperation = "source-over";

    /* Vignette. */
    const vignette = ctx.createRadialGradient(
      state.width * 0.5,
      state.height * 0.46,
      state.height * 0.18,
      state.width * 0.5,
      state.height * 0.5,
      state.height * 0.92,
    );
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, color([6, 12, 22], 0.34 + (1 - day) * 0.12));
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, state.width, state.height);

    /* Film grain, resampled a few times a second so it does not strobe. */
    if (state.grainPattern) {
      state.grainTimer -= dt;
      if (state.grainTimer <= 0) {
        state.grainTimer = 0.11;
        state.grainX = Math.floor(random() * 64);
        state.grainY = Math.floor(random() * 64);
      }
      ctx.save();
      ctx.globalCompositeOperation = "overlay";
      ctx.globalAlpha = 0.05;
      ctx.translate(-state.grainX, -state.grainY);
      ctx.fillStyle = state.grainPattern;
      ctx.fillRect(0, 0, state.width + 64, state.height + 64);
      ctx.restore();
    }

    /* Cheap threshold bloom: squaring the downsample keeps highlights
       and drops everything else, then it is blurred back up. */
    const gw = glowCanvas.width;
    const gh = glowCanvas.height;
    state.glowTimer -= dt;
    if (state.glowTimer <= 0) {
      state.glowTimer = 0.2;
      glowCtx.globalCompositeOperation = "copy";
      glowCtx.imageSmoothingEnabled = true;
      glowCtx.drawImage(world, 0, 0, gw, gh);
      glowCtx.globalCompositeOperation = "multiply";
      glowCtx.drawImage(glowCanvas, 0, 0);
      glowCtx.globalCompositeOperation = "source-over";
    }

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.24 + state.flash * 0.12;
    ctx.drawImage(glowCanvas, 0, 0, state.width, state.height);
    ctx.restore();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /* ------------------------------------------------------------------ *
   * Frame                                                              *
   * ------------------------------------------------------------------ */

  function render(timestamp) {
    if (!state.running) return;
    const frameInterval = state.reducedMotion ? 1000 : FRAME_INTERVAL;
    if (state.lastPaint && timestamp - state.lastPaint < frameInterval) {
      requestAnimationFrame(render);
      return;
    }
    state.lastPaint = timestamp;
    const rawDt = Math.min((timestamp - state.lastTime) / 1000 || 0, 0.05);
    const dt = state.reducedMotion ? 0 : rawDt;
    state.lastTime = timestamp;
    state.elapsed += dt;

    if (!state.timePaused && !state.reducedMotion) {
      state.time = (state.time + (24 / state.secondsPerDay) * dt) % 24;
    }

    state.skyTimer -= rawDt;
    if (state.skyTimer <= 0) {
      state.skyTimer = 0.75;
      buildSky();
    }

    updateWeather(dt);
    updateClouds(dt);
    updateCirrus(dt);
    updateStream(dt);
    updateWater(dt);
    updateGusts(dt);
    updateLightning(dt);

    const targetCameraX = state.pointer.active ? (state.pointer.x - 0.5) * 2 : 0;
    const targetCameraY = state.pointer.active ? (state.pointer.y - 0.5) * 2 : 0;
    state.camera.x = lerp(state.camera.x, targetCameraX, 0.02);
    state.camera.y = lerp(state.camera.y, targetCameraY, 0.02);
    updateGeometry();

    drawSky();
    drawAurora(rawDt);
    drawStars(dt);
    drawCelestials();
    drawCirrus();
    drawOvercastDeck();
    drawCloudBank();
    drawRainbow();
    drawClouds();
    drawGodRays();
    drawBirds(dt);
    drawLightning();

    drawRidges();
    drawTerrain();
    drawMist();
    drawStream();
    drawPuddles(dt);
    drawGrass();
    drawTrees();
    drawFogBank();
    drawMotes(dt);
    drawFireflies(dt);
    drawRain(dt);
    drawRainSheets(dt);
    drawFringe();
    drawGusts();
    drawFlash();
    drawPost(rawDt);

    display.drawImage(world, 0, 0, canvas.width, canvas.height);
    /* Revealed once there is a real frame on screen, not on image load:
       the scene is worth showing even if the plate never arrives. */
    if (!state.revealed) {
      state.revealed = true;
      canvas.classList.add("ready");
    }
    requestAnimationFrame(render);
  }

  /* ------------------------------------------------------------------ *
   * Input, API, boot                                                   *
   * ------------------------------------------------------------------ */

  function updatePointer(event) {
    state.pointer.x = clamp(event.clientX / innerWidth, 0, 1);
    state.pointer.y = clamp(event.clientY / innerHeight, 0, 1);
    state.pointer.active = true;
  }

  addEventListener("resize", resize);
  addEventListener("pointermove", updatePointer, { passive: true });
  addEventListener("pointerout", (event) => {
    if (!event.relatedTarget) state.pointer.active = false;
  });
  addEventListener("pointerdown", (event) => {
    updatePointer(event);
    addGust(state.pointer.x, state.pointer.y, 1.25);
  });
  function updateRunState() {
    const shouldRun = state.enabled && !document.hidden && document.hasFocus();
    if (state.running === shouldRun) return;
    state.running = shouldRun;
    if (shouldRun) {
      state.lastTime = performance.now();
      state.lastPaint = 0;
      requestAnimationFrame(render);
    }
  }

  document.addEventListener("visibilitychange", updateRunState);
  addEventListener("focus", updateRunState);
  addEventListener("blur", updateRunState);

  window.windscape = {
    setEnabled(enabled = true) {
      state.enabled = Boolean(enabled);
      loadArtwork();
      updateRunState();
    },
    setTime(hour) {
      state.time = ((Number(hour) % 24) + 24) % 24;
      state.lastHour = state.time;
      state.skyTimer = 0;
    },
    pauseTime(paused = true) {
      state.timePaused = Boolean(paused);
    },
    setCycleDuration(seconds) {
      state.secondsPerDay = clamp(Number(seconds) || 240, 30, 86400);
    },
    setWeather(name, immediate = false) {
      /* Only hand over control if the name was actually understood —
         a typo should not silently freeze the weather machine. */
      if (!WEATHER[name]) return false;
      state.autoWeather = false;
      return setWeather(name, immediate);
    },
    setAutoWeather(enabled = true) {
      state.autoWeather = Boolean(enabled);
      if (enabled) state.weatherTimer = Math.min(state.weatherTimer, 8);
    },
    setWind(value) {
      state.manualWind = value === null ? null : clamp(Number(value) || 0, 0, 1.5);
    },
    setRain(value) {
      if (value === null) state.manualRain = null;
      else state.manualRain = clamp(typeof value === "boolean" ? Number(value) : Number(value) || 0, 0, 1);
    },
    setAurora(enabled = true) {
      state.auroraNight = Boolean(enabled);
    },
    setMoonPhase(value) {
      state.moonPhase = ((Number(value) || 0) % 1 + 1) % 1;
    },
    gust(x = 0.5, y = 0.5, strength = 1) {
      addGust(clamp(x, 0, 1), clamp(y, 0, 1), clamp(strength, 0.25, 3));
    },
    strike() {
      state.bolts.push(makeBolt());
    },
    weatherNames() {
      return Object.keys(WEATHER);
    },
    getState() {
      const { sky } = atmosphere();
      return {
        time: state.time,
        weather: state.weatherName,
        wind: state.wind,
        rain: rainAmount(),
        cloudiness: state.weather.cloudiness,
        accumulation: state.accumulation,
        autoWeather: state.autoWeather,
        sunElevation: sunElevation(),
        daylight: daylight(),
        night: nightAmount(),
        golden: goldenAmount(),
        sky,
        aurora: state.auroraSettled,
        rainbow: state.rainbow,
        moonPhase: state.moonPhase,
        targetFps: state.running ? state.reducedMotion ? 1 : Math.round(1000 / FRAME_INTERVAL) : 0,
      };
    },
  };

  artwork.addEventListener("load", () => {
    state.ready = true;
  });
  /* Visitors who keep the scene off never download the painting. */
  function loadArtwork() {
    if (state.enabled && !artwork.src) artwork.src = "assets/windswept-foothills.webp";
  }
  loadArtwork();

  const preview = new URLSearchParams(location.search);
  if (preview.has("time")) state.time = ((Number(preview.get("time")) % 24) + 24) % 24;
  if (preview.has("cycle")) state.secondsPerDay = clamp(Number(preview.get("cycle")) || 240, 30, 86400);
  state.lastHour = state.time;
  resize();
  if (WEATHER[preview.get("weather")]) setWeather(preview.get("weather"), true);
  if (preview.get("aurora") === "1") state.auroraNight = true;
  buildSky();
  state.running = state.enabled && !document.hidden && document.hasFocus();
  if (state.running) requestAnimationFrame(render);
})();
