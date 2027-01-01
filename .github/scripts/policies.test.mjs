import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ALL, jobsFor } from './changes.mjs';
import { releaseTags } from './release-tags.mjs';
import { artifactName, findReusableRun } from './reuse-e2e.mjs';

const none = { backend: false, agent: false, frontend: false, docs: false, webImage: false, agentImage: false };
test('each area runs only its own jobs', () => {
  assert.deepEqual(jobsFor(['docs/guide/introduction.md']), { ...none, docs: true });
  assert.deepEqual(jobsFor(['web/backend/internal/api/routes.go']), { ...none, backend: true });
  assert.deepEqual(jobsFor(['agent/internal/collector/docker.go']), { ...none, agent: true });
  assert.deepEqual(jobsFor(['web/backend/internal/api/handlers/collector_install.sh']), { ...none, backend: true, agent: true });
  assert.deepEqual(jobsFor(['web/frontend/src/App.tsx', 'web/frontend/e2e/servers.spec.ts']), { ...none, frontend: true });
  assert.deepEqual(jobsFor(['README.md', 'plans/x.md', 'CONTEXT.md']), none);
  assert.deepEqual(jobsFor([]), none);
});
test('each image is smoke-tested only when its packaging inputs change', () => {
  for (const path of ['web/Dockerfile', '.dockerignore', 'web/frontend/pnpm-lock.yaml', 'web/frontend/package.json', 'web/backend/go.sum', 'web/backend/config.example.json']) {
    const jobs = jobsFor([path]);
    assert.equal(jobs.webImage, true, path);
    assert.equal(jobs.agentImage, false, path);
  }
  for (const path of ['agent/Dockerfile', 'agent/go.mod', 'agent/instrumentation/node/package-lock.json']) {
    const jobs = jobsFor([path]);
    assert.equal(jobs.agentImage, true, path);
    assert.equal(jobs.webImage, false, path);
  }
  assert.deepEqual(jobsFor(['.github/scripts/smoke-image.sh']), { ...ALL });
});
test('CI and root dependency changes run everything', () => {
  for (const path of ['.github/workflows/ci.yml', '.github/scripts/reuse-e2e.mjs', 'pnpm-lock.yaml', 'package.json']) {
    assert.deepEqual(jobsFor(['docs/a.md', path]), { ...ALL }, path);
  }
  assert.deepEqual(jobsFor(['.github/pr-assets/after.png']), none);
});
test('the newest stable release moves its minor alias and latest', () => {
  assert.deepEqual(releaseTags('refs/tags/v1.2.3'), ['1.2.3', '1.2', 'latest']);
  // Prereleases and non-release tags never outrank a stable version.
  assert.deepEqual(releaseTags('refs/tags/v1.2.3', ['v1.2.3', 'v1.2.2', 'v2.0.0-rc.1', 'v0.9.0-legacy-ui', 'nightly']), ['1.2.3', '1.2', 'latest']);
});
test('re-releasing an older stable version cannot roll back latest or its minor alias', () => {
  assert.deepEqual(releaseTags('refs/tags/v1.2.3', ['v1.3.0']), ['1.2.3', '1.2']);
  assert.deepEqual(releaseTags('refs/tags/v1.2.3', ['v1.2.4']), ['1.2.3']);
});
test('prereleases publish only their own version tag', () => {
  assert.deepEqual(releaseTags('refs/tags/v1.2.3-rc.1'), ['1.2.3-rc.1']);
  assert.deepEqual(releaseTags('refs/tags/v0.9.0-legacy-ui'), ['0.9.0-legacy-ui']);
});
test('main and invalid refs cannot publish any image tag', () => {
  for (const ref of ['refs/heads/main', 'refs/heads/feature', 'refs/tags/vfoo', 'refs/tags/v01.2.3', 'refs/tags/v1.2.3-rc.01', 'refs/tags/v1.2']) {
    assert.throws(() => releaseTags(ref), undefined, ref);
  }
});

const tree = 'a'.repeat(40);
const reuseInput = (run, extra = {}) => ({
  tree, repository: 'o/r', workflowPath: '.github/workflows/ci.yml', currentRunId: 9,
  artifacts: [{ name: artifactName(tree), workflow_run: { id: 1 } }],
  runs: { 1: { id: 1, event: 'pull_request', path: '.github/workflows/ci.yml', head_repository: { full_name: 'o/r' }, status: 'completed', conclusion: 'success', ...run } },
  ...extra,
});
test('main reuses a successful same-repo PR run that passed e2e on the same tree', () => {
  assert.equal(findReusableRun(reuseInput()).run.id, 1);
});
test('main runs e2e unless the PR run is complete, successful, and from this workflow and repo', () => {
  for (const run of [{ status: 'in_progress', conclusion: null }, { conclusion: 'failure' }, { conclusion: 'cancelled' },
    { event: 'push' }, { path: '.github/workflows/other.yml' }, { head_repository: { full_name: 'fork/r' } }]) {
    assert.equal(findReusableRun(reuseInput(run)).run, undefined, JSON.stringify(run));
  }
});
test('main runs e2e for a new tree or when the only record is its own run', () => {
  assert.equal(findReusableRun(reuseInput({}, { artifacts: [] })).run, undefined);
  assert.equal(findReusableRun(reuseInput({}, { artifacts: [{ name: artifactName('b'.repeat(40)), workflow_run: { id: 1 } }] })).run, undefined);
  assert.equal(findReusableRun(reuseInput({}, { currentRunId: 1 })).run, undefined);
});
test('a qualifying run is found past rejected ones', () => {
  const input = reuseInput({ conclusion: 'failure' });
  input.artifacts.push({ name: artifactName(tree), workflow_run: { id: 2 } });
  input.runs[2] = { ...input.runs[1], id: 2, conclusion: 'success' };
  assert.equal(findReusableRun(input).run.id, 2);
});

// A name missing from the Compose file makes a value in .env do nothing, silently.
test('the Compose files pass every environment variable the docs list', () => {
  const names = (path, line) => [...readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').matchAll(line)].map(m => m[1]).sort();
  const documented = names('docs/reference/web.md', /^- \*\*`(EVERYUP_\w+)`\*\*/gm);
  assert.ok(documented.length > 20);
  assert.deepEqual(names('docs/en/reference/web.md', /^- \*\*`(EVERYUP_\w+)`\*\*/gm), documented);
  for (const path of ['web/docker-compose.yml', 'docker-compose.yml']) {
    assert.deepEqual(names(path, /^ {6}- (EVERYUP_\w+)\r?$/gm), documented, path);
  }
});

// main requires only the `required` job, so a job missing from its needs could fail and still merge.
test('the required check waits for every other Verify job', () => {
  const ci = readFileSync(new URL('../workflows/ci.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const jobs = [...ci.split('\njobs:\n')[1].matchAll(/^ {2}([\w-]+):/gm)].map(m => m[1]);
  const needs = ci.match(/^ {2}required:\n {4}needs: \[(.*)\]$/m)[1].split(', ');
  assert.ok(jobs.length > 1);
  assert.deepEqual(needs.sort(), jobs.filter(job => job !== 'required').sort());
});
