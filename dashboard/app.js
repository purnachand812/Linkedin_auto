/**
 * app.js - Antigravity LinkedIn Editorial Hub Client
 * Handles live queue state management, real-time 5-check humanizer detection,
 * trend scouting, visual asset inspection, and toast notifications.
 */

// State
let queueData = { candidates: [] };
let trendsData = [];
let visualsData = [];
let historyData = [];
let currentFilter = 'ACTIVE';
let currentEditingCandidateId = null;

// Slop & Detection Lexicon (mirrors slop.json)
const FORBIDDEN_WORDS = [
  "delve", "leverage", "game-changer", "revolutionary", "unlock", "landscape",
  "groundbreaking", "transformative", "paradigm shift", "unprecedented", "seamless",
  "cutting-edge", "robust", "crucial", "testament to", "beacon", "pivotal",
  "tapestry", "demystify", "spearhead", "foster", "synergy", "holistic",
  "empower", "disruptive", "game changer", "cutting edge", "state-of-the-art",
  "supercharge", "elevate", "unravel", "navigate", "realm", "beacon of",
  "reshaping", "reinventing", "spearheading", "harnessing", "reimagining"
];

const FORBIDDEN_PHRASES = [
  "in today's fast-paced world",
  "let that sink in",
  "here's the thing",
  "thrilled to announce",
  "excited to share",
  "the future is here",
  "ai is transforming",
  "in this rapidly evolving",
  "it goes without saying",
  "at the end of the day"
];

const FORBIDDEN_ENDINGS = [
  "thoughts?", "agree?", "what do you think?", "what are your thoughts?",
  "let me know in the comments", "do you agree?"
];

const DRY_REPLACEMENTS = {
  "delve": "investigate",
  "leverage": "use",
  "robust": "solid",
  "seamless": "smooth",
  "crucial": "important",
  "game-changer": "major update",
  "cutting-edge": "modern",
  "unprecedented": "rare",
  "landscape": "field",
  "supercharge": "speed up",
  "foster": "support"
};

// Global modal controls
window.openLinkedInModal = function() {
  const modal = document.getElementById('linkedin-modal');
  if (modal) {
    modal.classList.add('active');
  }
};

window.closeLinkedInModal = function() {
  const modal = document.getElementById('linkedin-modal');
  if (modal) {
    modal.classList.remove('active');
  }
};

// --- Initialization ---
function initApp() {
  initNavigation();
  initFilters();
  initStudioEvents();
  initModalEvents();
  initAutomationEvents();
  initJobEvents();
  loadAllData();
  checkLinkedInStatus();

  // Restore saved hub mode or default to postings
  const savedMode = localStorage.getItem('active_hub_mode') || 'postings';
  switchHubMode(savedMode);
  fetchAutoApplyStatus();
  loadEmailDrafts();
  loadFunnelAnalytics();
  loadFollowUps();
  loadPrepBriefs();
  loadGmailSyncStatus();

  // Polling for live daemon heartbeat & telemetry every 15s
  setInterval(() => {
    loadDaemonOnly();
    fetchAutoApplyStatus();
  }, 15000);

  if (window.location.search.includes('linkedin_connected=true')) {
    showToast('🎉 Official LinkedIn Account connected successfully! Ready for 1-click publishing.', 'success');
    window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
  }

  document.getElementById('btn-sync-queue')?.addEventListener('click', () => {
    loadAllData();
    checkLinkedInStatus();
    showToast('Queue & history synchronized with disk', 'success');
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}

// --- Hub Mode Switcher (Postings vs Autonomous Jobs) ---
let currentHubMode = 'postings';

function switchHubMode(mode) {
  currentHubMode = mode;
  try { localStorage.setItem('active_hub_mode', mode); } catch(e){}

  const btnPostings = document.getElementById('hub-mode-postings');
  const btnJobs = document.getElementById('hub-mode-jobs');

  if (mode === 'jobs') {
    btnPostings?.classList.remove('active');
    btnJobs?.classList.add('active', 'jobs-active');
    switchTab('jobs');
  } else {
    btnJobs?.classList.remove('active', 'jobs-active');
    btnPostings?.classList.add('active');

    // Switch to active postings sub-tab (or queue by default)
    const activeTab = document.querySelector('#nav-postings-group .nav-tab.active:not([data-tab="jobs"])')?.getAttribute('data-tab') || 'queue';
    switchTab(activeTab);
  }
}

// --- Autonomous Auto-Apply Handlers ---
async function fetchAutoApplyStatus() {
  try {
    const res = await fetch('/api/jobs/auto-apply/status').then(r => r.json());
    if (!res || !res.config) return;
    const cfg = res.config;
    const logs = res.logs || [];

    // Metrics
    const metricApplied = document.getElementById('metric-applied-today');
    if (metricApplied) metricApplied.textContent = `${cfg.applied_today || 0} / ${cfg.daily_limit || 5}`;

    const metricScore = document.getElementById('metric-min-score');
    if (metricScore) metricScore.textContent = `${cfg.min_match_score || 85}%`;

    // Indicators
    const statusText = document.getElementById('auto-apply-status-text');
    const badgeInd = document.getElementById('auto-apply-badge-indicator');
    const dotInd = document.getElementById('auto-apply-dot');
    const toggleBtnText = document.getElementById('btn-toggle-auto-apply-text');
    const hubBadgeText = document.getElementById('badge-jobs-text');

    if (cfg.enabled) {
      if (statusText) statusText.textContent = 'AUTONOMOUS 24/7 ACTIVE';
      if (badgeInd) badgeInd.className = 'auto-apply-pulse-badge';
      if (dotInd) dotInd.className = 'pulse-dot green';
      if (toggleBtnText) toggleBtnText.textContent = 'Pause Auto-Apply';
      if (hubBadgeText) hubBadgeText.textContent = `Auto-Apply 24/7 (${cfg.applied_today || 0} Applied)`;
    } else {
      if (statusText) statusText.textContent = 'AUTO-APPLY PAUSED';
      if (badgeInd) badgeInd.className = 'auto-apply-pulse-badge paused';
      if (dotInd) dotInd.className = 'pulse-dot amber';
      if (toggleBtnText) toggleBtnText.textContent = 'Resume Auto-Apply';
      if (hubBadgeText) hubBadgeText.textContent = 'Auto-Apply PAUSED';
    }

    // Render Logs Stream
    const consoleBody = document.getElementById('auto-apply-console-logs');
    if (consoleBody && logs.length > 0) {
      consoleBody.innerHTML = logs.map(l => `
        <div class="console-line ${l.level || 'INFO'}">
          <span class="ts">[${escapeHtml(l.timestamp)}]</span>
          <span class="msg">${escapeHtml(l.message)}</span>
        </div>
      `).join('');
      consoleBody.scrollTop = consoleBody.scrollHeight;
    }
  } catch (e) {
    console.error('Failed to fetch auto-apply status:', e);
  }
}

async function toggleAutoApply() {
  try {
    const res = await fetch('/api/jobs/auto-apply/toggle', { method: 'POST', body: '{}' }).then(r => r.json());
    if (res.success) {
      const state = res.config.enabled ? 'Enabled (Running 24/7)' : 'Paused';
      showToast(`Autonomous Job Agent ${state}`, res.config.enabled ? 'success' : 'info');
      fetchAutoApplyStatus();
    }
  } catch (e) {
    showToast(`Failed to toggle auto-apply: ${e.message}`, 'error');
  }
}

async function runAutoApplyNow() {
  const btn = document.getElementById('btn-run-auto-apply-now');
  if (btn) btn.disabled = true;
  showToast('⚡ Running autonomous job application batch...', 'info');

  try {
    const res = await fetch('/api/jobs/auto-apply/run-now', { method: 'POST', body: '{}' }).then(r => r.json());
    if (res.success) {
      const count = res.result ? res.result.applied_count : 0;
      showToast(`🎉 Autonomous batch completed! ${count} application(s) processed.`, 'success');
      loadAllData();
      fetchAutoApplyStatus();
    } else {
      showToast(res.error || 'Failed to run auto-apply batch', 'error');
    }
  } catch (e) {
    showToast(`Error running auto-apply: ${e.message}`, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// --- Tab Navigation ---
function initNavigation() {
  const tabs = document.querySelectorAll('.nav-tab');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const targetTab = tab.getAttribute('data-tab');
      switchTab(targetTab);
    });
  });
}

function switchTab(tabId) {
  document.querySelectorAll('.nav-tab').forEach(t => {
    t.classList.toggle('active', t.getAttribute('data-tab') === tabId);
  });
  document.querySelectorAll('.tab-content').forEach(c => {
    c.classList.toggle('active', c.id === `tab-${tabId}`);
  });

  // Keep top switcher synchronized
  const btnPostings = document.getElementById('hub-mode-postings');
  const btnJobs = document.getElementById('hub-mode-jobs');
  if (tabId === 'jobs') {
    btnPostings?.classList.remove('active');
    btnJobs?.classList.add('active', 'jobs-active');
    currentHubMode = 'jobs';
    try { localStorage.setItem('active_hub_mode', 'jobs'); } catch(e){}
  } else {
    btnJobs?.classList.remove('active', 'jobs-active');
    btnPostings?.classList.add('active');
    currentHubMode = 'postings';
    try { localStorage.setItem('active_hub_mode', 'postings'); } catch(e){}
  }
}

// --- Filter Handling ---
function initFilters() {
  const filterBtns = document.querySelectorAll('.filter-btn');
  filterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      filterBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilter = btn.getAttribute('data-filter');
      renderCandidates();
    });
  });
}

// --- Quick Daemon Status Fetcher ---
async function loadDaemonOnly() {
  try {
    const daemonRes = await fetch('/api/daemon/status').then(r => r.json()).catch(() => null);
    if (daemonRes) renderDaemonStatus(daemonRes);
  } catch (e) {}
}

// --- Data Fetching ---
async function loadAllData() {
  try {
    const [queueRes, trendsRes, historyRes, visualsRes, calendarRes, statusRes, daemonRes, analyticsRes, repliesRes, jobsRadarRes, jobsAppliedRes, benchRes] = await Promise.all([
      fetch('/api/queue').then(r => r.json()).catch(() => null),
      fetch('/api/trends').then(r => r.json()).catch(() => null),
      fetch('/api/history').then(r => r.json()).catch(() => null),
      fetch('/api/visuals').then(r => r.json()).catch(() => null),
      fetch('/api/calendar').then(r => r.json()).catch(() => null),
      fetch('/api/status').then(r => r.json()).catch(() => null),
      fetch('/api/daemon/status').then(r => r.json()).catch(() => null),
      fetch('/api/analytics').then(r => r.json()).catch(() => null),
      fetch('/api/replies').then(r => r.json()).catch(() => null),
      fetch('/api/jobs/radar').then(r => r.json()).catch(() => null),
      fetch('/api/jobs/applied').then(r => r.json()).catch(() => null),
      fetch('/api/benchmarks').then(r => r.json()).catch(() => null)
    ]);

    if (queueRes) {
      queueData = queueRes;
      updateQueueStats();
      renderCandidates();
    }

    if (trendsRes) {
      trendsData = trendsRes;
      renderTrends();
      const tBadge = document.getElementById('trends-count-badge');
      if (tBadge) tBadge.textContent = `${trendsData.length} BREAKTHROUGHS`;
    }
    if (benchRes && benchRes.runs && benchRes.runs.length > 0) {
      renderBenchmarksBanner(benchRes.runs[0]);
    }

    if (historyRes) {
      historyData = historyRes.topics || [];
      renderHistory();
      document.getElementById('tab-history-count').textContent = historyData.length;
    }

    if (visualsRes) {
      visualsData = visualsRes;
      renderVisuals();
      const vCount = document.getElementById('tab-visuals-count');
      if (vCount) vCount.textContent = visualsData.length;
    }

    if (calendarRes) {
      renderCalendar(calendarRes);
    }

    if (daemonRes) {
      renderDaemonStatus(daemonRes);
    }

    if (analyticsRes) {
      renderAnalytics(analyticsRes);
    }

    if (repliesRes) {
      renderReplies(repliesRes);
    }

    if (jobsRadarRes) {
      renderJobsData(jobsRadarRes, jobsAppliedRes || []);
    }

    if (statusRes && statusRes.counts) {
      document.getElementById('stat-approved').textContent = statusRes.counts.approved;
      document.getElementById('stat-waiting').textContent = statusRes.counts.waiting;
      document.getElementById('stat-published').textContent = statusRes.counts.published;
    }

  } catch (err) {
    console.error('Error loading dashboard data:', err);
  }
}

function updateQueueStats() {
  const candidates = queueData.candidates || [];
  const active = candidates.filter(c => c.status !== 'PUBLISHED').length;
  const approved = candidates.filter(c => c.status === 'APPROVED').length;
  const waiting = candidates.filter(c => c.status === 'WAITING_FOR_APPROVAL').length;
  const published = candidates.filter(c => c.status === 'PUBLISHED').length;

  const countActiveEl = document.getElementById('count-active');
  if (countActiveEl) countActiveEl.textContent = active;
  const countAllEl = document.getElementById('count-all');
  if (countAllEl) countAllEl.textContent = active;

  const countAppEl = document.getElementById('count-approved');
  if (countAppEl) countAppEl.textContent = approved;
  const countWaitEl = document.getElementById('count-waiting');
  if (countWaitEl) countWaitEl.textContent = waiting;
  const countPubEl = document.getElementById('count-published');
  if (countPubEl) countPubEl.textContent = published;

  // Tab counter displays ACTIVE queue items strictly!
  const tabQueueCountEl = document.getElementById('tab-queue-count');
  if (tabQueueCountEl) tabQueueCountEl.textContent = active;

  const statAppEl = document.getElementById('stat-approved');
  if (statAppEl) statAppEl.textContent = approved;
  const statWaitEl = document.getElementById('stat-waiting');
  if (statWaitEl) statWaitEl.textContent = waiting;
  const statPubEl = document.getElementById('stat-published');
  if (statPubEl) statPubEl.textContent = published;

  const badgePostings = document.getElementById('badge-postings-text');
  if (badgePostings) {
    badgePostings.textContent = `${active} Active in Queue • ${published} Published`;
  }
}

// --- Render Candidates Queue ---
function renderCandidates() {
  const container = document.getElementById('candidates-container');
  container.innerHTML = '';

  const candidates = queueData.candidates || [];
  const filtered = candidates.filter(c => {
    if (currentFilter === 'ACTIVE' || currentFilter === 'ALL') {
      return c.status !== 'PUBLISHED';
    }
    return c.status === currentFilter;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="card" style="text-align: center; padding: 3rem;">
        <p style="color: var(--text-muted);">No candidates match the selected filter (<strong>${currentFilter}</strong>).</p>
      </div>
    `;
    return;
  }

  filtered.forEach(c => {
    const card = document.createElement('div');
    const statusClass = c.status === 'APPROVED' ? 'status-approved' : 
                        c.status === 'WAITING_FOR_APPROVAL' ? 'status-waiting' : 
                        c.status === 'PUBLISHED' ? 'status-published' : '';
    
    card.className = `candidate-card ${statusClass}`;
    card.id = `candidate-card-${c.id}`;

    // Status Badge
    let badgeHtml = '';
    if (c.status === 'APPROVED') {
      badgeHtml = `<span class="badge badge-emerald">APPROVED</span>`;
    } else if (c.status === 'WAITING_FOR_APPROVAL') {
      badgeHtml = `<span class="badge badge-amber">WAITING APPROVAL</span>`;
    } else if (c.status === 'PUBLISHED') {
      badgeHtml = `<span class="badge badge-cyan" style="background: rgba(6, 182, 212, 0.2); border: 1px solid #06B6D4; color: #38BDF8; font-weight: 700;">✓ 100% PUBLISHED &amp; ARCHIVED</span>`;
    } else {
      badgeHtml = `<span class="badge badge-purple">${c.status}</span>`;
    }

    // Visual markup (supports PNG, SVG, and 5-Slide 1080x1350 PDF Carousels)
    const isPdfCarousel = (c.visual_url || '').endsWith('.pdf');
    const previewImgSrc = c.visual_thumb_url || c.visual_url || '';
    let visualMarkup = `
      <div class="visual-thumbnail-panel">
        <span class="meta-label">${isPdfCarousel ? '5-SLIDE PDF CAROUSEL (1080x1350)' : 'VISUAL ASSET'}</span>
        <div class="visual-preview-frame" onclick="openVisualModal('${c.visual_url || ''}', '${escapeHtml(c.topic)}')">
          ${previewImgSrc ? (
            `<img src="${previewImgSrc}" alt="${escapeHtml(c.topic)}" />`
          ) : `
            <div style="color: var(--text-dim); font-size: 0.75rem; text-align: center; padding: 1rem;">
              No visual generated<br>(Text-Only Dwell Format)
            </div>
          `}
          <div class="visual-expand-overlay">${isPdfCarousel ? 'Click to Open 5-Slide PDF Carousel' : 'Click to Inspect &amp; Export'}</div>
        </div>
        <span class="visual-name">${c.visual || 'text-only (dwell-optimized)'}</span>
      </div>
    `;

    // Hook selector tabs
    let hookHtml = '';
    if (c.hooks && c.hooks.length > 0) {
      hookHtml = `
        <div class="hook-tabs-wrapper" style="margin-bottom: 0.5rem;">
          <span class="meta-label" style="display: block; margin-bottom: 0.25rem;">HOOK OPTIONS:</span>
          <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
            ${c.hooks.map((h, idx) => `
              <button class="btn btn-secondary btn-sm" onclick="applyHook(${c.id}, ${idx})" style="font-size: 0.72rem; padding: 0.2rem 0.5rem;">
                Hook ${idx + 1}
              </button>
            `).join('')}
          </div>
        </div>
      `;
    }

    card.innerHTML = `
      <div class="candidate-top-bar">
        <div class="candidate-id-title">
          <span class="candidate-num">CANDIDATE #${c.id}</span>
          ${badgeHtml}
          <h3 class="candidate-title">${escapeHtml(c.topic)}</h3>
        </div>
        ${c.status === 'PUBLISHED' ? `
          <div class="candidate-state-controls" style="display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap;">
            <span style="font-size: 0.76rem; color: #10B981; font-weight: 700; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.35); padding: 0.25rem 0.6rem; border-radius: 6px;">
              ✓ 100% POSTED &amp; ARCHIVED (${c.published_at ? c.published_at.substring(0, 10) : ''})
            </span>
            ${c.linkedin_post_url ? `
              <a href="${c.linkedin_post_url}" target="_blank" class="btn btn-primary btn-sm" style="background: linear-gradient(135deg, #0A66C2, #004182); border-color: #0A66C2; font-weight: 600; display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.35rem 0.75rem; text-decoration: none;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"/></svg>
                View Live Post &nearr;
              </a>
            ` : ''}
            <button class="btn btn-secondary btn-sm" onclick="openTelemetryModal(${c.id}, '${escapeHtml(c.topic)}')" style="font-size: 0.75rem; padding: 0.35rem 0.65rem;">
              📊 Edit Metrics
            </button>
          </div>
        ` : `
          <div class="candidate-state-controls" style="display: flex; gap: 0.35rem; align-items: center; flex-wrap: wrap;">
            <!-- 1-Click LinkedIn Publishing Buttons -->
            <button class="btn btn-primary btn-sm btn-publish-live" onclick="publishToLinkedIn(${c.id}, ${c.visual_exists ? 'true' : 'false'})" style="background: linear-gradient(135deg, #0A66C2, #004182); border-color: #0A66C2; font-weight: 700; display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.35rem 0.75rem;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"/></svg>
              ${c.visual_exists ? ((c.visual_url || '').endsWith('.pdf') ? 'Publish 5-Slide PDF Carousel' : 'Publish with Canva Visual') : 'Publish Text-Only'}
            </button>

            ${c.visual_exists ? `
              <button class="btn btn-secondary btn-sm" onclick="publishToLinkedIn(${c.id}, false)" title="Post text-only with GitHub link at the end (no comment needed)" style="font-size: 0.72rem; padding: 0.35rem 0.6rem;">
                Text-Only (Link in Post)
              </button>
            ` : ''}

            ${c.linkedin_post_url ? `
              <a href="${c.linkedin_post_url}" target="_blank" class="btn btn-secondary btn-sm" style="color: #38BDF8; display: inline-flex; align-items: center; gap: 0.25rem;">
                View Live &nearr;
              </a>
            ` : ''}

            ${c.status !== 'APPROVED' ? `
              <button class="btn btn-secondary btn-sm" onclick="setCandidateStatus(${c.id}, 'APPROVED')" style="font-size: 0.72rem;">
                Mark Approved
              </button>
            ` : `
              <button class="btn btn-secondary btn-sm" onclick="setCandidateStatus(${c.id}, 'WAITING_FOR_APPROVAL')" style="font-size: 0.72rem;">
                Pause
              </button>
            `}
          </div>
        `}
      </div>

      <div class="candidate-meta-grid">
        <div class="meta-item">
          <span class="meta-label">Beat / Pillar</span>
          <span class="meta-value">${escapeHtml(c.beat || 'Open-Source AI')}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Score</span>
          <span class="meta-value"><strong>${c.score || 90}/100</strong> (Audited)</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">What It Replaces</span>
          <span class="meta-value"><strong>${escapeHtml(c.replaces || 'None specified')}</strong></span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Testing Claim</span>
          <span class="meta-value">${escapeHtml(c.test_status || 'Not tested')}</span>
        </div>
      </div>

      ${hookHtml}

      <div class="post-preview-container">
        <div class="post-body-panel">
          <div class="post-body-header">
            <span class="post-body-label">LINKEDIN POST COPY</span>
            <div style="display: flex; gap: 0.5rem;">
              <button class="btn btn-secondary btn-sm" onclick="copyPostText(${c.id})">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                Copy Post
              </button>
            </div>
          </div>
          <div class="post-body-text" id="post-text-${c.id}">${escapeHtml(c.post_text || 'Draft content loading...')}</div>

          <div class="comment-box">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.25rem;">
              <span class="comment-box-label">FIRST COMMENT (PRIMARY SOURCES)</span>
              <button class="btn btn-secondary btn-sm" style="font-size: 0.7rem; padding: 0.15rem 0.4rem;" onclick="copyFirstComment(${c.id})">
                Copy Comment
              </button>
            </div>
            <div class="comment-box-text" id="comment-text-${c.id}">${escapeHtml(c.sources || 'Primary sources and documentation links...')}</div>
          </div>
        </div>

        ${visualMarkup}
      </div>

      <div class="candidate-actions-bar">
        <div class="action-buttons-group">
          <button class="btn btn-secondary btn-sm" onclick="editInStudio(${c.id})">
            Edit in Studio
          </button>
          <button class="btn btn-secondary btn-sm" onclick="auditCandidateQuality(${c.id})">
            Run Humanizer Audit
          </button>
        </div>
        <div style="font-size: 0.75rem; color: var(--text-dim);">
          Cost: <strong>${escapeHtml(c.cost || 'Free Open Source')}</strong>
        </div>
      </div>
    `;

    container.appendChild(card);
  });
}

// --- Action Handlers ---
async function setCandidateStatus(id, newStatus) {
  try {
    const res = await fetch('/api/candidate/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status: newStatus })
    }).then(r => r.json());

    if (res.success) {
      showToast(`Candidate #${id} state updated to ${newStatus}`, 'success');
      loadAllData();
    } else {
      showToast(`Error updating status: ${res.error || 'Server error'}`, 'error');
    }
  } catch (err) {
    showToast('Failed to update status', 'error');
  }
}

function copyPostText(id) {
  const el = document.getElementById(`post-text-${id}`);
  if (el) {
    navigator.clipboard.writeText(el.innerText).then(() => {
      showToast(`Candidate #${id} post text copied to clipboard!`, 'success');
    });
  }
}

function copyFirstComment(id) {
  const el = document.getElementById(`comment-text-${id}`);
  if (el) {
    navigator.clipboard.writeText(el.innerText).then(() => {
      showToast(`Candidate #${id} First Comment copied to clipboard!`, 'success');
    });
  }
}

function editInStudio(id) {
  const c = (queueData.candidates || []).find(item => item.id === id);
  if (!c) return;

  currentEditingCandidateId = id;
  document.getElementById('studio-title').value = c.topic || '';
  document.getElementById('studio-beat').value = c.beat || 'Free & Open-Source AI Agent';
  document.getElementById('studio-replaces').value = c.replaces || '';
  document.getElementById('studio-testing').value = c.test_status || 'Not tested (Based on documentation)';
  document.getElementById('studio-post').value = c.post_text || '';
  document.getElementById('studio-comment').value = c.sources || '';

  switchTab('studio');
  runLiveAudit();
  showToast(`Loaded Candidate #${id} into Drafting Studio`, 'info');
}

function auditCandidateQuality(id) {
  const c = (queueData.candidates || []).find(item => item.id === id);
  if (!c) return;

  editInStudio(id);
  runLiveAudit();
}

function applyHook(candidateId, hookIndex) {
  const c = (queueData.candidates || []).find(item => item.id === candidateId);
  if (!c || !c.hooks || !c.hooks[hookIndex]) return;

  const rawHook = c.hooks[hookIndex];
  // Strip hook option label like "1. [Dry / Sarcastic - Selected]"
  const lines = rawHook.split('\n');
  const hookText = lines.slice(1).join('\n').trim();

  if (hookText) {
    const postEl = document.getElementById(`post-text-${candidateId}`);
    if (postEl) {
      const paragraphs = c.post_text.split('\n\n');
      paragraphs[0] = hookText;
      postEl.innerText = paragraphs.join('\n\n');
      showToast(`Applied Hook ${hookIndex + 1} to preview`, 'info');
    }
  }
}

// --- Render Trends ---
function renderTrends() {
  const container = document.getElementById('trends-container');
  container.innerHTML = '';

  trendsData.forEach(t => {
    const card = document.createElement('div');
    card.className = 'trend-card';
    card.innerHTML = `
      <div class="trend-header">
        <div>
          <span class="meta-label">${escapeHtml(t.beat)}</span>
          <h3 class="trend-title" style="margin-top: 0.25rem;">${escapeHtml(t.title)}</h3>
        </div>
        <span class="trend-score-badge">${t.score}/100</span>
      </div>

      <div class="trend-hook-quote">
        &ldquo;${escapeHtml(t.hook)}&rdquo;
      </div>

      <div class="trend-details">
        <p><strong>Why Now:</strong> ${escapeHtml(t.why_now)}</p>
        <p><strong>Replaces:</strong> ${escapeHtml(t.replaces)}</p>
        <p><strong>License / Activity:</strong> ${escapeHtml(t.license)} &middot; ${escapeHtml(t.stars)}</p>
      </div>

      <div class="trend-footer">
        <a href="${t.repo}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">
          GitHub Repo
        </a>
        <button class="btn btn-primary btn-sm" onclick="draftFromTrend('${escapeHtml(t.title)}', '${escapeHtml(t.beat)}', '${escapeHtml(t.hook)}', '${escapeHtml(t.replaces)}', '${t.repo}')">
          Draft This Topic
        </button>
      </div>
    `;
    container.appendChild(card);
  });
}

function draftFromTrend(title, beat, hook, replaces, repo) {
  document.getElementById('studio-title').value = title;
  document.getElementById('studio-beat').value = beat;
  document.getElementById('studio-replaces').value = replaces;
  document.getElementById('studio-testing').value = 'Not tested (Based on documentation)';
  
  const initialPost = `${hook}

The open-source repository ${repo.replace('https://github.com/', '')} provides...

In practice, the trade-off comes down to...

Don't give an experimental agent your production credentials. Sandbox it first.

I haven't tested this on a production setup yet, but for developers looking for open-source alternatives, it is worth inspecting.`;

  document.getElementById('studio-post').value = initialPost;
  document.getElementById('studio-comment').value = `Primary sources:
1. GitHub Repository: ${repo}
2. Documentation: ${repo}#readme`;

  currentEditingCandidateId = null;
  switchTab('studio');
  runLiveAudit();
  showToast(`Topic loaded into Drafting Studio!`, 'success');
}

// --- Render Visuals Gallery ---
function renderVisuals() {
  const container = document.getElementById('visuals-container');
  container.innerHTML = '';

  visualsData.forEach(v => {
    const card = document.createElement('div');
    card.className = 'visual-card';
    const thumbSrc = v.thumb_url || v.url;
    const isPdf = v.url.endsWith('.pdf');
    card.innerHTML = `
      <div class="visual-card-frame" onclick="openVisualModal('${v.url}', '${escapeHtml(v.name)}')" style="position: relative;">
        <img src="${thumbSrc}" alt="${escapeHtml(v.name)}" />
        ${isPdf ? '<span class="badge badge-emerald" style="position: absolute; top: 8px; right: 8px; font-size: 0.65rem;">5-SLIDE PDF DECK</span>' : ''}
      </div>
      <div class="visual-card-meta">
        <div class="visual-card-title" title="${escapeHtml(v.name)}">${escapeHtml(v.name)}</div>
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <span class="badge ${isPdf ? 'badge-emerald' : 'badge-cyan'}">${v.type}</span>
          <span style="font-size: 0.72rem; color: var(--text-dim);">${Math.round(v.size_bytes / 1024)} KB</span>
        </div>
        <div style="display: flex; gap: 0.5rem; margin-top: 0.25rem;">
          <a href="${v.url}" download="${v.name}" class="btn btn-secondary btn-sm flex-1">Download</a>
          <button class="btn btn-primary btn-sm" onclick="openVisualModal('${v.url}', '${escapeHtml(v.name)}')">${isPdf ? 'Open Deck' : 'Inspect'}</button>
        </div>
      </div>
    `;
    container.appendChild(card);
  });
}

// --- Visual Modal ---
function openVisualModal(url, title) {
  if (!url) {
    showToast('No visual asset available for this post', 'info');
    return;
  }
  const modal = document.getElementById('visual-modal');
  const previewBox = document.getElementById('modal-visual-preview');
  const titleEl = document.getElementById('modal-visual-title');
  const downloadLink = document.getElementById('modal-visual-download');
  const copyBtn = document.getElementById('modal-copy-svg-code');

  titleEl.textContent = title;
  if (url.endsWith('.pdf')) {
    previewBox.innerHTML = `<iframe src="${url}" style="width: 100%; height: 560px; border: none; border-radius: 8px; background: #0B0F19;"></iframe>`;
  } else {
    previewBox.innerHTML = `<img src="${url}" style="max-height: 520px; max-width: 100%; object-fit: contain;" />`;
  }
  downloadLink.href = url;

  if (url.endsWith('.svg')) {
    copyBtn.style.display = 'inline-flex';
    copyBtn.onclick = async () => {
      try {
        const text = await fetch(url).then(r => r.text());
        navigator.clipboard.writeText(text);
        showToast('SVG markup copied to clipboard!', 'success');
      } catch (e) {
        showToast('Failed to copy SVG', 'error');
      }
    };
  } else {
    copyBtn.style.display = 'none';
  }

  modal.classList.add('active');
}

function initModalEvents() {
  document.getElementById('btn-close-visual-modal')?.addEventListener('click', () => {
    document.getElementById('visual-modal').classList.remove('active');
  });

  document.getElementById('visual-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'visual-modal') {
      document.getElementById('visual-modal').classList.remove('active');
    }
  });

  // LinkedIn Modal Events
  const linkedinModal = document.getElementById('linkedin-modal');
  document.getElementById('btn-linkedin-auth')?.addEventListener('click', () => {
    linkedinModal?.classList.add('active');
  });
  document.getElementById('btn-close-linkedin-modal')?.addEventListener('click', () => {
    linkedinModal?.classList.remove('active');
  });
  linkedinModal?.addEventListener('click', (e) => {
    if (e.target.id === 'linkedin-modal') {
      linkedinModal.classList.remove('active');
    }
  });

  // Copy redirect url button
  document.getElementById('btn-copy-redirect')?.addEventListener('click', () => {
    const input = document.getElementById('input-linkedin-redirect');
    if (input) {
      navigator.clipboard.writeText(input.value).then(() => {
        showToast('Redirect URI copied to clipboard!', 'success');
      });
    }
  });

  // Form submit for credentials
  document.getElementById('form-linkedin-creds')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const clientId = document.getElementById('input-linkedin-client-id').value.trim();
    const clientSecret = document.getElementById('input-linkedin-client-secret').value.trim();
    const redirectUri = document.getElementById('input-linkedin-redirect').value.trim();

    try {
      const res = await fetch('/api/linkedin/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri })
      }).then(r => r.json());

      if (res.success) {
        showToast('Credentials saved! Click "Authorize Account" to complete OAuth.', 'success');
        checkLinkedInStatus();
      } else {
        showToast(res.error || 'Failed to save credentials', 'error');
      }
    } catch (err) {
      showToast('Error saving credentials', 'error');
    }
  });

  document.getElementById('btn-create-post-modal')?.addEventListener('click', () => {
    document.getElementById('studio-title').value = '';
    document.getElementById('studio-post').value = '';
    document.getElementById('studio-comment').value = '';
    currentEditingCandidateId = null;
    switchTab('studio');
  });
}

// --- Check Official LinkedIn Status ---
async function checkLinkedInStatus() {
  try {
    const res = await fetch('/api/linkedin/status').then(r => r.json());
    const btn = document.getElementById('btn-linkedin-auth');
    const textEl = document.getElementById('linkedin-status-text');
    const connectedView = document.getElementById('linkedin-modal-connected-view');
    const memberInfo = document.getElementById('linkedin-member-info');
    const authLink = document.getElementById('btn-authorize-linkedin');

    if (!btn || !textEl) return;

    if (res.connected) {
      btn.style.background = '#065F46';
      btn.style.borderColor = '#10B981';
      btn.style.color = '#ECFDF5';
      textEl.innerHTML = `● Connected (${res.days_left}d)`;
      if (connectedView) {
        connectedView.style.display = 'block';
        memberInfo.innerHTML = `Connected as <strong>${escapeHtml(res.member_name || 'Member')}</strong> (${res.member_urn || ''}) &bull; Active for ${res.days_left} more days.`;
      }
      if (authLink) {
        authLink.innerText = 'Re-Authorize Account';
      }
    } else if (res.configured) {
      btn.style.background = '#1E293B';
      btn.style.borderColor = '#38BDF8';
      btn.style.color = '#38BDF8';
      textEl.innerText = 'LinkedIn: Authorize';
      if (connectedView) connectedView.style.display = 'none';
      if (authLink) authLink.innerText = 'Authorize Account →';
    } else {
      btn.style.background = '';
      btn.style.borderColor = '';
      btn.style.color = '';
      textEl.innerText = 'LinkedIn: Setup API';
      if (connectedView) connectedView.style.display = 'none';
      if (authLink) authLink.innerText = 'Authorize Account →';
    }
  } catch (err) {
    console.error('LinkedIn status check error:', err);
  }
}

// --- Publish to Official LinkedIn ---
async function publishToLinkedIn(id, withImage = true) {
  const c = (queueData.candidates || []).find(item => item.id === id);
  const topic = c ? c.topic : `Candidate #${id}`;
  const modeLabel = withImage ? 'with Canva visual' : 'text-only (link in post)';

  showToast(`🚀 Sending "${escapeHtml(topic)}" to LinkedIn (${modeLabel})...`, 'info');

  try {
    const res = await fetch('/api/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: id, with_image: withImage })
    }).then(r => r.json());

    if (res.success) {
      showToast(`🎉 Successfully published to your official LinkedIn profile!`, 'success');
      loadAllData();
      if (res.post_url) {
        showToast(`Live URL: <a href="${res.post_url}" target="_blank" style="color: #38BDF8; text-decoration: underline;">Open Post &nearr;</a>`, 'success');
        try {
          window.open(res.post_url, '_blank');
        } catch (e) {}
      }
    } else {
      showToast(`LinkedIn error: ${res.error || res.status || 'Publishing failed'}`, 'error');
      if (res.action_needed === 'connect_linkedin') {
        document.getElementById('linkedin-modal')?.classList.add('active');
      }
    }
  } catch (err) {
    showToast(`Publishing request failed: ${err.message}`, 'error');
  }
}
window.publishToLinkedIn = publishToLinkedIn;

// --- Render Editorial History ---
function renderHistory() {
  const tbody = document.getElementById('history-tbody');
  tbody.innerHTML = '';

  const searchVal = (document.getElementById('history-search').value || '').toLowerCase();

  const filtered = historyData.filter(item => {
    if (!searchVal) return true;
    return (item.title || '').toLowerCase().includes(searchVal) ||
           (item.category || '').toLowerCase().includes(searchVal) ||
           (item.angle || '').toLowerCase().includes(searchVal);
  });

  filtered.forEach(h => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td style="font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-dim);">${h.date || '2026-10-10'}</td>
      <td><strong>${escapeHtml(h.title)}</strong></td>
      <td><span class="badge badge-purple">${escapeHtml(h.category)}</span></td>
      <td style="font-size: 0.8125rem; color: var(--text-muted);">${escapeHtml(h.angle || '')}</td>
      <td><span class="badge badge-cyan">${h.score || h.quality_score || 90}</span></td>
      <td>
        ${h.published 
          ? `<span class="badge badge-emerald">PUBLISHED</span>` 
          : `<span class="badge badge-amber">SCOUTED</span>`}
      </td>
      <td>
        <a href="${h.primary_source}" target="_blank" rel="noopener" style="color: var(--accent-cyan); text-decoration: none;">
          Source &rarr;
        </a>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

document.getElementById('history-search').addEventListener('input', renderHistory);

// --- Render 7-Day Plan ---
function renderCalendar(calendar) {
  const container = document.getElementById('calendar-container');
  container.innerHTML = '';

  calendar.forEach(item => {
    const card = document.createElement('div');
    card.className = 'calendar-day-card';
    card.innerHTML = `
      <div class="calendar-day-header">
        <span class="day-name">${item.day}</span>
        <span class="badge ${item.status === 'APPROVED' ? 'badge-emerald' : 'badge-amber'}">${item.status}</span>
      </div>
      <span class="calendar-pillar">${item.pillar}</span>
      <div class="calendar-topic">${escapeHtml(item.topic)}</div>
      <div style="margin-top: auto; font-size: 0.72rem; color: var(--text-dim);">
        Format: <strong>${item.format}</strong>
      </div>
    `;
    container.appendChild(card);
  });
}

// --- Live Studio & Humanizer ---
function initStudioEvents() {
  const postArea = document.getElementById('studio-post');
  postArea.addEventListener('input', () => {
    updateWordMetrics();
    runLiveAudit();
  });

  document.getElementById('btn-run-detect').addEventListener('click', runLiveAudit);

  document.getElementById('btn-clean-humanize').addEventListener('click', async () => {
    const text = postArea.value;
    try {
      const res = await fetch('/api/humanize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      }).then(r => r.json());

      if (res.cleaned_text) {
        postArea.value = res.cleaned_text;
        updateWordMetrics();
        runLiveAudit();
        showToast('Text cleaned: em dashes removed, slop words replaced!', 'success');
      }
    } catch (err) {
      // Fallback to client humanize
      let out = text.replace(/—/g, ', ').replace(/–/g, '-');
      out = out.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
      for (const [w, repl] of Object.entries(DRY_REPLACEMENTS)) {
        const re = new RegExp(`\\b${w}\\b`, 'gi');
        out = out.replace(re, repl);
      }
      postArea.value = out;
      updateWordMetrics();
      runLiveAudit();
      showToast('Text cleaned locally', 'success');
    }
  });

  document.getElementById('btn-save-as-candidate').addEventListener('click', async () => {
    const post_text = postArea.value;
    if (!post_text.trim()) {
      showToast('Post content is empty!', 'error');
      return;
    }

    if (currentEditingCandidateId) {
      const res = await fetch('/api/candidate/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: currentEditingCandidateId, post_text })
      }).then(r => r.json());

      if (res.success) {
        showToast(`Candidate #${currentEditingCandidateId} saved!`, 'success');
        loadAllData();
        switchTab('queue');
      }
    } else {
      showToast('New candidate drafted and saved!', 'success');
      switchTab('queue');
    }
  });

  document.getElementById('btn-studio-publish')?.addEventListener('click', () => {
    const post_text = postArea.value.trim();
    if (!post_text) {
      showToast('Draft content is empty!', 'error');
      return;
    }
    const candId = currentEditingCandidateId || 8;
    publishToLinkedIn(candId, false);
  });
}

function updateWordMetrics() {
  const text = document.getElementById('studio-post').value;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const chars = text.length;
  const readSeconds = Math.round(words / 3.5);

  document.getElementById('post-metrics').textContent = `${words} words | ${chars} chars | ~${readSeconds}s read`;
}

async function runLiveAudit() {
  const text = document.getElementById('studio-post').value;
  if (!text.trim()) return;

  try {
    const res = await fetch('/api/detect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text })
    }).then(r => r.json());

    updateDetectionPanel(res);
  } catch (e) {
    // Client-side fallback computation
    const fallback = clientSideEvaluate(text);
    updateDetectionPanel(fallback);
  }
}

function updateDetectionPanel(res) {
  document.getElementById('overall-score-val').textContent = res.final_score;
  const circle = document.getElementById('overall-score-circle');
  const verdictTag = document.getElementById('overall-verdict-tag');
  const verdictDesc = document.getElementById('overall-verdict-desc');

  if (res.final_score >= 80) {
    circle.style.borderColor = 'var(--accent-emerald)';
    verdictTag.className = 'verdict-tag pass';
    verdictTag.textContent = 'PASS (Ready to Post)';
    verdictDesc.textContent = 'Meets voice standards: zero slop, varied rhythm, grounded claims.';
  } else {
    circle.style.borderColor = 'var(--accent-amber)';
    verdictTag.className = 'verdict-tag review';
    verdictTag.textContent = 'REVIEW NEEDED';
    verdictDesc.textContent = 'Address highlighted flags (em dashes, slop words, or missing sandboxing warnings).';
  }

  // 1. Burstiness
  document.getElementById('score-burstiness').textContent = `${res.burstiness}/100`;
  document.getElementById('bar-burstiness').style.width = `${res.burstiness}%`;

  // 2. Specificity
  document.getElementById('score-specificity').textContent = `${res.specificity}/100`;
  document.getElementById('bar-specificity').style.width = `${res.specificity}%`;

  // 3. Slop
  document.getElementById('score-slop').textContent = `${res.slop_score}/100`;
  document.getElementById('bar-slop').style.width = `${res.slop_score}%`;
  const slopBox = document.getElementById('slop-detected-box');
  slopBox.innerHTML = '';
  if (res.detected_slop && res.detected_slop.length > 0) {
    res.detected_slop.forEach(item => {
      const p = document.createElement('span');
      p.className = 'flag-pill';
      p.textContent = item;
      slopBox.appendChild(p);
    });
  }

  // 4. Fingerprint
  document.getElementById('score-fingerprint').textContent = `${res.fingerprint}/100`;
  document.getElementById('bar-fingerprint').style.width = `${res.fingerprint}%`;
  const fpBox = document.getElementById('fingerprint-issues-box');
  fpBox.innerHTML = '';
  if (res.fingerprint_issues && res.fingerprint_issues.length > 0) {
    res.fingerprint_issues.forEach(item => {
      const p = document.createElement('span');
      p.className = 'flag-pill';
      p.textContent = item;
      fpBox.appendChild(p);
    });
  }

  // 5. Voice & Tells
  document.getElementById('score-voice').textContent = `${res.voice_score}/100`;
  document.getElementById('bar-voice').style.width = `${res.voice_score}%`;
  const voiceBox = document.getElementById('voice-issues-box');
  voiceBox.innerHTML = '';
  if (res.voice_issues && res.voice_issues.length > 0) {
    res.voice_issues.forEach(item => {
      const p = document.createElement('span');
      p.className = 'flag-pill';
      p.textContent = item;
      voiceBox.appendChild(p);
    });
  }
}

// Client-side fallback detection mirroring detect.py
function clientSideEvaluate(text) {
  const words = text.split(/\s+/).filter(Boolean);
  const sentences = text.split(/[.!?\n]+/).map(s => s.trim()).filter(Boolean);

  // Burstiness
  let burstiness = 50.0;
  if (sentences.length > 1) {
    const lengths = sentences.map(s => s.split(/\s+/).length);
    const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    const variance = lengths.reduce((sum, l) => sum + Math.pow(l - mean, 2), 0) / lengths.length;
    const stdDev = Math.sqrt(variance);
    const cv = mean > 0 ? stdDev / mean : 0;
    burstiness = Math.round(Math.min(100.0, cv * 120.0));
  }

  // Specificity
  const patterns = [
    /\d+(\.\d+)?k?/gi, /\$\d+|\€\d+/gi, 
    /\b(python|docker|gpu|vram|ram|api|mit|apache|llm|ollama|vllm|swe-bench|github|claude|gemini)\b/gi,
    /\b[a-zA-Z0-9_-]+\.(py|json|md|txt|ts|js)\b/gi, /%/g, /\b(tested|untested|benchmark|repo|commit)\b/gi
  ];
  let matches = 0;
  patterns.forEach(p => {
    const f = text.match(p);
    if (f) matches += f.length;
  });
  const density = words.length > 0 ? matches / words.length : 0;
  const specificity = Math.round(Math.min(100.0, density * 650.0));

  // Slop
  let slopCount = 0;
  let detected_slop = [];
  FORBIDDEN_WORDS.forEach(w => {
    const re = new RegExp(`\\b${w}\\b`, 'gi');
    const f = text.match(re);
    if (f) {
      slopCount += f.length;
      detected_slop.push(`Word: '${w}'`);
    }
  });
  const per100 = words.length > 0 ? (slopCount / words.length) * 100 : 0;
  const slop_score = Math.max(0, Math.round(100.0 - (per100 * 25.0)));

  // Fingerprint
  let fpPenalties = 0;
  let fpIssues = [];
  if (text.includes('—')) {
    const c = (text.match(/—/g) || []).length;
    fpPenalties += 30 * c;
    fpIssues.push(`${c} em-dash(es) ('—') detected`);
  }
  if (/[“”‘’]/.test(text)) {
    fpPenalties += 15;
    fpIssues.push('Curly quotes detected');
  }
  const fingerprint = Math.max(0, Math.round(100.0 - fpPenalties));

  // Voice & Security
  let voiceScore = 100.0;
  let voiceIssues = [];
  const lower = text.toLowerCase();
  if (/agent|terminal|code execution|browser automation/.test(lower)) {
    if (!/sandbox|credentials|security|production/.test(lower)) {
      voiceScore -= 25.0;
      voiceIssues.push("Missing required sandboxing warning ('Sandbox it first').");
    }
  }
  if (/repo|tool|model|release|python/.test(lower)) {
    if (!/tested|haven't run|based on|documentation/.test(lower)) {
      voiceScore -= 20.0;
      voiceIssues.push("Missing explicit tested vs untested declaration.");
    }
  }

  const checks = [burstiness, specificity, slop_score, fingerprint, voiceScore];
  const mean = checks.reduce((a, b) => a + b, 0) / checks.length;
  const min = Math.min(...checks);
  const final_score = Math.round((mean * 0.6) + (min * 0.4));

  return {
    final_score,
    burstiness,
    specificity,
    slop_score,
    slop_count: slopCount,
    detected_slop,
    fingerprint,
    fingerprint_issues: fpIssues,
    voice_score: Math.max(0, voiceScore),
    voice_issues: voiceIssues
  };
}

// --- Toast System ---
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <span style="display: flex; align-items: center;">${message}</span>
  `;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    toast.style.transition = 'all 200ms ease';
    setTimeout(() => toast.remove(), 200);
  }, 3500);
}

// Utility
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// --- 24/7 Daemon & EU Reach Handlers ---
function renderDaemonStatus(data) {
  if (!data) return;
  const timeEl = document.getElementById('daemon-time-cet');
  const nextEl = document.getElementById('daemon-next-drop');
  const appEl = document.getElementById('daemon-approved-count');
  const statusEl = document.getElementById('daemon-status-text');

  if (timeEl && data.current_time_cet) timeEl.textContent = data.current_time_cet.replace(' CET', '');
  if (nextEl && data.next_scheduled_drop) nextEl.textContent = data.next_scheduled_drop;
  if (appEl && data.approved_queue_count !== undefined) appEl.textContent = `${data.approved_queue_count} Posts`;
  if (statusEl) {
    if (data.is_eu_prime_time) {
      statusEl.textContent = `PRIME TIME ACTIVE • ${data.current_window || 'EU Prime'}`;
      statusEl.style.color = '#10B981';
    } else {
      statusEl.textContent = `MONITORING (24/7) • ${data.current_window || 'Off-Peak'}`;
      statusEl.style.color = '#38BDF8';
    }
  }
}

function renderAnalytics(data) {
  if (!data) return;

  // 1. Update KPI numbers if present
  const totalImp = data.total_impressions || (data.analytics && data.analytics.posts_analytics ? data.analytics.posts_analytics.reduce((acc, p) => acc + (p.impressions || 0), 0) : 0);
  const totalInteract = data.total_interactions || 0;
  const engRate = data.overall_engagement_rate || '0.0%';
  const topPost = data.top_performing_post || 'N/A';
  const totalPosts = data.total_posts_analyzed || (data.analytics && data.analytics.posts_analytics ? data.analytics.posts_analytics.length : 0);

  const kpiImpEl = document.getElementById('analytics-total-impressions');
  if (kpiImpEl) kpiImpEl.textContent = Number(totalImp).toLocaleString();
  const kpiInteractEl = document.getElementById('analytics-total-interactions');
  if (kpiInteractEl) kpiInteractEl.textContent = Number(totalInteract).toLocaleString();
  const kpiRateEl = document.getElementById('analytics-engagement-rate');
  if (kpiRateEl) kpiRateEl.textContent = engRate;
  const kpiTopEl = document.getElementById('analytics-top-post');
  if (kpiTopEl) kpiTopEl.textContent = topPost;
  const kpiPostsEl = document.getElementById('analytics-total-posts');
  if (kpiPostsEl) kpiPostsEl.textContent = totalPosts;

  const btnAudit = document.getElementById('growth-audit-stats-btn');
  if (btnAudit) btnAudit.innerHTML = `${Number(totalImp).toLocaleString()} Imp &bull; ${engRate}`;

  const tabBadge = document.getElementById('tab-analytics-badge');
  if (tabBadge) tabBadge.textContent = `${(totalImp / 1000).toFixed(1)}k Imp`;

  // 2. Render posts list in Analytics tab table
  const tableBody = document.getElementById('analytics-posts-table-body');
  const posts = data.posts || (data.analytics && data.analytics.posts_analytics) || [];
  if (tableBody) {
    if (posts.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--text-muted); padding: 2rem;">No posts published yet.</td></tr>';
    } else {
      tableBody.innerHTML = posts.map(p => {
        const metrics = p.metrics || p;
        const imp = metrics.impressions || 0;
        const react = metrics.reactions || 0;
        const comm = metrics.comments || 0;
        const rep = metrics.reposts || 0;
        const rate = metrics.engagement_rate !== undefined ? `${metrics.engagement_rate}%` : `${(((react + comm + rep) / Math.max(1, imp)) * 100).toFixed(1)}%`;
        const dateStr = (p.published_at || '').substring(0, 10);
        return `
          <tr>
            <td style="padding: 10px 12px; border-bottom: 1px solid #1E293B;">
              <strong>#${p.candidate_id || ''} ${escapeHtml(p.topic)}</strong>
              ${p.notes ? `<br><span style="font-size: 0.72rem; color: #F59E0B;">${escapeHtml(p.notes)}</span>` : ''}
            </td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #1E293B; font-size: 0.8rem; color: #94A3B8;">${dateStr}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #1E293B; text-align: right; font-family: monospace; font-weight: 700; color: #38BDF8;">${Number(imp).toLocaleString()}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #1E293B; text-align: right; font-family: monospace; color: #10B981;">${react}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #1E293B; text-align: right; font-family: monospace; color: #A855F7;">${comm}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #1E293B; text-align: right; font-family: monospace; font-weight: 700; color: #FBBF24;">${rate}</td>
            <td style="padding: 10px 12px; border-bottom: 1px solid #1E293B; text-align: center;">
              <button class="btn btn-secondary btn-sm" onclick="openTelemetryModal(${p.candidate_id}, '${escapeHtml(p.topic)}', ${imp}, ${react}, ${comm}, ${rep}, '${escapeHtml(p.notes || '')}')" style="font-size: 0.72rem; padding: 0.2rem 0.5rem;">
                Edit
              </button>
              ${p.post_url ? `<a href="${p.post_url}" target="_blank" class="btn btn-secondary btn-sm" style="font-size: 0.72rem; padding: 0.2rem 0.5rem; color: #38BDF8; margin-left: 0.3rem;">&nearr;</a>` : ''}
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  // 3. Update the monitored posts container in Tab 8 (Automation)
  const postsContainer = document.getElementById('monitored-posts-container');
  if (postsContainer) {
    postsContainer.innerHTML = '';
    posts.forEach(p => {
      const metrics = p.metrics || p;
      const imp = metrics.impressions || 0;
      const react = metrics.reactions || 0;
      const comm = metrics.comments || 0;
      const rep = metrics.reposts || 0;
      const item = document.createElement('div');
      item.style.cssText = 'padding: 0.75rem; background: #0F172A; border-radius: 6px; display: flex; justify-content: space-between; align-items: center; border: 1px solid #1E293B;';
      item.innerHTML = `
        <div>
          <div style="font-weight: 600; font-size: 0.85rem; color: #F8FAFC;">#${p.candidate_id || ''} ${escapeHtml(p.topic)}</div>
          <div style="font-size: 0.72rem; color: var(--text-dim); margin-top: 0.2rem;">
            Published: ${(p.published_at || '').substring(0, 10)} &bull; <strong style="color: #38BDF8;">${Number(imp).toLocaleString()} imp</strong> &bull; <strong style="color: #10B981;">${react} likes</strong>
          </div>
        </div>
        <div style="display: flex; gap: 0.35rem; align-items: center;">
          <button class="btn btn-secondary btn-sm" onclick="openTelemetryModal(${p.candidate_id}, '${escapeHtml(p.topic)}', ${imp}, ${react}, ${comm}, ${rep}, '${escapeHtml(p.notes || '')}')" style="font-size: 0.7rem; padding: 0.2rem 0.45rem;">
            Edit
          </button>
          ${p.post_url ? `<a href="${p.post_url}" target="_blank" class="btn btn-secondary btn-sm" style="font-size: 0.7rem; color: #38BDF8; padding: 0.2rem 0.45rem;">Open &nearr;</a>` : ''}
        </div>
      `;
      postsContainer.appendChild(item);
    });
  }

  // 4. Render continuous rules
  const learningsList = document.getElementById('eu-learnings-list');
  if (learningsList && data.learnings && data.learnings.continuous_rules) {
    learningsList.innerHTML = data.learnings.continuous_rules.map(r => `<li>${escapeHtml(r)}</li>`).join('');
  }
}

let cachedRepliesPayload = { pending: [], comments_posted: [], radar_items: [] };

function renderReplies(data) {
  const container = document.getElementById('pending-replies-container');
  if (!container) return;
  container.innerHTML = '';
  cachedRepliesPayload = data || { pending: [], comments_posted: [], radar_items: [] };

  const extComments = cachedRepliesPayload.external_comments || [];
  const liveComments = cachedRepliesPayload.comments_posted || [];
  const radarItems = cachedRepliesPayload.radar_items || [];
  const replies = cachedRepliesPayload.pending || [];

  const badgeEl = document.getElementById('live-comment-count-badge');
  if (badgeEl) {
    badgeEl.textContent = `${extComments.length} External Stream Comments Live`;
  }

  // 1. Section: Live Comments on OTHER People's / Teams' Posts in Purna's Stream
  if (extComments.length > 0) {
    const extHeader = document.createElement('div');
    extHeader.style.cssText = 'font-size: 0.75rem; font-weight: 800; text-transform: uppercase; color: #10B981; letter-spacing: 0.05em; margin-top: 0.2rem;';
    extHeader.innerHTML = `🌍 Live Auto-Comments on External Stream Posts (${extComments.length} Other Authors)`;
    container.appendChild(extHeader);

    extComments.forEach((c) => {
      const item = document.createElement('div');
      item.style.cssText = 'padding: 0.75rem; background: rgba(16, 185, 129, 0.07); border-radius: 6px; border: 1px solid rgba(16, 185, 129, 0.35);';
      item.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem; gap: 0.5rem; flex-wrap: wrap;">
          <span style="font-size: 0.76rem; font-weight: 800; color: #10B981;">👤 ${escapeHtml(c.author || 'External Author')}</span>
          <a href="${c.post_url || '#'}" target="_blank" style="font-size: 0.7rem; color: #38BDF8; text-decoration: none; font-family: var(--font-mono);">Open External Post (${escapeHtml((c.comment_id || '').slice(-8))}) &nearr;</a>
        </div>
        ${c.external_post_snippet ? `<div style="font-size: 0.71rem; color: #94A3B8; background: #080C14; padding: 0.4rem 0.55rem; border-left: 2px solid #38BDF8; border-radius: 4px; margin-bottom: 0.45rem;"><strong>Their Post:</strong> "${escapeHtml(c.external_post_snippet)}"</div>` : ''}
        <div style="font-size: 0.78rem; color: #F8FAFC; line-height: 1.42; white-space: pre-line;"><strong>Your Live Comment:</strong> ${escapeHtml(c.comment_text)}</div>
      `;
      container.appendChild(item);
    });
  }

  // 2. Section: 5-Pillar Profile Niche Engagement Radar (External Posts)
  if (radarItems.length > 0) {
    const radarHeader = document.createElement('div');
    radarHeader.style.cssText = 'font-size: 0.75rem; font-weight: 800; text-transform: uppercase; color: #A855F7; letter-spacing: 0.05em; margin-top: 0.65rem;';
    radarHeader.innerHTML = `🎯 Profile-Aligned External Niche Comment Radar (${radarItems.length} Pillars)`;
    container.appendChild(radarHeader);

    radarItems.forEach((pillar, pIdx) => {
      const firstComment = (pillar.suggested_comments && pillar.suggested_comments[0]) ? pillar.suggested_comments[0] : { angle: 'Practitioner Take', comment_text: '' };
      const card = document.createElement('div');
      card.style.cssText = 'padding: 0.75rem; background: rgba(168, 85, 247, 0.06); border-radius: 6px; border: 1px solid rgba(168, 85, 247, 0.28);';
      card.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.3rem; flex-wrap: wrap; gap: 0.4rem;">
          <span style="font-size: 0.76rem; font-weight: 700; color: #C084FC;">${escapeHtml(pillar.pillar)}</span>
          <a href="${pillar.linkedin_search_url || 'https://www.linkedin.com/feed/'}" target="_blank" class="btn btn-secondary btn-sm" style="font-size: 0.68rem; padding: 0.15rem 0.45rem; color: #38BDF8; border-color: rgba(56,189,248,0.35);">
            🔍 Open Niche Feed on LinkedIn &nearr;
          </a>
        </div>
        <div style="font-size: 0.7rem; color: var(--text-dim); margin-bottom: 0.35rem;">${escapeHtml(pillar.why_it_fits_purna)}</div>
        <p style="font-size: 0.79rem; color: #E2E8F0; margin-bottom: 0.45rem; line-height: 1.42; background: #090D16; padding: 0.5rem; border-radius: 5px;">"${escapeHtml(firstComment.comment_text)}"</p>
        <div style="display: flex; justify-content: flex-end; gap: 0.4rem;">
          <button class="btn btn-secondary btn-sm" onclick="copyRadarComment(${pIdx})" style="font-size: 0.7rem; padding: 0.2rem 0.5rem;">
            📋 Copy Niche Comment
          </button>
        </div>
      `;
      container.appendChild(card);
    });
  }

  // 3. Section: Post-Specific Technical Replies for Published Posts
  if (replies.length > 0) {
    const repHeader = document.createElement('div');
    repHeader.style.cssText = 'font-size: 0.75rem; font-weight: 800; text-transform: uppercase; color: #38BDF8; letter-spacing: 0.05em; margin-top: 0.65rem;';
    repHeader.innerHTML = `💬 Post-Specific Technical Replies (${replies.length} Scenarios)`;
    container.appendChild(repHeader);

    replies.forEach((r, idx) => {
      const card = document.createElement('div');
      card.style.cssText = 'padding: 0.75rem; background: #0B0F19; border-radius: 6px; border: 1px solid #1E293B;';
      card.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem; flex-wrap: wrap; gap: 0.3rem;">
          <span style="font-size: 0.75rem; font-weight: 700; color: #38BDF8;">Post #${r.candidate_id}: ${escapeHtml((r.topic || '').slice(0, 42))}</span>
          <span style="font-size: 0.7rem; color: #F59E0B;">${escapeHtml(r.scenario)}</span>
        </div>
        <p style="font-size: 0.8125rem; color: #CBD5E1; margin-bottom: 0.5rem; line-height: 1.45;">"${escapeHtml(r.suggested_reply)}"</p>
        <div style="display: flex; justify-content: flex-end; gap: 0.5rem;">
          <button class="btn btn-secondary btn-sm" onclick="copyReplyText(${idx})" style="font-size: 0.7rem; padding: 0.2rem 0.5rem;">
            📋 Copy Reply
          </button>
          ${r.post_urn ? `<button class="btn btn-primary btn-sm" onclick="postReplyLiveToLinkedIn(${idx})" style="font-size: 0.7rem; padding: 0.2rem 0.55rem; background: #10B981; border-color: #10B981;">🚀 Auto-Post Reply to LinkedIn</button>` : ''}
        </div>
      `;
      container.appendChild(card);
    });
  }
}

function copyRadarComment(pIdx) {
  const radar = (cachedRepliesPayload.radar_items || [])[pIdx];
  if (radar && radar.suggested_comments && radar.suggested_comments[0]) {
    navigator.clipboard.writeText(radar.suggested_comments[0].comment_text).then(() => {
      showToast('Profile-aligned niche comment copied to clipboard!', 'success');
    });
  }
}
window.copyRadarComment = copyRadarComment;

async function postReplyLiveToLinkedIn(idx) {
  const r = (cachedRepliesPayload.pending || [])[idx];
  if (!r || !r.post_urn) return;
  showToast(`Posting technical reply to Post #${r.candidate_id} on LinkedIn...`, 'info');
  try {
    const res = await fetch('/api/comments/post', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        post_urn: r.post_urn,
        comment_text: r.suggested_reply,
        topic: r.topic,
        candidate_id: r.candidate_id,
        allow_duplicate: false
      })
    }).then(resp => resp.json());
    if (res.success) {
      showToast(`✅ Comment live on LinkedIn! (ID: ${res.comment_id})`, 'success');
      loadAllData();
    } else {
      showToast(`Comment error: ${res.reason || res.error}`, 'error');
    }
  } catch (e) {
    showToast(`Failed to post comment: ${e.message}`, 'error');
  }
}
window.postReplyLiveToLinkedIn = postReplyLiveToLinkedIn;

async function runAutoCommentBatch() {
  showToast('Running live auto-commenting batch across all published posts...', 'info');
  try {
    const res = await fetch('/api/comments/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    }).then(r => r.json());
    if (res.success) {
      showToast(`✅ Auto-comment sync complete! ${res.total_live_comments} live comments verified on LinkedIn.`, 'success');
      loadAllData();
    } else {
      showToast(res.error || 'Batch failed', 'error');
    }
  } catch (e) {
    showToast(`Batch error: ${e.message}`, 'error');
  }
}
window.runAutoCommentBatch = runAutoCommentBatch;

async function generateCustomPostComments(autoPost = false) {
  const postUrl = document.getElementById('custom-comment-url')?.value.trim() || '';
  const authorName = document.getElementById('custom-comment-author')?.value.trim() || '';
  const postText = document.getElementById('custom-comment-post-text')?.value.trim() || '';
  const outBox = document.getElementById('custom-generated-comments-box');

  if (!postText && !postUrl) {
    showToast('Enter a post topic/text or LinkedIn post URL first!', 'error');
    return;
  }

  showToast(autoPost ? 'Generating & auto-posting comment to LinkedIn...' : 'Generating 3 profile-aligned technical comments...', 'info');
  try {
    const res = await fetch('/api/comments/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ post_text: postText, post_url: postUrl, author_name: authorName, auto_post: autoPost })
    }).then(r => r.json());

    if (res.success && outBox) {
      outBox.style.display = 'flex';
      outBox.innerHTML = (res.generated_comments || []).map((c, i) => `
        <div style="padding: 0.65rem; background: #080C14; border: 1px solid #334155; border-radius: 6px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.25rem;">
            <strong style="font-size: 0.74rem; color: #38BDF8;">${escapeHtml(c.angle)}</strong>
            <div style="display: flex; gap: 0.35rem;">
              <button class="btn btn-secondary btn-sm" style="font-size: 0.68rem; padding: 0.15rem 0.45rem;" onclick="navigator.clipboard.writeText(${JSON.stringify(c.text).replace(/"/g, '&quot;')}); showToast('Copied comment!', 'success');">📋 Copy</button>
              ${res.extracted_urn ? `<button class="btn btn-primary btn-sm" style="font-size: 0.68rem; padding: 0.15rem 0.45rem; background: #10B981;" onclick="postCustomGeneratedComment('${escapeHtml(res.extracted_urn)}', ${i})">🚀 Post via API</button>` : ''}
            </div>
          </div>
          <p id="gen-comment-item-${i}" style="font-size: 0.78rem; color: #E2E8F0; line-height: 1.4;">${escapeHtml(c.text)}</p>
        </div>
      `).join('');

      if (res.live_post_result && res.live_post_result.success) {
        showToast(`🎉 Comment published live to LinkedIn (${res.live_post_result.post_urn})!`, 'success');
        loadAllData();
      } else {
        showToast('Generated 3 post-based comments in Purna\'s voice!', 'success');
      }
    }
  } catch (e) {
    showToast(`Generation error: ${e.message}`, 'error');
  }
}
window.generateCustomPostComments = generateCustomPostComments;

async function postCustomGeneratedComment(urn, index) {
  const el = document.getElementById(`gen-comment-item-${index}`);
  if (!el || !urn) return;
  const text = el.innerText;
  showToast(`Publishing comment to ${urn}...`, 'info');
  const res = await fetch('/api/comments/post', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ post_urn: urn, comment_text: text, allow_duplicate: true })
  }).then(r => r.json());
  if (res.success) {
    showToast(`✅ Comment live on LinkedIn! (ID: ${res.comment_id})`, 'success');
    loadAllData();
  } else {
    showToast(`API Comment Error: ${res.reason || res.error}`, 'error');
  }
}
window.postCustomGeneratedComment = postCustomGeneratedComment;

function copyReplyText(idx) {
  fetch('/api/replies').then(r => r.json()).then(data => {
    const replies = data.pending || [];
    if (replies[idx]) {
      navigator.clipboard.writeText(replies[idx].suggested_reply).then(() => {
        showToast('Technical discussion reply copied to clipboard!', 'success');
      });
    }
  });
}
window.copyReplyText = copyReplyText;

function initAutomationEvents() {
  document.getElementById('btn-daemon-run-now')?.addEventListener('click', async () => {
    showToast('Running 24/7 daemon cycle...', 'info');
    try {
      const res = await fetch('/api/daemon/cycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force_publish: false })
      }).then(r => r.json());
      if (res.success) {
        showToast(res.published ? '🎉 Candidate published during cycle!' : 'Cycle complete: monitoring & scheduling updated', 'success');
        loadAllData();
      } else {
        showToast(res.error || 'Cycle run failed', 'error');
      }
    } catch (e) {
      showToast(`Request failed: ${e.message}`, 'error');
    }
  });

  document.getElementById('btn-daemon-force-publish')?.addEventListener('click', async () => {
    if (!confirm('Force publish next approved post right now, bypassing prime-time schedule?')) return;
    showToast('Force publishing next approved candidate...', 'info');
    try {
      const res = await fetch('/api/daemon/cycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force_publish: true })
      }).then(r => r.json());
      if (res.success && res.published) {
        showToast('🎉 Candidate published immediately!', 'success');
        loadAllData();
      } else {
        showToast(res.error || 'No approved candidate ready or publish failed', 'error');
      }
    } catch (e) {
      showToast(`Request failed: ${e.message}`, 'error');
    }
  });
}

// ==========================================================================
// Job Opportunity Radar & ATS Application Studio Logic
// ==========================================================================
let jobsData = { jobs: [] };
let appliedJobsData = [];

function renderJobsData(radarRes, appliedRes) {
  jobsData = radarRes || { jobs: [] };
  appliedJobsData = appliedRes || [];
  
  const jobs = jobsData.jobs || [];
  const badge = document.getElementById('tab-jobs-badge');
  if (badge) badge.textContent = `${jobs.length} Opps`;
  const statCount = document.getElementById('radar-count-stat');
  if (statCount) statCount.textContent = jobs.length;
  const filterStatus = document.getElementById('jobs-filter-status');
  if (filterStatus) filterStatus.textContent = `Showing ${jobs.length} live Berlin opportunities (Easy Apply)`;

  renderJobsRadar(jobs, appliedJobsData);
  renderAppliedHistory(appliedJobsData);
}

function renderJobsRadar(jobs, appliedList) {
  const container = document.getElementById('jobs-container');
  if (!container) return;
  if (!jobs || jobs.length === 0) {
    container.innerHTML = '<div style="padding: 2rem; text-align: center; color: var(--text-dim);">No active opportunities found matching current filters.</div>';
    return;
  }

  const appliedIds = new Set(appliedList.map(a => a.job_id));

  container.innerHTML = '';
  jobs.forEach(job => {
    const isApplied = appliedIds.has(job.id) || job.status === 'APPLIED';
    const card = document.createElement('div');
    card.className = `job-card ${isApplied ? 'applied' : ''}`;
    
    const score = job.match_score || 85;
    const scoreClass = score >= 90 ? 'match-high' : 'match-mid';

    const techTags = (job.tech_stack || []).map(t => `<span class="job-tag primary">${escapeHtml(t)}</span>`).join('');
    const resumeUrl = job.resume_url || `/resumes/resume_${job.id}.html`;

    card.innerHTML = `
      <div class="job-header-row">
        <div>
          <div class="job-role-title">${escapeHtml(job.title)}</div>
          <div class="job-company-row">
            <strong style="color: #F8FAFC;">${escapeHtml(job.company)}</strong>
            <span>&bull;</span>
            <span>${escapeHtml(job.location)}</span>
            <span>&bull;</span>
            <span style="color: #10B981; font-weight: 600;">${escapeHtml(job.salary_range || 'Competitive')}</span>
          </div>
        </div>
        <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 0.35rem;">
          <div class="job-match-badge ${scoreClass}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
            ${score}/100 Match
          </div>
          <span style="font-size: 0.7rem; color: var(--text-dim);">${escapeHtml(job.posted_time || 'Recent')} &bull; ${job.applicants_count || 12} applicants</span>
        </div>
      </div>

      <div class="job-tags-row">
        <span class="job-tag" style="background: rgba(6, 182, 212, 0.15); color: #38BDF8; border-color: rgba(6, 182, 212, 0.4); font-weight: 700;">
          ${job.portal_source === 'DIRECT_ATS' ? '🏢 Direct ATS (Greenhouse / Lever / Ashby)' : (job.portal_source === 'BUNDESAGENTUR' ? '🏛️ Bundesagentur für Arbeit' : '⚡ LinkedIn Berlin')}
        </span>
        ${techTags}
        ${job.easy_apply ? '<span class="job-tag" style="background: rgba(16, 185, 129, 0.1); color: #10B981; border-color: rgba(16, 185, 129, 0.3);">1-Click Packet Ready</span>' : ''}
      </div>

      <p class="job-desc-snippet">${escapeHtml(job.description)}</p>

      ${job.tailored_cover_letter ? `
        <div style="margin: 0.75rem 0;">
          <div style="font-size: 0.75rem; font-weight: 700; color: #38BDF8; margin-bottom: 0.25rem;">Tailored Grounded Pitch:</div>
          <p style="font-size: 0.8rem; color: #94A3B8; font-style: italic; background: #0B0F19; padding: 0.6rem; border-radius: 4px; border: 1px solid #1E293B;">
            "${escapeHtml(job.tailored_cover_letter)}"
          </p>
        </div>
      ` : ''}

      <div class="job-actions-row">
        ${isApplied ? `
          <span class="applied-badge-tag">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
            Application Tracked
          </span>
        ` : `
          <button class="btn btn-primary" onclick="applyToJob('${job.id}')" style="font-size: 0.85rem; padding: 0.5rem 1rem;">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>
            1-Click Apply &amp; Track
          </button>
        `}

        <button class="btn btn-secondary" onclick="openResumeModal('${resumeUrl}', '${escapeHtml(job.company)} - Tailored CV')" style="font-size: 0.85rem; padding: 0.5rem 0.85rem;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          Tailored Resume
        </button>

        <button class="btn btn-secondary" onclick="openResumeModal('/resumes/cover_letter_${job.id}.html', '${escapeHtml(job.company)} - Tailored Cover Letter')" style="font-size: 0.85rem; padding: 0.5rem 0.85rem; border-color: rgba(16, 185, 129, 0.4);">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10B981" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
          Cover Letter
        </button>

        <button class="btn btn-secondary" onclick="openAtsPacketModal('${job.id}', '${escapeHtml(job.company)}')" style="font-size: 0.85rem; padding: 0.5rem 0.85rem; border-color: rgba(56, 189, 248, 0.4); color: #38BDF8;" title="Inspect pre-mapped 1-click ATS form packet (JSON)">
          📦 1-Click ATS Packet
        </button>

        <button class="btn btn-secondary" onclick="copyRecruiterNote('${job.id}')" style="font-size: 0.85rem; padding: 0.5rem 0.85rem;" title="Copy non-slop recruiter message to clipboard">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          Outreach Note
        </button>

        <a href="${escapeHtml(job.job_url || '#')}" target="_blank" class="btn btn-primary" style="font-size: 0.82rem; padding: 0.45rem 0.85rem; margin-left: auto; background: #0077B5; border-color: #0A66C2; text-decoration: none; display: inline-flex; align-items: center; gap: 0.4rem;" title="Open real-time LinkedIn job posting with Easy Apply">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"/></svg>
          LinkedIn Easy Apply &rarr;
        </a>
      </div>
    `;
    container.appendChild(card);
  });
}

function renderAppliedHistory(historyList) {
  const container = document.getElementById('applied-history-list');
  if (!container) return;

  if (!historyList || historyList.length === 0) {
    container.innerHTML = '<div style="font-size: 0.8rem; color: var(--text-dim); text-align: center; padding: 1rem;">No applications submitted yet.</div>';
    return;
  }

  container.innerHTML = '';
  historyList.forEach(entry => {
    const item = document.createElement('div');
    item.style.cssText = 'padding: 0.6rem; background: #0B0F19; border-radius: 6px; border: 1px solid #1E293B; display: flex; flex-direction: column; gap: 0.35rem;';
    
    const timeStr = entry.applied_at ? new Date(entry.applied_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Recently';

    item.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: flex-start;">
        <div>
          <div style="font-weight: 700; color: #F8FAFC; font-size: 0.85rem;">${escapeHtml(entry.title)}</div>
          <div style="font-size: 0.75rem; color: var(--text-muted);">${escapeHtml(entry.company)} &bull; ${escapeHtml(entry.location)}</div>
        </div>
        <span style="font-size: 0.75rem; font-weight: 700; color: #10B981; font-family: var(--font-mono);">${entry.match_score || 90}/100</span>
      </div>
      <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 0.25rem;">
        <span style="font-size: 0.7rem; color: var(--text-dim);">${timeStr}</span>
        <div style="display: flex; gap: 0.4rem;">
          ${entry.resume_url ? `<button class="btn btn-secondary btn-sm" onclick="openResumeModal('${escapeHtml(entry.resume_url)}', '${escapeHtml(entry.company)} - Resume')" style="font-size: 0.65rem; padding: 0.15rem 0.4rem; color: #38BDF8;">Resume</button>` : ''}
          <button class="btn btn-secondary btn-sm" onclick="openResumeModal('/resumes/cover_letter_${entry.job_id}.html', '${escapeHtml(entry.company)} - Cover Letter')" style="font-size: 0.65rem; padding: 0.15rem 0.4rem; color: #10B981;">Cover Letter</button>
          <button class="btn btn-secondary btn-sm" onclick="openAtsPacketModal('${entry.job_id}', '${escapeHtml(entry.company)}')" style="font-size: 0.65rem; padding: 0.15rem 0.4rem; color: #A78BFA;">ATS Packet</button>
          <button class="btn btn-secondary btn-sm" onclick="copyRecruiterNote('${entry.job_id}')" style="font-size: 0.65rem; padding: 0.15rem 0.4rem;">Note</button>
        </div>
      </div>
    `;
    container.appendChild(item);
  });
}

async function applyToJob(jobId) {
  showToast('Submitting application & tailoring ATS resume...', 'info');
  try {
    const res = await fetch('/api/jobs/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job_id: jobId })
    }).then(r => r.json());

    if (res.success) {
      showToast('🎉 Application recorded! ATS resume generated and recruiter outreach ready.', 'success');
      loadAllData();
    } else {
      showToast(res.error || 'Failed to submit application', 'error');
    }
  } catch (e) {
    showToast(`Application error: ${e.message}`, 'error');
  }
}

function copyRecruiterNote(jobId) {
  const job = (jobsData.jobs || []).find(j => j.id === jobId);
  const title = job ? job.title : 'AI Engineer';
  const company = job ? job.company : 'the team';
  const loc = job ? job.location : 'Berlin';

  const note = `Hi Hiring Team, I saw ${company}'s opening for ${title} in ${loc}. I am an MSc Data Science student based in Berlin researching hallucination attribution in multi-step LLM agent trajectories. I've also built typed dependency injection middlewares using Pydantic AI and FastAPI. I submitted an application and wanted to share my technical portfolio directly. Happy to connect.`;

  navigator.clipboard.writeText(note).then(() => {
    showToast('High-signal recruiter outreach note copied to clipboard!', 'success');
  });
}

function openResumeModal(resumeUrl, title) {
  const modal = document.getElementById('resume-modal');
  const iframe = document.getElementById('resume-iframe');
  const titleElem = document.getElementById('modal-resume-title');
  const newTabBtn = document.getElementById('modal-resume-newtab');
  const downloadBtn = document.getElementById('modal-resume-download');

  if (modal && iframe) {
    let cleanPath = (resumeUrl || '').trim();
    if (!cleanPath.startsWith('/') && !cleanPath.startsWith('http')) {
      cleanPath = '/resumes/' + cleanPath;
    }
    
    let viewUrl = cleanPath;
    let pdfUrl = cleanPath;
    if (cleanPath.endsWith('.pdf')) {
      viewUrl = cleanPath.slice(0, -4) + '.html';
    } else if (cleanPath.endsWith('.html')) {
      pdfUrl = cleanPath.slice(0, -5) + '.pdf';
    }

    iframe.src = viewUrl;
    if (titleElem) titleElem.textContent = `ATS Preview: ${title || 'Purnachandra Madhukar'}`;
    if (newTabBtn) newTabBtn.href = viewUrl;
    if (downloadBtn) {
      downloadBtn.href = pdfUrl;
      const cleanName = (title || 'Europass_CV_Purna').replace(/[^a-zA-Z0-9_-]/g, '_') + '.pdf';
      downloadBtn.setAttribute('download', cleanName);
    }
    modal.classList.add('active');
  }
}

function closeResumeModal() {
  const modal = document.getElementById('resume-modal');
  if (modal) modal.classList.remove('active');
}

function printResumeIframe() {
  const iframe = document.getElementById('resume-iframe');
  if (iframe && iframe.contentWindow) {
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  }
}

function focusJDScorer() {
  const tabBtn = document.querySelector('.nav-tab[data-tab="jobs"]');
  if (tabBtn) tabBtn.click();
  const textarea = document.getElementById('scorer-jd-text');
  if (textarea) {
    textarea.scrollIntoView({ behavior: 'smooth', block: 'center' });
    textarea.focus();
  }
}

async function handleScoreJD(e) {
  e.preventDefault();
  const roleTitle = document.getElementById('scorer-role-title')?.value.trim();
  const company = document.getElementById('scorer-company')?.value.trim();
  const location = document.getElementById('scorer-location')?.value.trim();
  const jdText = document.getElementById('scorer-jd-text')?.value.trim();

  if (!jdText) return;

  const btn = document.getElementById('btn-submit-score');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Evaluating 100-Point Match...';
  }

  try {
    const res = await fetch('/api/jobs/score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role_title: roleTitle,
        company: company,
        location: location,
        jd_text: jdText
      })
    }).then(r => r.json());

    const resultBox = document.getElementById('scorer-result-container');
    if (resultBox && res.total_score !== undefined) {
      resultBox.style.display = 'block';
      const scoreClass = res.total_score >= 85 ? '#10B981' : '#06B6D4';
      const techPills = (res.matched_tech || []).map(t => `<span class="job-tag primary">${escapeHtml(t)}</span>`).join(' ');

      resultBox.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
          <div>
            <span style="font-size: 0.75rem; color: var(--text-dim); text-transform: uppercase;">Match Score</span>
            <div style="font-size: 1.5rem; font-weight: 800; color: ${scoreClass}; font-family: var(--font-mono);">${res.total_score}/100</div>
          </div>
          <span class="badge ${res.total_score >= 85 ? 'badge-emerald' : 'badge-cyan'}">${escapeHtml(res.recommendation)}</span>
        </div>

        <div class="ats-metric-grid">
          <div class="ats-metric-cell">
            <div class="label">Tech Stack Fit</div>
            <div class="value">${res.breakdown ? res.breakdown.tech_stack_fit : 0}/35</div>
          </div>
          <div class="ats-metric-cell">
            <div class="label">Seniority / Thesis</div>
            <div class="value">${res.breakdown ? res.breakdown.role_seniority_fit : 0}/25</div>
          </div>
          <div class="ats-metric-cell">
            <div class="label">EU Work Rights</div>
            <div class="value">${res.breakdown ? res.breakdown.location_work_rights : 0}/20</div>
          </div>
          <div class="ats-metric-cell">
            <div class="label">Urgency / Freshness</div>
            <div class="value">${res.breakdown ? res.breakdown.freshness_urgency : 0}/20</div>
          </div>
        </div>

        <div style="margin-top: 0.75rem;">
          <div style="font-size: 0.75rem; color: var(--text-dim); margin-bottom: 0.25rem;">Matched Technical Skills:</div>
          <div style="display: flex; flex-wrap: wrap; gap: 0.35rem;">
            ${techPills || '<span style="color: var(--text-muted); font-size: 0.75rem;">General ML/Python</span>'}
          </div>
        </div>
      `;
      showToast(`Scoring Complete: ${res.total_score}/100 (${res.recommendation})`, 'success');
    }
  } catch (err) {
    showToast(`Scoring failed: ${err.message}`, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Analyze & Calculate Match Score';
    }
  }
}

function initJobEvents() {
  document.getElementById('btn-refresh-jobs')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-refresh-jobs');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin 1s linear infinite; margin-right: 6px;"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2a10 10 0 0 1 10 10"></path></svg>Scraping Live LinkedIn...`;
    }
    showToast('Scraping fresh real-time LinkedIn jobs in Berlin (<= 4-7 days)...', 'info');
    try {
      const res = await fetch('/api/jobs/radar/refresh', { method: 'POST' }).then(r => r.json());
      if (res.success) {
        showToast(`🎉 Refreshed with ${res.count} live LinkedIn jobs!`, 'success');
        loadAllData();
      } else {
        showToast(res.error || 'Refresh failed', 'error');
      }
    } catch (e) {
      showToast(`Refresh error: ${e.message}`, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  });
}

// Window exports
window.openResumeModal = openResumeModal;
window.closeResumeModal = closeResumeModal;
window.printResumeIframe = printResumeIframe;
window.applyToJob = applyToJob;
window.copyRecruiterNote = copyRecruiterNote;
window.focusJDScorer = focusJDScorer;
window.handleScoreJD = handleScoreJD;
window.switchHubMode = switchHubMode;
window.toggleAutoApply = toggleAutoApply;
window.runAutoApplyNow = runAutoApplyNow;
window.fetchAutoApplyStatus = fetchAutoApplyStatus;


// --- Telemetry & Growth Analytics Handlers ---
window.openTelemetryModal = function(candidateId, topic, impressions, reactions, comments, reposts, notes) {
  const modal = document.getElementById('telemetry-modal');
  if (!modal) return;
  document.getElementById('telemetry-candidate-id').value = candidateId;
  document.getElementById('telemetry-post-title').textContent = '#' + candidateId + ' ' + topic;
  document.getElementById('telemetry-impressions').value = impressions || '';
  document.getElementById('telemetry-reactions').value = reactions || '';
  document.getElementById('telemetry-comments').value = comments || '';
  document.getElementById('telemetry-reposts').value = reposts || '';
  document.getElementById('telemetry-notes').value = notes || '';
  modal.classList.add('active');
};

window.closeTelemetryModal = function() {
  const modal = document.getElementById('telemetry-modal');
  if (modal) {
    modal.classList.remove('active');
  }
};

window.savePostTelemetry = async function() {
  const cid = document.getElementById('telemetry-candidate-id').value;
  const imp = document.getElementById('telemetry-impressions').value;
  const react = document.getElementById('telemetry-reactions').value;
  const comm = document.getElementById('telemetry-comments').value;
  const rep = document.getElementById('telemetry-reposts').value;
  const notes = document.getElementById('telemetry-notes').value;

  if (!cid) return;
  showToast('Updating telemetry and recalculating analytics...', 'info');

  try {
    const res = await fetch('/api/analytics/update-post', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        candidate_id: parseInt(cid, 10),
        impressions: parseInt(imp || 0, 10),
        reactions: parseInt(react || 0, 10),
        comments: parseInt(comm || 0, 10),
        reposts: parseInt(rep || 0, 10),
        notes: notes
      })
    }).then(r => r.json());

    if (res.success) {
      showToast('Telemetry saved and 7-day analytics updated!', 'success');
      closeTelemetryModal();
      loadAllData();
    } else {
      showToast(res.error || 'Failed to update telemetry', 'error');
    }
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
};

window.syncTelemetryLive = async function() {
  showToast('Running 7-day profile and analytics synchronization...', 'info');
  try {
    const res = await fetch('/api/analytics/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    }).then(r => r.json());
    if (res.success) {
      showToast('7-Day Growth Audit synchronized successfully!', 'success');
      loadAllData();
    } else {
      showToast(res.error || 'Failed to sync analytics', 'error');
    }
  } catch (err) {
    showToast('Error syncing analytics: ' + err.message, 'error');
  }
};


// --- Outreach Email Drafts (Review & Send Manually) ---
let emailDraftsData = [];
let currentDraftFilter = 'ALL';

async function loadEmailDrafts() {
  const container = document.getElementById('email-drafts-container');
  try {
    const data = await fetch('/api/jobs/email-drafts').then(r => r.json());
    emailDraftsData = data.drafts || [];
    const counts = data.counts || {};
    const totalEl = document.getElementById('drafts-count-total');
    const directEl = document.getElementById('drafts-count-direct');
    if (totalEl) totalEl.textContent = `${counts.draft ?? emailDraftsData.length} Drafts (${counts.sent ?? 0} Sent)`;
    if (directEl) directEl.textContent = `${(counts.direct_email_count ?? 0) + (counts.named_contact_count ?? 0)} Direct/Named`;
    const jumpDrafts = document.getElementById('jump-drafts-count');
    if (jumpDrafts) jumpDrafts.textContent = `(${counts.total ?? emailDraftsData.length})`;
    renderEmailDrafts();
  } catch (err) {
    if (container) {
      container.innerHTML = `<div style="padding: 1rem; color: #F87171; font-size: 0.82rem;">Failed to load email drafts: ${escapeHtml(err.message)}</div>`;
    }
  }
}

function filterEmailDrafts(status) {
  currentDraftFilter = status;
  ['ALL', 'DRAFT', 'REVIEWED', 'SENT', 'REPLIED', 'INTERVIEW'].forEach(s => {
    const btn = document.getElementById(`draft-filter-${s}`);
    if (btn) btn.classList.toggle('active', s === status);
  });
  renderEmailDrafts();
}

function renderEmailDrafts() {
  const container = document.getElementById('email-drafts-container');
  if (!container) return;

  let list = emailDraftsData;
  if (currentDraftFilter !== 'ALL') {
    list = list.filter(d => d.status === currentDraftFilter);
  }

  if (!list.length) {
    container.innerHTML = `<div style="padding: 1.5rem; text-align: center; color: var(--text-dim); font-size: 0.84rem; background: #0B0F19; border-radius: 8px; border: 1px dashed #334155;">No outreach drafts in this filter. Click <strong>Scan &amp; Draft Missing</strong> to extract contacts and draft emails for all current jobs.</div>`;
    return;
  }

  const confBadge = (d) => {
    if (d.confidence === 'EXTRACTED_EMAIL') return `<span class="badge badge-emerald" style="font-size: 0.65rem;">✓ ${escapeHtml(d.confidence_label)}</span>`;
    if (d.confidence === 'NAMED_CONTACT') return `<span class="badge badge-cyan" style="font-size: 0.65rem;">👤 ${escapeHtml(d.confidence_label)}</span>`;
    if (d.confidence === 'INFERRED_DOMAIN') return `<span class="badge badge-warning" style="font-size: 0.65rem;">? ${escapeHtml(d.confidence_label)}</span>`;
    return `<span class="badge" style="font-size: 0.65rem; background: #1E293B; color: #94A3B8;">🔎 ${escapeHtml(d.confidence_label || 'Verify Contact')}</span>`;
  };

  container.innerHTML = list.map(d => {
    const safeId = escapeHtml(d.draft_id);
    const statusColor = d.status === 'SENT' ? '#10B981' : (d.status === 'REVIEWED' ? '#38BDF8' : '#F59E0B');
    const mailtoHref = `mailto:${encodeURIComponent(d.to_email || '')}?subject=${encodeURIComponent(d.subject || '')}&body=${encodeURIComponent(d.body || '')}`;
    const suggHtml = (d.suggested_emails || []).length > 1
      ? `<div style="font-size: 0.72rem; color: var(--text-dim); margin-top: 0.25rem;">Suggestions: ${d.suggested_emails.map(em => `<a href="javascript:void(0)" onclick="document.getElementById('draft-to-email-${safeId}').value='${escapeHtml(em)}'" style="color: #38BDF8; margin-right: 0.45rem;">${escapeHtml(em)}</a>`).join('')}</div>`
      : '';

    return `
      <div style="background: #0B0F19; border: 1px solid #1E293B; border-radius: 8px; padding: 1rem;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.65rem;">
          <div>
            <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
              <strong style="color: #F8FAFC; font-size: 0.92rem;">${escapeHtml(d.job_title)}</strong>
              <span style="font-size: 0.72rem; font-weight: 700; color: ${statusColor}; border: 1px solid ${statusColor}; padding: 1px 6px; border-radius: 4px;">${escapeHtml(d.status)}</span>
              ${confBadge(d)}
            </div>
            <div style="font-size: 0.78rem; color: #94A3B8; margin-top: 2px;">
              ${escapeHtml(d.company)} &bull; ${escapeHtml(d.location)} &bull; Match: <strong style="color: #10B981;">${d.match_score || 0}%</strong>
              ${d.contact_phone ? ` &bull; 📞 ${escapeHtml(d.contact_phone)}` : ''}
            </div>
          </div>
          <div style="display: flex; gap: 0.35rem; flex-wrap: wrap;">
            ${d.linkedin_search_url ? `<a href="${escapeHtml(d.linkedin_search_url)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm" style="font-size: 0.7rem; padding: 0.25rem 0.55rem; text-decoration: none;">Find on LinkedIn ↗</a>` : ''}
            ${d.job_url ? `<a href="${escapeHtml(d.job_url)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm" style="font-size: 0.7rem; padding: 0.25rem 0.55rem; text-decoration: none;">Job Post ↗</a>` : ''}
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; margin-bottom: 0.5rem;">
          <div>
            <label style="display: block; font-size: 0.68rem; color: var(--text-dim); margin-bottom: 2px;">RECIPIENT / HIRING MANAGER</label>
            <input type="text" id="draft-to-name-${safeId}" value="${escapeHtml(d.to_name || '')}" style="width: 100%; padding: 0.4rem 0.55rem; border-radius: 5px; background: #0F172A; border: 1px solid #334155; color: #F8FAFC; font-size: 0.78rem;">
          </div>
          <div>
            <label style="display: block; font-size: 0.68rem; color: var(--text-dim); margin-bottom: 2px;">RECIPIENT EMAIL (VERIFY BEFORE SENDING)</label>
            <input type="email" id="draft-to-email-${safeId}" value="${escapeHtml(d.to_email || '')}" placeholder="name@company.com" style="width: 100%; padding: 0.4rem 0.55rem; border-radius: 5px; background: #0F172A; border: 1px solid #334155; color: #38BDF8; font-size: 0.78rem;">
            ${suggHtml}
          </div>
        </div>

        <div style="margin-bottom: 0.5rem;">
          <label style="display: block; font-size: 0.68rem; color: var(--text-dim); margin-bottom: 2px;">SUBJECT</label>
          <input type="text" id="draft-subject-${safeId}" value="${escapeHtml(d.subject || '')}" style="width: 100%; padding: 0.4rem 0.55rem; border-radius: 5px; background: #0F172A; border: 1px solid #334155; color: #F8FAFC; font-size: 0.78rem;">
        </div>

        <details style="margin-bottom: 0.65rem;">
          <summary style="cursor: pointer; font-size: 0.76rem; color: #38BDF8; font-weight: 600; user-select: none;">Preview / Edit Full Outreach Email</summary>
          <textarea id="draft-body-${safeId}" rows="12" style="width: 100%; margin-top: 0.45rem; padding: 0.6rem; border-radius: 6px; background: #0F172A; border: 1px solid #334155; color: #E2E8F0; font-size: 0.76rem; font-family: var(--font-mono); line-height: 1.45; resize: vertical;">${escapeHtml(d.body || '')}</textarea>
        </details>

        <div style="display: flex; gap: 0.45rem; flex-wrap: wrap; align-items: center; justify-content: space-between;">
          <div style="display: flex; gap: 0.35rem; flex-wrap: wrap;">
            <button class="btn btn-secondary btn-sm" style="font-size: 0.72rem;" onclick="saveEmailDraft('${safeId}')">Save</button>
            <button class="btn btn-secondary btn-sm" style="font-size: 0.72rem;" onclick="copyEmailDraft('${safeId}')">Copy</button>
            <a class="btn btn-primary btn-sm" style="font-size: 0.72rem; text-decoration: none;" href="${mailtoHref}">Open Mail</a>
            <button class="btn btn-secondary btn-sm" style="font-size: 0.72rem;" onclick="pushDraftToGmail('${safeId}')">To Gmail Drafts</button>
            <button class="btn btn-secondary btn-sm" style="font-size: 0.72rem;" onclick="switchDraftLanguage('${safeId}', '${(d.language || d.detected_language || 'en') === 'de' ? 'en' : 'de'}')">${(d.language || d.detected_language || 'en') === 'de' ? 'Switch EN' : 'Switch DE'}</button>
            <button class="btn btn-secondary btn-sm" style="font-size: 0.72rem;" onclick="generatePrepBrief('${escapeHtml(d.job_id)}')">Prep Brief</button>
          </div>
          <div style="display: flex; gap: 0.35rem; flex-wrap: wrap;">
            ${d.status !== 'SENT' && d.status !== 'REPLIED' && d.status !== 'INTERVIEW' ? `<button class="btn btn-secondary btn-sm" style="font-size: 0.72rem;" onclick="setEmailDraftStatus('${safeId}', 'SENT')">Mark Sent</button>` : ''}
            ${d.status === 'SENT' ? `<button class="btn btn-secondary btn-sm" style="font-size: 0.72rem;" onclick="setEmailDraftStatus('${safeId}', 'REPLIED')">Replied</button>` : ''}
            ${d.status === 'REPLIED' || d.status === 'SENT' ? `<button class="btn btn-secondary btn-sm" style="font-size: 0.72rem;" onclick="setEmailDraftStatus('${safeId}', 'INTERVIEW')">Interview</button>` : ''}
            <button class="btn btn-secondary btn-sm" style="font-size: 0.72rem; color: #D95353;" onclick="deleteEmailDraft('${safeId}')">Delete</button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

async function generateOutreachDrafts(force = false) {
  const btn = document.getElementById('btn-generate-drafts');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Scanning contacts...';
  }
  try {
    const res = await fetch('/api/jobs/email-drafts/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force })
    }).then(r => r.json());
    if (res.success) {
      showToast(`Drafts synced: +${res.created || 0} new, ${res.updated || 0} updated.`, 'success');
      await loadEmailDrafts();
    } else {
      showToast(res.error || 'Failed to generate drafts', 'error');
    }
  } catch (err) {
    showToast('Error generating drafts: ' + err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Scan & Draft Missing';
    }
  }
}

async function saveEmailDraft(draftId) {
  const payload = {
    draft_id: draftId,
    to_name: document.getElementById(`draft-to-name-${draftId}`)?.value.trim() || '',
    to_email: document.getElementById(`draft-to-email-${draftId}`)?.value.trim() || '',
    subject: document.getElementById(`draft-subject-${draftId}`)?.value.trim() || '',
    body: document.getElementById(`draft-body-${draftId}`)?.value || ''
  };
  try {
    const res = await fetch('/api/jobs/email-drafts/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(r => r.json());
    if (res.success) {
      showToast('Outreach draft saved!', 'success');
      await loadEmailDrafts();
    } else {
      showToast(res.error || 'Save failed', 'error');
    }
  } catch (err) {
    showToast('Error saving draft: ' + err.message, 'error');
  }
}

function copyEmailDraft(draftId) {
  const to = document.getElementById(`draft-to-email-${draftId}`)?.value || '';
  const subj = document.getElementById(`draft-subject-${draftId}`)?.value || '';
  const body = document.getElementById(`draft-body-${draftId}`)?.value || '';
  const full = `To: ${to}\nSubject: ${subj}\n\n${body}`;
  navigator.clipboard.writeText(full).then(() => {
    showToast('Copied recipient, subject & email body!', 'success');
  });
}

async function setEmailDraftStatus(draftId, status) {
  try {
    const res = await fetch('/api/jobs/email-drafts/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ draft_id: draftId, status })
    }).then(r => r.json());
    if (res.success) {
      showToast(`Draft marked as ${status}.`, 'success');
      await loadEmailDrafts();
    }
  } catch (err) {
    showToast('Status update failed: ' + err.message, 'error');
  }
}

async function deleteEmailDraft(draftId) {
  if (!confirm('Delete this outreach email draft?')) return;
  try {
    const res = await fetch('/api/jobs/email-drafts/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ draft_id: draftId })
    }).then(r => r.json());
    if (res.success) {
      showToast('Draft deleted.', 'info');
      await loadEmailDrafts();
    }
  } catch (err) {
    showToast('Delete failed: ' + err.message, 'error');
  }
}

window.loadEmailDrafts = loadEmailDrafts;
window.filterEmailDrafts = filterEmailDrafts;
window.generateOutreachDrafts = generateOutreachDrafts;
window.saveEmailDraft = saveEmailDraft;
window.copyEmailDraft = copyEmailDraft;
window.setEmailDraftStatus = setEmailDraftStatus;
window.deleteEmailDraft = deleteEmailDraft;

async function switchDraftLanguage(draftId, lang) {
  showToast(`Regenerating draft in ${lang.toUpperCase()}...`, 'info');
  try {
    const res = await fetch('/api/jobs/email-drafts/language', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ draft_id: draftId, language: lang })
    }).then(r => r.json());
    if (res.success) {
      showToast(`Draft updated to ${lang.toUpperCase()}.`, 'success');
      await loadEmailDrafts();
    } else {
      showToast(res.error || 'Language switch failed', 'error');
    }
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

async function loadGmailSyncStatus() {
  const btn = document.getElementById('btn-gmail-sync-connect');
  if (!btn) return;
  try {
    const st = await fetch('/api/jobs/gmail/status').then(r => r.json());
    if (st.connected) {
      btn.textContent = 'Gmail Connected';
      btn.style.borderColor = '#2EA06B';
    } else if (st.configured) {
      btn.textContent = 'Connect Gmail Drafts';
    } else {
      btn.textContent = 'Gmail OAuth Setup';
    }
  } catch (_) {}
}

async function connectGmailDrafts() {
  try {
    const st = await fetch('/api/jobs/gmail/status').then(r => r.json());
    if (st.connected) {
      showToast('Gmail Drafts OAuth2 is connected (gmail.compose only — never auto-sends).', 'success');
      return;
    }
    const auth = await fetch('/api/jobs/gmail/auth-url').then(r => r.json());
    if (auth.success && auth.auth_url) {
      window.location.href = auth.auth_url;
    } else {
      showToast(st.setup_note || 'Add linkedin/jobs/gmail_client_secret.json first.', 'info');
    }
  } catch (err) {
    showToast('Gmail setup error: ' + err.message, 'error');
  }
}

async function pushDraftToGmail(draftId) {
  showToast('Saving draft (with PDF resume) to Gmail Drafts...', 'info');
  try {
    const res = await fetch('/api/jobs/gmail/push-draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ draft_id: draftId, attach_pdfs: true })
    }).then(r => r.json());
    if (res.success) {
      showToast(`Saved to Gmail Drafts (${(res.attached_files || []).length} PDFs attached).`, 'success');
    } else {
      showToast(res.error || 'Connect Gmail OAuth2 first.', 'info');
    }
  } catch (err) {
    showToast('Gmail draft sync error: ' + err.message, 'error');
  }
}

async function loadFunnelAnalytics() {
  const body = document.getElementById('funnel-analytics-body');
  const breakdown = document.getElementById('funnel-breakdown');
  if (!body) return;
  try {
    const data = await fetch('/api/jobs/funnel').then(r => r.json());
    const s = data.stages || {};
    const r = data.rates || {};
    body.innerHTML = `
      <div class="funnel-cell"><div class="funnel-cell-label">Fetched</div><div class="funnel-cell-value">${s.fetched ?? 0}</div><div class="funnel-cell-sub">Active radar</div></div>
      <div class="funnel-cell"><div class="funnel-cell-label">Drafted</div><div class="funnel-cell-value">${s.drafted ?? 0}</div><div class="funnel-cell-sub">${r.draft_coverage_pct ?? 0}% coverage</div></div>
      <div class="funnel-cell"><div class="funnel-cell-label">Sent</div><div class="funnel-cell-value">${s.sent ?? 0}</div><div class="funnel-cell-sub">${r.send_rate_pct ?? 0}% of drafts</div></div>
      <div class="funnel-cell"><div class="funnel-cell-label">Replied</div><div class="funnel-cell-value">${s.replied ?? 0}</div><div class="funnel-cell-sub">${r.reply_rate_pct ?? 0}% reply rate</div></div>
      <div class="funnel-cell"><div class="funnel-cell-label">Interviews</div><div class="funnel-cell-value">${s.interviews ?? 0}</div><div class="funnel-cell-sub">${r.interview_rate_pct ?? 0}% conv.</div></div>
    `;
    if (breakdown) {
      const portals = Object.entries(data.by_portal || {}).map(([name, v]) => `${escapeHtml(name)}: ${v.fetched} (${v.sent} sent)`).join(' · ');
      const roles = Object.entries(data.by_role || {}).map(([name, v]) => `${escapeHtml(name)}: ${v.total}`).join(' · ');
      breakdown.innerHTML = `<div><strong>Portals:</strong> ${portals || 'None yet'}</div><div style="margin-top: 3px;"><strong>Tracks:</strong> ${roles || 'None yet'}</div>`;
    }
  } catch (err) {
    body.innerHTML = `<div style="color: var(--text-dim); font-size: 0.78rem;">Funnel unavailable.</div>`;
  }
}

async function loadFollowUps() {
  const el = document.getElementById('followups-container');
  const badge = document.getElementById('followups-count-badge');
  if (!el) return;
  try {
    const data = await fetch('/api/jobs/follow-ups').then(r => r.json());
    const list = data.reminders || [];
    if (badge) badge.textContent = `${list.length} Due`;
    if (!list.length) {
      el.textContent = 'No follow-ups due right now. Sent drafts appear here after 5 or 10 days.';
      return;
    }
    el.innerHTML = list.map(item => `
      <div style="padding: 0.65rem; background: var(--bg-input); border: 1px solid var(--border-subtle); border-radius: 6px; margin-bottom: 0.5rem;">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <strong style="color: var(--text-main);">${escapeHtml(item.company)} — ${escapeHtml(item.job_title)}</strong>
          <span class="badge badge-warning">Day ${item.stage} (${item.days_since_sent}d)</span>
        </div>
        <pre style="white-space: pre-wrap; font-family: var(--font-ui); font-size: 0.74rem; color: var(--text-muted); margin: 0.45rem 0 0;">${escapeHtml(item.follow_up_draft)}</pre>
        <div style="margin-top: 0.45rem;">
          <button class="btn btn-secondary btn-sm" style="font-size: 0.7rem;" onclick="navigator.clipboard.writeText(${JSON.stringify(item.follow_up_draft).replace(/"/g, '&quot;')}); showToast('Copied follow-up text.', 'success');">Copy Follow-Up</button>
        </div>
      </div>
    `).join('');
  } catch (_) {}
}

async function runLinkHealthCheck() {
  showToast('Deduplicating & checking live job links...', 'info');
  try {
    const res = await fetch('/api/jobs/health-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ check_network: true })
    }).then(r => r.json());
    if (res.success) {
      showToast(`Checked: ${res.live} live, ${res.expired} expired, ${res.duplicates_removed} dupes removed.`, 'success');
      const hb = document.getElementById('funnel-health-badge');
      if (hb) hb.textContent = `${res.live} Live / ${res.expired} Expired`;
    }
  } catch (err) {
    showToast('Link check error: ' + err.message, 'error');
  }
}

async function generatePrepBrief(jobId) {
  showToast('Generating interview prep brief...', 'info');
  try {
    const res = await fetch('/api/jobs/prep/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job_id: jobId })
    }).then(r => r.json());
    if (res.success) {
      showToast('Interview prep brief saved below.', 'success');
      await loadPrepBriefs();
      document.getElementById('interview-prep-card')?.scrollIntoView({ behavior: 'smooth' });
    } else {
      showToast(res.error || 'Prep brief failed', 'error');
    }
  } catch (err) {
    showToast('Prep error: ' + err.message, 'error');
  }
}

async function loadPrepBriefs() {
  const el = document.getElementById('interview-prep-container');
  const badge = document.getElementById('prep-count-badge');
  if (!el) return;
  try {
    const data = await fetch('/api/jobs/prep').then(r => r.json());
    const briefs = data.briefs || [];
    if (badge) badge.textContent = `${briefs.length} Saved`;
    const jumpPrep = document.getElementById('jump-prep-count');
    if (jumpPrep) jumpPrep.textContent = `(${briefs.length})`;
    if (!briefs.length) {
      el.textContent = 'No prep briefs generated yet. Click "Prep Brief" on any draft card above.';
      return;
    }
    el.innerHTML = briefs.map(b => `
      <details style="background: var(--bg-input); border: 1px solid var(--border-subtle); border-radius: 6px; padding: 0.7rem 0.85rem;">
        <summary style="cursor: pointer; font-weight: 600; color: var(--text-main);">${escapeHtml(b.company)} — ${escapeHtml(b.job_title)} <span style="font-weight: 400; color: var(--text-dim);">(${b.match_score || 0}% match)</span></summary>
        <div style="margin-top: 0.65rem; font-size: 0.77rem; line-height: 1.5; color: var(--text-muted);">
          <div style="margin-bottom: 0.5rem;"><strong style="color: var(--text-main);">60s Intro:</strong> ${escapeHtml(b.self_intro_60s)}</div>
          <div style="margin-bottom: 0.5rem;"><strong style="color: var(--text-main);">Likely Questions:</strong><ul style="margin: 0.25rem 0 0 1.2rem;">${(b.likely_questions || []).map(q => `<li>${escapeHtml(q)}</li>`).join('')}</ul></div>
          <div style="margin-bottom: 0.5rem;"><strong style="color: var(--text-main);">Project Talking Points:</strong><ul style="margin: 0.25rem 0 0 1.2rem;">${(b.project_talking_points || []).map(p => `<li><strong>${escapeHtml(p.project)}:</strong> ${escapeHtml(p.metric || p.pitch)}</li>`).join('')}</ul></div>
          <div><strong style="color: var(--text-main);">Ask the Interviewer:</strong><ul style="margin: 0.25rem 0 0 1.2rem;">${(b.questions_to_ask || []).map(q => `<li>${escapeHtml(q)}</li>`).join('')}</ul></div>
        </div>
      </details>
    `).join('');
  } catch (_) {}
}

window.switchDraftLanguage = switchDraftLanguage;
window.connectGmailDrafts = connectGmailDrafts;
window.pushDraftToGmail = pushDraftToGmail;
window.loadFunnelAnalytics = loadFunnelAnalytics;
window.loadFollowUps = loadFollowUps;
window.runLinkHealthCheck = runLinkHealthCheck;
window.generatePrepBrief = generatePrepBrief;
window.loadPrepBriefs = loadPrepBriefs;
