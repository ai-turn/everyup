/**
 * EveryUp Node.js instrumentation bootstrap.
 *
 * Injected without code changes via the generated compose override:
 *   NODE_OPTIONS: "--require /everyup/node/register.js"
 *   OTEL_EXPORTER_OTLP_ENDPOINT: "http://everyup-agent:4318"
 *   OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf"
 *
 * Headers: enabled with the standard OTel env var, e.g.
 *   OTEL_INSTRUMENTATION_HTTP_CAPTURE_HEADERS_SERVER_REQUEST: "content-type,user-agent"
 * Bodies (opt-in): EVERYUP_CAPTURE_BODIES=true emits the EveryUp span-event
 * contract (`request_body_masked` / `response_body_masked` with a `body`
 * attribute) — truncated and masked HERE, before anything leaves the app. A body
 * that cannot be masked is not sent: the event carries `body_omitted` instead.
 */
'use strict';

const BODY_CAPTURE = process.env.EVERYUP_CAPTURE_BODIES === 'true';
const MAX_BODY_BYTES = clampInt(process.env.EVERYUP_BODY_MAX_BYTES, 8192, 256, 65536);
// A custom list replaces the defaults and matches as written, ignoring case. The
// defaults also ignore - and _, so access_token covers accessToken and Access-Token.
// Whole names only: token does not match tokenCount.
const CUSTOM_MASKED_FIELDS = process.env.EVERYUP_MASKED_BODY_FIELDS;
const fieldName = (s) => (CUSTOM_MASKED_FIELDS ? s : s.replace(/[-_]/g, '')).toLowerCase();
const MASKED_FIELDS = (CUSTOM_MASKED_FIELDS || 'password,token,secret,access_token,refresh_token,api_key')
  .split(',').map((s) => fieldName(s.trim())).filter(Boolean);

// The Node http instrumentation has no built-in env support for header
// capture (unlike the Java agent), so we wire these ourselves. Produces the
// standard `http.request.header.<name>` span attributes; sensitive names are
// masked again at ingest regardless.
function headerList(raw) {
  return (raw || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}
const CAPTURE_REQUEST_HEADERS = headerList(process.env.OTEL_INSTRUMENTATION_HTTP_CAPTURE_HEADERS_SERVER_REQUEST);
const CAPTURE_RESPONSE_HEADERS = headerList(process.env.OTEL_INSTRUMENTATION_HTTP_CAPTURE_HEADERS_SERVER_RESPONSE);

function clampInt(raw, fallback, min, max) {
  const n = parseInt(raw || '', 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

// Masks configured field names anywhere in a JSON object or array. Returns null
// for anything else (broken JSON, forms, plain text, compressed bytes): without
// field names there is nothing to mask by, so the caller must not send it.
function maskBody(text, truncated) {
  try {
    const doc = JSON.parse(truncated ? closeCutJson(text) : text);
    if (doc === null || typeof doc !== 'object') return null;
    maskInPlace(doc);
    return JSON.stringify(doc);
  } catch {
    return null;
  }
}

// Only the first MAX_BODY_BYTES are kept in memory, so a longer JSON body ends
// mid-value. Drops the unfinished tail and closes the open brackets; JSON.parse
// then validates the result, so a mistake here withholds the body, never leaks it.
function closeCutJson(text) {
  let closers = '';
  let safe = null; // [end of the last complete element, brackets still open there]
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
    } else if (c === '{' || c === '[') {
      closers = (c === '{' ? '}' : ']') + closers;
      safe = [i + 1, closers];
    } else if (c === '}' || c === ']') {
      closers = closers.slice(1);
      safe = [i + 1, closers];
    } else if (c === ',') {
      safe = [i, closers];
    }
  }
  return safe ? text.slice(0, safe[0]) + safe[1] : text;
}

function maskInPlace(node) {
  if (Array.isArray(node)) {
    node.forEach(maskInPlace);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  for (const key of Object.keys(node)) {
    if (MASKED_FIELDS.includes(fieldName(key))) {
      node[key] = '***';
    } else {
      maskInPlace(node[key]);
    }
  }
}

function addBodyEvent(span, eventName, chunks, totalBytes) {
  if (totalBytes === 0) return;
  const truncated = totalBytes > MAX_BODY_BYTES;
  const body = maskBody(Buffer.concat(chunks).toString('utf8'), truncated);
  span.addEvent(eventName, {
    ...(body === null ? { body_omitted: 'not_json' } : { body }),
    body_size: totalBytes,
    body_truncated: truncated,
    mask_applied: body !== null,
  });
}

// Mirrors an incoming request's body by wrapping emit('data') — never attaches
// a 'data' listener itself, so the stream only flows when the app consumes it
// (an extra listener would start the flow early and could starve the app).
function captureRequestBody(span, req) {
  const chunks = [];
  let bytes = 0;
  let kept = 0;
  const origEmit = req.emit;
  req.emit = function (event, ...args) {
    if (event === 'data') {
      const chunk = Buffer.isBuffer(args[0]) ? args[0] : Buffer.from(String(args[0]));
      bytes += chunk.length;
      if (kept < MAX_BODY_BYTES) {
        const room = MAX_BODY_BYTES - kept;
        chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
        kept = Math.min(kept + chunk.length, MAX_BODY_BYTES);
      }
    } else if (event === 'end') {
      addBodyEvent(span, 'request_body_masked', chunks, bytes);
    }
    return origEmit.apply(this, [event, ...args]);
  };
}

// Captures the outgoing response body by wrapping write/end — safe, we only
// observe what the app writes.
function captureResponseBody(span, res) {
  const chunks = [];
  let bytes = 0;
  let kept = 0;
  const keep = (data) => {
    if (data === undefined || data === null || typeof data === 'function') return;
    const chunk = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
    bytes += chunk.length;
    if (kept < MAX_BODY_BYTES) {
      const room = MAX_BODY_BYTES - kept;
      chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
      kept = Math.min(kept + chunk.length, MAX_BODY_BYTES);
    }
  };
  const origWrite = res.write;
  const origEnd = res.end;
  res.write = function (data, ...rest) {
    keep(data);
    return origWrite.apply(this, [data, ...rest]);
  };
  res.end = function (data, ...rest) {
    keep(data);
    addBodyEvent(span, 'response_body_masked', chunks, bytes);
    return origEnd.apply(this, [data, ...rest]);
  };
}

// Everything below — including the requires — is fenced: instrumentation must
// never take the app down, even if the shared volume is mid-sync or missing
// dependencies.
try {
  const { NodeSDK } = require('@opentelemetry/sdk-node');
  const { getNodeAutoInstrumentations } = require('@opentelemetry/auto-instrumentations-node');

  // Traces and logs only: the SDK would send metrics too unless told otherwise. The variable goes back
  // afterwards, because the app may have an SDK of its own.
  const metrics = process.env.OTEL_METRICS_EXPORTER;
  if (!metrics) process.env.OTEL_METRICS_EXPORTER = 'none';
  const sdk = new NodeSDK({
    instrumentations: [
      getNodeAutoInstrumentations({
        '@opentelemetry/instrumentation-http': {
          headersToSpanAttributes: {
            server: {
              requestHeaders: CAPTURE_REQUEST_HEADERS,
              responseHeaders: CAPTURE_RESPONSE_HEADERS,
            },
          },
          requestHook: (span, request) => {
            // Server side only: IncomingMessage has a url; ClientRequest does not.
            if (!BODY_CAPTURE || typeof request.url !== 'string') return;
            try { captureRequestBody(span, request); } catch { /* never break the app */ }
          },
          responseHook: (span, response) => {
            // Server side only: ServerResponse has writeHead.
            if (!BODY_CAPTURE || typeof response.writeHead !== 'function') return;
            try { captureResponseBody(span, response); } catch { /* never break the app */ }
          },
        },
      }),
    ],
  });

  sdk.start();
  if (metrics === undefined) delete process.env.OTEL_METRICS_EXPORTER;
  process.on('SIGTERM', () => { sdk.shutdown().catch(() => {}); });
} catch (err) {
  // eslint-disable-next-line no-console
  console.error('[everyup] OTel bootstrap failed (app continues uninstrumented):', err && err.message);
}

// For register.test.js; `node --require` ignores exports.
module.exports = { captureRequestBody, captureResponseBody };
