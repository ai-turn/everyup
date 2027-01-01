import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Which Verify jobs a diff needs. Anything else (README, plans/, root markdown) runs nothing.
const RULES = {
  backend: /^web\/backend\//,
  // The Docker Collector asks databases the same as the server command, which its tests compare.
  agent: /^(agent\/|web\/backend\/internal\/api\/handlers\/collector_install\.sh$)/,
  frontend: /^web\/frontend\//, // lint, typecheck, unit tests, and e2e
  docs: /^docs\//,
  // Image smoke tests catch packaging breakage, which comes from the Dockerfile, the build context,
  // dependency manifests, and files copied in as-is. Code itself is covered by the jobs above.
  webImage: /^(web\/Dockerfile|\.dockerignore|web\/frontend\/(package\.json|pnpm-lock\.yaml|vite\.config\.ts)|web\/backend\/(go\.mod|go\.sum|config\.example\.json))$/,
  agentImage: /^agent\/(Dockerfile|\.dockerignore|go\.mod|go\.sum|instrumentation\/.*)$/,
};
// CI itself or root dependency files: run everything.
const EVERYTHING = /^(\.github\/(workflows|scripts)\/|package\.json$|pnpm-lock\.yaml$)/;

export const ALL = Object.fromEntries(Object.keys(RULES).map(job => [job, true]));

export function jobsFor(paths) {
  if (paths.some(path => EVERYTHING.test(path))) return { ...ALL };
  return Object.fromEntries(Object.entries(RULES).map(([job, rule]) => [job, paths.some(path => rule.test(path))]));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  // Release runs (tag pushes, workflow_call) and manual runs have no diff base and run everything.
  let jobs = { ...ALL };
  // A pull_request checks out the merge commit; its first parent is the base branch as merged.
  const base = process.env.GITHUB_EVENT_NAME === 'pull_request' ? 'HEAD^1'
    : process.env.GITHUB_EVENT_NAME === 'push' ? event.before : undefined;
  if (base && !/^0+$/.test(base) && !process.env.GITHUB_REF.startsWith('refs/tags/')) {
    const paths = execFileSync('git', ['diff', '--name-only', base, 'HEAD'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    jobs = jobsFor(paths);
  }
  const images = JSON.stringify(['web', 'agent'].filter(kind => jobs[`${kind}Image`]));
  const lines = [...Object.entries(jobs).map(([job, run]) => `${job}=${run}`), `images=${images}`];
  console.log(lines.join('\n'));
  appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
}
