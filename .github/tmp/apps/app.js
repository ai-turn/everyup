// LOG=1 writes one nginx-style access-log line per request. /error writes an ERROR line. /peer calls http://api:8080/ and returns its answer.
const http = require('http'), who = process.env.WHO;
http.createServer((q, r) => {
  const c = q.url.startsWith('/missing') ? 404 : q.url.startsWith('/boom') ? 500 : 200;
  if (process.env.LOG) console.log(`10.0.0.1 - - [${new Date().toISOString()}] "GET ${q.url} HTTP/1.1" ${c} 2`);
  if (q.url === '/error') console.log(`ERROR ${who} database is down`);
  if (q.url === '/peer') return http.get('http://api:8080/', (p) => p.pipe(r)).on('error', (e) => r.end(String(e)));
  r.statusCode = c; r.end(who);
}).listen(8080);
if (process.env.LOG) console.log(`INFO ${who} started`);
