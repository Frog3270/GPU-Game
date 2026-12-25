(() => {
  // === HARDWARE TABLES & BALANCED SLOW PROGRESSION ===
  const RESOLUTIONS = [32, 48, 64, 80, 96, 112, 128, 160];
  const BUS_WIDTHS  = [32, 32, 64, 64, 128, 128, 256, 256];
  const NODES_NM    = [1000, 800, 600, 350, 250, 180, 130, 90, 65, 45, 28];
  const NODES_VOLT  = [5.00, 4.20, 3.30, 2.80, 2.20, 1.80, 1.50, 1.30, 1.20, 1.10, 1.00];

  const UPGRADES = [
    {
      id: 'clock',
      name: 'Clock Oscillator',
      desc: '+7.5% базовой частоты. Плавно ускоряет расчёты и увеличивает TDP.',
      baseCost: 1.50,
      scale: 1.30,
      max: 60
    },
    {
      id: 'cooling',
      name: 'Heatsink & Fan',
      desc: '+14% отвода тепла и выше RPM. Без него высокий разгон сжигает чип.',
      baseCost: 1.80,
      scale: 1.32,
      max: 45
    },
    {
      id: 'vram',
      name: 'VRAM & Memory Bus',
      desc: 'Больше VRAM, шире шина (до 256-bit) и выше разрешение экрана.',
      baseCost: 4.00,
      scale: 2.45,
      max: RESOLUTIONS.length - 1
    },
    {
      id: 'cores',
      name: 'Compute Core',
      desc: '+1 вычислительное ядро и +1 ROP. Сильно бустит параллельность и нагрев.',
      baseCost: 7.50,
      scale: 2.40,
      max: 8
    },
    {
      id: 'shaders',
      name: 'Shader Core',
      desc: '+1 шейдерный блок и +2 TMU. Включает 3D-заливку граней и ускоряет хэши.',
      baseCost: 9.00,
      scale: 2.35,
      max: 8
    },
    {
      id: 'node',
      name: 'Lithography Node',
      desc: 'Тоньше техпроцесс (нм): ниже вольтаж, -10% тепла на такт и +7% к награде.',
      baseCost: 13.50,
      scale: 2.40,
      max: NODES_NM.length - 1
    }
  ];

  // === SAVE / STATE ===
  const STORAGE_KEY = 'silicon_lab_vgpu_v3';
  const defaultState = () => ({
    credits: 0,
    blocks: 0,
    shares: 0,
    targetShares: 1200,
    mode: 'compute', // 'compute' | 'render'
    overclock: 1.0,
    temp: 32.0,
    levels: { clock: 0, cooling: 0, cores: 1, shaders: 0, vram: 0, node: 0 }
  });

  let state = loadState();
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          ...defaultState(),
          ...parsed,
          levels: { ...defaultState().levels, ...(parsed.levels || {}) }
        };
      }
    } catch {
      // Ignore corrupted local storage
    }
    return defaultState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  // === VIRTUAL VRAM & 3D ENGINE ===
  const canvas = document.getElementById('vramCanvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  let res = RESOLUTIONS[state.levels.vram];
  let vram = new Uint32Array(res * res);
  let zBuffer = new Float32Array(res * res);
  let imgData = ctx.createImageData(res, res);
  let img32 = new Uint32Array(imgData.data.buffer);

  function getVramKB() {
    return Math.round((res * res * 4) / 1024);
  }

  function resizeVRAM() {
    res = RESOLUTIONS[state.levels.vram];
    canvas.width = res;
    canvas.height = res;
    vram = new Uint32Array(res * res);
    zBuffer = new Float32Array(res * res);
    imgData = ctx.createImageData(res, res);
    img32 = new Uint32Array(imgData.data.buffer);
  }

  function packColor(r, g, b) {
    return (255 << 24) | (b << 16) | (g << 8) | r;
  }

  function setPixel(x, y, col) {
    if (x >= 0 && x < res && y >= 0 && y < res) {
      vram[y * res + x] = col;
    }
  }

  function drawLine(x0, y0, x1, y1, col) {
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
    const dx = Math.abs(x1 - x0);
    const sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0);
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;

    while (true) {
      setPixel(x0, y0, col);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  function drawFilledTriangle(p0, p1, p2, col) {
    const minX = Math.max(0, Math.floor(Math.min(p0[0], p1[0], p2[0])));
    const maxX = Math.min(res - 1, Math.ceil(Math.max(p0[0], p1[0], p2[0])));
    const minY = Math.max(0, Math.floor(Math.min(p0[1], p1[1], p2[1])));
    const maxY = Math.min(res - 1, Math.ceil(Math.max(p0[1], p1[1], p2[1])));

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
          const idx = y * res + x;
          if (z < zBuffer[idx]) {
            zBuffer[idx] = z;
            vram[idx] = col;
          }
        }
      }
    }
  }

  // === REALISTIC HARDWARE SPECS & THERMAL PHYSICS ===
  function getCost(upg) {
    return upg.baseCost * Math.pow(upg.scale, state.levels[upg.id]);
  }

  function getSpecs() {
    const baseHz = 240 * Math.pow(1.075, state.levels.clock);
    const cores = state.levels.cores;
    const shaders = state.levels.shaders;
    const nodeIdx = state.levels.node;
    const nodeFactor = Math.pow(0.90, nodeIdx);
    const coolingCoeff = 0.55 * Math.pow(1.14, state.levels.cooling);

    let throttle = 1.0;
    if (state.temp > 90) {
      throttle = Math.max(0.25, 1.0 - (state.temp - 90) * 0.05);
    }

    const shaderBoost = 1 + shaders * 0.11;
    const effectiveHz = baseHz * cores * shaderBoost * state.overclock * throttle;
    const voltage = NODES_VOLT[nodeIdx] * Math.pow(state.overclock, 0.72);

    const rawPower = 18.0
      * Math.pow(1.055, state.levels.clock)
      * (0.65 + 0.35 * cores + 0.22 * shaders)
      * Math.pow(state.overclock, 2.25)
      * nodeFactor;

    const watts = rawPower * (0.70 + 0.30 * throttle);

    const busWidth = BUS_WIDTHS[state.levels.vram];
    const memClock = (180 * Math.pow(1.09, state.levels.vram) + baseHz * 0.25) * state.overclock * throttle;
    const bandwidthBytes = memClock * (busWidth / 8);
    const rops = cores;
    const tmus = cores + shaders * 2;
    const fillrate = effectiveHz * (1 + shaders * 0.25);
    const fanRpm = Math.round(1100 + state.levels.cooling * 210 + Math.max(0, state.temp - 34) * 28);
    const transistorsM = 0.25 * cores + 0.18 * shaders + 0.08 * Math.pow(1.75, state.levels.vram);
    const reward = 0.50 * Math.pow(1.07, nodeIdx);

    return {
      baseHz, cores, shaders, effectiveHz, watts, coolingCoeff, throttle,
      voltage, busWidth, memClock, bandwidthBytes, rops, tmus, fillrate,
      fanRpm, transistorsM, reward, nodeNm: NODES_NM[nodeIdx]
    };
  }

  function formatBytesRate(bps) {
    if (bps >= 1048576) return `${(bps / 1048576).toFixed(2)} MB/s`;
    if (bps >= 1024) return `${(bps / 1024).toFixed(2)} KB/s`;
    return `${Math.round(bps)} B/s`;
  }

  function formatRate(val, unit) {
    if (val >= 1000000) return `${(val / 1000000).toFixed(2)} M${unit}`;
    if (val >= 1000) return `${(val / 1000).toFixed(2)} k${unit}`;
    return `${Math.round(val)} ${unit}`;
  }

  // === WORKLOADS (VINTAGE PHOSPHOR COLORS) ===
  let nonce = 1;
  let opCarry = 0;
  let cubeAngle = 0;
  let renderProgressOps = 0;
  let renderFrameTimer = 0;
  let renderFpsSmooth = 0;

  const CUBE_VERTS = [
    [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
    [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]
  ];
  const CUBE_EDGES = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7]
  ];
  const CUBE_TRIS = [
    [0, 2, 1], [0, 3, 2],
    [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4],
    [3, 7, 6], [3, 6, 2],
    [0, 4, 7], [0, 7, 3],
    [1, 2, 6], [1, 6, 5]
  ];

  function stepCompute(ops, reward) {
    let foundShares = 0;
    const bgCol = packColor(11, 15, 13);
    const fadeSamples = Math.min(vram.length, 32);
    for (let i = 0; i < fadeSamples; i++) {
      vram[(Math.random() * vram.length) | 0] = bgCol;
    }

    for (let i = 0; i < ops; i++) {
      nonce = (nonce + 1) | 0;
      let h = Math.imul(nonce ^ 0x9e3779b9, 0x85ebca6b);
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
      h ^= (h >>> 16);

      const pxIdx = (h >>> 0) % vram.length;
      if ((h & 0x0F) === 0) {
        foundShares++;
        vram[pxIdx] = packColor(212, 155, 75);
      } else if ((i & 3) === 0) {
        vram[pxIdx] = packColor(42, 74, 52);
      }
    }

    if (foundShares > 0) {
      state.shares += foundShares;
      while (state.shares >= state.targetShares) {
        state.shares -= state.targetShares;
        state.blocks += 1;
        state.credits += reward;
      }
    }
  }

  function stepRender3D(ops, dt, shaders) {
    const shaderSpeedup = 1 + shaders * 0.25;
    const baseCost = shaders > 0 ? (res * res * 0.16 + res * 3.5) : (res * res * 0.075 + res * 1.4);
    const frameCost = baseCost / shaderSpeedup;

    renderProgressOps += ops;
    renderFrameTimer += dt;

    if (renderProgressOps >= frameCost) {
      const framesReady = Math.floor(renderProgressOps / frameCost);
      renderProgressOps -= framesReady * frameCost;

      const instantFps = framesReady / Math.max(renderFrameTimer, 0.001);
      renderFrameTimer = 0;
      renderFpsSmooth = renderFpsSmooth === 0
        ? Math.min(60, instantFps)
        : renderFpsSmooth * 0.75 + Math.min(60, instantFps) * 0.25;

      vram.fill(packColor(11, 15, 13));
      zBuffer.fill(9999);

      cubeAngle += 0.055 * Math.min(framesReady, 3);
      const ca = Math.cos(cubeAngle);
      const sa = Math.sin(cubeAngle);
      const cb = Math.cos(cubeAngle * 0.65);
      const sb = Math.sin(cubeAngle * 0.65);

      const transformed = CUBE_VERTS.map(([x, y, z]) => {
        const x1 = x * ca - z * sa;
        const z1 = x * sa + z * ca;
        const y2 = y * cb - z1 * sb;
        const z2 = y * sb + z1 * cb;
        const dist = 3.3;
        const f = (res * 0.72) / (z2 + dist);
        return [res / 2 + x1 * f, res / 2 + y2 * f, z2 + dist, x1, y2, z2];
      });

      if (shaders === 0) {
        const wireCol = packColor(138, 194, 149);
        for (const [a, b] of CUBE_EDGES) {
          drawLine(transformed[a][0], transformed[a][1], transformed[b][0], transformed[b][1], wireCol);
        }
      } else {
        for (let t = 0; t < CUBE_TRIS.length; t++) {
          const [i0, i1, i2] = CUBE_TRIS[t];
          const a = transformed[i0];
          const b = transformed[i1];
          const c = transformed[i2];

          const ux = b[3] - a[3], uy = b[4] - a[4], uz = b[5] - a[5];
          const vx = c[3] - a[3], vy = c[4] - a[4], vz = c[5] - a[5];
          let nx = uy * vz - uz * vy;
          let ny = uz * vx - ux * vz;
          let nz = ux * vy - uy * vx;
          const len = Math.hypot(nx, ny, nz) || 1;
          nx /= len; ny /= len; nz /= len;

          const light = Math.max(0.2, (-nx * 0.45 - ny * 0.55 - nz * 0.7));
          const r = Math.min(255, Math.round(32 + 95 * light));
          const g = Math.min(255, Math.round(48 + 135 * light));
          const bl = Math.min(255, Math.round(38 + 92 * light));
          drawFilledTriangle(a, b, c, packColor(r, g, bl));
        }
      }
    }
  }

  function injectThermalArtifacts() {
    if (state.temp <= 82) return;
    const severity = Math.min(1, (state.temp - 82) / 20);
    const count = Math.ceil(severity * (res * 1.1));
    for (let i = 0; i < count; i++) {
      vram[(Math.random() * vram.length) | 0] = packColor(
        165 + ((Math.random() * 55) | 0),
        70 + ((Math.random() * 50) | 0),
        55 + ((Math.random() * 45) | 0)
      );
    }
  }

  // === DOM CACHE & UPGRADES UI ===
  const el = {
    credits: document.getElementById('uiCredits'),
    blocks: document.getElementById('uiBlocks'),
    statusDot: document.getElementById('statusDot'),
    uiArchName: document.getElementById('uiArchName'),
    uiStatus: document.getElementById('uiStatus'),
    specTemp: document.getElementById('specTemp'),
    specVolt: document.getElementById('specVolt'),
    specClock: document.getElementById('specClock'),
    specMemClock: document.getElementById('specMemClock'),
    specCores: document.getElementById('specCores'),
    specShaders: document.getElementById('specShaders'),
    specVram: document.getElementById('specVram'),
    specBandwidth: document.getElementById('specBandwidth'),
    specRopsTmus: document.getElementById('specRopsTmus'),
    specFillrate: document.getElementById('specFillrate'),
    specFanRpm: document.getElementById('specFanRpm'),
    specPowerNode: document.getElementById('specPowerNode'),
    specRes: document.getElementById('specRes'),
    specNode: document.getElementById('specNode'),
    uiOcVal: document.getElementById('uiOcVal'),
    uiModeBadge: document.getElementById('uiModeBadge'),
    uiSharesText: document.getElementById('uiSharesText'),
    uiBlockBar: document.getElementById('uiBlockBar'),
    uiEta: document.getElementById('uiEta'),
    uiHashrate: document.getElementById('uiHashrate'),
    uiReward: document.getElementById('uiReward'),
    uiRenderFps: document.getElementById('uiRenderFps'),
    uiShaderMode: document.getElementById('uiShaderMode'),
    tempLine: document.getElementById('tempLine'),
    svgFan: document.getElementById('svgFan'),
    btnCompute: document.getElementById('btnModeCompute'),
    btnRender: document.getElementById('btnModeRender'),
    ocSlider: document.getElementById('ocSlider'),
    btnFullscreen: document.getElementById('btnFullscreen'),
    btnReset: document.getElementById('btnReset')
  };

  function buildUpgradesUI() {
    const container = document.getElementById('upgradesList');
    container.innerHTML = '';
    for (const upg of UPGRADES) {
      const card = document.createElement('div');
      card.className = 'upgrade-item';
      card.innerHTML = `
        <div>
          <div class="upgrade-head">
            <span class="upgrade-name">${upg.name}</span>
            <span class="upgrade-lvl" id="lvl_${upg.id}">LVL 0</span>
          </div>
          <div class="upgrade-desc">${upg.desc}</div>
        </div>
        <button id="buy_${upg.id}">UPGRADE</button>
      `;
      container.appendChild(card);
      document.getElementById(`buy_${upg.id}`).addEventListener('click', () => buyUpgrade(upg));
    }
  }

  function buyUpgrade(upg) {
    const lvl = state.levels[upg.id];
    if (lvl >= upg.max) return;
    const cost = getCost(upg);
    if (state.credits < cost) return;

    state.credits -= cost;
    state.levels[upg.id] += 1;
    if (upg.id === 'vram') resizeVRAM();
    saveState();
    updateStaticUI();
  }

  function syncModeUI() {
    const isCompute = state.mode === 'compute';
    el.btnCompute.classList.toggle('active', isCompute);
    el.btnRender.classList.toggle('active', !isCompute);
    el.uiModeBadge.textContent = isCompute ? 'HASH MINING' : '3D RASTERIZER';
    if (isCompute) {
      renderFpsSmooth = 0;
      renderFrameTimer = 0;
    }
  }

  function updateStaticUI() {
    for (const upg of UPGRADES) {
      const lvl = state.levels[upg.id];
      const maxed = lvl >= upg.max;
      document.getElementById(`lvl_${upg.id}`).textContent = maxed ? `MAX (${lvl})` : `LVL ${lvl}/${upg.max}`;
      const btn = document.getElementById(`buy_${upg.id}`);
      if (maxed) {
        btn.textContent = 'MAXED';
        btn.disabled = true;
      } else {
        const cost = getCost(upg);
        btn.textContent = `UPGRADE (${cost.toFixed(2)} CR)`;
        btn.disabled = state.credits < cost;
      }
    }

    document.querySelectorAll('#svgComputeCores rect').forEach((r, i) => {
      const on = i < state.levels.cores;
      r.setAttribute('fill', on ? '#2b4a33' : '#181c1a');
      r.setAttribute('stroke', on ? '#74a87e' : '#313834');
    });

    document.querySelectorAll('#svgShaderCores rect').forEach((r, i) => {
      const on = i < state.levels.shaders;
      r.setAttribute('fill', on ? '#273c4d' : '#181c1a');
      r.setAttribute('stroke', on ? '#6b93b3' : '#313834');
    });

    const litBanks = state.levels.vram + 1;
    document.querySelectorAll('#svgVramBanks rect').forEach((r, i) => {
      r.setAttribute('stroke', i < litBanks ? '#d49b4b' : '#3b453f');
    });

    el.ocSlider.value = state.overclock;
    el.uiOcVal.textContent = `OC: ${Math.round(state.overclock * 100)}%`;
    syncModeUI();
  }

  const tempHistory = new Array(55).fill(32);
  let fanAngle = 0;
  let lastUiUpdate = 0;
  let lastGraphUpdate = 0;
  let lastSave = 0;

  function updateThrottledUI(specs, now) {
    el.credits.textContent = `${state.credits.toFixed(2)} CR`;
    el.blocks.textContent = state.blocks;

    el.uiArchName.textContent = `GPU-Z // SL-${specs.nodeNm}${specs.shaders > 0 ? 'X' : ''}`;
    el.specTemp.textContent = `${state.temp.toFixed(1)} °C`;
    el.specTemp.className = 'spec-val ' + (state.temp > 90 ? 'danger-text' : state.temp > 82 ? 'warn-text' : '');

    el.specVolt.textContent = `${specs.voltage.toFixed(2)} V`;
    el.specVolt.className = 'spec-val ' + (state.overclock > 1.3 ? 'warn-text' : '');

    el.specClock.textContent = formatRate(specs.effectiveHz, 'Hz');
    el.specMemClock.textContent = formatRate(specs.memClock, 'Hz');
    el.specCores.textContent = `${specs.cores} / 8`;
    el.specShaders.textContent = `${specs.shaders} / 8`;
    el.specVram.textContent = `${getVramKB()} KB · ${specs.busWidth}b`;
    el.specBandwidth.textContent = formatBytesRate(specs.bandwidthBytes);
    el.specRopsTmus.textContent = `${specs.rops} / ${specs.tmus}`;
    el.specFillrate.textContent = formatRate(specs.fillrate, 'Px/s');
    el.specFanRpm.textContent = `${specs.fanRpm} RPM`;
    el.specPowerNode.textContent = `${specs.watts.toFixed(1)}W · ${specs.transistorsM.toFixed(2)}M`;
    el.specRes.textContent = `${res}×${res}`;
    el.specNode.textContent = `${specs.nodeNm} nm`;

    if (state.temp > 90) {
      el.uiStatus.textContent = `THROTTLE (${Math.round(specs.throttle * 100)}%)`;
      el.uiStatus.className = 'status-badge danger-text';
      el.statusDot.style.background = 'var(--danger)';
    } else if (state.temp > 82) {
      el.uiStatus.textContent = 'ARTIFACTS';
      el.uiStatus.className = 'status-badge warn-text';
      el.statusDot.style.background = 'var(--warn)';
    } else {
      el.uiStatus.textContent = 'OPTIMAL';
      el.uiStatus.className = 'status-badge accent-text';
      el.statusDot.style.background = 'var(--accent)';
    }

    const sharesPerSec = specs.effectiveHz / 16;
    el.uiSharesText.textContent = `${state.shares} / ${state.targetShares}`;
    el.uiBlockBar.style.width = `${(state.shares / state.targetShares) * 100}%`;
    const eta = (state.targetShares - state.shares) / Math.max(0.1, sharesPerSec);
    el.uiEta.textContent = state.mode === 'compute'
      ? `Est. block time: ~${eta.toFixed(1)}s (+${specs.reward.toFixed(2)} CR)`
      : '3D Test Active — Mining paused while benchmarking';
    el.uiHashrate.textContent = `${sharesPerSec.toFixed(1)} sh/s`;
    el.uiReward.textContent = `${specs.reward.toFixed(2)} CR`;
    el.uiRenderFps.textContent = state.mode === 'render' ? `${renderFpsSmooth.toFixed(1)} FPS` : 'Idle';
    el.uiShaderMode.textContent = specs.shaders > 0 ? 'Shaded Z-Buf' : 'Wireframe';

    for (const upg of UPGRADES) {
      const lvl = state.levels[upg.id];
      if (lvl < upg.max) {
        document.getElementById(`buy_${upg.id}`).disabled = state.credits < getCost(upg);
      }
    }

    if (now - lastGraphUpdate > 280) {
      lastGraphUpdate = now;
      tempHistory.push(state.temp);
      tempHistory.shift();
      const pts = tempHistory.map((t, i) => {
        const x = (i / (tempHistory.length - 1)) * 300;
        const y = 44 - Math.max(2, Math.min(42, ((t - 25) / 85) * 40));
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ');
      el.tempLine.setAttribute('points', pts);
      el.tempLine.setAttribute('stroke', state.temp > 90 ? '#c7544d' : state.temp > 82 ? '#d49b4b' : '#74a87e');
    }
  }

  // === FULLSCREEN & LANDSCAPE LOCK ===
  function getFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function updateFullscreenButton() {
    const active = Boolean(getFullscreenElement());
    el.btnFullscreen.textContent = active ? 'EXIT FS' : 'FULLSCREEN';
    el.btnFullscreen.classList.toggle('active', active);
  }

  async function toggleFullscreen() {
    const docEl = document.documentElement;
    try {
      if (!getFullscreenElement()) {
        const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
        if (req) {
          await req.call(docEl);
          if (screen.orientation && typeof screen.orientation.lock === 'function') {
            screen.orientation.lock('landscape').catch(() => {});
          }
        } else {
          el.btnFullscreen.textContent = 'UNSUPPORTED';
          setTimeout(updateFullscreenButton, 1500);
        }
      } else {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) {
          await exit.call(document);
        }
        if (screen.orientation && typeof screen.orientation.unlock === 'function') {
          try { screen.orientation.unlock(); } catch {}
        }
      }
    } catch {
      updateFullscreenButton();
    }
  }

  document.addEventListener('fullscreenchange', updateFullscreenButton);
  document.addEventListener('webkitfullscreenchange', updateFullscreenButton);
  el.btnFullscreen.addEventListener('click', toggleFullscreen);

  // === MAIN LOOP ===
  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    const specs = getSpecs();

    const ambient = 26.0;
    const thermalMass = 8.0;
    const heatDelta = (specs.watts - (state.temp - ambient) * specs.coolingCoeff) / thermalMass;
    state.temp += heatDelta * dt;
    state.temp = Math.max(ambient, Math.min(115, state.temp));

    opCarry += specs.effectiveHz * dt;
    const ops = Math.floor(opCarry);
    opCarry -= ops;

    if (ops > 0) {
      if (state.mode === 'compute') {
        stepCompute(ops, specs.reward);
      } else {
        stepRender3D(ops, dt, specs.shaders);
      }
    }

    injectThermalArtifacts();
    img32.set(vram);
    ctx.putImageData(imgData, 0, 0);

    const fanVisualSpeed = 80 + specs.fanRpm * 0.08;
    fanAngle = (fanAngle + fanVisualSpeed * dt) % 360;
    el.svgFan.setAttribute('transform', `rotate(${fanAngle.toFixed(1)} 150 109)`);

    if (now - lastUiUpdate > 100) {
      lastUiUpdate = now;
      updateThrottledUI(specs, now);
    }

    if (now - lastSave > 3000) {
      lastSave = now;
      saveState();
    }

    requestAnimationFrame(loop);
  }

  // === CONTROLS ===
  el.btnCompute.addEventListener('click', () => {
    state.mode = 'compute';
    syncModeUI();
  });

  el.btnRender.addEventListener('click', () => {
    state.mode = 'render';
    syncModeUI();
  });

  el.ocSlider.addEventListener('input', (e) => {
    state.overclock = parseFloat(e.target.value);
    el.uiOcVal.textContent = `OC: ${Math.round(state.overclock * 100)}%`;
  });

  let resetConfirm = false;
  let resetTimer = null;
  el.btnReset.addEventListener('click', () => {
    if (!resetConfirm) {
      resetConfirm = true;
      el.btnReset.textContent = 'SURE?';
      el.btnReset.classList.add('danger-text');
      resetTimer = setTimeout(() => {
        resetConfirm = false;
        el.btnReset.textContent = 'RESET';
        el.btnReset.classList.remove('danger-text');
      }, 2500);
      return;
    }
    clearTimeout(resetTimer);
    resetConfirm = false;
    el.btnReset.textContent = 'RESET';
    el.btnReset.classList.remove('danger-text');
    localStorage.removeItem(STORAGE_KEY);
    state = defaultState();
    renderProgressOps = 0;
    opCarry = 0;
    resizeVRAM();
    updateStaticUI();
  });

  // Init
  buildUpgradesUI();
  resizeVRAM();
  updateStaticUI();
  updateFullscreenButton();
  requestAnimationFrame(loop);
})();