// Family Arcade kit: pre-filled GitHub "new issue" URLs for in-app feedback.
// No tokens, no API calls: the player submits the issue on GitHub with their own account.
// Only the game version and (for bugs) a trimmed browser string go into the URL. Never game data.

const TEMPLATES = {
  bug: { template: 'bug_report.yml', title: '[Bug]: ' },
  feature: { template: 'feature_request.yml', title: '[Feature]: ' }
};

/** "owner/name" -> https://github.com/owner/name */
export function repoUrl(repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(String(repo))) throw new Error(`Invalid repo: ${repo}`);
  return `https://github.com/${repo}`;
}

/** Trim a user-agent string so URLs stay short. */
export function trimUserAgent(ua, max = 160) {
  const s = String(ua || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * @param {string} repo "owner/name"
 * @param {'bug'|'feature'} type
 * @param {{ version?: string, userAgent?: string }} [opts]
 */
export function buildIssueUrl(repo, type, { version = '0.0.0', userAgent } = {}) {
  const t = TEMPLATES[type];
  if (!t) throw new Error(`Unknown feedback type: ${type}`);
  const params = [
    ['template', t.template],
    ['title', t.title],
    ['version', String(version)]
  ];
  if (type === 'bug') {
    const env = trimUserAgent(userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : ''));
    if (env) params.push(['environment', env]);
  }
  return `${repoUrl(repo)}/issues/new?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}
