/*
 * Error reporting to the self-hosted GlitchTip (Sentry-compatible store API).
 *
 * Dependency-free on purpose: no SDK, no lockfile churn. Errors only, no
 * request bodies, headers, cookies or user data are ever sent.
 *
 * Off unless the SENTRY_DSN environment variable is set. The DSN is never
 * committed; it is passed to the container at run time.
 */
'use strict';

const os = require('os');

const THROTTLE_MS = 10 * 1000;
const lastSent = new Map();
let dsn = null;

function parseDsn(raw) {
  try {
    const u = new URL(raw);
    const projectId = u.pathname.replace(/^\/+|\/+$/g, '');
    if (!u.username || !projectId) return null;
    return {
      publicKey: u.username,
      projectId,
      storeUrl: `${u.protocol}//${u.host}/api/${projectId}/store/`,
    };
  } catch (e) {
    return null;
  }
}

function init() {
  if (dsn || !process.env.SENTRY_DSN) return false;
  dsn = parseDsn(process.env.SENTRY_DSN);
  if (!dsn) {
    console.warn('SENTRY_DSN is set but could not be parsed; error reporting is off.');
    return false;
  }
  process.on('uncaughtException', err => {
    captureException(err, { mechanism: 'uncaughtException' }).finally(() => {
      console.error(err);
      process.exit(1);
    });
  });
  process.on('unhandledRejection', reason => {
    captureException(reason, { mechanism: 'unhandledRejection' });
  });
  return true;
}

function frames(stack) {
  return String(stack || '')
    .split('\n')
    .slice(1, 40)
    .map(line => {
      const m = line.match(/at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/);
      if (!m) return null;
      return { function: m[1] || '?', filename: m[2], lineno: Number(m[3]), colno: Number(m[4]) };
    })
    .filter(Boolean)
    .reverse();
}

function captureException(err, extra) {
  if (!dsn) return Promise.resolve();
  const error = err instanceof Error ? err : new Error(String(err));
  const key = `${error.name}:${error.message}`;
  const now = Date.now();
  if (now - (lastSent.get(key) || 0) < THROTTLE_MS) return Promise.resolve();
  lastSent.set(key, now);

  const event = {
    event_id: require('crypto').randomUUID().replace(/-/g, ''),
    timestamp: new Date().toISOString(),
    platform: 'node',
    level: 'error',
    logger: 'parse-dashboard',
    server_name: os.hostname(),
    environment: process.env.SENTRY_ENVIRONMENT || 'production',
    release: process.env.SENTRY_RELEASE || undefined,
    exception: {
      values: [{ type: error.name, value: error.message, stacktrace: { frames: frames(error.stack) } }],
    },
    extra: extra || undefined,
  };
  return send(event);
}

function send(event) {
  const auth = `Sentry sentry_version=7, sentry_client=parse-dashboard-glitchtip/1.0, sentry_key=${dsn.publicKey}`;
  return fetch(dsn.storeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Sentry-Auth': auth },
    body: JSON.stringify(event),
    signal: AbortSignal.timeout(5000),
  }).then(r => { if (!r.ok) console.warn('GlitchTip rejected an error report: HTTP ' + r.status); }).catch(() => {});
}

// Express error handler: report, then let the next handler answer.
function expressErrorHandler(err, req, res, next) {
  captureException(err, { route: req.method + ' ' + (req.route && req.route.path || req.path) });
  next(err);
}

// A small inline script for the HTML pages so browser errors are reported too.
// It carries only the public key and project id, which every browser report needs.
function browserSnippet() {
  if (!dsn) return '';
  const cfg = JSON.stringify({ url: dsn.storeUrl, key: dsn.publicKey }).replace(/</g, '\\u003c');
  return `<script>(function(c){var s={};function r(e,m){try{var x=e||{},k=(x.name||'Error')+':'+(x.message||m);if(s[k]&&Date.now()-s[k]<10000)return;s[k]=Date.now();var b={event_id:(crypto.randomUUID?crypto.randomUUID():String(Math.random()).slice(2)+Date.now()).replace(/-/g,'').slice(0,32).padEnd(32,'0'),timestamp:new Date().toISOString(),platform:'javascript',level:'error',logger:'parse-dashboard-browser',request:{url:location.origin+location.pathname},exception:{values:[{type:x.name||'Error',value:String(x.message||m||x),stacktrace:x.stack?{frames:String(x.stack).split('\\n').slice(0,40).map(function(l){return{function:l.trim()}}).reverse()}:undefined}]}};fetch(c.url+'?sentry_version=7&sentry_client=parse-dashboard-browser%2F1.0&sentry_key='+c.key,{method:'POST',keepalive:true,headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify(b)}).catch(function(){})}catch(_){}}addEventListener('error',function(e){r(e.error,e.message)});addEventListener('unhandledrejection',function(e){r(e.reason,'Unhandled rejection')})})(${cfg});</script>`;
}

module.exports = { init, captureException, expressErrorHandler, browserSnippet };
