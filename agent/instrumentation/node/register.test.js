'use strict';

// Run: node --test agent/instrumentation/node/register.test.js
// No npm install needed: without the OTel packages register.js logs one line and skips the SDK.
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { execFileSync } = require('node:child_process');
const { captureRequestBody, captureResponseBody } = require('./register.js');

const LIMIT = 8192; // EVERYUP_BODY_MAX_BYTES default
const SECRET = 'fake-value-for-test';

function fakeSpan() {
  const events = [];
  return { events, addEvent: (name, attributes) => events.push({ name, attributes }) };
}

function sendRequest(...chunks) {
  const span = fakeSpan();
  const req = new EventEmitter();
  captureRequestBody(span, req);
  for (const chunk of chunks) req.emit('data', Buffer.from(chunk));
  req.emit('end');
  return span.events;
}

function sendResponse(...chunks) {
  const span = fakeSpan();
  const res = { write() {}, end() {} };
  captureResponseBody(span, res);
  for (const chunk of chunks) res.write(chunk);
  res.end();
  return span.events;
}

for (const [direction, send] of [['request', sendRequest], ['response', sendResponse]]) {
  const only = (events) => {
    assert.strictEqual(events.length, 1);
    assert.strictEqual(events[0].name, `${direction}_body_masked`);
    assert.ok(!JSON.stringify(events).includes('fake'), 'secret left the app');
    return events[0].attributes;
  };
  const omitted = (attrs, reason) => {
    assert.ok(!('body' in attrs), 'unmasked content must not be sent');
    assert.strictEqual(attrs.mask_applied, false);
    assert.strictEqual(attrs.body_omitted, reason);
  };

  test(`${direction}: complete JSON is masked at any depth`, () => {
    const text = JSON.stringify({ user: 'kim', Password: SECRET, list: [{ token: { raw: SECRET } }] });
    const attrs = only(send(text.slice(0, 20), text.slice(20)));
    assert.deepStrictEqual(JSON.parse(attrs.body), { user: 'kim', Password: '***', list: [{ token: '***' }] });
    assert.strictEqual(attrs.mask_applied, true);
    assert.strictEqual(attrs.body_truncated, false);
    assert.strictEqual(attrs.body_size, text.length);
  });

  test(`${direction}: JSON cut at the limit is masked, not sent raw`, () => {
    const text = JSON.stringify({ password: SECRET, note: 'a "b", {c} \\', rows: Array(2000).fill({ id: 1, secret: SECRET }) });
    const attrs = only(send(text));
    const body = JSON.parse(attrs.body);
    assert.strictEqual(body.password, '***');
    assert.strictEqual(body.note, 'a "b", {c} \\');
    assert.ok(body.rows.length > 100, 'the readable part is kept');
    assert.strictEqual(attrs.mask_applied, true);
    assert.strictEqual(attrs.body_truncated, true);
    assert.strictEqual(attrs.body_size, text.length);
  });

  test(`${direction}: no cut position leaks a secret`, () => {
    // Slides the limit across every byte of the sensitive part, multi-byte and escapes included.
    const tail = `"n":"한글","password":"${SECRET}\\"${SECRET}","token":["${SECRET}",{"k":"${SECRET}"}],"end":1}`;
    for (let i = 0; i <= Buffer.byteLength(tail); i++) {
      const pad = 'x'.repeat(LIMIT - '{"pad":"",'.length - i);
      const attrs = only(send(`{"pad":"${pad}",${tail}`));
      assert.strictEqual(JSON.parse(attrs.body).pad, pad);
    }
  });

  test(`${direction}: bodies that cannot be masked are withheld with a reason`, () => {
    const pad = 'x'.repeat(LIMIT);
    for (const text of [
      `{"password":"${SECRET}",}`, // broken JSON
      `{"password":"${SECRET}"`, // incomplete JSON below the limit
      `{"password":"${SECRET}" oops, "pad":"${pad}"}`, // broken and cut
      `{"a":1}\n{"password":"${SECRET}"}\n${pad}`, // NDJSON
      `username=kim&password=${SECRET}`,
      `username=kim&password=${SECRET}&pad=${pad}`,
      `password is ${SECRET}`,
      `password is ${SECRET} ${pad}`,
      `"${SECRET}"`, // bare JSON scalar: no field name to mask by
    ]) omitted(only(send(text)), 'not_json');
    omitted(send('123456')[0].attributes, 'not_json');
  });

  test(`${direction}: an empty body records nothing`, () => {
    assert.deepStrictEqual(send(), []);
    assert.deepStrictEqual(send(''), []);
  });
}

test('nesting deep enough to overflow the stack is withheld, not thrown', () => {
  const text = '[' .repeat(8000) + `{"password":"${SECRET}"}` + ']'.repeat(8000);
  assert.ok(!JSON.stringify(sendRequest(text)).includes(SECRET));
});

const SPELLINGS = ['password', 'PASSWORD', 'token', 'Secret', 'access_token', 'accessToken', 'access-token', 'ACCESS_TOKEN',
  'refresh_token', 'refreshToken', 'Refresh-Token', 'api_key', 'apiKey', 'api-key', 'APIKey'];
const NOT_SECRET = ['tokenCount', 'token_count', 'tokens', 'passwordHint', 'secretary', 'accessTokenExpiresIn', 'key'];

test('default fields match in any spelling, but only as whole names', () => {
  const body = Object.fromEntries([...SPELLINGS, ...NOT_SECRET].map((key) => [key, 'v']));
  const [{ attributes }] = sendRequest(JSON.stringify(body));
  const masked = JSON.parse(attributes.body);
  assert.deepStrictEqual(Object.keys(masked).filter((key) => masked[key] === '***'), SPELLINGS);
});

test('EVERYUP_MASKED_BODY_FIELDS replaces the defaults and ignores only case', () => {
  const script = `
    const { EventEmitter } = require('node:events');
    const req = new EventEmitter();
    require('./register.js').captureRequestBody({ addEvent: (_, a) => console.log(a.body) }, req);
    req.emit('data', Buffer.from('{"card_no":1,"CARD_NO":1,"cardNo":1,"password":1}'));
    req.emit('end');`;
  const out = execFileSync(process.execPath, ['-e', script], {
    cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, EVERYUP_MASKED_BODY_FIELDS: ' card_no ' },
  });
  assert.deepStrictEqual(JSON.parse(out), { card_no: '***', CARD_NO: '***', cardNo: 1, password: 1 });
});
