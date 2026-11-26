// A fake model server for the tests: answers like Ollama, an OpenAI-compatible server and the Claude API,
// with canned study notes, so every study tool can be exercised without a real model or an API key.
//   Ollama:          GET /api/version, GET /api/tags, POST /api/chat (NDJSON stream)
//   OpenAI-style:    GET /openai/v1/models, POST /openai/v1/chat/completions (SSE stream)
//   Claude API:      GET /anthropic/v1/models, POST /anthropic/v1/messages (SSE stream; key must be "good-key")
//   For assertions:  GET /log (every chat request, newest last), GET /log/clear
// Model names change behaviour: good | midfail (fails part-way through) | ratelimit (every other request gets a 429)
import http from 'node:http';

const PORT = +process.argv[2] || 11998;
const MODELS = ['good', 'midfail', 'ratelimit'];
const CLAUDE = ['claude-opus-5-5', 'claude-sonnet-5-5'];
let log = [], rateLimitCount = 0;

const allowedOrigin = o => /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o || '');
const kindOf = (user, all) => /This is part \d+ of \d+/.test(user) ? 'part'
  : /questions about one lecture/.test(all) ? 'ask'
  : /flashcards/i.test(user) ? 'flashcards'
  : /cheat sheet/i.test(user) ? 'cheatsheet'
  : /practice exam/i.test(user) ? 'exam' : 'notes';

const ANSWERS = {
  part: '- Glycolysis happens in the cytoplasm [0:05]\n- The electron transport chain makes most of the ATP [0:15]',
  ask: 'The lecturer said oxygen is the final electron acceptor [0:15].',
  flashcards: 'Q: Where does glycolysis happen?\nA: In the cytoplasm [0:05].\n\nQ: What is the final electron acceptor?\nA: Oxygen [0:15].\n\nQ: How many ATP does the electron transport chain make?\nA: About 34.',
  cheatsheet: '## Stages\n| Stage | Where | ATP |\n|---|---|---|\n| Glycolysis | Cytoplasm | 2 |\n| ETC | Mitochondria | 34 |\n\n## Likely on the exam\n- Oxygen is the final electron acceptor [0:15]',
  exam: '## Multiple choice\n1. Where does glycolysis happen?\nA) Nucleus\nB) Cytoplasm\nC) Ribosome\nD) Golgi\n\n## Short answer\n1. Explain the role of oxygen.\n\n## Answer key\n1. B) Cytoplasm.\nShort answer 1: Oxygen accepts electrons at the end of the chain.',
  notes: '## Summary\nThe lecture covered **cellular respiration** [0:00].\n\n## Key points\n### Glycolysis\n- Happens in the cytoplasm [0:05]\n\n## Key terms\n- **ATP**: the cell\'s energy currency\n\n## Things you flagged\n- Oxygen is the final electron acceptor [0:15]\n\n## Practice questions\n1. Where does glycolysis happen? *In the cytoplasm.*\n\n## To do\n- Read chapter 9',
};

function readBody(req) {
  return new Promise(resolve => { let b = ''; req.on('data', c => { b += c; }); req.on('end', () => resolve(b)); });
}

http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (allowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access, anthropic-beta');
    res.setHeader('Access-Control-Expose-Headers', 'retry-after');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') { res.writeHead(allowedOrigin(origin) ? 204 : 403); return res.end(); }
  const json = (code, obj, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };
  const url = req.url.split('?')[0];

  if (url === '/log') return json(200, log);
  if (url === '/log/clear') { log = []; rateLimitCount = 0; return json(200, { ok: true }); }
  if (url === '/api/version') return json(200, { version: '0.0-mock' });
  if (url === '/api/tags') return json(200, { models: MODELS.map(name => ({ name })) });
  if (url === '/openai/v1/models') return json(200, { object: 'list', data: MODELS.map(id => ({ id })) });

  if (url.startsWith('/anthropic/v1/')) {
    if (req.headers['x-api-key'] !== 'good-key') return json(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
    if (url === '/anthropic/v1/models') return json(200, { data: CLAUDE.map(id => ({ id, type: 'model' })) });
    if (url === '/anthropic/v1/messages' && req.method === 'POST') {
      const j = JSON.parse(await readBody(req));
      const user = String(j.messages.at(-1).content), all = [j.system || '', ...j.messages.map(m => m.content)].join('\n');
      const kind = kindOf(user, all);
      log.push({ api: 'anthropic', model: j.model, kind, effort: j.output_config?.effort, fallbacks: j.fallbacks, beta: req.headers['anthropic-beta'] || '', roles: j.messages.map(m => m.role) });
      if (!CLAUDE.includes(j.model)) return json(404, { type: 'error', error: { type: 'not_found_error', message: `model: ${j.model}` } });
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const ev = (type, obj) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...obj })}\n\n`);
      ev('message_start', { message: { id: 'msg_mock', model: j.model, content: [] } });
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      for (const piece of ANSWERS[kind].match(/[\s\S]{1,12}/g)) ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: piece } });
      ev('content_block_stop', { index: 0 });
      ev('message_delta', { delta: { stop_reason: 'end_turn' } });
      ev('message_stop', {});
      return res.end();
    }
  }

  const ollama = url === '/api/chat', openai = url === '/openai/v1/chat/completions';
  if ((ollama || openai) && req.method === 'POST') {
    const j = JSON.parse(await readBody(req));
    const user = String(j.messages.at(-1).content), all = j.messages.map(m => m.content).join('\n');
    const kind = kindOf(user, all);
    log.push({ api: ollama ? 'ollama' : 'openai', model: j.model, kind, roles: j.messages.map(m => m.role), slides: /The lecture's slides/.test(all), auth: req.headers.authorization || '' });
    if (j.model === 'ratelimit' && rateLimitCount++ % 2 === 0) return json(429, { error: { message: 'Rate limit reached (mock)' } }, { 'retry-after': '1' });
    if (!MODELS.includes(j.model)) return json(404, { error: `model "${j.model}" not found, try pulling it first` });
    res.writeHead(200, { 'Content-Type': ollama ? 'application/x-ndjson' : 'text/event-stream' });
    const send = obj => res.write(ollama ? JSON.stringify(obj) + '\n' : `data: ${JSON.stringify(obj)}\n\n`);
    const pieces = ANSWERS[kind].match(/[\s\S]{1,12}/g);
    for (let i = 0; i < pieces.length; i++) {
      if (j.model === 'midfail' && i === 3) { send({ error: 'CUDA out of memory (mock)' }); return res.end(); }
      send(ollama ? { message: { role: 'assistant', content: pieces[i] }, done: false } : { choices: [{ delta: { content: pieces[i] } }] });
    }
    if (ollama) send({ message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop' });
    else { send({ choices: [{ delta: {}, finish_reason: 'stop' }] }); res.write('data: [DONE]\n\n'); }
    return res.end();
  }
  res.writeHead(404); res.end('not found');
}).listen(PORT, '127.0.0.1', () => console.log(`mock model server on ${PORT}`));
