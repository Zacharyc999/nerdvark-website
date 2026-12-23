import crypto from 'node:crypto';
import { transaction } from './db.js';
import { randomId } from './crypto.js';
import {
  SITE_ALLOWED_PATHS_TEXT,
  SITE_LIMITS,
  SITE_ROOT_FILES,
  gitBlobSha,
  validateCommitMessage
} from './site-files.js';

const fail = (statusCode, code, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.errorCode = code;
  error.userMessage = message;
  throw error;
};

const SHA_PATTERN = /^[0-9a-f]{40}$/;
const PREVIEW_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const SITE_REPO_PREFIX = 'site/';
const toRepoPath = (sitePath) => `${SITE_REPO_PREFIX}${sitePath}`;

const parseStoredFiles = (raw) => {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const encodeRefPath = (branch) => String(branch).split('/').map(encodeURIComponent).join('/');

const githubWebUrl = (repo, suffix = '') => `https://github.com/${repo}${suffix}`;

export function createSiteUpdatesService({ db, config, fetchImpl = globalThis.fetch, logAdminAction = null }) {
  const token = typeof config.siteGithubToken === 'string' ? config.siteGithubToken.trim() : '';
  const repo = config.siteRepo || 'Zacharyc999/nerdvark-website';
  const branch = config.siteBranch || 'main';
  const workflow = config.siteWorkflow || 'site-pages.yml';
  const pagesProject = config.sitePagesProject || 'nerdvark-site';
  const apiBase = String(config.siteGithubApiUrl || 'https://api.github.com').replace(/\/+$/, '');
  const repoPath = repo.split('/').map(encodeURIComponent).join('/');
  const refPath = encodeRefPath(branch);
  const previewTtlMs = Number(config.siteUpdatesPreviewTtlMs) > 0 ? Number(config.siteUpdatesPreviewTtlMs) : SITE_LIMITS.previewTtlMs;
  const previews = new Map();
  const remoteFetch = fetchImpl || globalThis.fetch;

  const assertToken = () => {
    if (!token) {
      fail(503, 'site_token_missing', 'No GitHub token is saved. Open the Nerdvark Hub desktop app, save a fine-grained GitHub token in the Site Updates token panel, and try again.');
    }
  };

  const githubRequest = async (method, path, body, { allowStatuses = [] } = {}) => {
    assertToken();
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Nerdvark-Hub'
    };
    const options = { method, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    try {
      options.signal = AbortSignal.timeout(15000);
    } catch {
      // Older runtimes do not need the timeout signal.
    }
    let response;
    try {
      response = await remoteFetch(`${apiBase}${path}`, options);
    } catch {
      fail(502, 'github_unavailable', 'GitHub could not be reached. Nothing on the site changed. Check the internet connection and try again.');
    }
    let data = {};
    try {
      const text = await response.text();
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = {};
        }
      }
    } catch {
      data = {};
    }
    if (response.ok || allowStatuses.includes(response.status)) {
      return { status: response.status, data, headers: response.headers };
    }
    if (response.status === 401) {
      fail(502, 'github_auth_failed', 'GitHub refused the saved token. Check that the token is still valid, then save it again in the desktop app.');
    }
    if (response.status === 403 || response.status === 429) {
      const remaining = response.headers && typeof response.headers.get === 'function'
        ? response.headers.get('x-ratelimit-remaining')
        : null;
      if (response.status === 429 || remaining === '0') {
        fail(502, 'github_rate_limited', 'GitHub rate-limited the request. Wait a few minutes and try again. Nothing on the site changed.');
      }
      fail(502, 'github_forbidden', 'GitHub refused the request. Check that the token has Contents: Read and write, Actions: Read-only and Metadata: Read-only access, then save it again in the desktop app.');
    }
    if (response.status === 404) {
      fail(502, 'github_not_found', `GitHub could not find ${repo} or its Pages workflow. Check that the token can read that repository and try again.`);
    }
    if (response.status >= 500) {
      fail(502, 'github_unavailable', `GitHub is having a problem right now (HTTP ${response.status}). Nothing on the site changed. Try again in a moment.`);
    }
    fail(502, 'github_failed', `GitHub could not complete the request (HTTP ${response.status}). Nothing on the site changed.`);
  };

  const getHead = async () => {
    const { data } = await githubRequest('GET', `/repos/${repoPath}/git/ref/heads/${refPath}`);
    const sha = data && data.object && typeof data.object.sha === 'string' ? data.object.sha : '';
    if (!SHA_PATTERN.test(sha)) fail(502, 'github_failed', 'GitHub returned an unexpected branch status. Nothing on the site changed.');
    return sha;
  };

  const getCommit = async (sha) => {
    const { data } = await githubRequest('GET', `/repos/${repoPath}/git/commits/${encodeURIComponent(sha)}`);
    const treeSha = data && data.tree && typeof data.tree.sha === 'string' ? data.tree.sha : '';
    if (!SHA_PATTERN.test(treeSha)) fail(502, 'github_failed', 'GitHub returned an unexpected commit. Nothing on the site changed.');
    const parents = Array.isArray(data.parents) ? data.parents.map((item) => item && item.sha).filter((value) => SHA_PATTERN.test(String(value))) : [];
    return { sha, treeSha, parents };
  };

  const getTreeEntries = async (treeSha) => {
    const { data } = await githubRequest('GET', `/repos/${repoPath}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`);
    if (!data || !Array.isArray(data.tree)) {
      fail(502, 'github_failed', 'GitHub returned an unexpected file list. Nothing on the site changed.');
    }
    if (data.truncated) {
      fail(502, 'github_failed', 'GitHub returned a shortened file list for the site. Try again or update fewer files.');
    }
    const entries = new Map();
    for (const entry of data.tree) {
      if (!entry || typeof entry.path !== 'string') continue;
      entries.set(entry.path, {
        type: entry.type || '',
        sha: typeof entry.sha === 'string' ? entry.sha : '',
        size: Number.isFinite(entry.size) ? entry.size : null
      });
    }
    return entries;
  };

  const createBlob = async (content) => {
    const { data } = await githubRequest('POST', `/repos/${repoPath}/git/blobs`, {
      content: content.toString('base64'),
      encoding: 'base64'
    });
    if (!data || !SHA_PATTERN.test(String(data.sha || ''))) {
      fail(502, 'github_failed', 'GitHub did not return a file hash. Nothing on the site changed.');
    }
    return data.sha;
  };

  const createTree = async (baseTree, changedFiles, blobShas) => {
    const { data } = await githubRequest('POST', `/repos/${repoPath}/git/trees`, {
      base_tree: baseTree,
      tree: changedFiles.map((file) => ({
        path: toRepoPath(file.path),
        mode: '100644',
        type: 'blob',
        sha: blobShas.get(toRepoPath(file.path))
      }))
    });
    if (!data || !SHA_PATTERN.test(String(data.sha || ''))) {
      fail(502, 'github_failed', 'GitHub did not return a new file tree. Nothing on the site changed.');
    }
    return data.sha;
  };

  const createCommit = async (message, treeSha, parents) => {
    const { data } = await githubRequest('POST', `/repos/${repoPath}/git/commits`, {
      message,
      tree: treeSha,
      parents
    });
    if (!data || !SHA_PATTERN.test(String(data.sha || ''))) {
      fail(502, 'github_failed', 'GitHub did not return a new commit. Nothing on the site changed.');
    }
    return data.sha;
  };

  const updateBranch = async (sha) => {
    const { status } = await githubRequest('PATCH', `/repos/${repoPath}/git/refs/heads/${refPath}`, {
      sha,
      force: false
    }, { allowStatuses: [409, 422] });
    if (status === 409 || status === 422) {
      fail(409, 'branch_moved', `The ${branch} branch changed before the commit finished. Nothing on the site changed. Preview the file again and retry.`);
    }
  };

  const toPublicRow = (row) => ({
    id: row.id,
    kind: row.kind,
    commitSha: row.commit_sha,
    parentSha: row.parent_sha,
    message: row.message,
    files: parseStoredFiles(row.files_json),
    fileCount: row.file_count,
    totalBytes: row.total_bytes,
    actorUsername: row.actor_username,
    rolledBackAt: row.rolled_back_at || null,
    rollbackCommitSha: row.rollback_commit_sha || null,
    createdAt: row.created_at,
    commitUrl: githubWebUrl(repo, `/commit/${row.commit_sha}`)
  });

  const rowById = (id) => db.prepare('SELECT * FROM site_updates WHERE id = ?').get(id);
  const latestUnrolledUpdate = () => db.prepare(`
    SELECT * FROM site_updates
    WHERE kind = 'update' AND rolled_back_at IS NULL
    ORDER BY created_at DESC, rowid DESC
    LIMIT 1
  `).get();

  const listUpdates = (limit = 30) => db.prepare(`
    SELECT * FROM site_updates ORDER BY created_at DESC, rowid DESC LIMIT ?
  `).all(limit).map(toPublicRow);

  const buildRunUrl = (run) => {
    if (run && typeof run.html_url === 'string' && /^https:\/\/github\.com\//.test(run.html_url)) return run.html_url;
    if (run && run.id !== undefined) return githubWebUrl(repo, `/actions/runs/${encodeURIComponent(String(run.id))}`);
    return githubWebUrl(repo, '/actions');
  };

  const getBuildStatus = async (sha) => {
    if (!SHA_PATTERN.test(String(sha || ''))) fail(400, 'invalid_commit', 'That commit hash was not valid.');
    assertToken();
    const workflowPath = encodeURIComponent(workflow);
    const { data } = await githubRequest('GET', `/repos/${repoPath}/actions/workflows/${workflowPath}/runs?head_sha=${sha}&per_page=20`);
    const runs = Array.isArray(data && data.workflow_runs) ? data.workflow_runs : [];
    const matching = runs
      .filter((run) => run && run.head_sha === sha)
      .sort((left, right) => String(right.created_at || '').localeCompare(String(left.created_at || '')));
    if (matching.length === 0) {
      return {
        sha,
        status: 'waiting',
        conclusion: null,
        runUrl: null,
        workflow,
        message: 'Waiting for the Pages workflow to start…',
        checkedAt: Date.now()
      };
    }
    const run = matching[0];
    const runUrl = buildRunUrl(run);
    if (run.status === 'completed') {
      const conclusion = typeof run.conclusion === 'string' && run.conclusion ? run.conclusion : 'unknown';
      let message;
      if (conclusion === 'success') {
        message = 'The Pages workflow finished and deployed the site to Cloudflare Pages.';
      } else if (conclusion === 'failure') {
        message = 'The Pages build or Cloudflare deploy failed. Open the workflow run in GitHub for the plain error. The committed files are on main.';
      } else if (conclusion === 'cancelled') {
        message = 'The Pages workflow was cancelled. Re-run it from GitHub Actions.';
      } else {
        message = `The Pages workflow finished with "${conclusion}". Open the workflow run in GitHub for details.`;
      }
      return {
        sha,
        status: 'completed',
        conclusion,
        runUrl,
        workflow,
        message,
        checkedAt: Date.now()
      };
    }
    const inProgress = run.status === 'in_progress';
    return {
      sha,
      status: inProgress ? 'in_progress' : 'queued',
      conclusion: null,
      runUrl,
      workflow,
      message: inProgress
        ? 'The Pages workflow is building and deploying the site…'
        : 'The Pages workflow is queued. Cloudflare Pages will update when it finishes.',
      checkedAt: Date.now()
    };
  };

  const safeBuildStatus = async (sha) => {
    try {
      return await getBuildStatus(sha);
    } catch (error) {
      return {
        sha,
        status: 'unavailable',
        conclusion: null,
        runUrl: null,
        workflow,
        message: (error && error.userMessage) || 'Build status could not be checked right now. Open the workflow run in GitHub.',
        checkedAt: Date.now()
      };
    }
  };

  const createPreview = async (user, upload) => {
    assertToken();
    if (!upload || !Array.isArray(upload.files) || upload.files.length === 0) {
      fail(400, 'invalid_upload', 'Choose a file or zip to upload.');
    }
    const headSha = await getHead();
    const baseCommit = await getCommit(headSha);
    const treeEntries = await getTreeEntries(baseCommit.treeSha);
    const allPaths = [...treeEntries.keys()];
    const files = [];
    for (const file of upload.files) {
      const blobSha = gitBlobSha(file.content);
      const repoPath = toRepoPath(file.path);
      const existing = treeEntries.get(repoPath);
      if (existing && existing.type !== 'blob') {
        fail(400, 'path_not_allowed', `That path is a folder in ${branch}: ${file.path}`);
      }
      if (allPaths.some((item) => item.startsWith(`${repoPath}/`))) {
        fail(400, 'path_not_allowed', `That path is a folder in ${branch}: ${file.path}`);
      }
      const change = !existing ? 'added' : (existing.sha === blobSha ? 'unchanged' : 'changed');
      files.push({
        path: file.path,
        change,
        oldSize: existing ? existing.size : null,
        newSize: file.size,
        sha: blobSha,
        content: file.content
      });
    }
    const changedFiles = files.filter((file) => file.change !== 'unchanged');
    if (changedFiles.length === 0) {
      fail(400, 'no_changes', 'Those files already match main. Nothing to update.');
    }
    const now = Date.now();
    for (const [id, cached] of previews) {
      if (cached.expiresAt <= now) previews.delete(id);
    }
    const owned = [...previews.entries()].filter(([, cached]) => cached.userId === user.id).sort((a, b) => a[1].createdAt - b[1].createdAt);
    while (owned.length >= 5) {
      const oldest = owned.shift();
      previews.delete(oldest[0]);
    }
    const previewId = crypto.randomBytes(18).toString('base64url');
    const preview = {
      id: previewId,
      userId: user.id,
      createdAt: now,
      expiresAt: now + previewTtlMs,
      baseHead: headSha,
      baseTreeSha: baseCommit.treeSha,
      files
    };
    previews.set(previewId, preview);
    const summary = {
      added: files.filter((file) => file.change === 'added').length,
      changed: files.filter((file) => file.change === 'changed').length,
      unchanged: files.filter((file) => file.change === 'unchanged').length,
      totalFiles: files.length,
      totalBytes: files.reduce((sum, file) => sum + file.newSize, 0)
    };
    return {
      previewId,
      repo,
      branch,
      baseHead: headSha,
      files: files.map((file) => ({
        path: file.path,
        change: file.change,
        oldSize: file.oldSize,
        newSize: file.newSize,
        sha: file.sha
      })),
      summary,
      defaultMessage: 'Update site files from Nerdvark Hub'
    };
  };

  const commitPreview = async (user, previewId, rawMessage, { request } = {}) => {
    assertToken();
    if (typeof previewId !== 'string' || !PREVIEW_ID_PATTERN.test(previewId)) {
      fail(400, 'preview_expired', 'The preview expired or was not found. Choose the file again to preview it.');
    }
    const preview = previews.get(previewId);
    if (!preview || preview.userId !== user.id || preview.expiresAt <= Date.now()) {
      previews.delete(previewId);
      fail(400, 'preview_expired', 'The preview expired or was not found. Choose the file again to preview it.');
    }
    const message = validateCommitMessage(rawMessage);
    const currentHead = await getHead();
    if (currentHead !== preview.baseHead) {
      previews.delete(previewId);
      fail(409, 'branch_moved', `The ${branch} branch changed since the preview. Nothing was updated. Preview the file again before committing.`);
    }
    const changedFiles = preview.files.filter((file) => file.change !== 'unchanged');
    const blobShas = new Map();
    for (const file of changedFiles) {
      blobShas.set(toRepoPath(file.path), await createBlob(file.content));
    }
    const treeSha = await createTree(preview.baseTreeSha, changedFiles, blobShas);
    const commitSha = await createCommit(message, treeSha, [preview.baseHead]);
    try {
      await updateBranch(commitSha);
    } catch (error) {
      if (error && error.errorCode === 'branch_moved') previews.delete(previewId);
      throw error;
    }
    previews.delete(previewId);
    const now = Date.now();
    const id = randomId();
    const storedFiles = changedFiles.map((file) => ({ path: file.path, change: file.change, size: file.newSize }));
    const totalBytes = changedFiles.reduce((sum, file) => sum + file.newSize, 0);
    transaction(db, () => {
      db.prepare(`
        INSERT INTO site_updates (id, kind, commit_sha, parent_sha, message, files_json, file_count, total_bytes, actor_user_id, actor_username, rolled_back_at, rollback_commit_sha, created_at)
        VALUES (?, 'update', ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
      `).run(id, commitSha, preview.baseHead, message, JSON.stringify(storedFiles), storedFiles.length, totalBytes, user.id, user.username, now);
    });
    if (typeof logAdminAction === 'function') {
      logAdminAction(user, request || {}, 'site.update_committed', {
        targetType: 'site_update',
        targetId: id,
        meta: { commitSha, parentSha: preview.baseHead, fileCount: storedFiles.length, message }
      });
    }
    const update = toPublicRow(rowById(id));
    const build = await safeBuildStatus(commitSha);
    return { ok: true, update, build };
  };

  const rollbackLastUpdate = async (user, { confirm, updateId, request } = {}) => {
    if (confirm !== true) {
      fail(400, 'confirm_required', 'Confirm that you want to roll back the last update.');
    }
    const target = latestUnrolledUpdate();
    if (!target) fail(400, 'nothing_to_rollback', 'There is no update to roll back.');
    if (updateId && updateId !== target.id) {
      fail(409, 'update_changed', 'The update log changed. Refresh the page and try again.');
    }
    assertToken();
    const currentHead = await getHead();
    if (currentHead !== target.commit_sha) {
      fail(409, 'rollback_not_latest', `The last update is not the latest commit on ${branch}, so it cannot be rolled back automatically. Nothing was changed.`);
    }
    let parentSha = target.parent_sha;
    if (!SHA_PATTERN.test(String(parentSha || ''))) {
      const currentCommit = await getCommit(currentHead);
      parentSha = currentCommit.parents[0] || '';
    }
    if (!SHA_PATTERN.test(String(parentSha || ''))) {
      fail(409, 'rollback_not_latest', 'The update has no parent commit to roll back to. Nothing was changed.');
    }
    const parentCommit = await getCommit(parentSha);
    const message = `Roll back site update ${target.commit_sha.slice(0, 7)}`;
    const newCommitSha = await createCommit(message, parentCommit.treeSha, [currentHead]);
    try {
      await updateBranch(newCommitSha);
    } catch (error) {
      if (error && error.errorCode === 'branch_moved') {
        fail(409, 'rollback_not_latest', `The last update is no longer the latest commit on ${branch}, so it was not rolled back. Nothing was changed.`);
      }
      throw error;
    }
    const now = Date.now();
    const rollbackId = randomId();
    transaction(db, () => {
      db.prepare(`
        INSERT INTO site_updates (id, kind, commit_sha, parent_sha, message, files_json, file_count, total_bytes, actor_user_id, actor_username, rolled_back_at, rollback_commit_sha, created_at)
        VALUES (?, 'rollback', ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
      `).run(rollbackId, newCommitSha, currentHead, message, target.files_json, target.file_count, target.total_bytes, user.id, user.username, now);
      db.prepare('UPDATE site_updates SET rolled_back_at = ?, rollback_commit_sha = ? WHERE id = ?')
        .run(now, newCommitSha, target.id);
    });
    if (typeof logAdminAction === 'function') {
      logAdminAction(user, request || {}, 'site.update_rolled_back', {
        targetType: 'site_update',
        targetId: target.id,
        meta: {
          rolledBackCommitSha: target.commit_sha,
          commitSha: newCommitSha,
          parentSha: currentHead,
          fileCount: target.file_count
        }
      });
    }
    const update = toPublicRow(rowById(rollbackId));
    const rolledBack = toPublicRow(rowById(target.id));
    const build = await safeBuildStatus(newCommitSha);
    return { ok: true, update, rolledBack, build };
  };

  const getState = async () => {
    const tokenSaved = Boolean(token);
    const updates = listUpdates(30);
    const latestEntry = updates[0] || null;
    let headSha = null;
    let githubError = '';
    if (tokenSaved) {
      try {
        headSha = await getHead();
      } catch (error) {
        githubError = (error && error.userMessage) || 'GitHub could not be reached. Try again in a moment.';
        githubError = githubError.replace(/Nothing on the site changed\.\s*/g, '');
      }
    }
    const candidate = latestUnrolledUpdate();
    let rollbackReason = '';
    let rollbackAvailable = false;
    if (!candidate) rollbackReason = 'There is no update to roll back.';
    else if (!tokenSaved) rollbackReason = 'Save a GitHub token in the desktop app first.';
    else if (githubError) rollbackReason = 'GitHub could not be checked. Try again when GitHub is reachable.';
    else if (headSha !== candidate.commit_sha) rollbackReason = `The last update is not the latest commit on ${branch}. It can only be rolled back while it is still latest.`;
    else rollbackAvailable = true;
    let latestBuild = null;
    if (tokenSaved && latestEntry) {
      if (githubError) {
        latestBuild = {
          sha: latestEntry.commitSha,
          status: 'unavailable',
          conclusion: null,
          runUrl: null,
          workflow,
          message: 'Build status could not be checked because GitHub could not be reached.',
          checkedAt: Date.now()
        };
      } else {
        latestBuild = await safeBuildStatus(latestEntry.commitSha);
      }
    }
    return {
      tokenSaved,
      repo,
      branch,
      workflow,
      pagesProject,
      github: { reachable: tokenSaved && !githubError, headSha, error: githubError },
      limits: {
        ...SITE_LIMITS,
        allowedRootFiles: [...SITE_ROOT_FILES],
        allowedPathsText: SITE_ALLOWED_PATHS_TEXT
      },
      updates,
      latestEntry,
      latestBuild,
      rollback: {
        available: rollbackAvailable,
        reason: rollbackReason,
        updateId: rollbackAvailable ? candidate.id : null,
        commitSha: rollbackAvailable ? candidate.commit_sha : null
      }
    };
  };

  return {
    getState,
    createPreview,
    commitPreview,
    rollbackLastUpdate,
    getBuildStatus,
    safeBuildStatus,
    listUpdates
  };
}
