'use strict';
const $ = (id) => document.getElementById(id),
  canvas = $('scene'),
  c = canvas.getContext('2d', { alpha: false }),
  video = $('camera');
const icons = {
  settings:
    '<path d="m10 2-.6 2.2-2.1 1.2-2.2-.6-2.4 4.1L4.4 10v3.7L2.7 15l2.4 4.1 2.2-.6 2.1 1.2L10 22h4l.6-2.3 2.1-1.2 2.2.6 2.4-4.1-1.7-1.3V10l1.7-1.1-2.4-4.1-2.2.6-2.1-1.2L14 2z"/><circle cx="12" cy="12" r="3.4"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  next: '<path d="m9 5 7 7-7 7" stroke-width="3"/>',
  rec: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4" fill="currentColor"/>',
  touch:
    '<path d="M8 13V5a2 2 0 0 1 4 0v6-2a2 2 0 0 1 4 0v2a2 2 0 0 1 4 1v4q0 6-6 6h-2q-3 0-5-3l-4-5q-1-3 2-3z"/>',
  video: '<rect x="2" y="5" width="13" height="14" rx="3"/><path d="M15 10l7-4v12l-7-4z"/>',
  mouse: '<rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 6v4"/>',
  cup: '<path d="M6 3h12v5c0 11-12 11-12 0zM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 16v5M7 21h10"/>',
  help: '<path d="M7 8a5 5 0 1 1 7 4q-2 1-2 3M12 20h.01" stroke-width="3"/>',
  sound: '<path d="M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q6 7 0 14"/>',
  mute: '<path d="M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6l-6 6"/>',
  full: '<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
  shrink: '<path d="M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="4"/>',
  home: '<path d="M2 11L12 2l10 9M5 9v12h5v-7h4v7h5V9"/>',
};
function icon(el, k) {
  el.innerHTML =
    '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round" stroke-linecap="round" fill="none">' +
    icons[k] +
    '</svg>';
}
document.querySelectorAll('i[data-icon]').forEach((i) => icon(i, i.dataset.icon));
const src = (path) => (window.packedURL ? window.packedURL(path) : './' + path);
const fruit = new Image(),
  sea = new Image();
fruit.src = src('assets/fruit.webp');
fruit.fetchPriority = 'low';
function loadSea() {
  if (!sea.src) sea.src = src('assets/sea.webp');
}
const H = 720,
  rnd = (a, b) => a + Math.random() * (b - a),
  clamp = (x, l, h) => Math.max(l, Math.min(h, x));
let W,
  scale,
  phase = 'home',
  mode = 'hand',
  audio,
  muted = false,
  stream,
  tracker,
  session = 0,
  previousFrame = -1;
let score = 0,
  combo = 0,
  maxCombo = 0,
  count = 0,
  elapsed = 0,
  lastCut = -2,
  next = 0,
  wave = 0,
  remaining,
  beep;
let objects = [],
  pieces = [],
  drops = [],
  texts = [],
  hands = [],
  lastSeen = 0,
  steady = 0,
  prev = performance.now();
let enableRec = false,
  recorder,
  download,
  saveTask,
  noticeTimeout,
  effects,
  recordedAudio;
let best = 0,
  topInset = 0,
  leftInset = 0,
  busyModel = null;
const profiles = [
  { name: '标准', gap: 95, threshold: 0.14, pad: 4, extra: 5 },
  { name: '高灵敏度', gap: 155, threshold: 0.085, pad: 8, extra: 12 },
  { name: '极速', gap: 210, threshold: 0.065, pad: 12, extra: 17 },
];
const voice = new AirVoice();
let voiceEnabled = false,
  voiceLive = false,
  voiceFallback = false,
  voiceValue = 0;
let charges = 0,
  ice = 0,
  cooldown = 0,
  slowOffset = 0,
  iceUses = 0;
let reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
let currentModal = null,
  lastFocus = null,
  recent = [],
  harvest = [0, 0, 0, 0],
  streaks = [],
  touchMap = new Map();
let level = 1,
  handCount = 1,
  loadedHands = 0;
try {
  const saved = JSON.parse(localStorage.airSlicePrefs || '{}');
  if ([0, 1, 2].includes(saved.level)) level = saved.level;
  if (saved.handCount === 2) handCount = 2;
  if (typeof saved.reduced === 'boolean') reduced = saved.reduced;
  muted = saved.muted === true;
  best = Number(localStorage.airSliceBest) || 0;
  recent = JSON.parse(localStorage.airSliceRecent || '[]')
    .filter((d) => Number.isInteger(d.score) && Number.isFinite(d.combo))
    .slice(0, 5);
} catch {}

function savePrefs() {
  try {
    localStorage.airSlicePrefs = JSON.stringify({ level, handCount, muted, reduced });
  } catch {}
}
function displaySettings() {
  document.body.classList.toggle('reduced', reduced);
  $('sound').setAttribute('aria-pressed', !muted);
  $('sound').title = muted ? '开启音效' : '关闭音效';
  icon($('sound').firstChild, muted ? 'mute' : 'sound');
  $('sensitivity').title = '游戏设置 · ' + (handCount === 1 ? '单手' : '双手') + ' · ' + profiles[level].name;
  $('voiceToggle').setAttribute('aria-checked', voiceEnabled);
  $('voiceToggle').querySelector('b').textContent = AirVoice.supported ? '声控减速' : '点按减速';
  $('soundHint').textContent = voiceEnabled
    ? '已开启 · 每局可用 2 次'
    : AirVoice.supported
      ? '喊一声，水果慢 3 秒'
      : '点一下，水果慢 3 秒';
  $('rec').setAttribute('aria-pressed', enableRec);
  $('rec').lastElementChild.textContent = enableRec ? '开' : '关';
}
const touchDevice = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0;
if (!touchDevice) {
  $('touchTitle').textContent = '鼠标开切';
  $('touchHint').textContent = '按住左键拖动';
}
displaySettings();
function resize() {
  if (recorder && recorder.state !== 'inactive') {
    // Keep the captured frame's aspect ratio when the device rotates.
    canvas.style.objectFit = 'contain';
    return;
  }
  canvas.style.objectFit = '';
  const oldW = W;
  W = (H * canvas.clientWidth) / canvas.clientHeight;
  if (oldW && oldW !== W) {
    for (const seq of [objects, pieces, drops, texts])
      for (const f of seq) {
        f.x *= W / oldW;
        if (f.vx) f.vx *= W / oldW;
        if (f.k !== undefined) f.r = Math.min([74, 60, 63, 55][f.k], W * 0.115);
      }
  }
  topInset = ((parseFloat(getComputedStyle($('best')).top) || 0) * H) / canvas.clientHeight;
  leftInset = ((parseFloat(getComputedStyle($('best')).left) || 0) * H) / canvas.clientHeight;
  scale = Math.min(1.65, 1600 / W, Math.max(1, (canvas.clientHeight * devicePixelRatio) / H));
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  hands = [];
  touchMap.clear();
  if (['paused', 'end', 'error'].includes(phase)) backdrop();
}
resize();
addEventListener('resize', resize);
window.visualViewport?.addEventListener('resize', resize);
if (!document.fullscreenEnabled) $('full').hidden = true;
window.addEventListener('pagehide', home);
function notify(t, ms = 0) {
  clearTimeout(noticeTimeout);
  $('notice').textContent = t;
  $('notice').hidden = !t;
  if (ms) noticeTimeout = setTimeout(() => notify(''), ms);
}

function guide(title = '', info = '', progress = null, sticker = 'glove') {
  $('guide').hidden = !title;
  $('guideTitle').textContent = title;
  $('guideInfo').textContent = info;
  $('guide').firstElementChild.className = 'sticker ' + sticker;
  $('progress').hidden = progress === null;
  if (progress !== null) $('progress').value = progress;
}
function screen(state) {
  phase = state;
  document.body.dataset.screen = state;
  closeModal();
  notify('');
  guide();
  $('record').textContent = best;
  $('best').setAttribute('aria-label', '最高分 ' + best + '，查看最近成绩');
  $('home').hidden = state !== 'home';
  $('sensitivity').hidden = state !== 'home';
  $('rec').hidden = !window.MediaRecorder || !canvas.captureStream;
  $('pause').hidden = state !== 'play';
  $('back').hidden = !['ready', 'load', 'count', 'lost'].includes(state);
  $('sound').hidden = ['play', 'count'].includes(state);
  $('power').hidden = state !== 'play' || !voiceEnabled;
  $('full').hidden = !document.fullscreenEnabled || state !== 'home';
  canvas.classList.toggle('active', mode === 'mouse' && state === 'play');
}
function closeModal() {
  $('shade').hidden = true;
  currentModal = null;
  $('home').inert = false;
  document.querySelector('nav').inert = false;
  if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
  lastFocus = null;
}
function modal(title, body, btns, view = 'dialog', canClose = false) {
  lastFocus = document.activeElement;
  $('home').inert = true;
  document.querySelector('nav').inert = true;
  $('shade').hidden = false;
  $('panel').dataset.view = view;
  $('heading').textContent = title;
  $('copy').innerHTML = body;
  $('buttons').replaceChildren();
  $('close').hidden = !canClose;
  currentModal = { view, canClose };
  for (const [i, [name, fn]] of btns.entries()) {
    const b = document.createElement('button');
    b.className = i === 0 ? 'cta gold' : i === 1 && btns.length === 3 ? 'cta blue' : 'plain';
    b.textContent = name;
    b.onclick = fn;
    $('buttons').append(b);
  }
  $('buttons').firstChild.focus({ preventScroll: true });
  $('panel').scrollTop = 0;
}
$('close').onclick = closeModal;
$('shade').onclick = (e) => {
  if (e.target === $('shade') && currentModal?.canClose) closeModal();
};
function optionGroup(title, key, labels, index) {
  const input = labels
    .map(
      (v, i) =>
        '<label><input type="radio" name="' +
        key +
        '" value="' +
        i +
        '" ' +
        (index === i ? 'checked' : '') +
        '><span>' +
        v +
        '</span></label>',
    )
    .join('');
  return '<fieldset><legend>' + title + '</legend><div class="options">' + input + '</div></fieldset>';
}
function switchRow(id, title, checked) {
  return (
    '<button class="row" id="' +
    id +
    '" role="switch" aria-checked="' +
    checked +
    '"><b>' +
    title +
    '</b><i class="switch"></i></button>'
  );
}
$('sensitivity').onclick = () => {
  const notes = [
    '切割范围最小，适合控制精细的动作。',
    '快挥时加宽切割范围。单手模式下请把另一只手放在镜头外。',
    '允许稍长的短暂遮挡。若出现误切，建议调回高灵敏度。',
  ];
  const body =
    optionGroup('追踪方式', 'countHands', ['单手优先', '双手同时'], handCount - 1) +
    optionGroup(
      '切割灵敏度',
      'sens',
      profiles.map((x) => x.name),
      level,
    ) +
    '<div class="tip" id="sensTip">' +
    notes[level] +
    '</div>' +
    switchRow('motion', '减少动态效果', reduced) +
    switchRow('effects', '游戏音效', !muted);
  modal(
    '游戏设置',
    body,
    [
      [
        '保存设置',
        () => {
          handCount = 1 + Number(document.querySelector('[name=countHands]:checked').value);
          level = Number(document.querySelector('[name=sens]:checked').value);
          reduced = $('motion').getAttribute('aria-checked') === 'true';
          muted = $('effects').getAttribute('aria-checked') !== 'true';
          savePrefs();
          displaySettings();
          closeModal();
          notify((handCount === 1 ? '单手' : '双手') + ' · ' + profiles[level].name, 1500);
        },
      ],
    ],
    'settings',
    true,
  );
  document
    .querySelectorAll('[name=sens]')
    .forEach((el) => (el.onchange = () => ($('sensTip').textContent = notes[el.value])));
  for (const id of ['motion', 'effects'])
    $(id).onclick = () => $(id).setAttribute('aria-checked', $(id).getAttribute('aria-checked') !== 'true');
};
function instruction(sticker, title, info) {
  return (
    '<div class="instruction"><i class="sticker ' +
    sticker +
    '"></i><div><b>' +
    title +
    '</b><span>' +
    info +
    '</span></div></div>'
  );
}
$('best').onclick = () => {
  const rows = recent
    .map(
      (d) =>
        '<span>' +
        (d.hand ? '隔空' : '滑动') +
        (d.ice ? ' ❄' : '') +
        '</span><span>' +
        Number(d.count) +
        ' 个</span><span>' +
        d.combo +
        ' 连击</span><b>' +
        d.score +
        ' 分</b>',
    )
    .join('');
  modal(
    '我的成绩',
    '<div class="bigscore"><i class="sticker cup"></i>' +
      best +
      '</div><small>本机最高分</small>' +
      (rows
        ? '<div class="history">' + rows + '</div><small>最近五局，最新在前。❄ 代表使用过减速。</small>'
        : '<p>完成第一局后，这里会记录你的成绩。</p>'),
    [['知道了', closeModal]],
    'scores',
    true,
  );
};
$('help').onclick = () =>
  modal(
    '怎么玩',
    instruction('glove', '举手定位', '固定手机，面朝光源。让手掌入镜，食指亮起后保持片刻。') +
      instruction('melon', '30 秒挥手挑战', '食指划过水果得 10 分，0.8 秒内再切中多得 5 分。漏掉不扣分。') +
      (AirVoice.supported
        ? instruction(
            'mic',
            '声控减速 · 可选',
            '开局前打开声控。喊一声或拍手，水果减速 3 秒。每局两次，倒计时照常走。',
          )
        : instruction(
            'mic',
            '点按减速 · 可选',
            '当前浏览器无法使用声控。开局前打开点按减速，游戏中点底部按钮即可减速 3 秒，每局两次。',
          )) +
      '<small>手离开画面会自动暂停。' +
      (touchDevice ? '也可以触屏滑动试玩。' : '也可按住鼠标左键拖动试玩。') +
      '</small>',
    [['知道了', closeModal]],
    'help',
    true,
  );
$('voiceToggle').onclick = () => {
  if (voiceEnabled) {
    voiceEnabled = false;
    displaySettings();
    return;
  }
  if (!AirVoice.supported) {
    modal(
      '点按减速',
      '浏览器暂时无法使用麦克风。可以改为点击底部的减速按钮，每局两次，每次 3 秒。',
      [
        [
          '使用点按减速',
          () => {
            voiceEnabled = true;
            displaySettings();
            closeModal();
          },
        ],
        ['暂不开启', closeModal],
      ],
      'voice',
      true,
    );
    return;
  }
  modal(
    '声控减速',
    instruction('mic', '喊一声「嘿！」或拍手', '水果会慢下来 3 秒，手指和倒计时保持原速。每局可用两次。') +
      '<div class="tip">开局时会请求麦克风权限，只在本机检测音量变化，不识别词语，不保存声音。嘈杂环境可能误触发。</div>',
    [
      [
        '启用声控',
        () => {
          voiceEnabled = true;
          displaySettings();
          closeModal();
        },
      ],
      ['暂不开启', closeModal],
    ],
    'voice',
    true,
  );
};
$('rec').onclick = () => {
  enableRec = !enableRec;
  displaySettings();
  notify(enableRec ? '本局会录下人物和环境，不录麦克风声音' : '本局录像已关闭', 2900);
};
function unlock() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (!effects) {
      effects = audio.createGain();
      effects.connect(audio.destination);
    }
    audio.resume().catch(() => {});
  } catch {}
}
function tone(hz, len = 0.13, end = hz, volume = 0.09, delay = 0) {
  if (!audio || muted) return;
  const t = audio.currentTime + delay,
    o = audio.createOscillator(),
    g = audio.createGain();
  o.frequency.setValueAtTime(hz, t);
  o.frequency.exponentialRampToValueAtTime(end, t + len);
  g.gain.setValueAtTime(volume, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(effects);
  o.start(t);
  o.stop(t + len);
}
$('sound').onclick = () => {
  unlock();
  muted = !muted;
  savePrefs();
  displaySettings();
  tone(880);
};
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    notify('当前浏览器无法切换全屏', 2000);
  }
};
document.onfullscreenchange = () =>
  icon($('full').firstChild, document.fullscreenElement ? 'shrink' : 'full');

function beginRecording() {
  saveTask = null;
  recordedAudio = false;
  if (!enableRec) return;
  let feed, tap;
  function release() {
    if (tap) effects.disconnect(tap);
    feed?.getTracks().forEach((t) => t.stop());
  }
  try {
    feed = canvas.captureStream(30);
    const chunks = [],
      opts = { videoBitsPerSecond: 5000000 };
    // Only game sounds enter this bus. The mic uses a separate silent analyser.
    if (audio?.createMediaStreamDestination && effects && !muted) {
      try {
        tap = audio.createMediaStreamDestination();
        effects.connect(tap);
        feed.addTrack(tap.stream.getAudioTracks()[0]);
        recorder = new MediaRecorder(feed, opts);
        recordedAudio = true;
      } catch {
        if (tap) {
          effects.disconnect(tap);
          tap.stream.getTracks().forEach((t) => {
            feed.removeTrack(t);
            t.stop();
          });
          tap = null;
        }
      }
    }
    const r = (recorder ||= new MediaRecorder(feed, opts));
    r.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    saveTask = new Promise((resolve) => {
      r.onstop = () => {
        release();
        resolve(chunks.length ? new Blob(chunks, { type: r.mimeType }) : null);
      };
    });
    r.start();
  } catch {
    release();
    recorder = null;
    saveTask = null;
    notify('本机无法录像，仍可继续游戏', 2200);
  }
}
function stopRecording() {
  if (recorder && recorder.state !== 'inactive') recorder.stop();
  recorder = null;
  if (download) URL.revokeObjectURL(download);
  download = null;
}
function closeCam() {
  stopVoice();
  touchMap.clear();
  if (videoCallback !== null) video.cancelVideoFrameCallback?.(videoCallback);
  videoCallback = null;
  frameId = 0;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  previousFrame = -1;
  hands = [];
}
function home() {
  session++;
  stopRecording();
  closeCam();
  screen('home');
  resize();
  c.clearRect(0, 0, W, H);
  resetRecordingOption();
}

function resetRecordingOption() {
  enableRec = false;
  displaySettings();
}
$('back').onclick = home;
// Cache only the two versioned recognition binaries. No player media goes here.
async function asset(path) {
  const url = src(path) + '?asset=mp-20250304';
  let cache;
  try {
    cache = await caches.open('air-slice-model-1');
    const match = await cache.match(url);
    if (match) return match;
  } catch {}
  const response = await fetch(url);
  if (cache && response.ok) cache.put(url, response.clone()).catch(() => {});
  return response;
}
async function model() {
  if (tracker) {
    if (loadedHands !== handCount) {
      await tracker.setOptions({ numHands: handCount });
      loadedHands = handCount;
    }
    return tracker;
  }
  const [{ HandLandmarker, FilesetResolver }, response] = await Promise.all([
    import(src('lib/vision_bundle.js')),
    asset('lib/hand.task'),
  ]);
  if (!response.ok) throw new Error('Model ' + response.status);
  const wasm = await FilesetResolver.forVisionTasks('lib');
  for (const k of ['wasmLoaderPath', 'wasmBinaryPath']) wasm[k] = src(wasm[k]);
  let received = 0,
    shown = -1;
  async function readAsset(res) {
    if (!res.ok) throw new Error('Resource ' + res.status);
    if (!res.body?.getReader) return new Uint8Array(await res.arrayBuffer());
    const reader = res.body.getReader(),
      chunks = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      if (phase === 'load' && mode === 'hand') {
        const ratio = received / (7819105 + (wasm.wasmBinaryPath.includes('nosimd') ? 9448638 : 9574032));
        const percent = Math.floor(ratio * 100);
        if (percent !== shown) {
          shown = percent;
          guide('正在加载手势识别  ' + percent + '%', '让手掌完整入镜，尽量避免逆光', ratio);
        }
      }
    }
    return new Uint8Array(await new Blob(chunks).arrayBuffer());
  }
  const [modelAssetBuffer, bytes] = await Promise.all([
    readAsset(response),
    asset(wasm.wasmBinaryPath.replace(/^\.\//, '')).then(readAsset),
  ]);
  if (phase === 'load' && mode === 'hand') guide('正在启动指尖追踪', '举起手，伸出食指', 1);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/wasm' }));
  loadedHands = handCount;
  try {
    tracker = await HandLandmarker.createFromOptions(
      { ...wasm, wasmBinaryPath: url },
      {
        baseOptions: { modelAssetBuffer },
        runningMode: 'VIDEO',
        numHands: loadedHands,
        minHandDetectionConfidence: 0.38,
        minHandPresenceConfidence: 0.35,
        minTrackingConfidence: 0.32,
      },
    );
  } finally {
    URL.revokeObjectURL(url);
  }
  return tracker;
}
function failCamera(error) {
  console.warn(error);
  session++;
  closeCam();
  stopRecording();
  resetRecordingOption();
  screen('error');
  backdrop();
  const info = {
    NotAllowedError: '请在浏览器的网站设置中允许摄像头访问。使用 iPhone 时，建议先用 Safari 打开。',
    NotFoundError: '没有找到摄像头，请连接摄像头后重试。',
    NotReadableError: '摄像头可能被其他程序占用，请关闭占用它的程序再试。',
    AbortError: '摄像头连接中断，请检查设备后重试。',
    Unsupported: '请用 Safari 或 Chrome 通过 HTTPS 打开网页。',
  };
  modal('摄像头未就绪', info[error.name] || '手部识别加载失败，请检查网络后重试，或先体验触屏模式。', [
    ['重新连接', () => start('hand')],
    ['滑动试玩', () => start('mouse')],
    ['返回首页', home],
  ]);
}

function stopVoice() {
  voice.stop();
  voiceLive = false;
  voiceValue = 0;
}
function micFallback() {
  stopVoice();
  voiceFallback = true;
  if (phase === 'play') notify('麦克风不可用，可点底部按钮减速', 3200);
}
async function connectVoice(id) {
  if (!voiceEnabled || voiceFallback || !charges) return;
  guide('允许使用麦克风', '仅在本机检测音量，拒绝后可点按减速', null, 'mic');
  try {
    await voice.start(audio);
    if (id !== session) return;
    voiceLive = true;
    audio.resume().catch(() => {});
  } catch {
    if (id === session) micFallback();
  }
}
function freeze() {
  if (phase !== 'play' || !voiceEnabled || !charges || cooldown > 0 || elapsed < 0.35) return;
  ice = 3;
  cooldown = 5;
  charges--;
  iceUses++;
  tone(1390, 0.26, 440, 0.075);
  tone(830, 0.55, 1320, 0.06, 0.035);
  if (!charges) stopVoice();
}
$('power').onclick = freeze;
function checkPower(now) {
  if (!voiceEnabled) return;
  let levelRead = 0;
  if (voiceLive) {
    const p = voice.poll(now, phase === 'play' && cooldown <= 0 && elapsed > 0.35 && charges > 0);
    if (p.failed) micFallback();
    else {
      levelRead = p.level;
      if (p.triggered) freeze();
    }
  }
  if (phase !== 'play') return;
  const power = $('power');
  const message =
    ice > 0
      ? '冰冻减速  ' + ice.toFixed(1) + ' s'
      : !charges
        ? '减速已用完'
        : cooldown > 0
          ? '冷却中  ' + Math.ceil(cooldown) + ' s'
          : (voiceFallback ? '点按减速' : '喊一声减速') + '  × ' + charges;
  if ($('powerText').textContent !== message) $('powerText').textContent = message;
  power.classList.toggle('frozen', ice > 0);
  power.classList.toggle('dim', ice <= 0 && cooldown > 0);
  power.disabled = charges <= 0 || cooldown > 0;
  $('meter').hidden = voiceFallback || !charges || ice > 0;
  const segments = Math.round(levelRead * 5);
  if (voiceValue !== segments) {
    voiceValue = segments;
    [...$('meter').children].forEach((el, i) => el.classList.toggle('lit', i < segments));
  }
  if (!charges && ice <= 0) power.hidden = true;
}
function ready() {
  steady = 0;
  screen('ready');
  guide(handCount === 1 ? '举起一只手' : '举手定位', '伸出食指，等光圈蓄满', 0);
}
async function start(m) {
  unlock();
  session++;
  const id = session;
  stopRecording();
  closeCam();
  resize();
  mode = m;
  objects = [];
  pieces = [];
  drops = [];
  texts = [];
  hands = [];
  streaks = [];
  score = combo = maxCombo = count = elapsed = wave = 0;
  lastCut = -2;
  next = 0.1;
  steady = lastSeen = 0;
  charges = voiceEnabled ? 2 : 0;
  ice = cooldown = slowOffset = iceUses = 0;
  voiceFallback = !AirVoice.supported;
  harvest = [0, 0, 0, 0];
  screen('load');
  loadSea();
  backdrop();
  if (m === 'mouse') {
    await connectVoice(id);
    if (id !== session) return;
    await waitFruit();
    if (id !== session) return;
    countdown();
    return;
  }
  guide('允许使用摄像头', '手势在本机识别，画面不会上传');
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw { name: 'Unsupported' };
    video.muted = true;
    video.playsInline = true;
    const feed = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'user' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 60, max: 60 },
      },
      audio: false,
    });
    if (id !== session) {
      feed.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = feed;
    video.srcObject = stream;
    feed.getVideoTracks()[0].onended = () => {
      if (session === id) failCamera({ name: 'AbortError' });
    };
    guide('正在加载手势识别', '首次加载约 17 MB，请稍候', 0);
    await video.play();
    if (id !== session) return;
    busyModel ||= model().finally(() => (busyModel = null));
    await busyModel;
    if (id !== session) return;
    if (loadedHands !== handCount) await model();
    if (id !== session) return;
    await connectVoice(id);
    if (id !== session) return;
    await waitFruit();
    if (id !== session) return;
    watchVideo(id);
    ready();
  } catch (e) {
    if (session === id) failCamera(e);
  }
}
async function waitFruit() {
  if (fruit.naturalWidth) return;
  guide('正在准备水果', '即将开始', null, 'melon');
  if (fruit.complete) fruit.src = src('assets/fruit.webp');
  try {
    await fruit.decode();
  } catch {}
  if (!fruit.naturalWidth && phase === 'load') {
    session++;
    closeCam();
    screen('error');
    modal('水果加载失败', '请检查网络，重新加载游戏。', [
      ['重新加载', () => location.reload()],
      ['返回首页', home],
    ]);
  }
}
$('start').onclick = () => start('hand');
$('practice').onclick = () => start('mouse');
function countdown() {
  screen('count');
  remaining = 3;
  beep = 4;
  const input =
    mode === 'mouse' ? (touchDevice ? '手指滑过水果' : '按住左键，划过水果') : '挥动食指，划过水果';
  guide(
    input,
    charges
      ? voiceFallback
        ? '点下方按钮减速，每局两次'
        : '可喊一声或拍手减速，每局两次'
      : '0.8 秒内再次切中，连击加 5 分',
    null,
    charges ? 'mic' : 'melon',
  );
}
function pause() {
  if (!['play', 'count', 'lost', 'ready'].includes(phase)) return;
  if (recorder?.state === 'recording') recorder.pause();
  hands = [];
  touchMap.clear();
  stopVoice();
  screen('paused');
  modal(
    '休息一下',
    '<div class="stats"><div><b>' +
      score +
      '</b>当前得分</div><div><b>' +
      count +
      '</b>切开水果</div><div><b>' +
      Math.ceil(30 - elapsed) +
      's</b>剩余时间</div></div>' +
      '<button id="togglePausedSound" class="plain">' +
      (muted ? '打开音效' : '关闭音效') +
      '</button>',
    [
      [
        '继续挑战',
        async () => {
          unlock();
          const id = session;
          screen('load');
          try {
            if (mode === 'hand') await video.play();
            if (id !== session) return;
            await connectVoice(id);
            if (id !== session) return;
            if (mode === 'hand') ready();
            else countdown();
          } catch (err) {
            if (id === session) failCamera(err);
          }
        },
      ],
      ['重新挑战', () => start(mode)],
      ['回到首页', home],
    ],
    'pause',
  );
  $('togglePausedSound').onclick = () => {
    $('sound').click();
    $('togglePausedSound').textContent = muted ? '打开音效' : '关闭音效';
  };
}
$('pause').onclick = pause;
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  if (phase === 'load') home();
  else pause();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && currentModal?.canClose) {
    closeModal();
    return;
  }
  if ((e.key === ' ' || e.key === 'Escape') && phase === 'play') {
    e.preventDefault();
    pause();
  }
  if (e.key === 'Tab' && currentModal) {
    const all = [...$('panel').querySelectorAll('button:not([hidden]),input:checked,a[href]')];
    if (e.shiftKey && document.activeElement === all[0]) {
      all.at(-1).focus();
      e.preventDefault();
    } else if (!e.shiftKey && document.activeElement === all.at(-1)) {
      all[0].focus();
      e.preventDefault();
    }
  }
});
async function finish() {
  const id = ++session,
    high = score > best;
  best = Math.max(best, score);
  recent.unshift({ score, count, combo: maxCombo, hand: mode === 'hand', ice: iceUses > 0 });
  recent = recent.slice(0, 5);
  try {
    localStorage.airSliceBest = best;
    localStorage.airSliceRecent = JSON.stringify(recent);
  } catch {}
  stopRecording();
  closeCam();
  resetRecordingOption();
  screen('end');
  resize();
  backdrop();
  tone(520, 0.38, 1080, 0.11);
  tone(1280, 0.3, 1530, 0.07, 0.18);
  const summary = harvest
    .map(
      (n, i) =>
        '<span><i role="img" aria-label="' +
        ['西瓜', '橙子', '苹果', '猕猴桃'][i] +
        '" style="background-position:' +
        (i * 100) / 3 +
        '% 0"></i>' +
        n +
        '</span>',
    )
    .join('');
  modal(
    high ? '刷新纪录！' : '挑战结束',
    '<div class="bigscore"><i class="sticker cup"></i>' +
      score +
      '</div>' +
      '<small>基础分 ' +
      count * 10 +
      '　+　连击奖励 ' +
      (score - count * 10) +
      '</small>' +
      '<div class="stats"><div><b>' +
      count +
      '</b>切开水果</div><div><b>' +
      maxCombo +
      '</b>最高连击</div><div><b>' +
      best +
      '</b>历史最高</div></div>' +
      '<div class="harvest">' +
      summary +
      '</div><div id="saving"></div>',
    [
      ['再来一局', () => start(mode)],
      ['回到首页', home],
    ],
    'results',
  );
  if (saveTask) {
    $('saving').textContent = '录像处理中…';
    const blob = await saveTask;
    if (id !== session) return;
    if (!blob) {
      $('saving').textContent = '本次录像未保存';
      return;
    }
    const a = document.createElement('a');
    a.href = download = URL.createObjectURL(blob);
    a.download = '果力全开-' + Date.now() + (blob.type.includes('mp4') ? '.mp4' : '.webm');
    a.textContent = recordedAudio ? '保存本局录像' : '保存本局录像（无声）';
    $('saving').replaceChildren(a);
  }
}
// The video crop and the finger projection always use the same transform.
function frameRect(w, h) {
  const k = Math.max(W / w, H / h),
    dw = w * k,
    dh = h * k;
  return { x: (W - dw) / 2, y: (H - dh) / 2, w: dw, h: dh };
}
function backdrop() {
  if (stream && video.readyState >= 2) {
    const r = frameRect(video.videoWidth, video.videoHeight);
    c.save();
    c.translate(W, 0);
    c.scale(-1, 1);
    c.drawImage(video, r.x, r.y, r.w, r.h);
    c.restore();
  } else if (sea.naturalWidth) {
    const r = frameRect(sea.naturalWidth, sea.naturalHeight);
    c.drawImage(sea, r.x, r.y, r.w, r.h);
  } else {
    c.fillStyle = '#037dda';
    c.fillRect(0, 0, W, H);
  }
}
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
let frameId = 0,
  videoCallback = null,
  frameTime = -1;
function watchVideo(id) {
  if (!video.requestVideoFrameCallback) return;
  function sent(now) {
    if (id !== session) return;
    frameTime = now;
    frameId++;
    videoCallback = video.requestVideoFrameCallback(sent);
  }
  videoCallback = video.requestVideoFrameCallback(sent);
}
function track(now) {
  if (video.readyState < 2 || !video.videoWidth) return;
  // Some browsers advance currentTime even when the same video frame is displayed.
  const stamp = frameId && now - frameTime < 110 ? frameId : video.currentTime;
  if (stamp === previousFrame) return;
  previousFrame = stamp;
  const r = frameRect(video.videoWidth, video.videoHeight);
  const result = tracker.detectForVideo(video, now);
  const map = (p) => ({ x: r.x + (1 - p.x) * r.w, y: r.y + p.y * r.h });
  const points = result.landmarks
    .map((l, i) => {
      const side = result.handedness?.[i]?.[0],
        base = map(l[9]),
        tip = map(l[8]);
      return {
        ...tip,
        t: now,
        clock: elapsed - slowOffset,
        base,
        size: distance(map(l[0]), base),
        id: side?.categoryName,
        conf: side?.score || 0,
      };
    })
    .filter((p) => p.x >= -18 && p.x <= W + 18 && p.y >= -18 && p.y <= H + 18);
  follow(points, now);
}
function follow(points, now) {
  const cfg = profiles[level],
    pairs = [],
    matched = new Map(),
    used = new Set();
  for (const h of hands)
    for (const p of points) {
      const a = h.p,
        dt = now - a.t;
      if (dt <= 0 || dt > cfg.gap) continue;
      const d = distance(a, p),
        m = distance(a.base, p.base),
        size = Math.max(25, a.size, p.size);
      const swap = a.id && p.id && a.id !== p.id && Math.min(a.conf, p.conf) > 0.76;
      // Reconnect short gaps only when palm, hand size and direction agree.
      if (swap && (h.missing || d > 5)) continue;
      // Landmarks may retain their locations while the detector flips the two labels.
      if (
        points.length > 1 &&
        d > 5 &&
        hands.some((o) => distance(o.p, p) < 4) &&
        points.some((o) => distance(h.p, o) < 4)
      )
        continue;
      if (Math.min(a.size, p.size) < size * 0.38 || Math.abs(d - m) > size * 2.2 + 40) continue;
      if (d > Math.min(Math.hypot(W, H) * 0.88, 137 + dt * (level === 2 ? 7.2 : 5.6))) continue;
      const forward = h.vx * (p.x - a.x) + h.vy * (p.y - a.y);
      const priorSpeed = Math.hypot(h.vx, h.vy);
      if (h.missing && d > size * 2.5 && priorSpeed > 0.3 && forward < -0.45 * d * priorSpeed) continue;
      const pred = { x: a.x + h.vx * Math.min(dt, 55), y: a.y + h.vy * Math.min(dt, 55) };
      pairs.push({ p, h, cost: 0.5 * distance(pred, p) + 0.25 * d + 0.25 * m + (swap ? size * 2 : 0) });
    }
  for (const { p, h } of pairs.sort((a, b) => a.cost - b.cost)) {
    if (!used.has(h) && !matched.has(p)) {
      used.add(h);
      matched.set(p, h);
    }
  }
  const nextHands = points.map((p) => advance(matched.get(p), p));
  for (const h of hands) {
    if (used.has(h) || now - h.p.t > cfg.gap || nextHands.length >= handCount) continue;
    h.missing = true;
    nextHands.push(h);
  }
  hands = nextHands;
  if (points.length) {
    lastSeen = now;
    if (!steady) steady = now;
    if (now - steady > 650) {
      if (phase === 'ready') countdown();
      else if (phase === 'lost') {
        screen('play');
        if (recorder?.state === 'paused') recorder.resume();
      }
    }
  } else if (!hands.length) steady = 0;
}
function advance(h, p) {
  if (!h) return { p, path: [p], vx: 0, vy: 0 };
  const a = h.p,
    dt = Math.max(1, p.t - a.t),
    cfg = profiles[level],
    hand = mode === 'hand';
  const dist = distance(a, p);
  // Suppress small jitter while leaving fast movement unfiltered.
  if (hand && dist < 5) {
    const weight = 0.34 + dist * 0.11;
    p.x = a.x + (p.x - a.x) * weight;
    p.y = a.y + (p.y - a.y) * weight;
  }
  const moved = distance(a, p),
    speed = moved / dt;
  h.vx = (p.x - a.x) / dt;
  h.vy = (p.y - a.y) / dt;
  if (
    phase === 'play' &&
    moved > Math.max(hand ? (level === 2 ? 2.8 : 3.5) : 1, dt * (hand ? cfg.threshold : 0.07))
  ) {
    const width = hand ? cfg.pad + cfg.extra * clamp((speed - 0.25) / 1.6, 0, 1) : 3;
    slice(a, p, width);
  }
  h.missing = false;
  h.path.push(p);
  h.p = p;
  return h;
}

function mousePoint(e) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    s = Math.min(w / W, h / H);
  return {
    x: (e.clientX - w / 2) / s + W / 2,
    y: (e.clientY - h / 2) / s + H / 2,
    t: e.timeStamp,
    clock: elapsed - slowOffset,
  };
}
canvas.onpointerdown = (e) => {
  if (mode !== 'mouse' || phase !== 'play' || e.button !== 0 || touchMap.size >= 2) return;
  canvas.setPointerCapture(e.pointerId);
  touchMap.set(e.pointerId, advance(null, mousePoint(e)));
  hands = [...touchMap.values()];
};
canvas.onpointermove = (e) => {
  if (mode !== 'mouse' || phase !== 'play' || !touchMap.has(e.pointerId)) return;
  const samples = e.getCoalescedEvents?.();
  for (const ev of samples?.length ? samples : [e]) advance(touchMap.get(e.pointerId), mousePoint(ev));
};
canvas.onlostpointercapture =
  canvas.onpointercancel =
  canvas.onpointerup =
    (e) => {
      if (mode === 'mouse' && touchMap.delete(e.pointerId)) hands = [...touchMap.values()];
    };
function slice(a, b, width = 0) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  for (const f of objects) {
    if (f.hit || f.y > H + f.r * 0.2) continue;
    // Sweep the finger relative to the moving fruit, not just its final position.
    const time = elapsed - slowOffset;
    const dt = clamp(time - Math.max(a.clock ?? time, f.born ?? 0), 0, 0.22);
    const frac =
      a.clock != null && time > a.clock ? clamp(((f.born ?? 0) - a.clock) / (time - a.clock), 0, 1) : 0;
    const x0 = a.x + frac * dx - f.x + f.vx * dt,
      y0 = a.y + frac * dy - f.y + f.vy * dt - (gravity * dt * dt) / 2;
    const u = b.x - f.x - x0,
      v = b.y - f.y - y0;
    const t = clamp(-(x0 * u + y0 * v) / (u * u + v * v || 1), 0, 1);
    if (Math.hypot(x0 + t * u, y0 + t * v) > f.r + width) continue;
    f.hit = true;
    count++;
    harvest[f.k]++;
    combo = elapsed - lastCut <= 0.8 ? combo + 1 : 1;
    lastCut = elapsed;
    maxCombo = Math.max(maxCombo, combo);
    const add = combo > 1 ? 15 : 10;
    score += add;
    const angle = Math.atan2(dy, dx);
    if (!reduced) streaks.push({ x: f.x, y: f.y, angle, r: f.r, life: 0.18 });
    for (const s of [-1, 1])
      pieces.push({
        ...f,
        side: s,
        a: angle,
        vx: f.vx * 0.4 - s * Math.sin(angle) * 235,
        vy: f.vy * 0.25 + s * Math.cos(angle) * 235 - 130,
        spin: s * rnd(0.7, 2.4),
        life: 0.86,
      });
    const juice = ['#fd2848', '#ffac00', '#ff4751', '#b3ec0a'][f.k];
    for (let i = 0; i < (reduced ? 5 : 18); i++) {
      const dir = rnd(0, 6.283),
        v = rnd(95, 530);
      drops.push({
        x: f.x,
        y: f.y,
        vx: v * Math.cos(dir) + dx * 0.45,
        vy: v * Math.sin(dir) - 70,
        r: rnd(2, 10),
        life: rnd(0.27, 0.63),
        color: i % 5 ? juice : 'white',
      });
    }
    const tx = clamp(f.x, 45, W - 45);
    let ty = clamp(f.y - 24, 172, H - 40);
    if (texts.some((t) => t.life > 0.35 && Math.abs(t.x - tx) < 65 && Math.abs(t.y - ty) < 46)) ty += 48;
    texts.push({ x: tx, y: ty, life: 0.66, add, combo });
    cutSound(combo);
  }
}
const gravity = 1070;
function spawn() {
  const stage = Math.floor(elapsed / 10),
    n = wave === 0 ? 1 : Math.min(W < 600 ? 2 : 4, 1 + stage + (wave % 3 !== 0 ? 1 : 0));
  const spread = Math.min(182, (W * 0.72) / n),
    center =
      wave === 0 ? W * 0.5 : rnd(0.26 * W + spread * (n - 1) * 0.32, 0.74 * W - spread * (n - 1) * 0.32);
  const top = W < 600 ? rnd(234, 355) : rnd(168, 322);
  for (let i = 0; i < n; i++) {
    const k = (wave + i) % 4,
      r = Math.min([74, 60, 63, 55][k], W * 0.115);
    const x = clamp(center + spread * (i - (n - 1) * 0.5), r * 1.4, W - r * 1.4);
    const start = x + rnd(-0.14, 0.14) * W,
      y = H + r + 10 + i * 26;
    const vy = -Math.sqrt(2 * gravity * (y - top - rnd(-35, 50)));
    objects.push({
      x: start,
      y,
      r,
      k,
      born: elapsed - slowOffset,
      a: rnd(-0.6, 0.6),
      spin: rnd(-1.55, 1.55),
      vx: ((x - start) * gravity) / -vy,
      vy,
    });
  }
  wave++;
  next = elapsed + 1.62 - stage * 0.24;
}
function update(dt) {
  const step = dt - 0.58 * Math.min(dt, ice);
  slowOffset += dt - step;
  ice = Math.max(0, ice - dt);
  cooldown = Math.max(0, cooldown - dt);
  elapsed += dt;
  if (elapsed >= 30) {
    finish();
    return;
  }
  if (elapsed >= next && elapsed < 29.38) spawn();
  objects = objects.filter((f) => !f.hit && (f.y < H + f.r * 1.4 || f.vy < 0));
  for (const arr of [texts, pieces, drops, streaks]) {
    for (let i = arr.length - 1; i >= 0; i--) if ((arr[i].life -= dt) <= 0) arr.splice(i, 1);
  }
  for (const arr of [objects, pieces, drops])
    for (const f of arr) {
      const d = arr === objects ? step : dt;
      f.x += f.vx * d;
      f.y += f.vy * d + (gravity * d * d) / 2;
      f.vy += gravity * d;
      if (f.spin) f.a += f.spin * d;
    }
  for (const p of texts) p.y -= (reduced ? 20 : 92) * dt;
}

let noise;
function cutSound(combo) {
  if (!audio || muted) return;
  const gain = voiceLive ? 0.6 : 1;
  tone(690, 0.095, 95, 0.11 * gain);
  tone(470 * Math.pow(1.08, Math.min(combo, 9)), 0.23, 980 + Math.min(combo, 12) * 48, 0.11 * gain, 0.022);
  if (!noise) {
    noise = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.11), audio.sampleRate);
    const samples = noise.getChannelData(0);
    for (let j = 0; j < samples.length; j++) samples[j] = rnd(-1, 1) * (1 - j / samples.length) ** 3;
  }
  const src = audio.createBufferSource(),
    filter = audio.createBiquadFilter(),
    g = audio.createGain(),
    now = audio.currentTime;
  src.buffer = noise;
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(4800, now);
  filter.frequency.exponentialRampToValueAtTime(240, now + 0.09);
  g.gain.value = 0.14 * gain;
  src.connect(filter).connect(g).connect(effects);
  src.start();
}
function label(t, x, y, size, color = '#fff', align = 'center') {
  c.save();
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.font = '900 ' + size + 'px Slice, "PingFang SC", "Microsoft YaHei", Arial,sans-serif';
  c.lineWidth = Math.max(3, size * 0.145);
  c.lineJoin = 'round';
  c.strokeStyle = '#031e50';
  c.strokeText(t, x, y);
  c.fillStyle = color;
  c.fillText(t, x, y);
  c.restore();
}
function drawFruit(f) {
  const half = !!f.side,
    r = f.r,
    cell = fruit.naturalWidth / 4,
    ch = fruit.naturalHeight / 2,
    sz = r * (half ? 1.1 : 1.18);
  if (!cell) return;
  c.save();
  c.translate(f.x, f.y);
  c.rotate(f.a);
  c.shadowColor = '#001e48aa';
  c.shadowBlur = reduced ? 0 : 7;
  c.shadowOffsetY = 6;
  if (half) {
    c.globalAlpha = Math.min(1, f.life * 4);
    c.beginPath();
    c.rect(-sz, 0, sz * 2, sz * f.side);
    c.clip();
  }
  c.drawImage(
    fruit,
    f.k * cell + 2,
    half ? ch + 2 : 1,
    cell - 4,
    ch - 4,
    -sz,
    -sz - (half ? 0 : sz * 0.04),
    2 * sz,
    2 * sz,
  );
  c.restore();
}
function dot(x, y, r, color) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = color;
  c.fill();
}
function trails(now) {
  for (const [j, h] of hands.entries()) {
    const hue = ice > 0 ? '#92fff1' : j ? '#ffa53a' : '#02ebff';
    h.path = h.path.filter((p) => now - p.t < (reduced ? 82 : 155));
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (let z = 0; z < 3; z++) {
      c.strokeStyle = ['#02276f', hue, '#fff'][z];
      for (let i = 1; i < h.path.length; i++) {
        const a = h.path[i - 1],
          b = h.path[i],
          s = 1 - (now - b.t) / 155;
        c.lineWidth = Math.max(1, [22, 17, 8][z] * s);
        c.globalAlpha = Math.max(0.05, s);
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.stroke();
      }
    }
    c.globalAlpha = h.missing ? Math.max(0, 1 - (now - h.p.t) / profiles[level].gap) : 1;
    const { x, y } = h.p;
    c.shadowColor = hue;
    c.shadowBlur = reduced ? 0 : 12;
    dot(x, y, 14, '#00367d');
    dot(x, y, 11, hue);
    dot(x, y, 7, 'white');
    if (steady && ['ready', 'lost'].includes(phase)) {
      c.beginPath();
      c.arc(x, y, 23, -Math.PI / 2, -Math.PI / 2 + Math.min(1, (now - steady) / 650) * Math.PI * 2);
      c.strokeStyle = '#ffe034';
      c.lineWidth = 5;
      c.stroke();
    }
    c.restore();
  }
}
function pill(x, y, w, h) {
  c.beginPath();
  c.roundRect(x, y, w, h, h / 2);
  c.fillStyle = '#021c4acc';
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = '#ffffffca';
  c.stroke();
}

const sprites = new Image();
sprites.src = src('assets/icons.webp');
function sticker(id, x, y, w) {
  if (!sprites.naturalWidth) return;
  const r = sprites.naturalWidth / 2;
  c.drawImage(sprites, (id % 2) * r, Math.floor(id / 2) * r, r, r, x, y, w, w);
}
function hud() {
  const left = Math.ceil(30 - elapsed),
    s = clamp((H * canvas.clientWidth) / (canvas.clientHeight * 510), 0.73, 1);
  const k = Math.max(s, Math.min(1.52, 730 / canvas.clientHeight));
  const unit = Math.min((W - 2 * leftInset - 22) / 389, k),
    fresh = elapsed - lastCut;
  c.save();
  c.translate(leftInset, topInset);
  c.scale(unit, unit);
  pill(0, 0, 132, 51);
  sticker(3, -7, -4, 57);
  const bump = reduced ? 0 : Math.max(0, 1 - fresh / 0.18) * 5;
  label(score, 86, 25, 32 + bump, '#ffdf38');
  if (fresh < 0.8) {
    const active = combo >= 2;
    const w = active ? 132 : 99;
    c.save();
    c.translate(0, 60);
    if (active) {
      pill(0, 0, w, 39);
      label(combo + ' 连击', w / 2, 17, 22, combo >= 5 ? '#ffae55' : '#fff8b2');
    }
    const y = active ? 31 : 0;
    c.fillStyle = '#07326b';
    c.fillRect(10, y, w - 20, 5);
    c.fillStyle = active ? '#ffce22' : '#00eae9';
    c.fillRect(10, y, (w - 20) * clamp(1 - fresh / 0.8, 0, 1), 5);
    c.restore();
  }
  c.restore();
  c.save();
  c.translate(W / 2 + Math.max(0, 1 - W / 760) * 22, topInset + 25 * unit);
  c.scale(unit, unit);
  pill(-54, -25, 108, 51);
  const color = left <= 5 ? '#ff9b6e' : '#47f5ff';
  c.strokeStyle = '#406086';
  c.lineWidth = 4;
  c.beginPath();
  c.arc(-28, 0, 13, 0, Math.PI * 2);
  c.stroke();
  c.strokeStyle = color;
  c.beginPath();
  c.arc(-28, 0, 13, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(1 - elapsed / 30, 0, 1));
  c.stroke();
  label(left + 's', 15, 0, 25, left <= 5 ? '#ffbd91' : 'white');
  if (recorder?.state === 'recording') dot(54, -20, 7, '#ff4750');
  c.restore();
}
function iceEffect() {
  const intensity = Math.min(1, ice * 3),
    band = Math.min(W * 0.16, 94);
  c.save();
  c.globalAlpha = intensity;
  for (const [x, y, u, v] of [
    [0, 0, band, 0],
    [W, 0, W - band, 0],
    [0, 0, 0, band],
    [0, H, 0, H - band],
  ]) {
    const g = c.createLinearGradient(x, y, u, v);
    g.addColorStop(0, '#3bdcffc7');
    g.addColorStop(1, '#1595ee00');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
  }
  if (!reduced) {
    for (let i = 0; i < 16; i++) {
      const x = i % 2 ? W - 12 - i * 3 : 18 + i * 3,
        y = (((i * 97 + 120 - ice * 38) % H) + H) % H;
      c.save();
      c.translate(x, y);
      c.rotate(i + ice * 0.48);
      c.lineWidth = 2;
      c.strokeStyle = '#e5ffff';
      for (let j = 0; j < 3; j++) {
        c.beginPath();
        c.moveTo(-7, 0);
        c.lineTo(7, 0);
        c.stroke();
        c.rotate(Math.PI / 3);
      }
      c.restore();
    }
  }
  // The interactive timer is in the bottom button. Keep the recording uncluttered too.
  const w = Math.min(325, W * 0.72);
  c.fillStyle = '#06317d7a';
  c.fillRect(W / 2 - w / 2, H - 9, w, 6);
  c.fillStyle = '#a2ffff';
  c.fillRect(W / 2 - (w * ice) / 6, H - 9, (w * ice) / 3, 6);
  c.restore();
}
function paint(now) {
  if (phase === 'count' || phase === 'lost') {
    c.fillStyle = phase === 'count' ? '#02144342' : '#031c455a';
    c.fillRect(0, 0, W, H);
  }
  for (const f of objects) if (!f.hit) drawFruit(f);
  for (const p of pieces) drawFruit(p);
  for (const d of drops) {
    c.globalAlpha = clamp(d.life * 4, 0, 1);
    dot(d.x, d.y, d.r, d.color);
  }
  c.globalAlpha = 1;
  for (const f of streaks) {
    c.save();
    c.translate(f.x, f.y);
    c.rotate(f.angle);
    c.scale(f.r * (2.1 - f.life * 3), f.life * 28);
    c.globalAlpha = Math.min(1, f.life * 8);
    c.beginPath();
    c.moveTo(-1, 0);
    c.lineTo(0.35, -1);
    c.lineTo(1, 0);
    c.lineTo(0.35, 1);
    c.closePath();
    c.fillStyle = 'white';
    c.fill();
    c.restore();
  }
  if (phase === 'play' && ice > 0) iceEffect();
  trails(now);
  for (const f of texts) {
    c.globalAlpha = Math.min(1, f.life * 4);
    const bump = reduced ? 0 : Math.max(0, 1 - (0.66 - f.life) / 0.24) * 10;
    label('+' + f.add, f.x, f.y, clamp(W * 0.09, 31, 42) + bump, f.combo > 1 ? '#ffe12b' : 'white');
  }
  c.globalAlpha = 1;
  if (phase === 'play' || phase === 'lost') hud();
  if (phase === 'count') {
    const x = W * 0.5,
      y = H * 0.41;
    dot(x, y, 76, '#012455bd');
    c.beginPath();
    c.arc(x, y, 69, -Math.PI / 2, -Math.PI / 2 + (remaining % 1) * Math.PI * 2);
    c.strokeStyle = '#40eeff';
    c.lineWidth = 6;
    c.stroke();
    label(Math.ceil(remaining), x, y, 88, '#ffe33b');
  }
}
function loop(now) {
  requestAnimationFrame(loop);
  const dt = clamp((now - prev) / 1000, 0, 0.18);
  prev = now;
  if (!['ready', 'count', 'play', 'lost', 'load'].includes(phase)) return;
  backdrop();
  if (phase === 'load') return;
  if (mode === 'hand') {
    try {
      track(now);
    } catch (e) {
      failCamera(e);
      return;
    }
    if (now - lastSeen > 240) {
      hands = [];
      steady = 0;
    }
    if (phase === 'ready' || phase === 'lost')
      $('progress').value = steady ? clamp((now - steady) / 650, 0, 1) : 0;
    if (phase === 'count' && now - lastSeen > 600) ready();
    if (phase === 'play' && now - lastSeen > 1200) {
      screen('lost');
      steady = 0;
      guide('计时已暂停', '举手回到画面，保持片刻继续', 0);
      if (recorder?.state === 'recording') recorder.pause();
    }
  }
  if (phase === 'count') {
    remaining -= dt;
    if (remaining <= 0) {
      screen('play');
      tone(1000, 0.25, 1300, 0.06);
      if (recorder?.state === 'paused') recorder.resume();
      else if (elapsed === 0) beginRecording();
    } else if (beep !== Math.ceil(remaining)) {
      beep = Math.ceil(remaining);
      tone(540, 0.17, 540, 0.055);
    }
  }
  checkPower(now);
  if (phase === 'play') {
    update(dt);
    if (phase !== 'play') return;
    if (mode === 'hand' && now - lastSeen > 380) label('请将手移回画面', W / 2, H - 155, 22);
  }
  paint(now);
}
screen('home');
requestAnimationFrame(loop);
