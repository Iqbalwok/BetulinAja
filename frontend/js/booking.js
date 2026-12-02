/**
 * BetulinAja — Real API-Driven Booking Wizard
 * Connects multi-step booking to Laravel REST API:
 * - Dynamic Categories & Services from GET /api/v1/categories & GET /api/v1/services
 * - Dynamic Estimates from POST /api/v1/estimates
 * - Verified Technicians filtered by category with explicit Manual / Auto selection
 * - Real Order Submission with Multipart damage photos to POST /api/v1/orders
 */

document.addEventListener('DOMContentLoaded', function() {
  if (document.getElementById('booking-wizard-container')) {
    initRealBookingWizard();
  }
});

const realBookingState = {
  currentStep: 1,
  categories: [],
  services: [],
  technicians: [],
  selectedCategoryId: null,
  selectedServiceId: null,
  selectedService: null,
  difficultyLevel: 'medium',
  description: '',
  addressText: '',
  landmark: '',
  lat: -6.2297,
  lng: 106.8164,
  scheduleMode: 'now', // 'now' or 'later'
  scheduledAt: null,
  assignmentMethod: 'auto', // 'auto' or 'manual'
  selectedPartnerId: null,
  selectedPartnerName: 'Sistem Otomatis (Rekomendasi Teknisi Terdekat)',
  photos: [],
  photoPreviews: [],
  pricing: {
    base_price: 100000,
    distance_km: 5.0,
    travel_fee: 25000,
    difficulty_fee: 25000,
    total_estimate: 150000
  }
};

let bookingMap = null;
let bookingMarker = null;

async function initRealBookingWizard() {
  const nextBtn = document.getElementById('btn-wizard-next');
  const prevBtn = document.getElementById('btn-wizard-prev');

  // 1. Setup event listeners once
  setupCategoryAndServiceListeners();
  setupStepControls(nextBtn, prevBtn);
  setupDifficultyListener();
  setupPhotoDropzone();
  setupScheduleControls();
  setupGeolocation();
  setupAutoAssignCard();

  const refreshTechBtn = document.getElementById('btn-refresh-booking-techs');
  if (refreshTechBtn) {
    refreshTechBtn.addEventListener('click', () => loadAvailableTechnicians(true));
  }

  // 2. Prefill user address if logged in
  prefillCustomerAddress();

  // 3. Load Categories, Services & Technicians
  await loadCategoriesAndServices();
  await loadAvailableTechnicians();

  // 4. Initial Estimate
  calculateRealEstimate();
}

async function prefillCustomerAddress() {
  const addrInput = document.getElementById('address-input');
  const notesInput = document.getElementById('address-notes');
  if (!addrInput) return;

  if (Auth.isAuthenticated()) {
    try {
      const res = await ApiClient.get('/auth/profile');
      const user = res.data?.data || res.data;
      const primary = user?.addresses?.find(a => a.is_primary) || user?.addresses?.[0];
      if (primary && primary.address) {
        addrInput.value = `${primary.address}${primary.district ? ', ' + primary.district : ''}${primary.city ? ', ' + primary.city : ''}`;
        realBookingState.addressText = addrInput.value;
        if (primary.landmark && notesInput) {
          notesInput.value = primary.landmark;
          realBookingState.landmark = primary.landmark;
        }
        if (primary.latitude && primary.longitude) {
          realBookingState.lat = parseFloat(primary.latitude);
          realBookingState.lng = parseFloat(primary.longitude);
        }
        return;
      }
    } catch (e) {
      // ignore fallback to default input
    }
  }
  realBookingState.addressText = addrInput.value.trim();
  if (notesInput) realBookingState.landmark = notesInput.value.trim();
}

function setupCategoryAndServiceListeners() {
  const catSelect = document.getElementById('category-select');
  const srvSelect = document.getElementById('service-select');

  if (catSelect) {
    catSelect.addEventListener('change', function() {
      realBookingState.selectedCategoryId = parseInt(this.value, 10);
      updateServicesDropdown();
      renderTechniciansForSelectedCategory();
    });
  }

  if (srvSelect) {
    srvSelect.addEventListener('change', function() {
      realBookingState.selectedServiceId = parseInt(this.value, 10);
      realBookingState.selectedService = realBookingState.services.find(s => s.id === realBookingState.selectedServiceId) || null;
      calculateRealEstimate();
    });
  }
}

function setupStepControls(nextBtn, prevBtn) {
  if (nextBtn) nextBtn.addEventListener('click', handleNextStep);
  if (prevBtn) prevBtn.addEventListener('click', handlePrevStep);
}

function setupDifficultyListener() {
  const diffSelect = document.getElementById('difficulty-select');
  if (!diffSelect) return;
  diffSelect.addEventListener('change', function() {
    const map = { ringan: 'light', sedang: 'medium', berat: 'heavy' };
    realBookingState.difficultyLevel = map[this.value] || this.value;
    calculateRealEstimate();
  });
}

function setupScheduleControls() {
  const schedNow = document.getElementById('schedule-now');
  const schedLater = document.getElementById('schedule-later');
  const schedInputs = document.getElementById('scheduled-inputs');
  const dateInput = document.getElementById('schedule-date-input');

  // Ensure default date is tomorrow (never a past year)
  if (dateInput) {
    const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    dateInput.min = new Date().toISOString().split('T')[0];
    dateInput.value = tomorrow;
  }

  function syncScheduleUI() {
    const isLater = schedLater && schedLater.checked;
    realBookingState.scheduleMode = isLater ? 'later' : 'now';
    if (schedInputs) {
      schedInputs.classList.toggle('d-none', !isLater);
    }
  }

  if (schedNow) schedNow.addEventListener('change', syncScheduleUI);
  if (schedLater) schedLater.addEventListener('change', syncScheduleUI);
  syncScheduleUI();
}

function setupAutoAssignCard() {
  const autoCard = document.querySelector('.technician-selection-card[data-id="auto"]');
  if (!autoCard) return;

  autoCard.addEventListener('click', function() {
    document.querySelectorAll('.technician-selection-card').forEach(c => {
      c.classList.remove('selected', 'border-primary', 'bg-soft-primary');
    });
    this.classList.add('selected', 'border-primary', 'bg-soft-primary');
    realBookingState.assignmentMethod = 'auto';
    realBookingState.selectedPartnerId = null;
    realBookingState.selectedPartnerName = 'Sistem Otomatis (Rekomendasi Terbaik)';
    ApiClient.showToast('Penugasan Otomatis', 'Sistem akan mencarikan teknisi terdekat & online terbaik.', 'info', 2500);
  });
}

async function loadCategoriesAndServices() {
  const catSelect = document.getElementById('category-select');
  const urlParams = new URLSearchParams(window.location.search);
  const urlCat = (urlParams.get('cat') || '').toLowerCase();
  const urlSrv = (urlParams.get('srv') || '').toLowerCase();

  try {
    const [catRes, srvRes] = await Promise.all([
      ApiClient.get('/categories'),
      ApiClient.get('/services')
    ]);

    realBookingState.categories = catRes.data || [];
    realBookingState.services = srvRes.data || [];

    if (catSelect && realBookingState.categories.length > 0) {
      catSelect.innerHTML = realBookingState.categories.map(c => `<option value="${c.id}">${c.name}</option>`).join('');

      let initialCat = realBookingState.categories[0];
      if (urlCat) {
        const matchedCat = realBookingState.categories.find(c =>
          c.name.toLowerCase().includes(urlCat) || (c.slug || '').toLowerCase().includes(urlCat)
        );
        if (matchedCat) initialCat = matchedCat;
      }

      catSelect.value = String(initialCat.id);
      realBookingState.selectedCategoryId = initialCat.id;
      updateServicesDropdown(urlSrv);
    }
  } catch (err) {
    ApiClient.showToast('Gagal Memuat Layanan', err.message || 'Tidak dapat mengambil daftar layanan dari server.', 'danger');
  }
}

function updateServicesDropdown(preselectServiceName = '') {
  const srvSelect = document.getElementById('service-select');
  if (!srvSelect) return;

  const filtered = realBookingState.services.filter(s => s.category_id === realBookingState.selectedCategoryId);
  const list = filtered.length > 0 ? filtered : realBookingState.services;

  srvSelect.innerHTML = list.map((s) => `
    <option value="${s.id}" data-base="${s.base_price}">
      ${s.name} (${ApiClient.formatRupiah(s.base_price)})
    </option>
  `).join('');

  if (list.length > 0) {
    let chosen = list[0];
    if (preselectServiceName) {
      const matchedSrv = list.find(s => s.name.toLowerCase().includes(preselectServiceName));
      if (matchedSrv) chosen = matchedSrv;
    }
    srvSelect.value = String(chosen.id);
    realBookingState.selectedServiceId = chosen.id;
    realBookingState.selectedService = chosen;
    realBookingState.pricing.base_price = parseFloat(chosen.base_price);
  }

  calculateRealEstimate();
}

async function calculateRealEstimate() {
  if (!realBookingState.selectedServiceId) return;

  try {
    const res = await ApiClient.post('/estimates', {
      service_id: realBookingState.selectedServiceId,
      difficulty_level: realBookingState.difficultyLevel,
      latitude: realBookingState.lat,
      longitude: realBookingState.lng
    });

    if (res.success && res.data) {
      realBookingState.pricing = res.data;
      updateEstimateUI(res.data);
    }
  } catch (err) {
    const base = parseFloat(realBookingState.selectedService?.base_price || 100000);
    const diffFee = realBookingState.difficultyLevel === 'heavy' ? 60000 : (realBookingState.difficultyLevel === 'medium' ? 25000 : 0);
    const travel = 25000;
    const data = {
      base_price: base,
      distance_km: 5.0,
      travel_fee: travel,
      difficulty_fee: diffFee,
      total_estimate: base + diffFee + travel
    };
    realBookingState.pricing = data;
    updateEstimateUI(data);
  }
}

function updateEstimateUI(pricing) {
  const baseEl = document.getElementById('calc-base-price');
  const distEl = document.getElementById('calc-distance');
  const travelEl = document.getElementById('calc-travel-fee');
  const diffEl = document.getElementById('calc-difficulty-fee');
  const totalEl = document.getElementById('calc-total-estimate');

  if (baseEl) baseEl.textContent = ApiClient.formatRupiah(pricing.base_price);
  if (distEl) distEl.textContent = `${pricing.distance_km || 5.0} km`;
  if (travelEl) travelEl.textContent = ApiClient.formatRupiah(pricing.travel_fee);
  if (diffEl) diffEl.textContent = ApiClient.formatRupiah(pricing.difficulty_fee);
  if (totalEl) totalEl.textContent = ApiClient.formatRupiah(pricing.total_estimate);
}

function setupPhotoDropzone() {
  const photoDropzone = document.getElementById('photo-dropzone');
  const photoInput = document.getElementById('photo-upload-input');
  if (!photoDropzone || !photoInput) return;

  photoDropzone.addEventListener('click', () => photoInput.click());

  photoDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    photoDropzone.classList.add('dragover');
  });
  photoDropzone.addEventListener('dragleave', () => photoDropzone.classList.remove('dragover'));
  photoDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    photoDropzone.classList.remove('dragover');
    handleSelectedFiles(e.dataTransfer.files);
  });

  photoInput.addEventListener('change', function() {
    handleSelectedFiles(this.files);
  });
}

function handleSelectedFiles(files) {
  if (!files || files.length === 0) return;
  Array.from(files).forEach(file => {
    if (realBookingState.photos.length >= 5) {
      ApiClient.showToast('Batas Foto', 'Maksimal 5 foto kerusakan.', 'warning');
      return;
    }
    if (!file.type.startsWith('image/')) {
      ApiClient.showToast('Format Salah', 'Harap unggah gambar JPG/PNG/WebP.', 'danger');
      return;
    }
    realBookingState.photos.push(file);

    const reader = new FileReader();
    reader.onload = (e) => {
      realBookingState.photoPreviews.push(e.target.result);
      renderPhotoPreviews();
    };
    reader.readAsDataURL(file);
  });
}

function renderPhotoPreviews() {
  const grid = document.getElementById('photo-preview-grid');
  const badge = document.getElementById('photo-count-badge');
  if (!grid) return;

  if (badge) badge.textContent = `${realBookingState.photos.length}/5 Foto Diunggah`;

  grid.innerHTML = realBookingState.photoPreviews.map((src, idx) => `
    <div class="photo-preview-item position-relative d-inline-block m-1">
      <img src="${src}" class="rounded border shadow-sm" style="width: 72px; height: 72px; object-fit: cover;" alt="Foto Kerusakan">
      <button type="button" class="photo-delete-btn" onclick="removeBookingPhoto(${idx})" title="Hapus Foto">
        <i class="bi bi-x"></i>
      </button>
    </div>
  `).join('');
}

function removeBookingPhoto(idx) {
  realBookingState.photos.splice(idx, 1);
  realBookingState.photoPreviews.splice(idx, 1);
  renderPhotoPreviews();
}

function initStep2Map() {
  const mapEl = document.getElementById('booking-leaflet-map');
  if (!mapEl || typeof L === 'undefined') return;

  if (!bookingMap) {
    bookingMap = L.map('booking-leaflet-map').setView([realBookingState.lat, realBookingState.lng], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(bookingMap);

    const customIcon = L.divIcon({
      className: 'custom-map-pin',
      html: '<div style="background-color:#2563EB; width:34px; height:34px; border-radius:50%; border:3px solid #FFFFFF; display:flex; align-items:center; justify-content:center; color:#fff; box-shadow:0 4px 10px rgba(0,0,0,0.3);"><i class="bi bi-geo-alt-fill fs-5"></i></div>',
      iconSize: [34, 34],
      iconAnchor: [17, 34]
    });

    bookingMarker = L.marker([realBookingState.lat, realBookingState.lng], {
      draggable: true,
      icon: customIcon
    }).addTo(bookingMap);

    bookingMarker.on('dragend', () => {
      const pos = bookingMarker.getLatLng();
      realBookingState.lat = pos.lat;
      realBookingState.lng = pos.lng;
      calculateRealEstimate();
    });

    bookingMap.on('click', (e) => {
      bookingMarker.setLatLng(e.latlng);
      realBookingState.lat = e.latlng.lat;
      realBookingState.lng = e.latlng.lng;
      calculateRealEstimate();
    });
  }

  setTimeout(() => bookingMap.invalidateSize(), 200);
}

function setupGeolocation() {
  const locBtn = document.getElementById('btn-current-location');
  if (locBtn && navigator.geolocation) {
    locBtn.addEventListener('click', function() {
      this.disabled = true;
      this.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Mendeteksi...';
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          realBookingState.lat = pos.coords.latitude;
          realBookingState.lng = pos.coords.longitude;
          if (bookingMap && bookingMarker) {
            bookingMap.setView([realBookingState.lat, realBookingState.lng], 15);
            bookingMarker.setLatLng([realBookingState.lat, realBookingState.lng]);
          }
          ApiClient.showToast('Lokasi Terdeteksi', `Koordinat: ${realBookingState.lat.toFixed(4)}, ${realBookingState.lng.toFixed(4)}`, 'success');
          locBtn.disabled = false;
          locBtn.innerHTML = '<i class="bi bi-crosshair me-1"></i> Gunakan Lokasi Saat Ini';
          calculateRealEstimate();
        },
        () => {
          ApiClient.showToast('Gagal GPS', 'Izinkan akses lokasi browser Anda.', 'warning');
          locBtn.disabled = false;
          locBtn.innerHTML = '<i class="bi bi-crosshair me-1"></i> Gunakan Lokasi Saat Ini';
        }
      );
    });
  }
}

async function loadAvailableTechnicians(forceShowToast = false) {
  const listEl = document.getElementById('technician-list-container');
  if (!listEl) return;

  listEl.innerHTML = `
    <div class="col-12 text-center py-4">
      <div class="spinner-border spinner-border-sm text-primary me-2"></div>
      <span class="text-secondary small">Memuat daftar teknisi terverifikasi...</span>
    </div>
  `;

  try {
    const res = await ApiClient.get('/technicians?per_page=50');
    const rawData = res.data?.data || res.data || [];
    realBookingState.technicians = Array.isArray(rawData) ? rawData : [];

    // Check URL preselected ?tech_id=
    const urlParams = new URLSearchParams(window.location.search);
    const preselectedTechId = urlParams.get('tech_id');
    if (preselectedTechId && !realBookingState.selectedPartnerId) {
      const targetTech = realBookingState.technicians.find(t => String(t.id) === String(preselectedTechId));
      if (targetTech) {
        if (targetTech.partner_profile?.availability_status === 'offline') {
          ApiClient.showToast('Teknisi Sedang Offline', `${targetTech.name} sedang offline saat ini. Anda dapat memilih teknisi lain atau Penugasan Otomatis.`, 'warning', 4500);
        } else {
          realBookingState.assignmentMethod = 'manual';
          realBookingState.selectedPartnerId = targetTech.id;
          realBookingState.selectedPartnerName = targetTech.name;
        }
      }
    }

    renderTechniciansForSelectedCategory();
    if (forceShowToast) {
      ApiClient.showToast('Daftar Diperbarui', `${realBookingState.technicians.length} teknisi berhasil dimuat.`, 'success', 2000);
    }
  } catch (e) {
    listEl.innerHTML = `
      <div class="col-12">
        <div class="alert alert-danger small mb-0">
          <i class="bi bi-exclamation-triangle-fill me-1"></i> Gagal memuat daftar teknisi: ${e.message}
        </div>
      </div>
    `;
  }
}

function renderTechniciansForSelectedCategory() {
  const listEl = document.getElementById('technician-list-container');
  const hintEl = document.getElementById('manual-tech-filter-hint');
  if (!listEl) return;

  const selectedCatObj = realBookingState.categories.find(c => c.id === realBookingState.selectedCategoryId);
  const catId = realBookingState.selectedCategoryId;

  // Match category skills first, fall back to all technicians if category has none
  let matched = realBookingState.technicians.filter(t => {
    const skills = t.partner_profile?.skills || [];
    return !catId || skills.some(s => Number(s.category_id) === Number(catId));
  });

  if (matched.length === 0) {
    matched = realBookingState.technicians;
    if (hintEl) hintEl.textContent = `Menampilkan semua teknisi aktif (${matched.length} teknisi).`;
  } else {
    if (hintEl) hintEl.textContent = `Ditemukan ${matched.length} teknisi terverifikasi untuk kategori ${selectedCatObj?.name || 'terpilih'}.`;
  }

  // Sort: Online first, then Busy, then Offline, ordered by rating
  const statusWeight = { online: 0, busy: 1, offline: 2 };
  matched.sort((a, b) => {
    const wa = statusWeight[a.partner_profile?.availability_status || 'offline'] ?? 2;
    const wb = statusWeight[b.partner_profile?.availability_status || 'offline'] ?? 2;
    if (wa !== wb) return wa - wb;
    return Number(b.partner_profile?.average_rating || 0) - Number(a.partner_profile?.average_rating || 0);
  });

  if (matched.length === 0) {
    listEl.innerHTML = `
      <div class="col-12">
        <div class="card card-custom p-4 text-center border">
          <i class="bi bi-person-exclamation fs-2 text-warning mb-2"></i>
          <h6 class="fw-bold text-dark mb-1">Belum Ada Teknisi Terverifikasi</h6>
          <p class="text-secondary small mb-0">Silakan pilih opsi Penugasan Otomatis Sistem atau coba muat ulang daftar teknisi.</p>
        </div>
      </div>
    `;
    return;
  }

  // Sync Auto card active styling
  const autoCard = document.querySelector('.technician-selection-card[data-id="auto"]');
  if (autoCard) {
    const isAuto = realBookingState.assignmentMethod === 'auto' || !realBookingState.selectedPartnerId;
    autoCard.classList.toggle('selected', isAuto);
    autoCard.classList.toggle('border-primary', isAuto);
    autoCard.classList.toggle('bg-soft-primary', isAuto);
  }

  listEl.innerHTML = '';
  matched.forEach(t => {
    const p = t.partner_profile || {};
    const avail = p.availability_status || 'offline';
    const isOffline = avail === 'offline';
    const isBusy = avail === 'busy';
    const isSelected = realBookingState.assignmentMethod === 'manual' && String(realBookingState.selectedPartnerId) === String(t.id);

    const statusBadge = isOffline
      ? '<span class="badge bg-secondary-subtle text-secondary small px-2 py-1">Offline</span>'
      : (isBusy
          ? '<span class="badge bg-warning-subtle text-warning small px-2 py-1">Bertugas</span>'
          : '<span class="badge bg-success-subtle text-success small px-2 py-1"><i class="bi bi-circle-fill me-1" style="font-size:0.45rem;"></i>Online</span>');

    const cityText = t.addresses?.[0] ? `${t.addresses[0].city || 'Jabodetabek'}` : 'Jabodetabek';
    const ratingVal = Number(p.average_rating || 4.9).toFixed(1);
    const jobsVal = Number(p.completed_jobs || 0);
    const expYears = Number(p.years_experience || 2);
    const specialty = (p.skills && p.skills.length > 0)
      ? p.skills.map(s => s.category?.name).filter(Boolean).join(', ')
      : (p.description ? p.description.split('.')[0] : 'Teknisi Profesional');

    const col = document.createElement('div');
    col.className = 'col-12';

    const card = document.createElement('div');
    card.className = `technician-selection-card tech-select-card ${isSelected ? 'selected border-primary bg-soft-primary' : ''} ${isOffline ? 'opacity-75' : ''}`;
    card.dataset.id = t.id;
    card.dataset.name = t.name;
    card.style.cursor = isOffline ? 'not-allowed' : 'pointer';

    card.innerHTML = `
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <div class="d-flex align-items-center gap-3 min-w-0">
          <div class="rounded-circle bg-primary-subtle text-primary fw-bold d-flex align-items-center justify-content-center flex-shrink-0" style="width: 46px; height: 46px;">
            ${(t.name || 'T').substring(0, 2).toUpperCase()}
          </div>
          <div class="min-w-0">
            <div class="d-flex flex-wrap align-items-center gap-1">
              <h6 class="fw-bold text-dark mb-0 text-truncate">${t.name}</h6>
              <i class="bi bi-patch-check-fill text-primary small"></i>
              ${isSelected ? '<span class="badge bg-primary text-white small ms-1"><i class="bi bi-check2 me-1"></i>Dipilih</span>' : ''}
            </div>
            <span class="text-secondary small d-block text-truncate">${specialty}</span>
            <div class="d-flex flex-wrap align-items-center gap-2 small text-muted mt-0.5">
              <span class="text-warning fw-semibold"><i class="bi bi-star-fill"></i> ${ratingVal}</span>
              <span>&bull; ${expYears} Thn Pengalaman</span>
              <span>&bull; ${jobsVal} Order</span>
              <span>&bull; <i class="bi bi-geo-alt text-danger"></i> ${cityText}</span>
            </div>
          </div>
        </div>
        <div class="ms-auto flex-shrink-0">${statusBadge}</div>
      </div>
    `;

    card.addEventListener('click', function() {
      if (isOffline) {
        ApiClient.showToast('Teknisi Tidak Tersedia', `${t.name} sedang offline saat ini. Silakan pilih teknisi yang berstatus Online/Bertugas atau gunakan Penugasan Otomatis.`, 'warning', 4000);
        return;
      }

      realBookingState.assignmentMethod = 'manual';
      realBookingState.selectedPartnerId = t.id;
      realBookingState.selectedPartnerName = t.name;
      renderTechniciansForSelectedCategory();
      calculateRealEstimate();
      ApiClient.showToast('Teknisi Dipilih', `Pesanan Anda akan langsung ditugaskan ke ${t.name}.`, 'success', 2500);
    });

    col.appendChild(card);
    listEl.appendChild(col);
  });
}

function handleNextStep() {
  if (realBookingState.currentStep === 1) {
    const desc = document.getElementById('problem-description');
    if (!desc || !desc.value.trim() || desc.value.trim().length < 10) {
      ApiClient.showToast('Deskripsi Kurang Lengkap', 'Jelaskan kerusakan minimal 10 karakter.', 'warning');
      if (desc) desc.focus();
      return;
    }
    realBookingState.description = desc.value.trim();
  }

  if (realBookingState.currentStep === 2) {
    const addr = document.getElementById('address-input');
    if (!addr || !addr.value.trim()) {
      ApiClient.showToast('Alamat Wajib Diisi', 'Masukkan alamat lengkap lokasi perbaikan.', 'warning');
      if (addr) addr.focus();
      return;
    }
    realBookingState.addressText = addr.value.trim();
    const lmark = document.getElementById('address-notes');
    if (lmark) realBookingState.landmark = lmark.value.trim();

    if (realBookingState.scheduleMode === 'later') {
      const d = document.getElementById('schedule-date-input')?.value;
      const tSel = document.getElementById('schedule-time-input')?.value || '10:00';
      const timeHour = tSel.match(/^\d{2}:\d{2}/)?.[0] || '10:00';
      if (!d) {
        ApiClient.showToast('Tanggal Belum Dipilih', 'Silakan pilih tanggal jadwal kunjungan.', 'warning');
        return;
      }
      realBookingState.scheduledAt = `${d} ${timeHour}:00`;
    } else {
      realBookingState.scheduledAt = null;
    }
  }

  if (realBookingState.currentStep === 4) {
    if (realBookingState.assignmentMethod === 'manual' && !realBookingState.selectedPartnerId) {
      ApiClient.showToast('Pilih Teknisi', 'Silakan pilih seorang teknisi atau pilih Penugasan Otomatis Sistem.', 'warning');
      return;
    }
  }

  if (realBookingState.currentStep === 5) {
    const termsAgree = document.getElementById('terms-agree');
    if (termsAgree && !termsAgree.checked) {
      ApiClient.showToast('Persetujuan Diperlukan', 'Centang kotak persetujuan estimasi biaya sebelum melanjutkan.', 'warning');
      return;
    }
    submitRealOrder();
    return;
  }

  realBookingState.currentStep++;
  renderStepView();
}

function handlePrevStep() {
  if (realBookingState.currentStep > 1) {
    realBookingState.currentStep--;
    renderStepView();
  }
}

function renderStepView() {
  document.querySelectorAll('.wizard-step-pane').forEach((pane, idx) => {
    pane.classList.toggle('d-none', (idx + 1) !== realBookingState.currentStep);
  });

  document.querySelectorAll('.booking-step-item').forEach((item, idx) => {
    const num = idx + 1;
    item.classList.remove('active', 'completed');
    if (num < realBookingState.currentStep) item.classList.add('completed');
    else if (num === realBookingState.currentStep) item.classList.add('active');
  });

  const mobileCur = document.getElementById('mobile-current-step');
  const mobileTitle = document.getElementById('mobile-step-title');
  const stepTitles = ['Detail Kerusakan', 'Lokasi & Jadwal', 'Estimasi Biaya', 'Pilih Teknisi', 'Konfirmasi Pesanan'];
  if (mobileCur) mobileCur.textContent = `Langkah ${realBookingState.currentStep} dari 5`;
  if (mobileTitle) mobileTitle.textContent = stepTitles[realBookingState.currentStep - 1];

  const prevBtn = document.getElementById('btn-wizard-prev');
  const nextBtn = document.getElementById('btn-wizard-next');

  if (prevBtn) prevBtn.classList.toggle('d-none', realBookingState.currentStep === 1);
  if (nextBtn) {
    if (realBookingState.currentStep === 5) {
      nextBtn.innerHTML = '<i class="bi bi-check2-circle me-1"></i> Konfirmasi & Buat Pesanan';
      nextBtn.classList.remove('btn-primary-custom');
      nextBtn.classList.add('btn-success');
      populateConfirmationSummary();
    } else {
      nextBtn.innerHTML = 'Lanjut <i class="bi bi-arrow-right ms-1"></i>';
      nextBtn.classList.add('btn-primary-custom');
      nextBtn.classList.remove('btn-success');
    }
  }

  if (realBookingState.currentStep === 2) {
    initStep2Map();
  } else if (realBookingState.currentStep === 3) {
    calculateRealEstimate();
  } else if (realBookingState.currentStep === 4) {
    renderTechniciansForSelectedCategory();
  }

  window.scrollTo({ top: 80, behavior: 'smooth' });
}

function populateConfirmationSummary() {
  const setEl = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };

  const srvName = realBookingState.selectedService?.name || 'Service Perbaikan';
  const techDisplay = realBookingState.assignmentMethod === 'manual' && realBookingState.selectedPartnerName
    ? `${realBookingState.selectedPartnerName} (Dipilih Manual)`
    : 'Penugasan Otomatis Sistem';

  setEl('summary-service', srvName);
  setEl('summary-description', realBookingState.description);
  setEl('summary-address', realBookingState.addressText);
  setEl('summary-technician', techDisplay);
  setEl('summary-total', ApiClient.formatRupiah(realBookingState.pricing.total_estimate));

  const photosSummary = document.getElementById('summary-photos-list');
  if (photosSummary) {
    if (realBookingState.photoPreviews.length === 0) {
      photosSummary.innerHTML = '<span class="text-secondary small fst-italic">Tidak ada foto diunggah</span>';
    } else {
      photosSummary.innerHTML = realBookingState.photoPreviews.map(src =>
        `<img src="${src}" class="rounded border" style="width: 56px; height: 56px; object-fit: cover;" alt="Foto Kerusakan">`
      ).join('');
    }
  }
}

async function submitRealOrder() {
  if (!Auth.isAuthenticated()) {
    ApiClient.showToast('Perlu Masuk', 'Silakan masuk atau buat akun untuk menyimpan pesanan Anda.', 'warning');
    setTimeout(() => {
      window.location.href = `login.html?returnUrl=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    }, 1200);
    return;
  }

  const nextBtn = document.getElementById('btn-wizard-next');
  if (nextBtn) {
    nextBtn.disabled = true;
    nextBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span> Mengirim Pesanan...';
  }

  try {
    const formData = new FormData();
    formData.append('service_id', realBookingState.selectedServiceId || 1);
    formData.append('problem_description', realBookingState.description);
    formData.append('address_text', realBookingState.addressText);
    formData.append('landmark', realBookingState.landmark || '');
    formData.append('latitude', realBookingState.lat);
    formData.append('longitude', realBookingState.lng);
    formData.append('difficulty_level', realBookingState.difficultyLevel);
    formData.append('assignment_method', realBookingState.assignmentMethod);

    if (realBookingState.scheduledAt) {
      formData.append('scheduled_at', realBookingState.scheduledAt);
    }

    if (realBookingState.assignmentMethod === 'manual' && realBookingState.selectedPartnerId) {
      formData.append('partner_id', realBookingState.selectedPartnerId);
    }

    realBookingState.photos.forEach(file => {
      formData.append('photos[]', file);
    });

    const res = await ApiClient.post('/orders', formData);

    if (res.success && res.data) {
      const order = res.data;
      localStorage.setItem(CONFIG.STORAGE_KEYS.ACTIVE_ORDER, order.id);

      const notifMsg = order.partner
        ? `Nomor #${order.order_number} berhasil dibuat dan ditugaskan ke ${order.partner.name}.`
        : `Nomor #${order.order_number} berhasil dibuat! Sistem sedang mencari teknisi tersedia.`;

      ApiClient.showToast('Pesanan Berhasil!', notifMsg, 'success', 3500);

      setTimeout(() => {
        window.location.href = `tracking.html?id=${order.id}`;
      }, 1200);
    }
  } catch (err) {
    ApiClient.showToast('Gagal Membuat Pesanan', err.message || 'Periksa kembali data pesanan Anda.', 'danger', 5000);
    if (nextBtn) {
      nextBtn.disabled = false;
      nextBtn.innerHTML = '<i class="bi bi-check2-circle me-1"></i> Konfirmasi & Buat Pesanan';
    }
  }
}

window.removeBookingPhoto = removeBookingPhoto;
