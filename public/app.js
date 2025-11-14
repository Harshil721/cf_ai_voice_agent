const log = document.getElementById('log');
const form = document.getElementById('form');
const input = document.getElementById('input');
const micBtn = document.getElementById('mic');
const statusEl = document.getElementById('status');
const historyPre = document.getElementById('history');
const refreshBtn = document.getElementById('refresh');
const resetBtn = document.getElementById('reset');
const runWfBtn = document.getElementById('runWorkflow');
const wfStatus = document.getElementById('wfStatus');

const sessionId = localStorage.getItem('cf_session') || (() => {
  const id = crypto.randomUUID();
  localStorage.setItem('cf_session', id);
  return id;
})();

function addMessage(role, text) {
  const div = document.createElement('div');
  div.className = `msg ${role}`;
  div.textContent = text;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

async function ask({ text, audioB64 } = {}) {
  statusEl.textContent = 'Thinking…';
  const res = await fetch('/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId, text, audioB64 })
  });
  const data = await res.json();
  statusEl.textContent = '';
  return data.answer || '(no answer)';
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  addMessage('user', text);
  input.value = '';
  try {
    const answer = await ask({ text });
    addMessage('assistant', answer);
    await refreshHistory();
  } catch (e) {
    addMessage('assistant', 'Error: ' + e.message);
  }
});

async function refreshHistory() {
  const res = await fetch('/api/history?sessionId=' + encodeURIComponent(sessionId));
  const data = await res.json();
  historyPre.textContent = JSON.stringify(data, null, 2);
}
refreshBtn.addEventListener('click', refreshHistory);
resetBtn.addEventListener('click', async () => {
  await fetch('/api/reset', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ sessionId }) });
  log.innerHTML = '';
  historyPre.textContent = '';
});

// Simple press-and-hold recorder
let mediaRecorder, chunks = [];
let isRecording = false;
micBtn.addEventListener('mousedown', startRecording);
micBtn.addEventListener('touchstart', startRecording);
['mouseup','mouseleave','touchend','touchcancel'].forEach(ev => micBtn.addEventListener(ev, stopRecording));

async function startRecording() {
  if (isRecording) return;
  isRecording = true;
  chunks = [];
  micBtn.textContent = '⏺️';
  statusEl.textContent = 'Recording… release to send';
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  mediaRecorder = new MediaRecorder(stream);
  mediaRecorder.ondataavailable = e => chunks.push(e.data);
  mediaRecorder.onstop = async () => {
    const blob = new Blob(chunks, { type: chunks[0]?.type || 'audio/webm' });
    const reader = new FileReader();
    reader.onload = async () => {
      const b64 = reader.result; // data URL
      addMessage('user', '🎤 (voice message)');
      const answer = await ask({ audioB64: b64 });
      addMessage('assistant', answer);
      await refreshHistory();
    };
    reader.readAsDataURL(blob);
  };
  mediaRecorder.start();
}

function stopRecording() {
  if (!isRecording) return;
  isRecording = false;
  micBtn.textContent = '🎤';
  statusEl.textContent = '';
  mediaRecorder?.stop();
}

runWfBtn.addEventListener('click', async () => {
  wfStatus.textContent = 'Triggering…';
  const payload = { sessionId, text: 'Summarize our recent chat in 3 bullets.' };
  const res = await fetch('/api/workflow', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(payload) });
  const { instanceId } = await res.json();
  wfStatus.textContent = 'Instance: ' + instanceId + '\nPolling status…';
  const poll = async () => {
    const st = await fetch('/api/workflow/status?id=' + instanceId).then(r => r.json());
    wfStatus.textContent = JSON.stringify(st, null, 2);
    if (st.status === 'complete' || st.status === 'errored' || st.status === 'terminated') return;
    setTimeout(poll, 1500);
  };
  poll();
});

// Initial
refreshHistory();
