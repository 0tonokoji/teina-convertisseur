// =========================================================
// Teina Convertisseur — Renderer Application Logic
// =========================================================

const state = {
  files: [], // { id, path, name, ext, size, category, supported, availableTargets, targetFormat, status, thumbnail, width, height, outputPath, outputSize, durationMs, originalDeleted, skipReason, error }
  outputDir: null,
  quality: 100,
  deleteOriginals: false,
  docBatchTarget: 'pdf',
  imgBatchTarget: 'jpg',
  isConverting: false,
  theme: localStorage.getItem('teina-theme') || 'light',
  previewItemId: null,
  previewMode: 'original' // 'original' | 'converted'
};

// DOM Elements
const els = {
  html: document.documentElement,
  appVersionPill: document.getElementById('appVersionPill'),
  checkUpdatesBtn: document.getElementById('checkUpdatesBtn'),
  updateBanner: document.getElementById('updateBanner'),
  updateBannerText: document.getElementById('updateBannerText'),
  installUpdateBtn: document.getElementById('installUpdateBtn'),
  dismissUpdateBtn: document.getElementById('dismissUpdateBtn'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  emptyState: document.getElementById('emptyState'),
  heroDropzone: document.getElementById('heroDropzone'),
  heroPickBtn: document.getElementById('heroPickBtn'),
  queueWorkspace: document.getElementById('queueWorkspace'),
  addMoreBtn: document.getElementById('addMoreBtn'),
  queueStats: document.getElementById('queueStats'),
  docBatchControl: document.getElementById('docBatchControl'),
  docBatchSelect: document.getElementById('docBatchSelect'),
  imgBatchControl: document.getElementById('imgBatchControl'),
  imgBatchSelect: document.getElementById('imgBatchSelect'),
  qualityControl: document.getElementById('qualityControl'),
  qualitySlider: document.getElementById('qualitySlider'),
  qualityValue: document.getElementById('qualityValue'),
  clearAllBtn: document.getElementById('clearAllBtn'),
  destPathLabel: document.getElementById('destPathLabel'),
  deleteOriginalsToggle: document.getElementById('deleteOriginalsToggle'),
  replaceModeLabel: document.getElementById('replaceModeLabel'),
  chooseDestBtn: document.getElementById('chooseDestBtn'),
  resetDestBtn: document.getElementById('resetDestBtn'),
  fileList: document.getElementById('fileList'),
  progressSummary: document.getElementById('progressSummary'),
  progressPercent: document.getElementById('progressPercent'),
  progressBar: document.getElementById('progressBar'),
  exportZipBtn: document.getElementById('exportZipBtn'),
  convertAllBtn: document.getElementById('convertAllBtn'),
  convertBtnLabel: document.getElementById('convertBtnLabel'),
  dragOverlay: document.getElementById('dragOverlay'),
  previewModal: document.getElementById('previewModal'),
  previewTitle: document.getElementById('previewTitle'),
  previewMeta: document.getElementById('previewMeta'),
  previewSourceToggle: document.getElementById('previewSourceToggle'),
  previewOriginalBtn: document.getElementById('previewOriginalBtn'),
  previewConvertedBtn: document.getElementById('previewConvertedBtn'),
  previewOpenExternalBtn: document.getElementById('previewOpenExternalBtn'),
  previewCloseBtn: document.getElementById('previewCloseBtn'),
  previewBody: document.getElementById('previewBody'),
  toastContainer: document.getElementById('toastContainer')
};

const FORMAT_LABELS = {
  pdf: 'PDF',
  html: 'HTML',
  txt: 'TXT',
  jpg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
  avif: 'AVIF',
  tiff: 'TIFF'
};

// =========================================================
// Utilities
// =========================================================

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} o`;
  const units = ['Ko', 'Mo', 'Go'];
  let val = bytes / 1024;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val.toFixed(val >= 100 ? 0 : 1).replace('.', ',')} ${units[i]}`;
}

function formatDuration(ms) {
  if (!Number.isFinite(ms)) return '';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
}

function canonicalFormat(ext) {
  const n = (ext || '').toLowerCase();
  if (n === 'jpeg') return 'jpg';
  if (n === 'tif') return 'tiff';
  if (n === 'htm') return 'html';
  if (n === 'markdown') return 'md';
  return n;
}

function isSameFormat(sourceExt, targetFormat) {
  return canonicalFormat(sourceExt) === canonicalFormat(targetFormat);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    toast.style.transition = 'all 0.2s ease';
    setTimeout(() => toast.remove(), 220);
  }, 3200);
}

// =========================================================
// Theme Management
// =========================================================

function applyTheme(theme) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  els.html.setAttribute('data-theme', state.theme);
  localStorage.setItem('teina-theme', state.theme);
  window.teinaAPI.setTheme(state.theme);
}

// =========================================================
// File Management & Thumbnails
// =========================================================

async function addFilePaths(rawPaths) {
  if (!rawPaths || !rawPaths.length) return;

  const existingPaths = new Set(state.files.map((f) => f.path));
  const uniqueNewPaths = rawPaths.filter((p) => p && !existingPaths.has(p));

  if (!uniqueNewPaths.length) {
    showToast('Ces fichiers sont déjà dans la liste.');
    return;
  }

  const inspected = await window.teinaAPI.inspectFiles(uniqueNewPaths);
  const supported = inspected.filter((item) => item.supported);
  const unsupportedCount = inspected.length - supported.length;

  for (const item of supported) {
    const preferredTarget =
      item.category === 'document'
        ? state.docBatchTarget
        : item.category === 'image'
          ? state.imgBatchTarget
          : item.targetFormat;

    const chosenTarget = item.availableTargets.includes(preferredTarget)
      ? preferredTarget
      : item.targetFormat;

    const alreadySame = isSameFormat(item.ext, chosenTarget);
    state.files.push({
      ...item,
      targetFormat: chosenTarget,
      status: alreadySame ? 'skipped' : 'ready',
      skipReason: alreadySame ? `Déjà en ${FORMAT_LABELS[chosenTarget] || chosenTarget.toUpperCase()}` : null,
      thumbnail: null,
      width: null,
      height: null,
      outputPath: null,
      outputSize: null,
      durationMs: null,
      originalDeleted: false,
      error: null
    });
  }

  if (unsupportedCount > 0) {
    showToast(
      `${unsupportedCount} fichier${unsupportedCount > 1 ? 's' : ''} non pris en charge ignoré${unsupportedCount > 1 ? 's' : ''}.`,
      'error'
    );
  }

  render();

  // Queue thumbnails sequentially so large batches never freeze the app or spike RAM
  const imagesToThumb = supported.filter((item) => item.category === 'image');
  enqueueThumbnails(imagesToThumb);
}

const thumbQueue = [];
let isLoadingThumbs = false;
let thumbGeneration = 0;

function enqueueThumbnails(items) {
  for (const item of items) {
    thumbQueue.push({ id: item.id, path: item.path, gen: thumbGeneration });
  }
  drainThumbnailQueue();
}

async function drainThumbnailQueue() {
  if (isLoadingThumbs) return;
  isLoadingThumbs = true;

  try {
    while (thumbQueue.length > 0) {
      // Pause background thumbnails while a conversion batch is running
      if (state.isConverting) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }

      const next = thumbQueue.shift();
      if (!next || next.gen !== thumbGeneration) continue;

      const target = state.files.find((f) => f.id === next.id);
      if (!target || target.thumbnail || target.originalDeleted) continue;

      await loadThumbnailForItem(next.id, next.path);
    }
  } finally {
    isLoadingThumbs = false;
  }
}

async function loadThumbnailForItem(id, filePath) {
  const res = await window.teinaAPI.getThumbnail(filePath);
  if (!res || res.error) return;

  const target = state.files.find((f) => f.id === id);
  if (!target) return;

  target.thumbnail = res.thumbnail;
  target.width = res.width;
  target.height = res.height;

  // Update just this card's thumbnail & meta if present
  const card = els.fileList.querySelector(`[data-id="${id}"]`);
  if (card) {
    const thumbBox = card.querySelector('.file-thumb');
    if (thumbBox && target.thumbnail) {
      thumbBox.innerHTML = `
        <img src="${target.thumbnail}" alt="" />
        <div class="file-thumb-hover" title="Aperçu">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
        </div>
      `;
    }
    const dimSpan = card.querySelector('.file-dim');
    if (dimSpan && target.width && target.height) {
      dimSpan.textContent = `${target.width} × ${target.height} px`;
      dimSpan.classList.remove('hidden');
    }
  }
}

function removeFile(id) {
  if (state.isConverting) return;
  state.files = state.files.filter((f) => f.id !== id);
  render();
}

function clearAllFiles() {
  if (state.isConverting) return;
  thumbGeneration += 1;
  thumbQueue.length = 0;
  window.teinaAPI.cancelThumbnails();
  state.files = [];
  render();
}

/**
 * Updates only a single file card in place (avoids rebuilding the whole DOM list on every progress tick).
 */
function updateSingleCard(item) {
  const existing = els.fileList.querySelector(`[data-id="${item.id}"]`);
  if (!existing) {
    render();
    return;
  }
  const wrapper = document.createElement('div');
  wrapper.innerHTML = renderFileCard(item).trim();
  const nextCard = wrapper.firstElementChild;
  if (nextCard) {
    existing.replaceWith(nextCard);
  }
  updateDockState();
}

// =========================================================
// Rendering
// =========================================================

function render() {
  const hasFiles = state.files.length > 0;
  els.emptyState.classList.toggle('hidden', hasFiles);
  els.queueWorkspace.classList.toggle('hidden', !hasFiles);

  if (!hasFiles) return;

  const docCount = state.files.filter((f) => f.category === 'document').length;
  const imgCount = state.files.filter((f) => f.category === 'image').length;

  const parts = [`${state.files.length} fichier${state.files.length > 1 ? 's' : ''}`];
  if (docCount > 0 && imgCount > 0) {
    parts.push(`${docCount} doc${docCount > 1 ? 's' : ''}, ${imgCount} image${imgCount > 1 ? 's' : ''}`);
  }
  els.queueStats.textContent = parts.join(' • ');

  els.docBatchControl.classList.toggle('hidden', docCount === 0);
  els.imgBatchControl.classList.toggle('hidden', imgCount === 0);
  els.qualityControl.classList.toggle('hidden', imgCount === 0);

  // Destination bar
  if (state.outputDir) {
    els.destPathLabel.textContent = state.outputDir;
    els.destPathLabel.title = state.outputDir;
    els.resetDestBtn.classList.remove('hidden');
  } else {
    els.destPathLabel.textContent = 'Même dossier que chaque fichier source';
    els.destPathLabel.title = '';
    els.resetDestBtn.classList.add('hidden');
  }

  // Render list
  els.fileList.innerHTML = state.files.map(renderFileCard).join('');

  // Dock progress & buttons
  updateDockState();
}

function renderFileCard(item) {
  const statusClass =
    item.status === 'converting'
      ? 'is-converting'
      : item.status === 'done'
        ? 'is-done'
        : item.status === 'skipped'
          ? 'is-skipped'
          : item.status === 'error'
            ? 'is-error'
            : '';

  const thumbContent =
    item.category === 'image' && item.thumbnail
      ? `<img src="${item.thumbnail}" alt="" />`
      : `<div class="file-thumb-doc">
           <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
             ${
               item.category === 'image'
                 ? '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>'
                 : '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>'
             }
           </svg>
           <span class="ext-tag">${escapeHtml(item.ext)}</span>
         </div>`;

  const optionsHtml = item.availableTargets
    .map(
      (fmt) =>
        `<option value="${fmt}" ${item.targetFormat === fmt ? 'selected' : ''}>${FORMAT_LABELS[fmt] || fmt.toUpperCase()}</option>`
    )
    .join('');

  let statusBadgeHtml = '';
  if (item.status === 'ready') {
    statusBadgeHtml = `<span class="status-badge status-ready">Prêt</span>`;
  } else if (item.status === 'converting') {
    statusBadgeHtml = `<span class="status-badge status-converting"><span class="spinner spinner-sm"></span>Conversion…</span>`;
  } else if (item.status === 'done') {
    statusBadgeHtml = `<span class="status-badge status-done">✓ Converti</span>`;
  } else if (item.status === 'skipped') {
    statusBadgeHtml = `<span class="status-badge status-skipped" title="${escapeHtml(item.skipReason || 'Déjà au bon format')}">Ignoré</span>`;
  } else if (item.status === 'error') {
    statusBadgeHtml = `<span class="status-badge status-error">Erreur</span>`;
  }

  let outputInfoHtml = '';
  if (item.status === 'done' && item.outputSize != null) {
    outputInfoHtml = `<span>→ <strong>${formatBytes(item.outputSize)}</strong></span>`;
    if (item.durationMs != null) {
      outputInfoHtml += `<span>(${formatDuration(item.durationMs)})</span>`;
    }
    if (item.originalDeleted) {
      outputInfoHtml += `<span class="deleted-tag">Original supprimé</span>`;
    }
  } else if (item.status === 'skipped') {
    outputInfoHtml = `<span>${escapeHtml(item.skipReason || 'Déjà au format demandé')}</span>`;
  }

  const dimHtml =
    item.width && item.height
      ? `<span class="file-dim">${item.width} × ${item.height} px</span>`
      : `<span class="file-dim hidden"></span>`;

  return `
    <div class="file-card ${statusClass}" data-id="${item.id}" role="listitem">
      <div class="file-thumb" data-action="preview" title="Cliquer pour voir l'aperçu">
        ${thumbContent}
        <div class="file-thumb-hover">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
        </div>
      </div>

      <div class="file-info">
        <div class="file-name" title="${escapeHtml(item.path)}">${escapeHtml(item.name)}</div>
        <div class="file-meta">
          <span class="ext-pill">${escapeHtml(item.ext)}</span>
          <span>${formatBytes(item.size)}</span>
          ${dimHtml}
          ${outputInfoHtml}
        </div>
        ${item.error ? `<div class="file-error-msg" title="${escapeHtml(item.error)}">${escapeHtml(item.error)}</div>` : ''}
      </div>

      <div class="file-target">
        <svg class="arrow-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="5" y1="12" x2="19" y2="12"/>
          <polyline points="12 5 19 12 12 19"/>
        </svg>
        <select class="select-compact item-target-select" data-id="${item.id}" ${state.isConverting ? 'disabled' : ''}>
          ${optionsHtml}
        </select>
      </div>

      <div>${statusBadgeHtml}</div>

      <div class="file-actions">
        <button class="icon-btn" data-action="preview" title="Aperçu">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
        </button>
        ${
          item.status === 'done' && item.outputPath
            ? `
              <button class="icon-btn" data-action="open" title="Ouvrir le fichier converti">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                  <polyline points="15 3 21 3 21 9"/>
                  <line x1="10" y1="14" x2="21" y2="3"/>
                </svg>
              </button>
              <button class="icon-btn" data-action="folder" title="Afficher dans le dossier">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                </svg>
              </button>
            `
            : ''
        }
        <button class="icon-btn danger" data-action="remove" title="Retirer de la liste" ${state.isConverting ? 'disabled' : ''}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/>
            <line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
    </div>
  `;
}

function updateDockState() {
  const total = state.files.length;
  const doneCount = state.files.filter((f) => f.status === 'done').length;
  const skippedCount = state.files.filter((f) => f.status === 'skipped').length;
  const errCount = state.files.filter((f) => f.status === 'error').length;
  const convertiblePending = state.files.filter((f) => f.status === 'ready' || f.status === 'error').length;
  const activeTotal = Math.max(0, total - skippedCount);

  const pct = activeTotal > 0 ? Math.round(((doneCount + errCount) / activeTotal) * 100) : total > 0 ? 100 : 0;
  els.progressBar.style.width = `${pct}%`;

  const skipSuffix = skippedCount > 0 ? ` • ${skippedCount} ignoré${skippedCount > 1 ? 's' : ''}` : '';

  if (state.isConverting) {
    els.progressSummary.textContent = `Conversion en cours… (${doneCount + errCount} / ${activeTotal})${skipSuffix}`;
    els.progressPercent.textContent = `${pct} %`;
  } else if (activeTotal === 0 && skippedCount > 0) {
    els.progressSummary.textContent = `Tous les fichiers sont déjà au format demandé (${skippedCount} ignoré${skippedCount > 1 ? 's' : ''}).`;
    els.progressPercent.textContent = '';
  } else if (doneCount === activeTotal && activeTotal > 0) {
    els.progressSummary.textContent = `Terminé ! ${doneCount} fichier${doneCount > 1 ? 's' : ''} converti${doneCount > 1 ? 's' : ''}${skipSuffix}.`;
    els.progressPercent.textContent = '100 %';
  } else if (doneCount > 0 || errCount > 0) {
    els.progressSummary.textContent = `${doneCount} converti${doneCount > 1 ? 's' : ''}${errCount > 0 ? ` • ${errCount} erreur${errCount > 1 ? 's' : ''}` : ''}${skipSuffix}`;
    els.progressPercent.textContent = `${pct} %`;
  } else {
    els.progressSummary.textContent = `Prêt à convertir ${activeTotal} fichier${activeTotal > 1 ? 's' : ''}${skipSuffix}`;
    els.progressPercent.textContent = '';
  }

  els.exportZipBtn.classList.toggle('hidden', doneCount === 0 || state.isConverting);

  els.convertAllBtn.disabled = state.isConverting || activeTotal === 0;
  if (state.isConverting) {
    els.convertBtnLabel.textContent = 'Conversion en cours…';
  } else if (activeTotal === 0) {
    els.convertBtnLabel.textContent = 'Rien à convertir';
  } else if (convertiblePending === 0 && activeTotal > 0) {
    els.convertBtnLabel.textContent = `Reconvertir (${activeTotal})`;
  } else {
    els.convertBtnLabel.textContent = state.deleteOriginals
      ? `Convertir et remplacer (${convertiblePending})`
      : `Tout convertir (${convertiblePending})`;
  }
}

// =========================================================
// Batch Conversion
// =========================================================

async function runBatchConversion() {
  if (state.isConverting || !state.files.length) return;

  // Skip items already in target format; convert pending/error items (or re-convert non-skipped done items if none pending)
  const convertible = state.files.filter((f) => !isSameFormat(f.ext, f.targetFormat));
  if (!convertible.length) {
    showToast('Tous les fichiers sont déjà au format demandé.');
    return;
  }

  const pending = convertible.filter((f) => f.status !== 'done');
  const toConvert = pending.length > 0 ? pending : convertible.filter((f) => !f.originalDeleted);

  if (!toConvert.length) {
    showToast('Les fichiers originaux ont déjà été remplacés.');
    return;
  }

  state.isConverting = true;
  for (const item of toConvert) {
    item.status = 'ready';
    item.error = null;
  }
  render();

  const jobs = toConvert.map((item) => ({
    id: item.id,
    inputPath: item.path,
    targetFormat: item.targetFormat
  }));

  try {
    const results = await window.teinaAPI.convertBatch({
      jobs,
      outputDir: state.outputDir,
      quality: state.quality,
      deleteOriginals: state.deleteOriginals
    });

    const okCount = results.filter((r) => r.status === 'done').length;
    const failCount = results.filter((r) => r.status === 'error').length;
    const deletedCount = results.filter((r) => r.originalDeleted).length;

    if (okCount > 0 && failCount === 0) {
      const msg = deletedCount > 0
        ? `${okCount} fichier${okCount > 1 ? 's' : ''} converti${okCount > 1 ? 's' : ''} (${deletedCount} original${deletedCount > 1 ? 'aux' : ''} supprimé${deletedCount > 1 ? 's' : ''}) !`
        : `${okCount} fichier${okCount > 1 ? 's' : ''} converti${okCount > 1 ? 's' : ''} avec succès !`;
      showToast(msg, 'success');
    } else if (okCount > 0 && failCount > 0) {
      showToast(`${okCount} converti(s), ${failCount} erreur(s).`, 'error');
    } else if (failCount > 0) {
      showToast('La conversion a échoué. Vérifie les détails sur chaque fichier.', 'error');
    }
  } finally {
    state.isConverting = false;
    render();
  }
}

// =========================================================
// Preview Modal
// =========================================================

async function openPreview(itemId, preferredMode) {
  const item = state.files.find((f) => f.id === itemId);
  if (!item) return;

  state.previewItemId = itemId;
  const hasConverted = item.status === 'done' && Boolean(item.outputPath);
  const canShowOriginal = !item.originalDeleted;
  state.previewMode = preferredMode || (hasConverted ? 'converted' : 'original');
  if (!canShowOriginal && hasConverted) {
    state.previewMode = 'converted';
  }

  els.previewModal.classList.remove('hidden');
  els.previewSourceToggle.classList.toggle('hidden', !hasConverted || !canShowOriginal);
  els.previewOriginalBtn.classList.toggle('active', state.previewMode === 'original');
  els.previewConvertedBtn.classList.toggle('active', state.previewMode === 'converted');

  await loadPreviewContent(item);
}

async function loadPreviewContent(item) {
  const showConverted = state.previewMode === 'converted' && item.outputPath;
  const filePathToShow = showConverted ? item.outputPath : item.path;

  els.previewTitle.textContent = showConverted
    ? `${item.name.replace(/\.[^.]+$/, '')}.${item.targetFormat}`
    : item.name;
  els.previewMeta.textContent = showConverted
    ? `Fichier converti • ${formatBytes(item.outputSize)}`
    : `Fichier original • ${item.ext.toUpperCase()} • ${formatBytes(item.size)}`;

  els.previewBody.innerHTML = `
    <div class="preview-loader">
      <div class="spinner"></div>
      <span>Préparation de l'aperçu…</span>
    </div>
  `;

  try {
    const res = await window.teinaAPI.getPreview({
      filePath: item.path,
      outputPath: showConverted ? item.outputPath : null
    });

    // Guard against modal closed or switched while loading
    if (state.previewItemId !== item.id) return;

    if (res.kind === 'image') {
      if (res.width && res.height) {
        els.previewMeta.textContent += ` • ${res.width} × ${res.height} px`;
      }
      els.previewBody.innerHTML = `<img class="preview-image" src="${res.dataUrl}" alt="${escapeHtml(res.fileName)}" />`;
    } else if (res.kind === 'html') {
      const iframe = document.createElement('iframe');
      iframe.className = 'preview-doc-frame';
      iframe.setAttribute('sandbox', '');
      iframe.srcdoc = res.html;
      els.previewBody.innerHTML = '';
      els.previewBody.appendChild(iframe);
    } else if (res.kind === 'pdf') {
      const iframe = document.createElement('iframe');
      iframe.className = 'preview-doc-frame';
      iframe.src = res.dataUrl;
      els.previewBody.innerHTML = '';
      els.previewBody.appendChild(iframe);
    }
  } catch (err) {
    els.previewBody.innerHTML = `
      <div class="preview-loader">
        <span style="color: var(--danger); font-weight: 600;">Impossible d'afficher l'aperçu : ${escapeHtml(err.message)}</span>
      </div>
    `;
  }
}

function closePreview() {
  state.previewItemId = null;
  els.previewModal.classList.add('hidden');
  els.previewBody.innerHTML = '';
}

// =========================================================
// Event Listeners
// =========================================================

// Theme toggle
els.themeToggleBtn.addEventListener('click', () => {
  applyTheme(state.theme === 'dark' ? 'light' : 'dark');
});

// Pick files
async function handlePickFiles() {
  const paths = await window.teinaAPI.pickFiles();
  await addFilePaths(paths);
}

els.heroPickBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  handlePickFiles();
});

els.heroDropzone.addEventListener('click', handlePickFiles);
els.heroDropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    handlePickFiles();
  }
});

els.addMoreBtn.addEventListener('click', handlePickFiles);
els.clearAllBtn.addEventListener('click', clearAllFiles);

// Batch format overrides
function applyTargetToItem(item, fmt) {
  if (!item.availableTargets.includes(fmt)) return;
  item.targetFormat = fmt;
  if (isSameFormat(item.ext, fmt)) {
    item.status = 'skipped';
    item.skipReason = `Déjà en ${FORMAT_LABELS[fmt] || fmt.toUpperCase()}`;
  } else {
    item.status = 'ready';
    item.skipReason = null;
  }
}

els.docBatchSelect.addEventListener('change', (e) => {
  const fmt = e.target.value;
  state.docBatchTarget = fmt;
  for (const item of state.files) {
    if (item.category === 'document') {
      applyTargetToItem(item, fmt);
    }
  }
  render();
});

els.imgBatchSelect.addEventListener('change', (e) => {
  const fmt = e.target.value;
  state.imgBatchTarget = fmt;
  for (const item of state.files) {
    if (item.category === 'image') {
      applyTargetToItem(item, fmt);
    }
  }
  render();
});

els.deleteOriginalsToggle.addEventListener('change', (e) => {
  state.deleteOriginals = e.target.checked;
  els.replaceModeLabel.classList.toggle('is-active', state.deleteOriginals);
  updateDockState();
});

els.qualitySlider.addEventListener('input', (e) => {
  state.quality = Number(e.target.value);
  els.qualityValue.textContent = `${state.quality} %`;
});

// Destination picker
els.chooseDestBtn.addEventListener('click', async () => {
  const dir = await window.teinaAPI.pickOutputDir();
  if (dir) {
    state.outputDir = dir;
    render();
  }
});

els.resetDestBtn.addEventListener('click', () => {
  state.outputDir = null;
  render();
});

// File list delegated events
els.fileList.addEventListener('click', (e) => {
  const card = e.target.closest('.file-card');
  if (!card) return;
  const id = card.dataset.id;
  const item = state.files.find((f) => f.id === id);
  if (!item) return;

  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;

  const action = actionEl.dataset.action;
  if (action === 'preview') {
    openPreview(id);
  } else if (action === 'open' && item.outputPath) {
    window.teinaAPI.openFile(item.outputPath);
  } else if (action === 'folder' && item.outputPath) {
    window.teinaAPI.showInFolder(item.outputPath);
  } else if (action === 'remove') {
    removeFile(id);
  }
});

els.fileList.addEventListener('change', (e) => {
  const select = e.target.closest('.item-target-select');
  if (!select) return;
  const item = state.files.find((f) => f.id === select.dataset.id);
  if (!item) return;
  applyTargetToItem(item, select.value);
  render();
});

// Convert & Export ZIP
els.convertAllBtn.addEventListener('click', runBatchConversion);

els.exportZipBtn.addEventListener('click', async () => {
  const paths = state.files.filter((f) => f.status === 'done' && f.outputPath).map((f) => f.outputPath);
  if (!paths.length) return;
  const res = await window.teinaAPI.exportZip(paths);
  if (res && !res.canceled) {
    showToast(`Archive ZIP enregistrée (${formatBytes(res.size)})`, 'success');
  }
});

// Preview modal controls
els.previewCloseBtn.addEventListener('click', closePreview);
els.previewModal.addEventListener('click', (e) => {
  if (e.target === els.previewModal) closePreview();
});

els.previewOriginalBtn.addEventListener('click', () => {
  const item = state.files.find((f) => f.id === state.previewItemId);
  if (!item) return;
  state.previewMode = 'original';
  els.previewOriginalBtn.classList.add('active');
  els.previewConvertedBtn.classList.remove('active');
  loadPreviewContent(item);
});

els.previewConvertedBtn.addEventListener('click', () => {
  const item = state.files.find((f) => f.id === state.previewItemId);
  if (!item || !item.outputPath) return;
  state.previewMode = 'converted';
  els.previewOriginalBtn.classList.remove('active');
  els.previewConvertedBtn.classList.add('active');
  loadPreviewContent(item);
});

els.previewOpenExternalBtn.addEventListener('click', () => {
  const item = state.files.find((f) => f.id === state.previewItemId);
  if (!item) return;
  const p = state.previewMode === 'converted' && item.outputPath ? item.outputPath : item.path;
  window.teinaAPI.openFile(p);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.previewModal.classList.contains('hidden')) {
    closePreview();
  }
});

// Full-window Drag & Drop
let dragCounter = 0;

window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragCounter += 1;
  els.dragOverlay.classList.remove('hidden');
});

window.addEventListener('dragover', (e) => {
  e.preventDefault();
});

window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragCounter -= 1;
  if (dragCounter <= 0) {
    dragCounter = 0;
    els.dragOverlay.classList.add('hidden');
  }
});

window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragCounter = 0;
  els.dragOverlay.classList.add('hidden');

  const droppedFiles = Array.from(e.dataTransfer?.files || []);
  const paths = droppedFiles.map((f) => window.teinaAPI.getPathForFile(f)).filter(Boolean);
  await addFilePaths(paths);
});

// Live conversion progress updates from main process (targeted DOM update, no full list rebuild)
window.teinaAPI.onConversionProgress((update) => {
  const item = state.files.find((f) => f.id === update.id);
  if (!item) return;

  item.status = update.status;
  if (update.outputPath) item.outputPath = update.outputPath;
  if (update.outputSize != null) item.outputSize = update.outputSize;
  if (update.durationMs != null) item.durationMs = update.durationMs;
  if (update.originalDeleted != null) item.originalDeleted = update.originalDeleted;
  if (update.reason) item.skipReason = update.reason;
  if (update.error) item.error = update.error;

  updateSingleCard(item);
});

// Auto-updater UI
let manualUpdateCheck = false;

els.checkUpdatesBtn.addEventListener('click', async () => {
  manualUpdateCheck = true;
  await window.teinaAPI.checkForUpdates();
});

els.installUpdateBtn.addEventListener('click', () => {
  window.teinaAPI.installUpdateNow();
});

els.dismissUpdateBtn.addEventListener('click', () => {
  els.updateBanner.classList.add('hidden');
});

window.teinaAPI.onUpdaterStatus((status) => {
  if (!status) return;

  if (status.state === 'available') {
    els.updateBanner.classList.remove('hidden');
    els.updateBannerText.textContent = `Nouvelle version v${status.version} détectée — téléchargement en cours…`;
    els.installUpdateBtn.classList.add('hidden');
  } else if (status.state === 'downloading') {
    els.updateBanner.classList.remove('hidden');
    els.updateBannerText.textContent = `Téléchargement de la mise à jour… ${status.percent} %`;
    els.installUpdateBtn.classList.add('hidden');
  } else if (status.state === 'downloaded') {
    els.updateBanner.classList.remove('hidden');
    els.updateBannerText.textContent = `Mise à jour v${status.version} prête à être installée !`;
    els.installUpdateBtn.classList.remove('hidden');
    showToast(`Mise à jour v${status.version} téléchargée !`, 'success');
  } else if (status.state === 'up-to-date') {
    if (manualUpdateCheck) {
      showToast(`Teina Convertisseur v${status.version} est déjà à jour.`, 'success');
      manualUpdateCheck = false;
    }
  } else if (status.state === 'dev') {
    if (manualUpdateCheck) {
      showToast(status.message || 'Mode développement : les mises à jour fonctionnent dans la version installée.');
      manualUpdateCheck = false;
    }
  } else if (status.state === 'error') {
    if (manualUpdateCheck) {
      showToast(`Erreur de mise à jour : ${status.message}`, 'error');
      manualUpdateCheck = false;
    }
  }
});

// Initialize
window.teinaAPI.getAppVersion().then((v) => {
  if (v && els.appVersionPill) els.appVersionPill.textContent = `v${v}`;
});
applyTheme(state.theme);
render();
