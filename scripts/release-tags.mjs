// A publish sets exactly one npm dist-tag: npm Trusted Publishing from CI cannot move tags afterwards.
// Until the first stable release, prereleases take `latest` so `npm install -g @rammicz/agentswitch` stays
// current. Once a stable version holds `latest`, prereleases go to `next`.
export function npmDistTag(version, latestVersion) {
  const prerelease = version.includes('-');
  return prerelease && latestVersion && !latestVersion.includes('-') ? 'next' : 'latest';
}
