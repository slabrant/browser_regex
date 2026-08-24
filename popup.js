const q = document.getElementById('q');
const prev = document.getElementById('prev');
const next = document.getElementById('next');
const status = document.getElementById('status');
const boxes = { i: document.getElementById('f-i'), m: document.getElementById('f-m'), s: document.getElementById('f-s') };

let port = null;
let timer = null;

function flags() {
  return Object.keys(boxes).filter((f) => boxes[f].checked).join('');
}

function setStatus(text, isError) {
  status.textContent = text;
  document.body.classList.toggle('error', !!isError);
}

function render(msg) {
  if (msg.error) {
    setStatus(msg.error, true);
    prev.disabled = next.disabled = true;
    return;
  }
  const has = msg.count > 0;
  prev.disabled = next.disabled = !has;
  if (!q.value) setStatus('');
  else if (!has) setStatus('no matches');
  else setStatus(`${msg.index + 1}/${msg.count}${msg.truncated ? '+' : ''}`);
}

function send(message) {
  if (!port) return;
  try {
    port.postMessage(message);
  } catch {
    setStatus('page reloaded - reopen', true);
    port = null;
  }
}

function search() {
  send({ type: 'search', pattern: q.value, flags: flags() });
  chrome.storage.local.set({ pattern: q.value, flags: flags() });
}

function scheduleSearch() {
  clearTimeout(timer);
  timer = setTimeout(search, 150);
}

async function connect() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return setStatus('no active tab', true);
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  } catch {
    setStatus('cannot search this page', true);
    q.disabled = true;
    return;
  }
  port = chrome.tabs.connect(tab.id, { name: 'rgxf' });
  port.onMessage.addListener(render);
  port.onDisconnect.addListener(() => { port = null; });
  if (q.value) search();
}

async function restore() {
  const saved = await chrome.storage.local.get(['pattern', 'flags']);
  q.value = saved.pattern || '';
  for (const f of Object.keys(boxes)) boxes[f].checked = (saved.flags || '').includes(f);
  q.select();
}

q.addEventListener('input', scheduleSearch);
for (const f of Object.keys(boxes)) boxes[f].addEventListener('change', search);

q.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    clearTimeout(timer);
    send({ type: 'nav', delta: e.shiftKey ? -1 : 1 });
  } else if (e.key === 'Escape') {
    window.close();
  }
});

prev.addEventListener('click', () => send({ type: 'nav', delta: -1 }));
next.addEventListener('click', () => send({ type: 'nav', delta: 1 }));

restore().then(connect);
