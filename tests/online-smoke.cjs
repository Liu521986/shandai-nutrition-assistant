const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');

const base = process.env.SMOKE_URL || 'http://127.0.0.1:3000';
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const port = 9333;
const browser = spawn(edge, [
  '--headless=new', '--disable-gpu', '--no-first-run',
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${process.env.TEMP}/shandai-online-smoke`,
  `${base}/login`,
], { stdio: 'ignore' });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function targets() {
  for (let i = 0; i < 30; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`);
      const pages = await response.json();
      const page = pages.find(item => item.type === 'page');
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error('Edge debugging endpoint did not start.');
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  };
  return {
    call(method, params = {}) {
      const callId = ++id;
      socket.send(JSON.stringify({ id: callId, method, params }));
      return new Promise((resolve, reject) => pending.set(callId, { resolve, reject }));
    },
    close: () => socket.close(),
  };
}

(async () => {
  const target = await targets();
  const cdp = await connect(target.webSocketDebuggerUrl);
  const evaluate = async expression => {
    const result = await cdp.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };

  await sleep(2000);
  const initial = await evaluate(`({
    title: document.title,
    heading: document.querySelector('h2')?.textContent,
    background: getComputedStyle(document.body).backgroundColor,
    formWidth: Math.round(document.querySelector('form')?.getBoundingClientRect().width || 0),
    scripts: document.scripts.length
  })`);
  assert.equal(initial.heading, '欢迎回到膳待');
  assert.notEqual(initial.background, 'rgba(0, 0, 0, 0)');
  assert.ok(initial.formWidth > 250);
  assert.ok(initial.scripts > 0);

  const switched = await evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find(item => item.textContent.includes('没有账号'));
    button?.click();
    return new Promise(resolve => setTimeout(() => resolve(document.querySelector('h2')?.textContent), 150));
  })()`);
  assert.equal(switched, '注册膳待账号');

  await cdp.call('Page.navigate', { url: `${base}/takeout` });
  await sleep(2000);
  const redirected = await evaluate('location.pathname');
  assert.equal(redirected, '/login');

  console.log(JSON.stringify({ passed: true, initial, switched, redirected }, null, 2));
  cdp.close();
})().finally(() => browser.kill()).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
