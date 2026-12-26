(() => {
  'use strict';

  const STORAGE_KEY = 'silicon_lab_vgpu_v6';

  // Realistic GPU Progression Tables (1996 -> Modern Flagship)
  const VRAM_SPECS = [
    { label: '2 MB EDO',    res: 32,  mult: 1,  baseBus: 32,  chips: 2  },
    { label: '8 MB SDRAM',  res: 48,  mult: 1,  baseBus: 64,  chips: 4  },
    { label: '32 MB DDR',   res: 64,  mult: 2,  baseBus: 64,  chips: 4  },
    { label: '128 MB GDDR2',res: 80,  mult: 2,  baseBus: 128, chips: 8  },
    { label: '512 MB GDDR3',res: 96,  mult: 2,  baseBus: 128, chips: 8  },
    { label: '2 GB GDDR5',  res: 112, mult: 4,  baseBus: 256, chips: 8  },
    { label: '8 GB GDDR6',  res: 128, mult: 8,  baseBus: 256, chips: 8  },
    { label: '24 GB GDDR6X',res: 160, mult: 10, baseBus: 384, chips: 12 }
  ];

  const SM_COUNTS = [1, 2, 4, 6, 8, 12, 16, 20, 24, 28, 32];
  const SHADER_COUNTS = [0, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096];
  const NODES_NM = [350, 250, 180, 130, 90, 65, 40, 28, 14, 7, 4];
  const NODES_VOLT = [3.50, 3.30, 2.50, 1.80, 1.40, 1.25, 1.15, 1.08, 1.02, 0.98, 0.95];
  const L2_LABELS = ['64K', '128K', '256K', '512K', '1M', '2M', '4M', '8M', '16M', '32M', '64M'];

  const UPGRADES = [
    {
      id: 'clock',
      name: 'Core/Mem PLL',
      desc: '+13% Core, +10% Mem clk',
      color: '#5ec276',
      baseCost: 1.50,
      scale: 1.32,
      max: 34
    },
    {
      id: 'cooling',
      name: 'Thermal Solution',
      desc: 'Fins, heatpipes & fans',
      color: '#d49b4b',
      baseCost: 2.00,
      scale: 1.38,
      max: 20
    },
    {
      id: 'vrm',
      name: 'VRM & Power Rail',
      desc: 'Phases, +5% OC & aux pin',
      color: '#4c80c8',
      baseCost: 3.00,
      scale: 1.48,
      max: 11
    },
    {
      id: 'bus',
      name: 'Mem Bus & L2',
      desc: 'Wider bus & bigger L2',
      color: '#9c78c8',
      baseCost: 3.80,
      scale: 1.58,
      max: 10
    },
    {
      id: 'vram',
      name: 'VRAM Standard',
      desc: 'EDO -> GDDR6X & resolution',
      color: '#50a8a0',
      baseCost: 5.50,
      scale: 2.30,
      max: 7
    },
    {
      id: 'pipeline',
      name: 'vBIOS & IPC / TMU',
      desc: '+16% raster, hash & TMUs',
      color: '#c87850',
      baseCost: 4.20,
      scale: 1.50,
      max: 14
    },
    {
      id: 'cores',
      name: 'SM / Compute Units',
      desc: 'Parallel clusters & ROPs',
      color: '#46a046',
      baseCost: 6.00,
      scale: 1.95,
      max: 10
    },
    {
      id: 'shaders',
      name: 'Shader Processors',
      desc: '3D lighting, tex & FP32',
      color: '#2c6ec8',
      baseCost: 7.50,
      scale: 1.92,
      max: 11
    },
    {
      id: 'node',
      name: 'Lithography Node',
      desc: '350nm -> 4nm efficiency',
      color: '#d8a828',
      baseCost: 10.00,
      scale: 2.10,
      max: 10
    }
  ];

  function createDefaultState() {
    return {
      credits: 0,
      blocks: 0,
      shares: 0,
      benchProgress: 0,
      mode: 'compute',
      overclock: 1.0,
      fanManualMax: false,
      temp: 42.0,
      peakTemp: 42.0,
      soundEnabled: true,
      levels: {
        clock: 0,
        cooling: 0,
        vrm: 0,
        bus: 0,
        vram: 0,
        pipeline: 0,
        cores: 0,
        shaders: 0,
        node: 0
      }
    };
  }

  let state = loadState();

  function loadState() {
    const def = createDefaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw);
      return {
        ...def,
        ...parsed,
        levels: {
          ...def.levels,
          ...(parsed.levels || {})
        }
      };
    } catch {
      return def;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  // Procedural Retro Web Audio + GPU Rig Ambient Engine
  const SoundEngine = (() => {
    let audioCtx = null;
    let unlocked = false;
    let lastTickAt = 0;
    let lastAlarmAt = 0;

    let ambientReady = false;
    let ambientMaster = null;
    let fanFilter = null;
    let fanGain = null;
    let rumbleGain = null;
    let motorOsc = null;
    let motorGain = null;
    let whineOsc = null;
    let whineGain = null;

    function ensureCtx() {
      if (!state.soundEnabled) return null;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!audioCtx) {
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      if (!ambientReady && unlocked) {
        initAmbient(audioCtx);
      }
      return audioCtx;
    }

    function initAmbient(ac) {
      if (ambientReady) return;
      ambientReady = true;

      const sampleRate = ac.sampleRate;
      const len = sampleRate * 3;
      const fadeLen = Math.min(4096, Math.floor(len / 8));
      const rawLen = len + fadeLen;
      const raw = new Float32Array(rawLen);

      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < rawLen; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.0990460;
        b1 = 0.96300 * b1 + white * 0.2965164;
        b2 = 0.57000 * b2 + white * 1.0526913;
        raw[i] = (b0 + b1 + b2 + white * 0.1848) * 0.11;
      }

      // Seamless loop crossfade
      const buffer = ac.createBuffer(1, len, sampleRate);
      const data = buffer.getChannelData(0);
      data.set(raw.subarray(0, len));
      for (let i = 0; i < fadeLen; i++) {
        const t = i / fadeLen;
        data[i] = raw[i] * t + raw[len + i] * (1 - t);
      }

      ambientMaster = ac.createGain();
      ambientMaster.gain.setValueAtTime(0.0, ac.currentTime);
      ambientMaster.connect(ac.destination);

      const noiseSrc = ac.createBufferSource();
      noiseSrc.buffer = buffer;
      noiseSrc.loop = true;

      fanFilter = ac.createBiquadFilter();
      fanFilter.type = 'bandpass';
      fanFilter.frequency.setValueAtTime(320, ac.currentTime);
      fanFilter.Q.setValueAtTime(0.95, ac.currentTime);

      fanGain = ac.createGain();
      fanGain.gain.setValueAtTime(0.05, ac.currentTime);

      noiseSrc.connect(fanFilter);
      fanFilter.connect(fanGain);
      fanGain.connect(ambientMaster);

      const rumbleFilter = ac.createBiquadFilter();
      rumbleFilter.type = 'lowpass';
      rumbleFilter.frequency.setValueAtTime(160, ac.currentTime);

      rumbleGain = ac.createGain();
      rumbleGain.gain.setValueAtTime(0.04, ac.currentTime);

      noiseSrc.connect(rumbleFilter);
      rumbleFilter.connect(rumbleGain);
      rumbleGain.connect(ambientMaster);

      motorOsc = ac.createOscillator();
      motorOsc.type = 'triangle';
      motorOsc.frequency.setValueAtTime(58, ac.currentTime);

      const motorFilter = ac.createBiquadFilter();
      motorFilter.type = 'lowpass';
      motorFilter.frequency.setValueAtTime(210, ac.currentTime);

      motorGain = ac.createGain();
      motorGain.gain.setValueAtTime(0.02, ac.currentTime);

      motorOsc.connect(motorFilter);
      motorFilter.connect(motorGain);
      motorGain.connect(ambientMaster);

      whineOsc = ac.createOscillator();
      whineOsc.type = 'sine';
      whineOsc.frequency.setValueAtTime(1850, ac.currentTime);

      whineGain = ac.createGain();
      whineGain.gain.setValueAtTime(0.001, ac.currentTime);

      whineOsc.connect(whineGain);
      whineGain.connect(ambientMaster);

      noiseSrc.start();
      motorOsc.start();
      whineOsc.start();
    }

    function unlock() {
      unlocked = true;
      if (state.soundEnabled) {
        ensureCtx();
      }
    }

    function updateAmbient(m, mode, overclock) {
      if (!unlocked) return;
      if (!state.soundEnabled || document.hidden) {
        if (ambientMaster && audioCtx) {
          ambientMaster.gain.setTargetAtTime(0.0, audioCtx.currentTime, 0.05);
        }
        return;
      }

      const ac = ensureCtx();
      if (!ac || !ambientReady) return;

      const t = ac.currentTime;
      const rpmNorm = Math.max(0, Math.min(1, (m.fanRpm - 1000) / 3600));
      const loadNorm = Math.max(0, Math.min(1, (m.watts - 12) / 350));
      const ocBoost = Math.max(0, overclock - 0.9);

      ambientMaster.gain.setTargetAtTime(1.0, t, 0.15);

      fanFilter.frequency.setTargetAtTime(240 + rpmNorm * 820, t, 0.1);
      fanGain.gain.setTargetAtTime(0.04 + rpmNorm * 0.12, t, 0.1);
      rumbleGain.gain.setTargetAtTime(0.025 + rpmNorm * 0.06, t, 0.1);

      motorOsc.frequency.setTargetAtTime(48 + rpmNorm * 95, t, 0.1);
      motorGain.gain.setTargetAtTime(0.012 + rpmNorm * 0.03, t, 0.1);

      const baseWhine = mode === 'compute' ? 1480 : 2120;
      whineOsc.frequency.setTargetAtTime(baseWhine + overclock * 360 + loadNorm * 300, t, 0.1);
      whineGain.gain.setTargetAtTime(0.0008 + ocBoost * 0.006 + loadNorm * 0.003, t, 0.1);
    }

    function muteAmbientImmediate() {
      if (ambientMaster && audioCtx) {
        ambientMaster.gain.setTargetAtTime(0.0, audioCtx.currentTime, 0.04);
      }
    }

    function tone(freq, duration, type, gainVal, delay = 0, endFreq = null) {
      unlocked = true;
      const ac = ensureCtx();
      if (!ac) return;
      const t = ac.currentTime + delay;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + duration);
      }
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(gainVal, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t);
      osc.stop(t + duration + 0.01);
    }

    return {
      unlock,
      updateAmbient,
      muteAmbientImmediate,
      click() {
        tone(950, 0.024, 'square', 0.028, 0, 420);
      },
      pulse() {
        tone(680, 0.035, 'triangle', 0.03, 0, 1280);
      },
      sliderTick() {
        const now = performance.now();
        if (now - lastTickAt < 55) return;
        lastTickAt = now;
        tone(1250, 0.015, 'triangle', 0.018, 0, 800);
      },
      upgrade() {
        tone(523.25, 0.055, 'square', 0.03, 0);
        tone(783.99, 0.085, 'square', 0.03, 0.055);
      },
      block() {
        tone(587.33, 0.045, 'triangle', 0.038, 0);
        tone(739.99, 0.045, 'triangle', 0.038, 0.045);
        tone(987.77, 0.09, 'triangle', 0.04, 0.09);
      },
      alarm() {
        const now = performance.now();
        if (now - lastAlarmAt < 4500) return;
        lastAlarmAt = now;
        tone(880, 0.07, 'square', 0.026, 0);
        tone(660, 0.09, 'square', 0.026, 0.085);
      },
      reset() {
        tone(440, 0.14, 'sawtooth', 0.03, 0, 110);
      }
    };
  })();

  window.addEventListener('pointerdown', () => SoundEngine.unlock(), { once: true });
  window.addEventListener('keydown', () => SoundEngine.unlock(), { once: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) SoundEngine.muteAmbientImmediate();
  });

  // DOM References
  const el = {
    portraitBanner: document.getElementById('portraitBanner'),
    btnPortraitFs: document.getElementById('btnPortraitFs'),
    btnPortraitDismiss: document.getElementById('btnPortraitDismiss'),

    hdrCredits: document.getElementById('hdrCredits'),
    hdrRate: document.getElementById('hdrRate'),
    hdrBlocks: document.getElementById('hdrBlocks'),
    hdrEra: document.getElementById('hdrEra'),
    btnFanMode: document.getElementById('btnFanMode'),
    btnSound: document.getElementById('btnSound'),
    btnFullscreen: document.getElementById('btnFullscreen'),
    btnReset: document.getElementById('btnReset'),

    gpuzName: document.getElementById('gpuzName'),
    gpuzInterface: document.getElementById('gpuzInterface'),
    telTemp: document.getElementById('telTemp'),
    telVolt: document.getElementById('telVolt'),
    telPower: document.getElementById('telPower'),
    telCoreClk: document.getElementById('telCoreClk'),
    telMemClk: document.getElementById('telMemClk'),
    telFan: document.getElementById('telFan'),
    telCores: document.getElementById('telCores'),
    telShaders: document.getElementById('telShaders'),
    telRopsTmus: document.getElementById('telRopsTmus'),
    telVram: document.getElementById('telVram'),
    telBus: document.getElementById('telBus'),
    telBw: document.getElementById('telBw'),
    telFill: document.getElementById('telFill'),
    telTrans: document.getElementById('telTrans'),
    telNode: document.getElementById('telNode'),

    gpuStage: document.getElementById('gpuStage'),
    pcbRevisionBadge: document.getElementById('pcbRevisionBadge'),
    pcbStopA: document.getElementById('pcbStopA'),
    pcbStopB: document.getElementById('pcbStopB'),
    pcbBoard: document.getElementById('pcbBoard'),
    pcbInnerBorder: document.getElementById('pcbInnerBorder'),
    pcbSilkscreen: document.getElementById('pcbSilkscreen'),
    svgBackplate: document.getElementById('svgBackplate'),
    svgPorts: document.getElementById('svgPorts'),
    svgRgbBar: document.getElementById('svgRgbBar'),
    svgEdgeConnector: document.getElementById('svgEdgeConnector'),
    svgTraces: document.getElementById('svgTraces'),
    svgPulse: document.getElementById('svgPulse'),
    svgAuxPower: document.getElementById('svgAuxPower'),
    svgHeatsink: document.getElementById('svgHeatsink'),
    svgVrm: document.getElementById('svgVrm'),
    svgVram: document.getElementById('svgVram'),
    svgCores: document.getElementById('svgCores'),
    svgShaders: document.getElementById('svgShaders'),
    svgFans: document.getElementById('svgFans'),
    dieThermalGlow: document.getElementById('dieThermalGlow'),
    pcbLed: document.getElementById('pcbLed'),

    svgThermalPath: document.getElementById('svgThermalPath'),
    svgThermalArea: document.getElementById('svgThermalArea'),
    thermalPeak: document.getElementById('thermalPeak'),
    ocSlider: document.getElementById('ocSlider'),
    ocVal: document.getElementById('ocVal'),
    ocMaxLabel: document.getElementById('ocMaxLabel'),
    statusAlert: document.getElementById('statusAlert'),
    btnPulse: document.getElementById('btnPulse'),

    vramCanvas: document.getElementById('vramCanvas'),
    renderStageBadge: document.getElementById('renderStageBadge'),
    canvasResLabel: document.getElementById('canvasResLabel'),
    canvasFpsLabel: document.getElementById('canvasFpsLabel'),
    canvasStatusBadge: document.getElementById('canvasStatusBadge'),
    btnModeCompute: document.getElementById('btnModeCompute'),
    btnModeRender: document.getElementById('btnModeRender'),
    progressTitle: document.getElementById('progressTitle'),
    progressText: document.getElementById('progressText'),
    progressBar: document.getElementById('progressBar'),
    rateLabel: document.getElementById('rateLabel'),
    rateVal: document.getElementById('rateVal'),
    rewardVal: document.getElementById('rewardVal'),
    workloadNote: document.getElementById('workloadNote'),

    rdSummary: document.getElementById('rdSummary'),
    upgradesGrid: document.getElementById('upgradesGrid'),
    sbStatus: document.getElementById('sbStatus'),
    sbFps: document.getElementById('sbFps')
  };

  // Virtual Framebuffer Engine
  const ctx = el.vramCanvas.getContext('2d', { alpha: false });
  let curRes = 0;
  let vram = null;
  let backBuffer = null;
  let zBuffer = null;
  let imageData = null;
  let buf32 = null;

  let rasterRow = 0;
  let rasterAcc = 0;
  let frameFlipAcc = 0;
  let hasInitialBackFrame = false;
  const coreCursors = new Array(32).fill(0);

  function resizeVram(res) {
    if (curRes === res) return;
    curRes = res;
    el.vramCanvas.width = res;
    el.vramCanvas.height = res;
    vram = new Uint32Array(res * res);
    backBuffer = new Uint32Array(res * res);
    zBuffer = new Float32Array(res * res);
    imageData = ctx.createImageData(res, res);
    buf32 = new Uint32Array(imageData.data.buffer);

    rasterRow = 0;
    rasterAcc = 0;
    hasInitialBackFrame = false;
    const total = res * res;
    for (let i = 0; i < coreCursors.length; i++) {
      coreCursors[i] = Math.floor((total / coreCursors.length) * i) % total;
    }
    el.canvasResLabel.textContent = `${res}×${res}`;
  }

  function packColor(r, g, b) {
    return (255 << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
  }

  function getMaxOverclock() {
    return 1.30 + state.levels.vrm * 0.05;
  }

  function getUpgradeCost(u) {
    const lv = state.levels[u.id];
    return u.baseCost * Math.pow(u.scale, lv);
  }

  // Realistic GPU Architecture & Physics Model
  function computeMetrics(lvOverride = null, ocOverride = null) {
    const lv = lvOverride || state.levels;
    const oc = ocOverride !== null ? ocOverride : state.overclock;
    const maxOc = 1.30 + lv.vrm * 0.05;
    const clampedOc = Math.min(maxOc, oc);

    let throttle = 1.0;
    if (lvOverride === null && state.temp > 92.0) {
      throttle = Math.max(0.28, 1.0 - (state.temp - 92.0) * 0.075);
    }

    // Real MHz clocks: 50 MHz -> ~3190 MHz
    const coreClockMHz = 50 * Math.pow(1.13, lv.clock) * clampedOc * throttle;
    const vramSpec = VRAM_SPECS[lv.vram];
    const baseMemMHz = 60 * Math.pow(1.10, lv.clock) * (1 + lv.bus * 0.04) * clampedOc * (0.85 + 0.15 * throttle);
    const effMemMHz = baseMemMHz * vramSpec.mult;

    // Bus & Bandwidth (Real MB/s -> GB/s)
    const busBits = Math.min(512, vramSpec.baseBus + lv.bus * 16);
    const bandwidthGBs = (effMemMHz * (busBits / 8)) / 1000;

    // Execution Units
    const smCount = SM_COUNTS[lv.cores];
    const shaderCount = SHADER_COUNTS[lv.shaders];
    const rops = Math.max(1, smCount * 2 + lv.pipeline * 2 - 1);
    const tmus = Math.max(1, smCount * 2 + lv.pipeline * 4 + Math.floor(shaderCount / 32));
    const fillrateMPs = coreClockMHz * rops; // MPixel/s

    // Multipliers
    const ipcMult = 1 + lv.pipeline * 0.16;
    const busMult = 1 + lv.bus * 0.14;
    const shaderFactor = 1 + Math.pow(shaderCount, 0.55) * 0.18;
    const computePower = (coreClockMHz / 50) * (0.65 + smCount * 0.35) * shaderFactor * ipcMult * busMult;

    // 3D Real Framebuffer FPS
    const res = vramSpec.res;
    const pixelCost = res * res * (shaderCount > 0 ? 0.55 : 0.25);
    const rasterPower = (coreClockMHz * 1.4) * (1 + rops * 0.45) * (1 + tmus * 0.12) * busMult;
    const realFps = Math.min(60.0, Math.max(0.8, (rasterPower / pixelCost) * 14.5));

    // Workload Progress & Rewards
    const targetShares = Math.round(120 * Math.pow(computePower, 0.72));
    const targetBench = Math.round(110 * Math.pow(computePower, 0.72));

    const sharesPerSec = 15.0 * Math.pow(computePower, 0.72) * throttle;
    const benchPerSec = 14.5 * Math.pow(computePower, 0.72) * (shaderCount === 0 ? 0.85 : 1.08) * throttle;

    const archRewardMult = Math.pow(1.22, lv.vram) * Math.pow(1.20, lv.node) * (1 + lv.shaders * 0.12);
    const blockReward = 1.50 * Math.pow(computePower, 0.56) * archRewardMult;
    const benchReward = blockReward * (shaderCount === 0 ? 0.80 : 1.10);

    // Realistic TDP & Cooling Conductance
    const rawPower =
      12.0 *
      Math.pow(1.055, lv.clock) *
      (0.70 + 0.12 * smCount + 0.045 * Math.sqrt(shaderCount)) *
      Math.pow(clampedOc, 2.05) *
      Math.pow(0.90, lv.node) *
      Math.pow(0.96, lv.vrm);

    const watts = rawPower * (0.68 + 0.32 * throttle);

    // Thermal Conductance (W / °C above 26°C ambient)
    const coolingBase = 0.44 * Math.pow(1.165, lv.cooling);
    const fanBoost = state.fanManualMax ? 1.24 : 1.0;
    const coolingCoeff = coolingBase * fanBoost;

    const tempRatio = Math.min(1, Math.max(0.18, (state.temp - 28) / 62));
    const fanPct = state.fanManualMax ? 100 : Math.round(28 + tempRatio * 72);
    const maxRpm = 2400 + lv.cooling * 95;
    const fanRpm = Math.round(maxRpm * (fanPct / 100));

    const voltage = NODES_VOLT[lv.node] * (0.93 + clampedOc * 0.07);
    const transistorsM = (3.5 + smCount * 65 + shaderCount * 8.5 + lv.vram * 120 + lv.bus * 40) * (1 + lv.node * 0.28);

    return {
      maxOc,
      clampedOc,
      throttle,
      coreClockMHz,
      baseMemMHz,
      effMemMHz,
      vramSpec,
      busBits,
      l2Label: L2_LABELS[lv.bus],
      bandwidthGBs,
      smCount,
      shaderCount,
      rops,
      tmus,
      fillrateMPs,
      computePower,
      realFps,
      targetShares,
      targetBench,
      sharesPerSec,
      benchPerSec,
      blockReward,
      benchReward,
      coolingCoeff,
      watts,
      fanPct,
      fanRpm,
      voltage,
      transistorsM,
      res,
      nodeNm: NODES_NM[lv.node]
    };
  }

  function formatClockMHz(mhz) {
    if (mhz >= 1000) return `${(mhz / 1000).toFixed(2)} GHz`;
    return `${Math.round(mhz)} MHz`;
  }

  function formatBandwidth(gbs) {
    if (gbs >= 1000) return `${(gbs / 1000).toFixed(2)} TB/s`;
    if (gbs >= 1) return `${gbs.toFixed(1)} GB/s`;
    return `${Math.round(gbs * 1000)} MB/s`;
  }

  function formatFillrate(mps) {
    if (mps >= 1000) return `${(mps / 1000).toFixed(1)} GP/s`;
    return `${Math.round(mps)} MP/s`;
  }

  function formatCompact(val, unit = '') {
    if (val >= 1e9) return `${(val / 1e9).toFixed(2)}G${unit}`;
    if (val >= 1e6) return `${(val / 1e6).toFixed(2)}M${unit}`;
    if (val >= 1e3) return `${(val / 1e3).toFixed(2)}k${unit}`;
    return `${val.toFixed(2)}${unit}`;
  }

  function getGpuEraInfo() {
    const lv = state.levels;
    const total = Object.values(lv).reduce((a, b) => a + b, 0);
    const nm = NODES_NM[lv.node];
    if (total < 6) {
      return {
        name: `SL-${nm} Proto`,
        era: 'GEN 1 // FIXED-FUNC',
        iface: 'AGP 1X',
        rev: 'REV 1.0 // GREEN PCB',
        eraTier: 1
      };
    }
    if (total < 18) {
      return {
        name: `SL-${nm} Veloce`,
        era: 'GEN 2 // SHADER 2.0',
        iface: 'AGP 8X',
        rev: 'REV 2.1 // TURBO PCB',
        eraTier: 2
      };
    }
    if (total < 38) {
      return {
        name: `SL-${nm} Super`,
        era: 'GEN 3 // UNIFIED',
        iface: 'PCIe 2.0 x16',
        rev: 'REV 3.4 // DUAL-SLOT',
        eraTier: 3
      };
    }
    if (total < 65) {
      return {
        name: `SL-${nm} Ultra`,
        era: 'GEN 4 // COMPUTE PRO',
        iface: 'PCIe 4.0 x16',
        rev: 'REV 4.0 // OBSIDIAN',
        eraTier: 4
      };
    }
    return {
      name: `SL-${nm} Titan RTX`,
      era: 'GEN 5 // FLAGSHIP',
      iface: 'PCIe 5.0 x16',
      rev: 'REV 5.0 // TITAN EDITION',
      eraTier: 5
    };
  }

  function getUpgradeDeltaText(id, mNow) {
    const lv = state.levels[id];
    const u = UPGRADES.find((item) => item.id === id);
    if (lv >= u.max) return 'MAX SPECIFICATION REACHED';
    const nextLevels = { ...state.levels, [id]: lv + 1 };
    const mNext = computeMetrics(nextLevels, state.overclock);

    switch (id) {
      case 'clock':
        return `${formatClockMHz(mNow.coreClockMHz)} -> ${formatClockMHz(mNext.coreClockMHz)}`;
      case 'cooling':
        return `${mNow.coolingCoeff.toFixed(2)} -> ${mNext.coolingCoeff.toFixed(2)} W/°C`;
      case 'vrm':
        return `OC Cap ${Math.round(mNow.maxOc * 100)}% -> ${Math.round(mNext.maxOc * 100)}%`;
      case 'bus':
        return `${mNow.busBits}b/${mNow.l2Label} -> ${mNext.busBits}b/${mNext.l2Label}`;
      case 'vram':
        return `${mNow.vramSpec.label} -> ${mNext.vramSpec.label}`;
      case 'pipeline':
        return `TMU ${mNow.tmus} -> ${mNext.tmus} (+16% IPC)`;
      case 'cores':
        return `${mNow.smCount} SM -> ${mNext.smCount} SM (ROPs ${mNext.rops})`;
      case 'shaders':
        return `${mNow.shaderCount} -> ${mNext.shaderCount} FP32`;
      case 'node':
        return `${mNow.nodeNm}nm (${mNow.voltage.toFixed(2)}V) -> ${mNext.nodeNm}nm`;
      default:
        return '';
    }
  }

  // Upgrade Buttons Setup
  const upgButtons = {};

  function buildUpgradeButtons() {
    el.upgradesGrid.innerHTML = '';
    for (const u of UPGRADES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'win-btn upg-btn';
      btn.innerHTML = `
        <div class="upg-top">
          <div class="upg-title-wrap">
            <span class="upg-dot" style="background:${u.color}"></span>
            <span class="upg-name">${u.name}</span>
          </div>
          <span class="upg-lvl" data-role="lvl">Lv 0</span>
        </div>
        <div class="upg-desc">${u.desc}</div>
        <div class="upg-delta" data-role="delta">--</div>
        <div class="upg-bar-track"><div class="upg-bar-fill" data-role="bar"></div></div>
        <div class="upg-bottom">
          <span class="upg-cost" data-role="cost">0.00 CR</span>
          <span class="upg-ready" data-role="ready"></span>
        </div>
      `;
      btn.addEventListener('click', () => buyUpgrade(u.id));
      el.upgradesGrid.appendChild(btn);
      upgButtons[u.id] = {
        btn,
        lvl: btn.querySelector('[data-role="lvl"]'),
        delta: btn.querySelector('[data-role="delta"]'),
        bar: btn.querySelector('[data-role="bar"]'),
        cost: btn.querySelector('[data-role="cost"]'),
        ready: btn.querySelector('[data-role="ready"]')
      };
    }
  }

  function buyUpgrade(id) {
    const u = UPGRADES.find((item) => item.id === id);
    if (!u) return;
    const lv = state.levels[id];
    if (lv >= u.max) return;
    const cost = getUpgradeCost(u);
    if (state.credits < cost) return;

    state.credits -= cost;
    state.levels[id] += 1;

    if (id === 'vram') {
      resizeVram(VRAM_SPECS[state.levels.vram].res);
    }
    if (id === 'shaders' || id === 'pipeline') {
      hasInitialBackFrame = false;
    }

    SoundEngine.upgrade();
    updateSchematicSvg();
    saveState();
    refreshUi(computeMetrics());
  }

  // Dynamic Graphics Card SVG Schematic (360x190)
  let fanRotors = [];

  function createFanSvg(cx, cy, r, idx) {
    return `
      <g>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="rgba(14,18,16,0.45)" stroke="#98a8a0" stroke-width="1.2" stroke-dasharray="6 3"/>
        <circle cx="${cx}" cy="${cy}" r="${(r - 3).toFixed(1)}" fill="none" stroke="#505c56" stroke-width="0.7"/>
        <g id="fanRotor_${idx}" opacity="0.78">
          <path d="M${cx} ${cy} L${cx - 6} ${cy - r + 4} Q${cx} ${cy - r} ${cx + 6} ${cy - r + 4} Z" fill="#cfd9d3"/>
          <path d="M${cx} ${cy} L${cx + r - 4} ${cy - 6} Q${cx + r} ${cy} ${cx + r - 4} ${cy + 6} Z" fill="#cfd9d3"/>
          <path d="M${cx} ${cy} L${cx + 6} ${cy + r - 4} Q${cx} ${cy + r} ${cx - 6} ${cy + r - 4} Z" fill="#cfd9d3"/>
          <path d="M${cx} ${cy} L${cx - r + 4} ${cy + 6} Q${cx - r} ${cy} ${cx - r + 4} ${cy - 6} Z" fill="#cfd9d3"/>
        </g>
        <circle cx="${cx}" cy="${cy}" r="${Math.max(5.5, r * 0.24).toFixed(1)}" fill="#2c3430" stroke="#dfe7e2" stroke-width="1.1"/>
        <circle cx="${cx}" cy="${cy}" r="2.2" fill="#829288"/>
      </g>
    `;
  }

  function updateSchematicSvg() {
    const lv = state.levels;
    const era = getGpuEraInfo();

    // 1. PCB Evolution Theme
    if (era.eraTier === 1) {
      el.pcbStopA.setAttribute('stop-color', '#1c4c30');
      el.pcbStopB.setAttribute('stop-color', '#112e1d');
      el.pcbBoard.setAttribute('stroke', '#5c8e70');
      el.pcbInnerBorder.setAttribute('stroke', '#2c6042');
      el.svgTraces.setAttribute('stroke', '#2f744f');
      el.pcbSilkscreen.setAttribute('fill', '#74aa88');
      el.svgBackplate.innerHTML = '';
      el.svgRgbBar.setAttribute('opacity', '0');
    } else if (era.eraTier === 2) {
      el.pcbStopA.setAttribute('stop-color', '#183c66');
      el.pcbStopB.setAttribute('stop-color', '#0e2440');
      el.pcbBoard.setAttribute('stroke', '#5084b8');
      el.pcbInnerBorder.setAttribute('stroke', '#285280');
      el.svgTraces.setAttribute('stroke', '#326ea8');
      el.pcbSilkscreen.setAttribute('fill', '#7eaee0');
      el.svgBackplate.innerHTML = '';
      el.svgRgbBar.setAttribute('opacity', '0');
    } else if (era.eraTier === 3) {
      el.pcbStopA.setAttribute('stop-color', '#5a1e24');
      el.pcbStopB.setAttribute('stop-color', '#341014');
      el.pcbBoard.setAttribute('stroke', '#b4585c');
      el.pcbInnerBorder.setAttribute('stroke', '#722c30');
      el.svgTraces.setAttribute('stroke', '#9c3e44');
      el.pcbSilkscreen.setAttribute('fill', '#e09094');
      el.svgBackplate.innerHTML = `<rect x="26" y="14" width="314" height="6" rx="1.5" fill="#2a2d30" stroke="#62686e" stroke-width="0.8"/>`;
      el.svgRgbBar.setAttribute('opacity', '0.45');
      el.svgRgbBar.setAttribute('fill', '#e05858');
    } else {
      el.pcbStopA.setAttribute('stop-color', '#212529');
      el.pcbStopB.setAttribute('stop-color', '#121417');
      el.pcbBoard.setAttribute('stroke', '#6a727a');
      el.pcbInnerBorder.setAttribute('stroke', '#383d42');
      el.svgTraces.setAttribute('stroke', '#4b555e');
      el.pcbSilkscreen.setAttribute('fill', '#b8c4ce');
      el.svgBackplate.innerHTML = `<rect x="24" y="12" width="318" height="8" rx="1.5" fill="#2e3338" stroke="#858e96" stroke-width="0.9"/>`;
      el.svgRgbBar.setAttribute('opacity', '0.9');
      el.svgRgbBar.setAttribute('fill', era.eraTier === 5 ? '#58c4ff' : '#5ec276');
    }
    el.pcbSilkscreen.textContent = `${era.name.toUpperCase()} // ${era.iface}`;

    // 2. Display Output Ports
    let portsHtml = `
      <rect x="15" y="32" width="12" height="28" rx="1.2" fill="#2c5ba8" stroke="#d0d8d4" stroke-width="1"/>
      <rect x="18" y="37" width="5" height="18" fill="#182b4a"/>
    `;
    if (era.eraTier >= 2) {
      portsHtml += `
        <rect x="15" y="68" width="12" height="32" rx="1.2" fill="#d8dad6" stroke="#606864" stroke-width="1"/>
        <rect x="18" y="73" width="5" height="22" fill="#222624"/>
      `;
    }
    if (era.eraTier >= 3) {
      portsHtml += `
        <rect x="15" y="108" width="11" height="22" rx="1.2" fill="#202426" stroke="#d4af50" stroke-width="0.9"/>
        <rect x="18" y="112" width="4" height="14" fill="#0e1012"/>
      `;
    }
    el.svgPorts.innerHTML = portsHtml;

    // 3. Edge Bus Connector (AGP -> PCIe x16)
    let edgeHtml = '';
    if (era.eraTier <= 2) {
      edgeHtml += `<rect x="52" y="156" width="146" height="15" rx="1" fill="#1a2c20" stroke="#486854" stroke-width="0.8"/>`;
      edgeHtml += `<rect x="116" y="164" width="6" height="8" fill="#0b1210"/>`;
      for (let x = 56; x < 194; x += 7) {
        if (x > 112 && x < 124) continue;
        edgeHtml += `<rect x="${x}" y="158" width="4.5" height="11" fill="#d8ab4c"/>`;
      }
    } else {
      edgeHtml += `<rect x="46" y="156" width="212" height="15" rx="1" fill="#1b1f22" stroke="#586068" stroke-width="0.8"/>`;
      edgeHtml += `<rect x="66" y="164" width="6" height="8" fill="#0b1210"/>`;
      for (let x = 50; x < 254; x += 6.5) {
        if (x > 62 && x < 74) continue;
        edgeHtml += `<rect x="${x}" y="158" width="4" height="11" fill="#e0b556"/>`;
      }
    }
    el.svgEdgeConnector.innerHTML = edgeHtml;

    // 4. Aux Power Header (Slot Power -> 6-pin -> 8-pin -> Dual 8-pin -> 12VHPWR)
    let auxHtml = '';
    if (lv.vrm >= 2 && lv.vrm < 5) {
      auxHtml = `
        <rect x="292" y="17" width="26" height="12" rx="1" fill="#1d2022" stroke="#80888e" stroke-width="1"/>
        <circle cx="298" cy="23" r="1.6" fill="#d8ab4c"/><circle cx="305" cy="23" r="1.6" fill="#d8ab4c"/><circle cx="312" cy="23" r="1.6" fill="#d8ab4c"/>
      `;
    } else if (lv.vrm >= 5 && lv.vrm < 8) {
      auxHtml = `
        <rect x="284" y="17" width="36" height="12" rx="1" fill="#1d2022" stroke="#9aa2a8" stroke-width="1"/>
        <circle cx="290" cy="23" r="1.6" fill="#d8ab4c"/><circle cx="298" cy="23" r="1.6" fill="#d8ab4c"/>
        <circle cx="306" cy="23" r="1.6" fill="#d8ab4c"/><circle cx="314" cy="23" r="1.6" fill="#d8ab4c"/>
      `;
    } else if (lv.vrm >= 8) {
      auxHtml = `
        <rect x="266" y="17" width="56" height="12" rx="1" fill="#16181a" stroke="#d4af50" stroke-width="1"/>
        <rect x="272" y="20" width="44" height="6" fill="#2c3034"/>
        <text x="276" y="25" fill="#e6c466" font-family="monospace" font-size="4.8">12VHPWR</text>
      `;
    }
    el.svgAuxPower.innerHTML = auxHtml;

    // 5. Heatsink Array & Copper Heatpipes
    const sinkW = lv.cooling >= 8 ? 202 : lv.cooling >= 4 ? 156 : 112;
    const sinkX = 176 - sinkW / 2;
    const finCount = Math.min(15, 5 + Math.floor(lv.cooling * 0.6));
    const finColor = lv.cooling >= 6 ? '#c88048' : '#808e86';
    let sinkHtml = `<rect x="${sinkX}" y="33" width="${sinkW}" height="108" rx="4" fill="#19201d" stroke="#526058" stroke-width="1.1"/>`;
    for (let i = 0; i < finCount; i++) {
      const y = 37 + i * (100 / finCount);
      sinkHtml += `<rect x="${sinkX + 3}" y="${y.toFixed(1)}" width="${sinkW - 6}" height="2.8" fill="${finColor}" opacity="0.45"/>`;
    }
    if (lv.cooling >= 2) {
      sinkHtml += `<path d="M${sinkX - 4} 56 H${sinkX + sinkW + 4} M${sinkX - 4} 118 H${sinkX + sinkW + 4}" stroke="url(#copperGrad)" stroke-width="3.2" opacity="0.88"/>`;
    }
    if (lv.cooling >= 6) {
      sinkHtml += `<path d="M${sinkX - 4} 75 H${sinkX + sinkW + 4} M${sinkX - 4} 99 H${sinkX + sinkW + 4}" stroke="url(#copperGrad)" stroke-width="2.8" opacity="0.9"/>`;
    }
    el.svgHeatsink.innerHTML = sinkHtml;

    // 6. VRM Power Bank (Right Side)
    let vrmHtml = '';
    const vrmCount = Math.min(7, 2 + Math.floor(lv.vrm * 0.5));
    for (let i = 0; i < vrmCount; i++) {
      const y = 38 + i * 14.5;
      vrmHtml += `<rect x="294" y="${y}" width="14" height="10.5" rx="1.5" fill="#46524c" stroke="#a0aea6" stroke-width="0.9"/>`;
      vrmHtml += `<circle cx="280" cy="${y + 5.2}" r="4.2" fill="#2c6ec8" stroke="#d4e2f0" stroke-width="0.8"/>`;
      vrmHtml += `<rect x="312" y="${y + 1.5}" width="7" height="7.5" rx="1" fill="#242a28" stroke="#7c8a82" stroke-width="0.6"/>`;
    }
    el.svgVrm.innerHTML = vrmHtml;

    // 7. VRAM Chips Around GPU Die
    let vramHtml = '';
    const chipCount = VRAM_SPECS[lv.vram].chips;
    const coords = [
      [84, 42], [84, 66], [84, 90], [84, 114],
      [246, 42], [246, 66], [246, 90], [246, 114],
      [112, 34], [112, 122], [220, 34], [220, 122]
    ];
    for (let i = 0; i < Math.min(chipCount, coords.length); i++) {
      const [cx, cy] = coords[i];
      vramHtml += `<rect x="${cx}" y="${cy}" width="17" height="17" rx="1.5" fill="#131715" stroke="#85958c" stroke-width="1"/>`;
      vramHtml += `<circle cx="${cx + 4}" cy="${cy + 4}" r="1.2" fill="#6b7870"/>`;
    }
    el.svgVram.innerHTML = vramHtml;

    // 8. Compute Clusters (SM/CU) inside Die (Top Half)
    let coreHtml = '';
    const coreCount = Math.min(10, 1 + lv.cores);
    for (let i = 0; i < coreCount; i++) {
      const col = i % 5;
      const row = Math.floor(i / 5);
      const x = 146 + col * 12.2;
      const y = 58 + row * 11;
      coreHtml += `<rect x="${x}" y="${y}" width="9.8" height="8" rx="0.8" fill="#5ec276" opacity="0.92"/>`;
    }
    el.svgCores.innerHTML = coreHtml;

    // 9. Shader Blocks inside Die (Bottom Half)
    let shaderHtml = '';
    const shCount = Math.min(10, lv.shaders);
    for (let i = 0; i < shCount; i++) {
      const col = i % 5;
      const row = Math.floor(i / 5);
      const x = 146 + col * 12.2;
      const y = 92 + row * 11;
      shaderHtml += `<rect x="${x}" y="${y}" width="9.8" height="8" rx="0.8" fill="#5aa0e0" opacity="0.92"/>`;
    }
    el.svgShaders.innerHTML = shaderHtml;

    // 10. Dynamic Cooling Fans (1 -> 2 -> 3 Fans)
    let fansHtml = '';
    fanRotors = [];
    if (lv.cooling < 5) {
      fansHtml = createFanSvg(176, 87, 33, 0);
      el.svgFans.innerHTML = fansHtml;
      fanRotors = [{ el: document.getElementById('fanRotor_0'), cx: 176, cy: 87 }];
    } else if (lv.cooling < 11) {
      fansHtml = createFanSvg(144, 87, 29, 0) + createFanSvg(210, 87, 29, 1);
      el.svgFans.innerHTML = fansHtml;
      fanRotors = [
        { el: document.getElementById('fanRotor_0'), cx: 144, cy: 87 },
        { el: document.getElementById('fanRotor_1'), cx: 210, cy: 87 }
      ];
    } else {
      fansHtml = createFanSvg(114, 87, 25, 0) + createFanSvg(176, 87, 25, 1) + createFanSvg(238, 87, 25, 2);
      el.svgFans.innerHTML = fansHtml;
      fanRotors = [
        { el: document.getElementById('fanRotor_0'), cx: 114, cy: 87 },
        { el: document.getElementById('fanRotor_1'), cx: 176, cy: 87 },
        { el: document.getElementById('fanRotor_2'), cx: 238, cy: 87 }
      ];
    }
  }

  // Virtual GPU Framebuffer Workloads
  let hashSeed = 0x9e3779b9;
  let cubeAngle = 0;
  let fanAngle = 0;
  let pulseFlash = 0;

  function stepCompute(dt, m) {
    const totalPixels = curRes * curRes;
    const activeStreams = Math.min(16, m.smCount);
    const opsPerStream = Math.max(1, Math.floor((m.coreClockMHz * dt * 1.6 * (1 + state.levels.pipeline * 0.12)) / Math.sqrt(activeStreams)));

    for (let c = 0; c < activeStreams; c++) {
      let cursor = coreCursors[c] % totalPixels;
      for (let i = 0; i < opsPerStream; i++) {
        hashSeed = Math.imul(hashSeed ^ (cursor + c * 131 + 0x7f4a7c15), 0x85ebca6b);
        hashSeed ^= hashSeed >>> 13;
        const v = (hashSeed >>> 0) & 255;
        const r = (v * 0.25) | 0;
        const g = Math.min(255, 50 + ((v * 0.85) | 0));
        const b = (v * 0.42) | 0;
        vram[cursor] = packColor(r, g, b);
        cursor = (cursor + 1) % totalPixels;
      }
      vram[cursor] = packColor(190, 255, 205);
      coreCursors[c] = cursor;
    }

    state.shares += m.sharesPerSec * dt;
    let mined = false;
    while (state.shares >= m.targetShares) {
      state.shares -= m.targetShares;
      state.blocks += 1;
      state.credits += m.blockReward;
      mined = true;
    }
    if (mined) SoundEngine.block();
  }

  // 3D Cube Geometry (Outward normals aligned with screen CW winding)
  const CUBE_VERTS = [
    [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
    [-1, -1,  1], [1, -1,  1], [1, 1,  1], [-1, 1,  1]
  ];
  const CUBE_EDGES = [
    [0,1],[1,2],[2,3],[3,0],
    [4,5],[5,6],[6,7],[7,4],
    [0,4],[1,5],[2,6],[3,7]
  ];
  const CUBE_TRIS = [
    { idx: [0,1,2], uv: [[0,0],[1,0],[1,1]] }, { idx: [0,2,3], uv: [[0,0],[1,1],[0,1]] }, // Front (-Z)
    { idx: [5,4,7], uv: [[0,0],[1,0],[1,1]] }, { idx: [5,7,6], uv: [[0,0],[1,1],[0,1]] }, // Back (+Z)
    { idx: [4,0,3], uv: [[0,0],[1,0],[1,1]] }, { idx: [4,3,7], uv: [[0,0],[1,1],[0,1]] }, // Left (-X)
    { idx: [1,5,6], uv: [[0,0],[1,0],[1,1]] }, { idx: [1,6,2], uv: [[0,0],[1,1],[0,1]] }, // Right (+X)
    { idx: [3,2,6], uv: [[0,0],[1,0],[1,1]] }, { idx: [3,6,7], uv: [[0,0],[1,1],[0,1]] }, // Bottom (+Y)
    { idx: [4,5,1], uv: [[0,0],[1,0],[1,1]] }, { idx: [4,1,0], uv: [[0,0],[1,1],[0,1]] }  // Top (-Y)
  ];

  function drawLineBack(x0, y0, x1, y1, color) {
    let ix0 = x0 | 0;
    let iy0 = y0 | 0;
    const ix1 = x1 | 0;
    const iy1 = y1 | 0;
    const dx = Math.abs(ix1 - ix0);
    const sx = ix0 < ix1 ? 1 : -1;
    const dy = -Math.abs(iy1 - iy0);
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx + dy;

    for (let step = 0; step < 500; step++) {
      if (ix0 >= 0 && ix0 < curRes && iy0 >= 0 && iy0 < curRes) {
        backBuffer[iy0 * curRes + ix0] = color;
      }
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; ix0 += sx; }
      if (e2 <= dx) { err += dx; iy0 += sy; }
    }
  }

  function fillTriTexturedZBack(p0, p1, p2, uv0, uv1, uv2, baseR, baseG, baseB, light, spec, useTexture) {
    const minX = Math.max(0, Math.floor(Math.min(p0[0], p1[0], p2[0])));
    const maxX = Math.min(curRes - 1, Math.ceil(Math.max(p0[0], p1[0], p2[0])));
    const minY = Math.max(0, Math.floor(Math.min(p0[1], p1[1], p2[1])));
    const maxY = Math.min(curRes - 1, Math.ceil(Math.max(p0[1], p1[1], p2[1])));

    const area = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
    if (area <= 0) return;

    const invArea = 1 / area;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((p1[0] - px) * (p2[1] - py) - (p1[1] - py) * (p2[0] - px)) * invArea;
        const w1 = ((p2[0] - px) * (p0[1] - py) - (p2[1] - py) * (p0[0] - px)) * invArea;
        const w2 = 1 - w0 - w1;
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
          const z = w0 * p0[2] + w1 * p1[2] + w2 * p2[2];
          const idx = y * curRes + x;
          if (z < zBuffer[idx]) {
            zBuffer[idx] = z;
            let texMod = 1.0;
            if (useTexture) {
              const u = w0 * uv0[0] + w1 * uv1[0] + w2 * uv2[0];
              const v = w0 * uv0[1] + w1 * uv1[1] + w2 * uv2[1];
              const cx = (u * 4) | 0;
              const cy = (v * 4) | 0;
              const border = u < 0.06 || u > 0.94 || v < 0.06 || v > 0.94;
              texMod = border ? 1.25 : ((cx + cy) & 1) ? 0.96 : 0.72;
            }
            const r = Math.min(255, (baseR * light * texMod + spec) | 0);
            const g = Math.min(255, (baseG * light * texMod + spec) | 0);
            const b = Math.min(255, (baseB * light * texMod + spec) | 0);
            backBuffer[idx] = packColor(r, g, b);
          }
        }
      }
    }
  }

  function renderCubeToBackBuffer(angle) {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const cb = Math.cos(angle * 0.61);
    const sb = Math.sin(angle * 0.61);

    const bg = packColor(8, 14, 15);
    backBuffer.fill(bg);
    zBuffer.fill(1e6);

    // Subtle grid backdrop on higher shaders
    if (state.levels.shaders >= 4) {
      const gridCol = packColor(15, 32, 34);
      const step = Math.max(8, (curRes / 8) | 0);
      for (let y = 0; y < curRes; y += step) {
        for (let x = 0; x < curRes; x++) backBuffer[y * curRes + x] = gridCol;
      }
    }

    const world = new Array(8);
    const proj = new Array(8);
    const scale = curRes * 0.64;
    const half = curRes * 0.5;

    for (let i = 0; i < 8; i++) {
      const [vx, vy, vz] = CUBE_VERTS[i];
      const x1 = vx * ca - vz * sa;
      const z1 = vx * sa + vz * ca;
      const y2 = vy * cb - z1 * sb;
      const z2 = vy * sb + z1 * cb + 3.45;
      world[i] = [x1, y2, z2];
      proj[i] = [half + (x1 / z2) * scale, half + (y2 / z2) * scale, z2];
    }

    const shaderLv = state.levels.shaders;
    if (shaderLv === 0) {
      const wireCol = packColor(94, 210, 124);
      for (const [a, b] of CUBE_EDGES) {
        drawLineBack(proj[a][0], proj[a][1], proj[b][0], proj[b][1], wireCol);
      }
    } else {
      const useTexture = shaderLv >= 3;
      const useSpec = shaderLv >= 6;
      const lx = -0.35, ly = -0.58, lz = -0.73;

      for (let t = 0; t < CUBE_TRIS.length; t++) {
        const tri = CUBE_TRIS[t];
        const [i0, i1, i2] = tri.idx;
        const a = world[i0], b = world[i1], c = world[i2];
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];

        // Outward normal = -(u x v)
        const nx = -(uy * vz - uz * vy);
        const ny = -(uz * vx - ux * vz);
        const nz = -(ux * vy - uy * vx);
        const len = Math.hypot(nx, ny, nz) || 1;
        const nux = nx / len, nuy = ny / len, nuz = nz / len;

        const ndotl = Math.max(0.22, nux * lx + nuy * ly + nuz * lz);
        let spec = 0;
        if (useSpec) {
          // Half-vector approximation (view vector = 0, 0, -1)
          const hx = lx, hy = ly, hz = lz - 1.0;
          const hlen = Math.hypot(hx, hy, hz) || 1;
          const ndoth = Math.max(0, (nux * hx + nuy * hy + nuz * hz) / hlen);
          spec = Math.pow(ndoth, 18) * 115;
        }

        const faceGroup = (t / 2) | 0;
        const baseR = faceGroup % 2 === 0 ? 64 : 92;
        const baseG = 148 + (faceGroup % 3) * 24;
        const baseB = faceGroup >= 3 ? 215 : 155;

        fillTriTexturedZBack(
          proj[i0], proj[i1], proj[i2],
          tri.uv[0], tri.uv[1], tri.uv[2],
          baseR, baseG, baseB, ndotl, spec, useTexture
        );
      }
    }
  }

  function stepRender3D(dt, m) {
    cubeAngle += dt * 1.45;

    if (!hasInitialBackFrame) {
      renderCubeToBackBuffer(cubeAngle);
      hasInitialBackFrame = true;
    }

    if (m.realFps < 18.0) {
      rasterAcc += m.realFps * curRes * dt;
      const rowsToDraw = Math.floor(rasterAcc);
      if (rowsToDraw > 0) {
        rasterAcc -= rowsToDraw;
        for (let i = 0; i < rowsToDraw; i++) {
          const start = rasterRow * curRes;
          vram.set(backBuffer.subarray(start, start + curRes), start);
          rasterRow += 1;
          if (rasterRow >= curRes) {
            rasterRow = 0;
            renderCubeToBackBuffer(cubeAngle);
          }
        }
      }
    } else {
      frameFlipAcc += m.realFps * dt;
      if (frameFlipAcc >= 1.0) {
        frameFlipAcc %= 1.0;
        renderCubeToBackBuffer(cubeAngle);
        vram.set(backBuffer);
      }
    }

    state.benchProgress += m.benchPerSec * dt;
    let completed = false;
    while (state.benchProgress >= m.targetBench) {
      state.benchProgress -= m.targetBench;
      state.blocks += 1;
      state.credits += m.benchReward;
      completed = true;
    }
    if (completed) SoundEngine.block();
  }

  function flushCanvasWithArtifacts(m) {
    buf32.set(vram);

    if (state.mode === 'render3d' && m.realFps < 18.0) {
      const beamStart = rasterRow * curRes;
      const beamCol = packColor(130, 235, 165);
      for (let x = 0; x < curRes; x++) {
        buf32[beamStart + x] = beamCol;
      }
    }

    if (state.temp > 83.0) {
      const severity = Math.min(1, (state.temp - 83.0) / 14.0);
      const count = Math.floor(buf32.length * 0.045 * severity) + 3;
      for (let i = 0; i < count; i++) {
        const idx = (Math.random() * buf32.length) | 0;
        buf32[idx] = Math.random() > 0.5 ? packColor(235, 70, 65) : packColor(240, 210, 75);
      }
    }
    ctx.putImageData(imageData, 0, 0);
  }

  // Interactive Workload Pulse (Click GPU Die or Pulse Button)
  function triggerWorkloadPulse() {
    const m = computeMetrics();
    pulseFlash = 1.0;
    SoundEngine.pulse();

    if (state.mode === 'compute') {
      state.shares += m.targetShares * 0.09 + m.sharesPerSec * 0.35;
      while (state.shares >= m.targetShares) {
        state.shares -= m.targetShares;
        state.blocks += 1;
        state.credits += m.blockReward;
        SoundEngine.block();
      }
    } else {
      state.benchProgress += m.targetBench * 0.09 + m.benchPerSec * 0.35;
      while (state.benchProgress >= m.targetBench) {
        state.benchProgress -= m.targetBench;
        state.blocks += 1;
        state.credits += m.benchReward;
        SoundEngine.block();
      }
    }
    refreshUi(computeMetrics());
  }

  // Thermal History Sparkline
  const tempHistory = new Array(36).fill(42.0);
  let sparkTimer = 0;

  function updateSparkline() {
    tempHistory.push(state.temp);
    if (tempHistory.length > 36) tempHistory.shift();

    const w = 180;
    const h = 58;
    const minT = 20;
    const maxT = 105;

    let d = '';
    for (let i = 0; i < tempHistory.length; i++) {
      const x = (i / (tempHistory.length - 1)) * w;
      const norm = Math.max(0, Math.min(1, (tempHistory[i] - minT) / (maxT - minT)));
      const y = h - norm * (h - 4) - 2;
      d += i === 0 ? `M${x.toFixed(1)},${y.toFixed(1)}` : ` L${x.toFixed(1)},${y.toFixed(1)}`;
    }

    el.svgThermalPath.setAttribute('d', d);
    el.svgThermalArea.setAttribute('d', `${d} L${w},${h} L0,${h} Z`);

    const stroke = state.temp > 92 ? '#e05858' : state.temp > 83 ? '#e0a848' : '#5ec276';
    const fill = state.temp > 92 ? 'rgba(224,88,88,0.22)' : state.temp > 83 ? 'rgba(224,168,72,0.22)' : 'rgba(94,194,118,0.22)';
    el.svgThermalPath.setAttribute('stroke', stroke);
    el.svgThermalArea.setAttribute('fill', fill);
    el.thermalPeak.textContent = `PEAK ${state.peakTemp.toFixed(0)}°C`;
  }

  function updateControlButtons() {
    el.btnSound.textContent = state.soundEnabled ? 'SFX: ON' : 'SFX: OFF';
    el.btnSound.classList.toggle('sfx-muted', !state.soundEnabled);
    el.btnFanMode.textContent = state.fanManualMax ? 'FAN: MAX' : 'FAN: AUTO';
    el.btnFanMode.classList.toggle('is-active', state.fanManualMax);
  }

  // UI Refresh (throttled ~10Hz)
  function refreshUi(m) {
    const era = getGpuEraInfo();
    const crPerSec = state.mode === 'compute'
      ? (m.sharesPerSec / m.targetShares) * m.blockReward
      : (m.benchPerSec / m.targetBench) * m.benchReward;

    el.hdrCredits.textContent = `${formatCompact(state.credits)} CR`;
    el.hdrRate.textContent = `(+${formatCompact(crPerSec)}/s)`;
    el.hdrBlocks.textContent = state.blocks;
    el.hdrEra.textContent = era.era;

    el.gpuzName.textContent = era.name;
    el.gpuzInterface.textContent = era.iface;
    el.pcbRevisionBadge.textContent = era.rev;

    el.telTemp.textContent = `${state.temp.toFixed(1)}°C`;
    el.telTemp.className = state.temp > 92 ? 'tel-crit' : state.temp > 83 ? 'tel-warn' : '';
    el.telVolt.textContent = `${m.voltage.toFixed(2)} V`;
    el.telPower.textContent = `${m.watts.toFixed(1)} W`;
    el.telCoreClk.textContent = formatClockMHz(m.coreClockMHz);
    el.telMemClk.textContent = formatClockMHz(m.effMemMHz);
    el.telFan.textContent = `${m.fanRpm} (${m.fanPct}%)`;
    el.telCores.textContent = `${m.smCount} Cluster${m.smCount > 1 ? 's' : ''}`;
    el.telShaders.textContent = `${m.shaderCount} FP32`;
    el.telRopsTmus.textContent = `${m.rops} / ${m.tmus}`;
    el.telVram.textContent = `${m.vramSpec.label}`;
    el.telBus.textContent = `${m.busBits}b / ${m.l2Label}`;
    el.telBw.textContent = formatBandwidth(m.bandwidthGBs);
    el.telFill.textContent = formatFillrate(m.fillrateMPs);
    el.telTrans.textContent = m.transistorsM >= 1000 ? `${(m.transistorsM / 1000).toFixed(1)}B` : `${m.transistorsM.toFixed(1)}M`;
    el.telNode.textContent = `${m.nodeNm} nm`;

    // Die Glow & PCB LED
    if (state.temp > 92) {
      el.dieThermalGlow.setAttribute('fill', '#4b1c1a');
      el.pcbLed.setAttribute('fill', '#e05048');
    } else if (state.temp > 83) {
      el.dieThermalGlow.setAttribute('fill', '#453418');
      el.pcbLed.setAttribute('fill', '#e0a848');
    } else {
      el.dieThermalGlow.setAttribute('fill', '#1a2420');
      el.pcbLed.setAttribute('fill', '#5ec276');
    }

    // Overclock Slider (avoid fighting active drag)
    const maxOc = m.maxOc;
    if (el.ocSlider.max !== maxOc.toFixed(2)) {
      el.ocSlider.max = maxOc.toFixed(2);
    }
    if (document.activeElement !== el.ocSlider) {
      el.ocSlider.value = m.clampedOc.toFixed(2);
    }
    el.ocVal.textContent = `${Math.round(m.clampedOc * 100)}%`;
    el.ocMaxLabel.textContent = `${Math.round(maxOc * 100)}%`;

    if (state.temp > 92) {
      el.statusAlert.textContent = `THERMAL THROTTLE (${Math.round(m.throttle * 100)}%)`;
      el.statusAlert.className = 'status-pill status-crit';
      el.canvasStatusBadge.textContent = 'THROTTLE';
      el.canvasStatusBadge.className = 'hud-crit';
    } else if (state.temp > 83) {
      el.statusAlert.textContent = 'VRAM HEAT ARTIFACTS!';
      el.statusAlert.className = 'status-pill status-warn';
      el.canvasStatusBadge.textContent = 'ARTIFACTS';
      el.canvasStatusBadge.className = 'hud-warn';
    } else if (m.clampedOc > 1.05) {
      el.statusAlert.textContent = 'OVERCLOCKED // STABLE';
      el.statusAlert.className = 'status-pill status-ok';
      el.canvasStatusBadge.textContent = 'OC OK';
      el.canvasStatusBadge.className = 'hud-ok';
    } else {
      el.statusAlert.textContent = 'NOMINAL OPERATION';
      el.statusAlert.className = 'status-pill status-ok';
      el.canvasStatusBadge.textContent = 'OK';
      el.canvasStatusBadge.className = 'hud-ok';
    }

    // 3D Stage Badge
    const shLv = state.levels.shaders;
    el.renderStageBadge.textContent =
      shLv === 0 ? 'WIREFRAME' :
      shLv < 3 ? 'FLAT Z-BUF' :
      shLv < 6 ? 'TEXTURED TMU' : 'PHONG + SPEC';

    // Canvas FPS & Status Bar
    const fpsStr = `${m.realFps.toFixed(1)} FPS`;
    el.canvasFpsLabel.textContent = state.mode === 'render3d' ? fpsStr : `${m.smCount} SM`;
    el.sbFps.textContent = `3D EST: ${fpsStr}`;
    el.sbStatus.textContent = `${era.name} (${m.nodeNm}nm) // ${state.mode === 'compute' ? 'VRAM Compute Hash Pipeline' : (m.realFps < 18 ? 'Scanline Rasterizer' : 'Double-Buffered 3D Engine')}`;

    // Workload Progress
    el.btnModeCompute.classList.toggle('is-active', state.mode === 'compute');
    el.btnModeRender.classList.toggle('is-active', state.mode === 'render3d');

    if (state.mode === 'compute') {
      el.progressTitle.textContent = 'BLOCK SHARES';
      el.progressText.textContent = `${formatCompact(state.shares)} / ${formatCompact(m.targetShares)}`;
      el.progressBar.style.width = `${Math.min(100, (state.shares / m.targetShares) * 100).toFixed(1)}%`;
      el.rateLabel.textContent = 'HASH RATE';
      el.rateVal.textContent = `${formatCompact(m.sharesPerSec)} H/s`;
      el.rewardVal.textContent = `+${formatCompact(m.blockReward)} CR`;
      el.workloadNote.textContent = `${m.smCount} SM stream${m.smCount > 1 ? 's' : ''} hashing in ${m.vramSpec.label}.`;
    } else {
      el.progressTitle.textContent = '3D BENCHMARK';
      el.progressText.textContent = `${formatCompact(state.benchProgress)} / ${formatCompact(m.targetBench)}`;
      el.progressBar.style.width = `${Math.min(100, (state.benchProgress / m.targetBench) * 100).toFixed(1)}%`;
      el.rateLabel.textContent = 'BENCH RATE';
      el.rateVal.textContent = `${formatCompact(m.benchPerSec)} pts/s`;
      el.rewardVal.textContent = `+${formatCompact(m.benchReward)} CR`;
      if (shLv === 0) {
        el.workloadNote.textContent = `Wireframe pass @ ${fpsStr}. Unlock Shaders for 3D fill!`;
      } else if (shLv < 3) {
        el.workloadNote.textContent = `Flat Z-buffer @ ${fpsStr}. Lv 3 Shaders adds textures!`;
      } else if (m.realFps < 18) {
        el.workloadNote.textContent = `Scanline rasterizing @ ${fpsStr}. Boost PLL & Bus!`;
      } else {
        el.workloadNote.textContent = `Smooth ${shLv >= 6 ? 'Phong+Spec' : 'Textured'} 3D @ ${fpsStr}.`;
      }
    }

    // Upgrade Buttons
    let totalLvl = 0;
    for (const u of UPGRADES) {
      const lv = state.levels[u.id];
      totalLvl += lv;
      const refs = upgButtons[u.id];
      const maxed = lv >= u.max;
      const cost = getUpgradeCost(u);
      const affordable = !maxed && state.credits >= cost;

      refs.lvl.textContent = maxed ? 'MAX' : `${lv}/${u.max}`;
      refs.delta.textContent = getUpgradeDeltaText(u.id, m);
      refs.bar.style.width = `${((lv / u.max) * 100).toFixed(0)}%`;
      refs.cost.textContent = maxed ? 'MAXED' : `${formatCompact(cost)} CR`;
      refs.ready.textContent = affordable ? 'BUY' : '';
      refs.btn.disabled = maxed || !affordable;
      refs.btn.classList.toggle('can-afford', affordable);
    }
    el.rdSummary.textContent = `TOTAL LVL: ${totalLvl}`;
  }

  // Event Listeners
  el.ocSlider.addEventListener('input', (e) => {
    state.overclock = parseFloat(e.target.value) || 1.0;
    el.ocVal.textContent = `${Math.round(state.overclock * 100)}%`;
    SoundEngine.sliderTick();
  });

  el.btnModeCompute.addEventListener('click', () => {
    state.mode = 'compute';
    SoundEngine.click();
    refreshUi(computeMetrics());
  });

  el.btnModeRender.addEventListener('click', () => {
    state.mode = 'render3d';
    hasInitialBackFrame = false;
    rasterRow = 0;
    SoundEngine.click();
    refreshUi(computeMetrics());
  });

  el.gpuStage.addEventListener('click', triggerWorkloadPulse);
  el.btnPulse.addEventListener('click', triggerWorkloadPulse);

  el.btnFanMode.addEventListener('click', () => {
    state.fanManualMax = !state.fanManualMax;
    SoundEngine.click();
    updateControlButtons();
    saveState();
    refreshUi(computeMetrics());
  });

  el.btnSound.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    updateControlButtons();
    if (state.soundEnabled) {
      SoundEngine.unlock();
      SoundEngine.click();
    } else {
      SoundEngine.muteAmbientImmediate();
    }
    saveState();
  });

  el.btnPortraitDismiss.addEventListener('click', () => {
    el.portraitBanner.classList.add('is-dismissed');
    SoundEngine.click();
  });

  // Fullscreen Handling
  async function toggleFullscreen() {
    SoundEngine.click();
    try {
      const docEl = document.documentElement;
      const isFs = document.fullscreenElement || document.webkitFullscreenElement;
      if (!isFs) {
        if (docEl.requestFullscreen) await docEl.requestFullscreen();
        else if (docEl.webkitRequestFullscreen) docEl.webkitRequestFullscreen();
        if (screen.orientation && screen.orientation.lock) {
          screen.orientation.lock('landscape').catch(() => {});
        }
      } else {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
    updateFullscreenLabel();
  }

  function updateFullscreenLabel() {
    const isFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
    el.btnFullscreen.textContent = isFs ? 'EXIT FS' : 'FULLSCREEN';
  }

  el.btnFullscreen.addEventListener('click', toggleFullscreen);
  el.btnPortraitFs.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', updateFullscreenLabel);
  document.addEventListener('webkitfullscreenchange', updateFullscreenLabel);

  // Two-Tap Reset
  let resetArmed = false;
  let resetTimer = null;

  el.btnReset.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      el.btnReset.textContent = 'SURE?';
      SoundEngine.click();
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        resetArmed = false;
        el.btnReset.textContent = 'RESET';
      }, 3000);
      return;
    }

    clearTimeout(resetTimer);
    resetArmed = false;
    el.btnReset.textContent = 'RESET';
    SoundEngine.reset();
    const keepSound = state.soundEnabled;
    localStorage.removeItem(STORAGE_KEY);
    state = createDefaultState();
    state.soundEnabled = keepSound;
    tempHistory.fill(42.0);
    resizeVram(VRAM_SPECS[state.levels.vram].res);
    updateSchematicSvg();
    updateControlButtons();
    refreshUi(computeMetrics());
  });

  // Main Simulation Loop
  let lastTime = performance.now();
  let uiTimer = 0;
  let saveTimer = 0;

  function tick(now) {
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    const m = computeMetrics();
    state.overclock = m.clampedOc;

    // Thermal Physics
    const ambient = 26.0;
    const thermalMass = 6.2;
    const heatOut = m.coolingCoeff * (state.temp - ambient);
    state.temp = Math.max(ambient, state.temp + ((m.watts - heatOut) / thermalMass) * dt);
    if (state.temp > state.peakTemp) state.peakTemp = state.temp;
    if (state.temp > 92.0) SoundEngine.alarm();

    // Fan Rotors Rotation
    fanAngle = (fanAngle + dt * (m.fanRpm * 0.36)) % 360;
    for (let i = 0; i < fanRotors.length; i++) {
      const f = fanRotors[i];
      if (f.el) {
        const offset = i * 28;
        f.el.setAttribute('transform', `rotate(${((fanAngle + offset) % 360).toFixed(1)} ${f.cx} ${f.cy})`);
      }
    }

    // Pulse Trace Animation
    if (pulseFlash > 0) {
      pulseFlash = Math.max(0, pulseFlash - dt * 4.5);
      el.svgPulse.setAttribute('opacity', pulseFlash.toFixed(2));
    }

    // GPU Framebuffer Execution
    if (state.mode === 'compute') {
      stepCompute(dt, m);
    } else {
      stepRender3D(dt, m);
    }
    flushCanvasWithArtifacts(m);

    uiTimer += dt;
    sparkTimer += dt;
    saveTimer += dt;

    if (sparkTimer >= 0.28) {
      sparkTimer = 0;
      updateSparkline();
    }

    if (uiTimer >= 0.1) {
      uiTimer = 0;
      SoundEngine.updateAmbient(m, state.mode, state.overclock);
      refreshUi(m);
    }

    if (saveTimer >= 3.0) {
      saveTimer = 0;
      saveState();
    }

    requestAnimationFrame(tick);
  }

  // Initialization
  resizeVram(VRAM_SPECS[state.levels.vram].res);
  buildUpgradeButtons();
  updateSchematicSvg();
  updateControlButtons();
  updateSparkline();
  refreshUi(computeMetrics());
  requestAnimationFrame(tick);
})();