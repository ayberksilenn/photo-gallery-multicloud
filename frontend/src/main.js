import './style.css';
import { deletePhoto, getPhoto, listPhotos, requestUpload } from './api.js';
import { initAnalytics, trackUploadPhoto } from './analytics.js';
import { initAuth, signIn, signOut } from './auth.js';
import { config, missingConfig } from './config.js';
import { uploadToStorage } from './upload.js';

const $ = (id) => document.getElementById(id);

const ui = {
  configError: $('config-error'),
  signedOut: $('signed-out'),
  signedIn: $('signed-in'),
  userName: $('user-name'),
  signInButton: $('sign-in'),
  signOutButton: $('sign-out'),
  dropzone: $('dropzone'),
  fileInput: $('file-input'),
  uploads: $('uploads'),
  gallery: $('gallery'),
  galleryStatus: $('gallery-status'),
  photoCount: $('photo-count'),
  refreshButton: $('refresh'),
  viewer: $('viewer'),
  viewerImage: $('viewer-image'),
  viewerTitle: $('viewer-title'),
  viewerDetails: $('viewer-details'),
  viewerOpen: $('viewer-open'),
  viewerDelete: $('viewer-delete'),
};

const state = {
  photos: [],
  loadedAt: 0,
  pollTimer: null,
  pollAttempts: 0,
  current: null,
};

const URL_REFRESH_AFTER_MS = 10 * 60 * 1000; // signed GET URLs live 15 minutes
const POLL_INTERVAL_MS = 2000;
const POLL_MAX_ATTEMPTS = 30;

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  if (missingConfig.length > 0) {
    ui.configError.textContent = `Eksik yapılandırma: ${missingConfig.join(', ')}. frontend/.env.example dosyasına bakın.`;
    ui.configError.hidden = false;
    return;
  }

  initAnalytics(config.gaMeasurementId);

  let account;
  try {
    account = await initAuth();
  } catch (err) {
    ui.configError.textContent = `Giriş başarısız: ${err.message}`;
    ui.configError.hidden = false;
  }

  ui.signInButton.addEventListener('click', () => signIn());
  ui.signOutButton.addEventListener('click', () => signOut());

  if (!account) {
    ui.signedOut.hidden = false;
    return;
  }

  ui.userName.textContent = account.name || account.username;
  ui.userName.hidden = false;
  ui.signOutButton.hidden = false;
  ui.signedIn.hidden = false;

  wireUploads();
  wireViewer();
  ui.refreshButton.addEventListener('click', () => loadPhotos());
  await loadPhotos();
}

// ---------------------------------------------------------------------------
// Gallery
// ---------------------------------------------------------------------------
async function loadPhotos({ quiet = false } = {}) {
  if (!quiet) ui.galleryStatus.textContent = 'Yükleniyor…';
  try {
    state.photos = await listPhotos();
    state.loadedAt = Date.now();
    ui.galleryStatus.textContent = state.photos.length ? '' : 'Henüz fotoğraf yok. İlk fotoğrafınızı yükleyin!';
    renderGallery();
    schedulePollIfProcessing();
  } catch (err) {
    ui.galleryStatus.textContent = `Fotoğraflar alınamadı: ${err.message}`;
  }
}

function schedulePollIfProcessing() {
  clearTimeout(state.pollTimer);
  const processing = state.photos.some((photo) => photo.status === 'PENDING');
  if (!processing) {
    state.pollAttempts = 0;
    return;
  }
  if (state.pollAttempts >= POLL_MAX_ATTEMPTS) return;
  state.pollAttempts += 1;
  state.pollTimer = setTimeout(() => loadPhotos({ quiet: true }), POLL_INTERVAL_MS);
}

function renderGallery() {
  ui.photoCount.textContent = state.photos.length ? `(${state.photos.length})` : '';
  ui.gallery.replaceChildren(...state.photos.map(renderCard));
}

function renderCard(photo) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = `card card-${photo.status.toLowerCase()}`;
  card.title = photo.fileName;

  if (photo.status === 'READY' && photo.thumbnailUrl) {
    const img = document.createElement('img');
    img.src = photo.thumbnailUrl;
    img.alt = photo.fileName;
    img.loading = 'lazy';
    card.append(img);
    card.addEventListener('click', () => openViewer(photo));
  } else {
    const placeholder = document.createElement('div');
    placeholder.className = 'placeholder';
    if (photo.status === 'PENDING') {
      placeholder.innerHTML = '<span class="spinner" aria-hidden="true"></span>';
      placeholder.append('Önizleme hazırlanıyor…');
      card.disabled = true;
    } else {
      placeholder.append(`Başarısız: ${photo.error ?? 'bilinmeyen hata'}`);
      card.addEventListener('click', () => openViewer(photo));
    }
    card.append(placeholder);
  }

  const caption = document.createElement('span');
  caption.className = 'caption';
  caption.textContent = photo.fileName;
  card.append(caption);
  return card;
}

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------
function wireUploads() {
  ui.dropzone.addEventListener('click', () => ui.fileInput.click());
  ui.dropzone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      ui.fileInput.click();
    }
  });
  ui.fileInput.addEventListener('change', () => {
    uploadFiles([...ui.fileInput.files]);
    ui.fileInput.value = '';
  });

  for (const type of ['dragenter', 'dragover']) {
    ui.dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      ui.dropzone.classList.add('dragging');
    });
  }
  for (const type of ['dragleave', 'drop']) {
    ui.dropzone.addEventListener(type, () => ui.dropzone.classList.remove('dragging'));
  }
  ui.dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    uploadFiles([...event.dataTransfer.files]);
  });
}

async function uploadFiles(files) {
  for (const file of files) {
    await uploadOne(file);
  }
  state.pollAttempts = 0;
  await loadPhotos({ quiet: true });
}

async function uploadOne(file) {
  const row = createUploadRow(file);

  if (!config.allowedTypes.includes(file.type)) {
    row.fail('Desteklenmeyen dosya türü');
    return;
  }
  if (file.size > config.maxUploadBytes) {
    row.fail('Dosya 10 MB sınırını aşıyor');
    return;
  }

  try {
    row.status('Hazırlanıyor…');
    const { upload } = await requestUpload(file);
    row.status('Yükleniyor…');
    await uploadToStorage(upload, file, (fraction) => row.progress(fraction));
    trackUploadPhoto(file);
    row.done();
  } catch (err) {
    row.fail(err.message);
  }
}

function createUploadRow(file) {
  const li = document.createElement('li');
  const name = document.createElement('span');
  name.className = 'upload-name';
  name.textContent = file.name;
  const bar = document.createElement('progress');
  bar.max = 1;
  bar.value = 0;
  const status = document.createElement('span');
  status.className = 'upload-status muted';
  li.append(name, bar, status);
  ui.uploads.prepend(li);

  const removeLater = () => setTimeout(() => li.remove(), 6000);
  return {
    status: (text) => {
      status.textContent = text;
    },
    progress: (fraction) => {
      bar.value = fraction;
      status.textContent = `%${Math.round(fraction * 100)}`;
    },
    done: () => {
      bar.value = 1;
      status.textContent = 'Yüklendi ✓';
      li.classList.add('ok');
      removeLater();
    },
    fail: (message) => {
      status.textContent = message;
      li.classList.add('error');
      removeLater();
    },
  };
}

// ---------------------------------------------------------------------------
// Viewer (preview of the original)
// ---------------------------------------------------------------------------
function wireViewer() {
  ui.viewerDelete.addEventListener('click', async () => {
    const photo = state.current;
    if (!photo || !window.confirm(`"${photo.fileName}" silinsin mi?`)) return;
    ui.viewerDelete.disabled = true;
    try {
      await deletePhoto(photo.id);
      ui.viewer.close();
      await loadPhotos({ quiet: true });
    } catch (err) {
      window.alert(`Silinemedi: ${err.message}`);
    } finally {
      ui.viewerDelete.disabled = false;
    }
  });
  ui.viewer.addEventListener('click', (event) => {
    if (event.target === ui.viewer) ui.viewer.close(); // click on the backdrop
  });
  ui.viewer.addEventListener('close', () => {
    ui.viewerImage.removeAttribute('src');
    state.current = null;
  });
}

async function openViewer(photo) {
  // Thumbnail URLs expire after 15 minutes: refresh the grid if it is getting old.
  if (Date.now() - state.loadedAt > URL_REFRESH_AFTER_MS) {
    loadPhotos({ quiet: true });
  }
  // The original's signed URL is requested only when it is actually viewed.
  if (photo.status === 'READY') {
    try {
      photo = { ...photo, ...(await getPhoto(photo.id)) };
    } catch (err) {
      window.alert(`Fotoğraf açılamadı: ${err.message}`);
      return;
    }
  }
  state.current = photo;

  ui.viewerTitle.textContent = photo.fileName;
  const details = [
    photo.width && photo.height ? `${photo.width}×${photo.height}` : null,
    formatSize(photo.size),
    new Date(photo.createdAt).toLocaleString('tr-TR'),
  ].filter(Boolean);
  ui.viewerDetails.textContent = details.join(' · ');

  if (photo.originalUrl) {
    ui.viewerImage.src = photo.originalUrl;
    ui.viewerImage.alt = photo.fileName;
    ui.viewerImage.hidden = false;
    ui.viewerOpen.href = photo.originalUrl;
    ui.viewerOpen.hidden = false;
  } else {
    ui.viewerImage.hidden = true;
    ui.viewerOpen.hidden = true;
  }
  ui.viewer.showModal();
}

function formatSize(bytes) {
  if (!bytes) return null;
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ---------------------------------------------------------------------------
// MSAL v5: when this page is loaded inside MSAL's hidden iframe or popup (silent
// token renewal), only hand the auth response back to the main window.
// ---------------------------------------------------------------------------
const isAuthFrame =
  (window.parent !== window || window.opener) && /[?#&](code|error)=/.test(window.location.href);

if (isAuthFrame) {
  import('@azure/msal-browser/redirect-bridge').then(({ broadcastResponseToMainFrame }) =>
    broadcastResponseToMainFrame(),
  );
} else {
  boot();
}
