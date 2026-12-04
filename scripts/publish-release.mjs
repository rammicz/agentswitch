import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { npmDistTag } from './release-tags.mjs';

const repo = 'rammicz/agentswitch';
const registry = 'https://registry.npmjs.org';
const packageName = 'agentswitch';
const tagPattern = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const capture = (command, args) =>
  execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });

function releaseTag(tag) {
  const match = tagPattern.exec(tag ?? '');
  if (!match || match[1]?.split('.').some(part => /^0\d+$/.test(part))) {
    throw new Error('Expected a version tag like v0.1.0 or v0.1.0-dev.8.');
  }
  return { version: tag.slice(1), prerelease: Boolean(match[1]) };
}

function remoteCommit(tag) {
  const ref = `refs/tags/${tag}`;
  const lines = capture('git', ['ls-remote', `https://github.com/${repo}.git`, ref, `${ref}^{}`]);
  const refs = new Map(lines.split('\n').filter(Boolean).map(line => line.split('\t').reverse()));
  const commit = refs.get(`${ref}^{}`) ?? refs.get(ref);
  if (!commit || !/^[a-f0-9]{40}$/.test(commit)) {
    throw new Error(`Push the matching Git tag ${tag} to ${repo} before publishing.`);
  }
  return commit;
}

// npm's `latest` version and whether `version` is already published; nothing exists before the first publish.
function registryState(npmCli, version) {
  const args = [npmCli, 'view', `@rammicz/${packageName}`, '--json', '--registry', registry];
  try {
    const metadata = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    return { latest: metadata['dist-tags']?.latest, published: [metadata.versions].flat().includes(version) };
  } catch (error) {
    if (/\bE404\b/.test(`${error.stdout}${error.stderr}`)) return { latest: undefined, published: false };
    throw new Error(`Could not read npm package metadata: ${error.stderr || error.message}`);
  }
}

const githubReleaseExists = tag => {
  try {
    execFileSync('gh', ['release', 'view', tag, '--repo', repo, '--json', 'tagName'], { stdio: 'ignore' });
    return true;
  } catch { return false; }
};

function publish(destination, tag, runId) {
  const { version, prerelease } = releaseTag(tag);
  const commit = remoteCommit(tag);
  const ci = JSON.parse(capture('gh', ['api', `repos/${repo}/actions/runs/${runId}`]));
  if (ci.path !== '.github/workflows/ci.yml' || ci.event !== 'push' || ci.head_branch !== tag ||
      ci.head_sha !== commit || ci.status !== 'completed' || ci.conclusion !== 'success' ||
      !Number.isSafeInteger(ci.run_attempt) || ci.run_attempt < 1) {
    throw new Error(`Run ${runId} must be a successful CI push run for ${tag} at ${commit}.`);
  }

  const directory = mkdtempSync(join(tmpdir(), 'agentswitch-publish-'));
  try {
    const artifact = `${packageName}-${commit}-Linux-node-22.15.0-attempt-${ci.run_attempt}`;
    run('gh', ['run', 'download', runId, '--repo', repo, '--name', artifact, '--dir', directory]);
    const report = readJson(join(directory, 'result.json'));
    const filename = `rammicz-${packageName}-${version}.tgz`;
    if (report.passed !== true || report.disposableStorageRemoved !== true ||
        report.sourceDirty !== false || report.sourceCommit !== commit ||
        report.version !== version || report.tarball !== filename) {
      throw new Error('The CI distribution report does not match the tagged release.');
    }

    const tarball = join(directory, filename);
    const checksums = join(directory, 'SHA256SUMS');
    const sha256 = createHash('sha256').update(readFileSync(tarball)).digest('hex');
    if (sha256 !== report.sha256 || readFileSync(checksums, 'utf8') !== `${sha256}  ${filename}\n`) {
      throw new Error('The package checksum does not match the CI distribution report.');
    }
    const npmCli = process.env.npm_execpath;
    if (destination === 'npm' && !npmCli) throw new Error('Run this command through npm run release:publish.');
    const registryNow = destination === 'npm' ? registryState(npmCli, version) : undefined;
    if (remoteCommit(tag) !== commit) throw new Error(`Git tag ${tag} changed during verification.`);

    if (destination === 'github') {
      if (githubReleaseExists(tag)) return console.log(`GitHub release ${tag} already exists; nothing to do.`);
      const releaseOptions = prerelease ? ['--prerelease'] : [];
      run('gh', ['release', 'create', tag, tarball, checksums, '--repo', repo,
        '--verify-tag', '--title', `${packageName} ${version}`, '--generate-notes', ...releaseOptions]);
    } else {
      if (registryNow.published) return console.log(`npm already has ${version}; nothing to do.`);
      // In GitHub Actions, npm authenticates through Trusted Publishing and attaches provenance itself.
      run(process.execPath, [npmCli, 'publish', tarball, '--registry', registry, '--access', 'public',
        '--tag', npmDistTag(version, registryNow.latest), '--ignore-scripts']);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

try {
  const [command, tag, runId, ...extra] = process.argv.slice(2);
  if (command === 'check-tag' && !runId && !extra.length) {
    const { version } = releaseTag(tag);
    const manifest = readJson(new URL('../package.json', import.meta.url));
    if (manifest.version !== version) {
      throw new Error(`Git tag ${tag} must match package version v${manifest.version}.`);
    }
  } else if (['github', 'npm'].includes(command) && /^[1-9]\d*$/.test(runId ?? '') && !extra.length) {
    publish(command, tag, runId);
  } else {
    throw new Error('Usage: npm run release:publish -- <github|npm> <version-tag> <tag-CI-run-id>');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
