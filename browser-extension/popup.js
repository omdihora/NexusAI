const extIdEl = document.getElementById('extId');
const statusEl = document.getElementById('status');
const copyBtn = document.getElementById('copyBtn');
const openBtn = document.getElementById('openNexus');

extIdEl.textContent = chrome.runtime.id;
statusEl.textContent = 'Ready • MV3 Service Worker active';

copyBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(chrome.runtime.id);
    copyBtn.textContent = 'Copied!';
    setTimeout(() => (copyBtn.textContent = 'Copy'), 1500);
  } catch {
    copyBtn.textContent = 'Select';
  }
});

openBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'RETURN_TO_NEXUS' }, (res) => {
    if (!res?.ok) statusEl.textContent = res?.error || 'Open NexusAI first.';
    else window.close();
  });
});
