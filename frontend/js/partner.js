/**
 * BetulinAja — Partner (Technician) Portal Script
 * Powers Dashboard, Incoming Orders, Active Job Execution, Earnings Ledger, and Partner Profile.
 */

document.addEventListener('DOMContentLoaded', function() {
  const isDashboard = document.getElementById('partner-dashboard-page');
  const isOrders = document.getElementById('partner-orders-page');
  const isActiveJob = document.getElementById('partner-active-job-page');
  const isEarnings = document.getElementById('partner-earnings-page');
  const isProfile = document.getElementById('partner-profile-page');

  if (isDashboard || isOrders || isActiveJob || isEarnings || isProfile) {
    if (!Auth.requireAuth(['partner'])) return;
    updatePartnerSidebarProfile();
    setupPartnerAvailabilitySwitch();
    refreshPartnerProfileBadge();
  }

  if (isDashboard) loadPartnerDashboard();
  if (isOrders) loadPartnerOrders();
  if (isActiveJob) loadPartnerActiveJob();
  if (isEarnings) loadPartnerEarnings();
  if (isProfile) initPartnerProfilePage();
});

function updatePartnerSidebarProfile(userObj = null) {
  const user = userObj || Auth.getUser();
  if (!user) return;

  const initials = (user.name || 'MT')
    .split(' ')
    .map(w => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  document.querySelectorAll('.partner-avatar-display').forEach(el => {
    el.textContent = initials;
  });

  document.querySelectorAll('.partner-name-display').forEach(el => {
    el.textContent = user.name || 'Mitra Teknisi';
  });

  document.querySelectorAll('.partner-specialty-display').forEach(el => {
    const prof = user.partner_profile || user.profile;
    if (prof?.skills?.length) {
      el.textContent = prof.skills.map(s => s.category?.name || 'Teknisi').join(', ');
    } else if (prof?.description) {
      el.textContent = prof.description.split('.')[0];
    } else {
      el.textContent = 'Mitra Teknisi Terverifikasi';
    }
  });

  document.querySelectorAll('.partner-rating-display').forEach(el => {
    const prof = user.partner_profile || user.profile;
    const rating = Number(prof?.average_rating || 0).toFixed(1);
    const count = Number(prof?.total_reviews || 0);
    el.innerHTML = `<i class="bi bi-star-fill text-warning"></i> ${rating > 0 ? rating : 'Baru'} <span class="text-muted">(${count} ulasan)</span>`;
  });

  const prof = user.partner_profile || user.profile;
  if (prof?.availability_status) {
    syncAvailabilityUI(prof.availability_status);
  }
}

async function refreshPartnerProfileBadge() {
  try {
    const res = await ApiClient.get('/partner/profile');
    const user = res.data?.data || res.data;
    if (user && user.id) {
      Auth.setUser(user);
      updatePartnerSidebarProfile(user);
    }
  } catch (e) {
    // non-fatal background sync
  }
}

function syncAvailabilityUI(status) {
  const checkbox = document.getElementById('partner-status-toggle');
  const dot = document.getElementById('partner-status-dot');
  const text = document.getElementById('partner-status-text');
  const select = document.getElementById('partner-availability-select');

  const isOnline = status === 'online';
  const isBusy = status === 'busy';

  if (checkbox) checkbox.checked = isOnline;
  if (select) select.value = status;

  if (dot) {
    dot.className = `status-dot ${isOnline ? 'online' : (isBusy ? 'busy' : 'offline')}`;
  }
  if (text) {
    if (isOnline) {
      text.textContent = 'Online — Siap Terima';
      text.className = 'fw-bold text-success small d-none d-sm-inline';
    } else if (isBusy) {
      text.textContent = 'Sibuk — Bertugas';
      text.className = 'fw-bold text-warning small d-none d-sm-inline';
    } else {
      text.textContent = 'Offline — Tidak Aktif';
      text.className = 'fw-bold text-secondary small d-none d-sm-inline';
    }
  }
}

function setupPartnerAvailabilitySwitch() {
  const checkbox = document.getElementById('partner-status-toggle');
  if (!checkbox || checkbox.dataset.bound === '1') return;
  checkbox.dataset.bound = '1';

  checkbox.addEventListener('change', async function() {
    const newStatus = this.checked ? 'online' : 'offline';
    await updatePartnerAvailability(newStatus);
  });
}

async function updatePartnerAvailability(newStatus) {
  try {
    await ApiClient.post('/partner/status', {
      availability_status: newStatus,
      status: newStatus
    });
    syncAvailabilityUI(newStatus);

    const user = Auth.getUser();
    if (user && user.partner_profile) {
      user.partner_profile.availability_status = newStatus;
      Auth.setUser(user);
    }

    ApiClient.showToast('Status Diperbarui', `Ketersediaan Anda sekarang: ${newStatus.toUpperCase()}`, 'success', 2500);
  } catch (e) {
    ApiClient.showToast('Gagal Ubah Status', e.message, 'danger');
    refreshPartnerProfileBadge();
  }
}

function ensurePartnerModals() {
  if (!document.getElementById('partnerRejectModal')) {
    const rejectHtml = `
      <div class="modal fade" id="partnerRejectModal" tabindex="-1" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content card-custom border-0 shadow-lg">
            <div class="modal-header border-bottom">
              <h6 class="modal-title fw-bold text-dark">
                <i class="bi bi-x-circle text-danger me-2"></i>Tolak Pesanan Masuk
              </h6>
              <button type="button" class="btn-close shadow-none" data-bs-dismiss="modal" aria-label="Close"></button>
            </div>
            <form id="partner-reject-form">
              <div class="modal-body p-4">
                <input type="hidden" id="reject-order-id-input">
                <p class="small text-secondary mb-3">
                  Pesanan yang ditolak akan dialihkan kembali ke sistem untuk dicarikan teknisi lain.
                </p>
                <label for="reject-reason-input" class="form-label small fw-semibold text-dark">Alasan Penolakan <span class="text-danger">*</span></label>
                <textarea id="reject-reason-input" class="form-control" rows="3" minlength="5" required placeholder="Contoh: Sedang menangani pekerjaan lain atau jarak terlalu jauh">Sedang menangani pekerjaan di lokasi lain</textarea>
              </div>
              <div class="modal-footer border-top">
                <button type="button" class="btn btn-outline-custom btn-sm" data-bs-dismiss="modal">Batal</button>
                <button type="submit" id="btn-confirm-partner-reject" class="btn btn-danger btn-sm px-3 fw-semibold">
                  <span id="reject-spinner" class="spinner-border spinner-border-sm me-1 d-none"></span>
                  Konfirmasi Tolak
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', rejectHtml);

    document.getElementById('partner-reject-form').addEventListener('submit', async function(e) {
      e.preventDefault();
      const orderId = document.getElementById('reject-order-id-input').value;
      const reason = document.getElementById('reject-reason-input').value.trim();
      const btn = document.getElementById('btn-confirm-partner-reject');
      const sp = document.getElementById('reject-spinner');
      btn.disabled = true;
      sp.classList.remove('d-none');

      try {
        await ApiClient.post(`/partner/orders/${orderId}/reject`, { reason });
        const modal = bootstrap.Modal.getInstance(document.getElementById('partnerRejectModal'));
        if (modal) modal.hide();

        ApiClient.showToast('Pesanan Ditolak', 'Pesanan berhasil dikembalikan ke sistem.', 'info');
        if (document.getElementById('partner-dashboard-page')) await loadPartnerDashboard();
        if (document.getElementById('partner-orders-page')) await loadPartnerOrders();
        if (document.getElementById('partner-active-job-page')) window.location.href = 'orders.html';
      } catch (err) {
        ApiClient.showToast('Gagal Menolak', err.message, 'danger');
      } finally {
        btn.disabled = false;
        sp.classList.add('d-none');
      }
    });
  }

  if (!document.getElementById('partnerCompleteJobModal')) {
    const completeHtml = `
      <div class="modal fade" id="partnerCompleteJobModal" tabindex="-1" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content card-custom border-0 shadow-lg">
            <div class="modal-header border-bottom">
              <h6 class="modal-title fw-bold text-dark">
                <i class="bi bi-patch-check-fill text-success me-2"></i>Selesaikan Pekerjaan
              </h6>
              <button type="button" class="btn-close shadow-none" data-bs-dismiss="modal" aria-label="Close"></button>
            </div>
            <form id="partner-complete-job-form">
              <div class="modal-body p-4">
                <input type="hidden" id="complete-order-id-input">
                <div class="mb-3">
                  <label for="complete-note-input" class="form-label small fw-semibold text-dark">Catatan Hasil Pengerjaan</label>
                  <textarea id="complete-note-input" class="form-control" rows="3" placeholder="Contoh: AC sudah dicuci bersih, tekanan freon normal, suhu dingin kembali." required>Perbaikan telah selesai dilakukan dan berfungsi normal.</textarea>
                </div>
                <div class="mb-3">
                  <label for="complete-price-input" class="form-label small fw-semibold text-dark">Total Biaya Akhir (Rp) <span class="text-muted fw-normal">(Opsional, kosongkan jika sesuai estimasi)</span></label>
                  <input type="number" id="complete-price-input" class="form-control" min="0" placeholder="Contoh: 150000">
                </div>
                <div class="mb-2">
                  <label for="complete-photo-input" class="form-label small fw-semibold text-dark">Foto Bukti Selesai (Opsional)</label>
                  <input type="file" id="complete-photo-input" class="form-control form-control-sm" accept="image/*">
                </div>
              </div>
              <div class="modal-footer border-top">
                <button type="button" class="btn btn-outline-custom btn-sm" data-bs-dismiss="modal">Batal</button>
                <button type="submit" id="btn-confirm-complete-job" class="btn btn-success btn-sm px-3 fw-semibold">
                  <span id="complete-spinner" class="spinner-border spinner-border-sm me-1 d-none"></span>
                  Tandai Selesai
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', completeHtml);

    document.getElementById('partner-complete-job-form').addEventListener('submit', async function(e) {
      e.preventDefault();
      const orderId = document.getElementById('complete-order-id-input').value;
      const note = document.getElementById('complete-note-input').value.trim();
      const priceVal = document.getElementById('complete-price-input').value.trim();
      const photoInput = document.getElementById('complete-photo-input');

      const btn = document.getElementById('btn-confirm-complete-job');
      const sp = document.getElementById('complete-spinner');
      btn.disabled = true;
      sp.classList.remove('d-none');

      try {
        const fd = new FormData();
        fd.append('_method', 'PATCH');
        fd.append('status', 'completed');
        if (note) fd.append('note', note);
        if (priceVal && !isNaN(priceVal)) fd.append('final_price', parseFloat(priceVal));
        if (photoInput?.files?.[0]) {
          fd.append('photo', photoInput.files[0]);
          fd.append('photo_type', 'after_work');
        }

        // Laravel accepts POST with _method=PATCH cleanly for multipart FormData
        await ApiClient.post(`/partner/orders/${orderId}/status`, fd);

        const modal = bootstrap.Modal.getInstance(document.getElementById('partnerCompleteJobModal'));
        if (modal) modal.hide();

        ApiClient.showToast('Pekerjaan Selesai!', 'Pekerjaan selesai dan saldo pendapatan simulasi telah diperbarui.', 'success', 3500);
        setTimeout(() => {
          window.location.href = 'earnings.html';
        }, 1200);
      } catch (err) {
        ApiClient.showToast('Gagal Menyelesaikan', err.message, 'danger');
      } finally {
        btn.disabled = false;
        sp.classList.add('d-none');
      }
    });
  }
}

/**
 * 1. Partner Dashboard
 */
async function loadPartnerDashboard() {
  try {
    const res = await ApiClient.get('/partner/dashboard');
    if (res.success && res.data) {
      const data = res.data;
      const stats = data.statistics || data.stats || {};
      const profile = data.profile || data.partner_profile || {};

      // Balance & Summary stats from real API
      const balEl = document.getElementById('partner-balance-stat');
      if (balEl) balEl.textContent = ApiClient.formatRupiah(profile.balance ?? stats.balance ?? stats.total_earnings ?? 0);

      const todayJobsEl = document.getElementById('partner-today-jobs-stat');
      if (todayJobsEl) todayJobsEl.textContent = stats.today_jobs_count ?? stats.active_jobs ?? 0;

      const completedEl = document.getElementById('partner-completed-jobs-stat');
      if (completedEl) completedEl.textContent = stats.completed_jobs ?? profile.completed_jobs ?? 0;

      const ratingEl = document.getElementById('partner-avg-rating-stat');
      if (ratingEl) ratingEl.textContent = Number(profile.average_rating || 0).toFixed(1);

      const activeCountEl = document.getElementById('partner-active-jobs-stat');
      if (activeCountEl) activeCountEl.textContent = stats.active_jobs ?? 0;

      if (profile.availability_status) {
        syncAvailabilityUI(profile.availability_status);
      }

      // Render Active Job card
      renderDashboardActiveJob(data.active_order || null);

      // Render Incoming Assigned Orders
      renderDashboardIncomingOrders(data.assigned_orders || []);

      // Render Recent Activity Summary
      renderDashboardRecentOrders(data.recent_orders || []);
    }
  } catch (err) {
    console.error('Failed loading partner dashboard:', err);
    ApiClient.showToast('Error', 'Gagal memuat data dashboard: ' + err.message, 'danger');
  }
}

function renderDashboardActiveJob(order) {
  const container = document.getElementById('active-job-container');
  if (!container) return;

  if (!order) {
    container.innerHTML = `
      <div class="card card-custom p-4 border-0 shadow-sm text-center">
        <div class="text-muted py-3">
          <i class="bi bi-clipboard-check fs-1 text-secondary opacity-50 d-block mb-2"></i>
          <h6 class="fw-bold text-dark">Tidak Ada Pekerjaan yang Sedang Berjalan</h6>
          <p class="small text-secondary mb-0">Pesanan yang Anda terima dan sedang dikerjakan akan tampil di sini.</p>
        </div>
      </div>
    `;
    return;
  }

  const statusMap = {
    accepted: { label: 'Diterima - Siap Berangkat', badge: 'bg-primary' },
    on_the_way: { label: 'Dalam Perjalanan ke Lokasi', badge: 'bg-info text-dark' },
    arrived: { label: 'Tiba di Lokasi Pelanggan', badge: 'bg-warning text-dark' },
    in_progress: { label: 'Sedang Dikerjakan', badge: 'bg-success' },
    awaiting_customer_confirmation: { label: 'Menunggu Konfirmasi Pelanggan', badge: 'bg-success' }
  };
  const st = statusMap[order.status] || { label: order.status, badge: 'bg-secondary' };

  container.innerHTML = `
    <div class="card card-custom border-primary border-2 shadow-sm p-4">
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <span class="badge ${st.badge} px-3 py-1.5 rounded-pill small">${st.label}</span>
        <span class="text-muted small font-monospace">#${order.order_number}</span>
      </div>
      <h5 class="fw-bold text-dark mb-1">${order.service?.name || 'Layanan Perbaikan'}</h5>
      <p class="text-secondary small mb-3"><i class="bi bi-geo-alt-fill text-danger me-1"></i>${order.address_text || '-'}</p>
      
      <div class="d-flex align-items-center justify-content-between p-3 bg-light rounded-3 mb-3">
        <div>
          <span class="d-block text-muted small">Pelanggan</span>
          <strong class="text-dark">${order.customer?.name || 'Pelanggan'}</strong>
        </div>
        <div>
          <span class="d-block text-muted small text-end">Est. Pendapatan Bersih</span>
          <strong class="text-success">${ApiClient.formatRupiah(order.partner_earning || order.final_price || order.total_estimate)}</strong>
        </div>
      </div>

      <div class="d-flex gap-2">
        <a href="active-job.html?id=${order.id}" class="btn btn-primary-custom flex-grow-1 py-2 fw-semibold">
          <i class="bi bi-arrow-right-circle me-1"></i> Buka Pekerjaan Aktif
        </a>
        ${order.customer?.phone ? `
          <a href="https://wa.me/${order.customer.phone.replace(/^0/, '62')}" target="_blank" class="btn btn-success px-3" title="Chat WhatsApp Pelanggan">
            <i class="bi bi-whatsapp"></i>
          </a>
        ` : ''}
      </div>
    </div>
  `;
}

function renderDashboardIncomingOrders(orders) {
  const container = document.getElementById('incoming-orders-container');
  if (!container) return;

  if (!orders || orders.length === 0) {
    container.innerHTML = `
      <div class="text-center py-4 text-muted">
        <i class="bi bi-inbox fs-2 opacity-50 d-block mb-1"></i>
        <span class="small">Belum ada pesanan baru yang ditugaskan kepada Anda saat ini.</span>
      </div>
    `;
    return;
  }

  container.innerHTML = orders.map(order => `
    <div class="card card-custom border shadow-sm p-3 mb-3" id="order-card-${order.id}">
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
        <span class="badge bg-danger-subtle text-danger px-2.5 py-1 rounded-pill small fw-semibold">Pesanan Masuk</span>
        <span class="text-muted small">${ApiClient.formatDate(order.created_at, true)}</span>
      </div>
      <h6 class="fw-bold text-dark mb-1">${order.service?.name || 'Perbaikan'} <span class="text-muted fw-normal small">#${order.order_number}</span></h6>
      <p class="text-secondary small mb-1"><i class="bi bi-geo-alt me-1 text-primary"></i>${order.address_text || '-'}</p>
      <p class="text-muted small mb-2"><i class="bi bi-calendar-event me-1"></i>Jadwal: ${order.scheduled_at ? ApiClient.formatDate(order.scheduled_at, true) : 'Segera'}</p>
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 border-top pt-2 mt-2">
        <span class="fw-bold text-success">${ApiClient.formatRupiah(order.partner_earning || order.total_estimate)}</span>
        <div class="d-flex flex-wrap gap-2">
          <a href="active-job.html?id=${order.id}" class="btn btn-sm btn-outline-custom px-2.5">Detail</a>
          <button type="button" class="btn btn-sm btn-outline-danger px-2.5" onclick="partnerRejectOrder(${order.id})">Tolak</button>
          <button type="button" class="btn btn-sm btn-primary-custom px-3 fw-semibold" onclick="partnerAcceptOrder(${order.id})">Terima</button>
        </div>
      </div>
    </div>
  `).join('');
}

function renderDashboardRecentOrders(orders) {
  const container = document.getElementById('recent-activity-container');
  if (!container) return;

  if (!orders || orders.length === 0) {
    container.innerHTML = '<div class="text-center py-3 text-muted small">Belum ada riwayat aktivitas pekerjaan.</div>';
    return;
  }

  container.innerHTML = orders.map(o => `
    <div class="d-flex align-items-center justify-content-between py-2 border-bottom">
      <div class="min-w-0 pe-2">
        <div class="fw-semibold text-dark small text-truncate">${o.service?.name || 'Layanan'} <span class="text-muted font-monospace">#${o.order_number}</span></div>
        <div class="text-secondary small text-truncate">${o.customer?.name || '-'} &bull; ${ApiClient.formatDate(o.created_at)}</div>
      </div>
      <div class="text-end flex-shrink-0">
        <span class="badge bg-secondary-subtle text-secondary small mb-1">${o.status}</span>
        <div class="fw-bold text-success small">${ApiClient.formatRupiah(o.partner_earning || o.final_price || o.total_estimate)}</div>
      </div>
    </div>
  `).join('');
}

async function partnerAcceptOrder(orderId) {
  try {
    await ApiClient.post(`/partner/orders/${orderId}/accept`);
    ApiClient.showToast('Pekerjaan Diterima', 'Anda telah menerima pesanan ini. Mengarahkan ke Pekerjaan Aktif...', 'success', 2000);
    setTimeout(() => {
      window.location.href = `active-job.html?id=${orderId}`;
    }, 1000);
  } catch (err) {
    ApiClient.showToast('Gagal Menerima', err.message, 'danger');
  }
}

function partnerRejectOrder(orderId) {
  ensurePartnerModals();
  document.getElementById('reject-order-id-input').value = orderId;
  const modal = new bootstrap.Modal(document.getElementById('partnerRejectModal'));
  modal.show();
}

/**
 * 2. Partner Orders Page (Full List & Filter)
 */
async function loadPartnerOrders(statusFilter = '') {
  const container = document.getElementById('partner-orders-list');
  if (!container) return;

  container.innerHTML = `
    <div class="text-center py-5">
      <div class="spinner-border text-primary" role="status"></div>
      <p class="text-secondary small mt-2">Memuat daftar pesanan Anda...</p>
    </div>
  `;

  try {
    const params = statusFilter ? { status: statusFilter } : {};
    const res = await ApiClient.get('/partner/orders', params);
    const orders = res.data?.data || res.data || [];

    if (orders.length === 0) {
      container.innerHTML = `
        <div class="card card-custom p-5 text-center border-0 shadow-sm">
          <i class="bi bi-inbox fs-1 text-secondary opacity-50 mb-2"></i>
          <h6 class="fw-bold text-dark">Belum Ada Pesanan</h6>
          <p class="text-secondary small mb-0">Pesanan yang ditugaskan kepada Anda akan tampil pada halaman ini.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = orders.map(order => {
      let badgeClass = 'bg-secondary';
      let statusLabel = order.status;

      if (order.status === 'completed') { badgeClass = 'bg-success'; statusLabel = 'Selesai'; }
      else if (order.status === 'in_progress') { badgeClass = 'bg-primary'; statusLabel = 'Sedang Dikerjakan'; }
      else if (order.status === 'assigned') { badgeClass = 'bg-warning text-dark'; statusLabel = 'Pesanan Masuk'; }
      else if (order.status === 'accepted') { badgeClass = 'bg-info text-dark'; statusLabel = 'Diterima'; }
      else if (order.status === 'on_the_way') { badgeClass = 'bg-info text-dark'; statusLabel = 'Dalam Perjalanan'; }
      else if (order.status === 'arrived') { badgeClass = 'bg-warning text-dark'; statusLabel = 'Tiba di Lokasi'; }
      else if (order.status === 'awaiting_customer_confirmation') { badgeClass = 'bg-success'; statusLabel = 'Menunggu Konfirmasi'; }
      else if (order.status === 'cancelled') { badgeClass = 'bg-danger'; statusLabel = 'Dibatalkan'; }

      return `
        <div class="card card-custom border shadow-sm p-4 mb-3">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 border-bottom pb-2 mb-3">
            <div>
              <span class="badge ${badgeClass} small px-3 py-1.5 rounded-pill me-2">${statusLabel}</span>
              <strong class="text-dark small font-monospace">#${order.order_number}</strong>
            </div>
            <span class="text-muted small">${ApiClient.formatDate(order.created_at, true)}</span>
          </div>

          <div class="row align-items-center g-3">
            <div class="col-md-7">
              <h5 class="fw-bold text-dark mb-1">${order.service?.name || 'Layanan Perbaikan'}</h5>
              <p class="text-secondary small mb-1"><i class="bi bi-geo-alt-fill text-danger me-1"></i>${order.address_text || '-'}</p>
              <p class="text-secondary small mb-1"><i class="bi bi-calendar-event text-primary me-1"></i>Jadwal: ${order.scheduled_at ? ApiClient.formatDate(order.scheduled_at, true) : 'Segera'}</p>
              <p class="text-muted small mb-0"><i class="bi bi-person-fill me-1"></i>Pelanggan: <strong>${order.customer?.name || '-'}</strong> (${order.customer?.phone || '-'})</p>
            </div>
            <div class="col-md-5 text-md-end">
              <span class="d-block text-muted small">Est. Pendapatan Bersih</span>
              <h4 class="fw-bold text-success mb-2">${ApiClient.formatRupiah(order.partner_earning || order.final_price || order.total_estimate)}</h4>
              <div class="d-flex flex-wrap gap-2 justify-content-md-end">
                <a href="active-job.html?id=${order.id}" class="btn btn-sm btn-outline-custom px-3 fw-semibold">
                  <i class="bi bi-eye me-1"></i> Detail
                </a>
                ${order.status === 'assigned' ? `
                  <button type="button" class="btn btn-sm btn-outline-danger px-3" onclick="partnerRejectOrder(${order.id})">Tolak</button>
                  <button type="button" class="btn btn-sm btn-primary-custom px-3 fw-semibold" onclick="partnerAcceptOrder(${order.id})">Terima</button>
                ` : ''}
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');
  } catch (err) {
    container.innerHTML = `<div class="alert alert-danger">Gagal memuat pesanan: ${err.message}</div>`;
  }
}

/**
 * 3. Partner Active Job Execution
 */
async function loadPartnerActiveJob() {
  const container = document.getElementById('active-job-detail-card');
  if (!container) return;

  const urlParams = new URLSearchParams(window.location.search);
  const orderId = urlParams.get('id');

  try {
    let order = null;
    if (orderId) {
      const res = await ApiClient.get(`/partner/orders/${orderId}`);
      order = res.data;
    } else {
      const res = await ApiClient.get('/partner/dashboard');
      order = res.data?.active_order || res.data?.assigned_orders?.[0] || null;
    }

    if (!order) {
      container.innerHTML = `
        <div class="card card-custom p-5 text-center border-0 shadow-sm">
          <i class="bi bi-check2-circle fs-1 text-success mb-2"></i>
          <h5 class="fw-bold text-dark">Tidak Ada Pekerjaan Aktif</h5>
          <p class="text-secondary small mb-3">Silakan periksa halaman Pesanan Masuk untuk menerima pekerjaan baru.</p>
          <a href="orders.html" class="btn btn-primary-custom btn-sm px-4 mx-auto">Lihat Daftar Pesanan</a>
        </div>
      `;
      return;
    }

    renderActiveJobWorkspace(order);
  } catch (err) {
    container.innerHTML = `<div class="alert alert-danger">Gagal memuat pekerjaan: ${err.message}</div>`;
  }
}

function renderActiveJobWorkspace(order) {
  const container = document.getElementById('active-job-detail-card');
  if (!container) return;

  const steps = [
    { key: 'accepted', title: 'Diterima', icon: 'bi-check2' },
    { key: 'on_the_way', title: 'Menuju Lokasi', icon: 'bi-truck' },
    { key: 'arrived', title: 'Tiba', icon: 'bi-geo-alt' },
    { key: 'in_progress', title: 'Dikerjakan', icon: 'bi-tools' },
    { key: 'completed', title: 'Selesai', icon: 'bi-patch-check' }
  ];

  let currentIdx = steps.findIndex(s => s.key === order.status);
  if (order.status === 'awaiting_customer_confirmation') currentIdx = 3;

  let nextActionBtn = '';
  if (order.status === 'assigned') {
    nextActionBtn = `
      <div class="d-flex flex-wrap gap-2">
        <button type="button" class="btn btn-primary-custom btn-lg flex-grow-1 fw-bold py-3 shadow" onclick="partnerAcceptOrder(${order.id})">
          <i class="bi bi-check-lg me-2"></i>Terima Pekerjaan Ini
        </button>
        <button type="button" class="btn btn-outline-danger btn-lg fw-bold py-3 px-4" onclick="partnerRejectOrder(${order.id})">
          <i class="bi bi-x-lg me-1"></i>Tolak
        </button>
      </div>
    `;
  } else if (order.status === 'accepted') {
    nextActionBtn = `<button type="button" class="btn btn-primary-custom btn-lg w-100 fw-bold py-3 shadow" onclick="updateJobStatus(${order.id}, 'on_the_way')"><i class="bi bi-truck me-2"></i>Berangkat Menuju Lokasi</button>`;
  } else if (order.status === 'on_the_way') {
    nextActionBtn = `<button type="button" class="btn btn-warning btn-lg w-100 fw-bold py-3 shadow text-dark" onclick="updateJobStatus(${order.id}, 'arrived')"><i class="bi bi-geo-alt-fill me-2"></i>Saya Sudah Tiba di Lokasi</button>`;
  } else if (order.status === 'arrived') {
    nextActionBtn = `<button type="button" class="btn btn-primary-custom btn-lg w-100 fw-bold py-3 shadow" onclick="updateJobStatus(${order.id}, 'in_progress')"><i class="bi bi-play-circle-fill me-2"></i>Mulai Pengerjaan Service</button>`;
  } else if (order.status === 'in_progress' || order.status === 'awaiting_customer_confirmation') {
    nextActionBtn = `<button type="button" class="btn btn-success btn-lg w-100 fw-bold py-3 shadow" onclick="completeJobModal(${order.id})"><i class="bi bi-check2-circle me-2"></i>Selesaikan Pekerjaan</button>`;
  } else if (order.status === 'completed') {
    nextActionBtn = `<div class="alert alert-success text-center fw-bold mb-0 py-3"><i class="bi bi-check-circle-fill me-2"></i>Pekerjaan Ini Telah Selesai Ditangani</div>`;
  } else if (order.status === 'cancelled') {
    nextActionBtn = `<div class="alert alert-danger text-center fw-bold mb-0 py-3"><i class="bi bi-x-circle-fill me-2"></i>Pesanan Dibatalkan: ${order.cancellation_reason || '-'}</div>`;
  }

  container.innerHTML = `
    <div class="card card-custom border-0 shadow-sm p-4 mb-4">
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 border-bottom pb-3 mb-3">
        <div>
          <span class="badge bg-primary-subtle text-primary px-3 py-1 rounded-pill small fw-semibold">Status: ${order.status}</span>
          <h4 class="fw-bold text-dark mt-1 mb-0">${order.service?.name || 'Layanan Perbaikan'}</h4>
        </div>
        <div class="text-md-end">
          <span class="d-block text-muted small">No. Pesanan:</span>
          <strong class="fs-6 text-dark font-monospace">#${order.order_number}</strong>
        </div>
      </div>

      <!-- Stepper -->
      <div class="stepper-horizontal mb-4 py-2 overflow-x-auto">
        <div class="d-flex justify-content-between position-relative" style="min-width: 300px;">
          ${steps.map((st, i) => {
            const isDone = currentIdx >= 0 && i <= currentIdx;
            const isCurrent = i === currentIdx;
            return `
              <div class="text-center flex-fill position-relative px-1">
                <div class="rounded-circle mx-auto d-flex align-items-center justify-content-center shadow-sm ${isCurrent ? 'bg-primary text-white border border-4 border-primary-subtle' : (isDone ? 'bg-success text-white' : 'bg-light text-muted border')}" style="width: 36px; height: 36px;">
                  <i class="bi ${st.icon}"></i>
                </div>
                <span class="d-block small mt-1 ${isCurrent ? 'fw-bold text-primary' : (isDone ? 'fw-semibold text-dark' : 'text-muted')}" style="font-size: 0.72rem;">${st.title}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <!-- Next Step Action -->
      <div class="mb-4">${nextActionBtn}</div>

      <!-- Customer & Location Info -->
      <div class="row g-3">
        <div class="col-md-6">
          <div class="p-3 bg-light rounded-3 h-100 border">
            <span class="text-muted small fw-semibold text-uppercase d-block mb-2">Informasi Pelanggan</span>
            <h6 class="fw-bold text-dark mb-1">${order.customer?.name || 'Pelanggan'}</h6>
            <p class="text-secondary small mb-2"><i class="bi bi-telephone me-1 text-primary"></i>${order.customer?.phone || '-'}</p>
            ${order.customer?.phone ? `
              <div class="d-flex flex-wrap gap-2">
                <a href="tel:${order.customer.phone}" class="btn btn-outline-custom btn-sm flex-fill">
                  <i class="bi bi-telephone-fill me-1"></i> Telepon
                </a>
                <a href="https://wa.me/${order.customer.phone.replace(/^0/, '62')}" target="_blank" class="btn btn-success btn-sm flex-fill">
                  <i class="bi bi-whatsapp me-1"></i> WhatsApp
                </a>
              </div>
            ` : ''}
          </div>
        </div>

        <div class="col-md-6">
          <div class="p-3 bg-light rounded-3 h-100 border">
            <span class="text-muted small fw-semibold text-uppercase d-block mb-2">Lokasi & Jadwal</span>
            <p class="text-dark small mb-1"><i class="bi bi-geo-alt-fill text-danger me-1"></i>${order.address_text || '-'}</p>
            <span class="d-block text-muted small mb-1">Patokan: ${order.landmark || '-'}</span>
            <span class="d-block text-primary small fw-semibold"><i class="bi bi-calendar-event me-1"></i>Jadwal: ${order.scheduled_at ? ApiClient.formatDate(order.scheduled_at, true) : 'Segera'}</span>
          </div>
        </div>
      </div>

      <div class="mt-3 p-3 bg-light rounded-3 border">
        <span class="text-muted small fw-semibold text-uppercase d-block mb-1">Deskripsi Kerusakan & Pendapatan</span>
        <p class="text-dark small mb-2">${order.problem_description || 'Tidak ada rincian kendala.'}</p>
        <div class="d-flex flex-wrap justify-content-between align-items-center pt-2 border-top small">
          <span class="text-secondary">Estimasi Pendapatan Bersih Mitra:</span>
          <strong class="text-success fs-6">${ApiClient.formatRupiah(order.partner_earning || order.final_price || order.total_estimate)}</strong>
        </div>
      </div>
    </div>
  `;
}

async function updateJobStatus(orderId, nextStatus) {
  try {
    await ApiClient.patch(`/partner/orders/${orderId}/status`, { status: nextStatus });
    ApiClient.showToast('Status Diperbarui', `Status pekerjaan berhasil diubah menjadi ${nextStatus}.`, 'success');
    await loadPartnerActiveJob();
  } catch (err) {
    ApiClient.showToast('Gagal Ubah Status', err.message, 'danger');
  }
}

function completeJobModal(orderId) {
  ensurePartnerModals();
  document.getElementById('complete-order-id-input').value = orderId;
  const modal = new bootstrap.Modal(document.getElementById('partnerCompleteJobModal'));
  modal.show();
}

/**
 * 4. Partner Earnings Page
 */
async function loadPartnerEarnings(period = 'all') {
  const container = document.getElementById('partner-earnings-history');
  if (!container) return;

  container.innerHTML = `
    <div class="text-center py-4">
      <div class="spinner-border spinner-border-sm text-primary me-2"></div>
      <span class="text-secondary small">Memuat rincian pendapatan dari server...</span>
    </div>
  `;

  try {
    const res = await ApiClient.get('/partner/earnings', { period });
    const data = res.data || {};

    const todayEl = document.getElementById('earning-today-stat');
    const monthEl = document.getElementById('earning-month-stat');
    const totalEl = document.getElementById('earning-total-stat');
    const balEl = document.getElementById('earning-balance-stat');

    if (todayEl) todayEl.textContent = ApiClient.formatRupiah(data.today_earnings || 0);
    if (monthEl) monthEl.textContent = ApiClient.formatRupiah(data.month_earnings || 0);
    if (totalEl) totalEl.textContent = ApiClient.formatRupiah(data.total_earnings || 0);
    if (balEl) balEl.textContent = ApiClient.formatRupiah(data.balance || 0);

    const items = data.history?.data || data.history || [];
    if (!Array.isArray(items) || items.length === 0) {
      container.innerHTML = `
        <div class="text-center py-4 text-muted">
          <i class="bi bi-wallet2 fs-1 opacity-50 d-block mb-2"></i>
          <h6 class="fw-bold text-dark">Belum Ada Transaksi Pendapatan</h6>
          <p class="small mb-0">Pendapatan simulasi otomatis tercatat saat Anda menyelesaikan pekerjaan pelanggan.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="table-responsive">
        <table class="table align-middle mb-0">
          <thead>
            <tr>
              <th>Order</th>
              <th>Layanan</th>
              <th>Tanggal Selesai</th>
              <th class="text-end">Nominal Kotor</th>
              <th class="text-end">Komisi</th>
              <th class="text-end">Pendapatan Bersih</th>
            </tr>
          </thead>
          <tbody>
            ${items.map(item => `
              <tr>
                <td><strong class="font-monospace small text-dark">#${item.order?.order_number || item.order_id}</strong></td>
                <td><span class="small text-secondary">${item.order?.service?.name || item.description || 'Jasa Perbaikan'}</span></td>
                <td><span class="small text-muted">${ApiClient.formatDate(item.created_at, true)}</span></td>
                <td class="text-end small text-secondary">${ApiClient.formatRupiah(item.amount)}</td>
                <td class="text-end small text-danger">-${ApiClient.formatRupiah(item.platform_commission)}</td>
                <td class="text-end fw-bold text-success">${ApiClient.formatRupiah(item.net_amount)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  } catch (err) {
    container.innerHTML = `<div class="alert alert-danger small">${err.message}</div>`;
  }
}

/**
 * 5. Partner Profile & Settings Page
 */
async function initPartnerProfilePage() {
  await loadPartnerProfileForm();

  const profileForm = document.getElementById('partner-profile-form');
  if (profileForm) {
    profileForm.addEventListener('submit', savePartnerProfile);
  }

  const passwordForm = document.getElementById('partner-password-form');
  if (passwordForm) {
    passwordForm.addEventListener('submit', savePartnerPassword);
  }

  const availSelect = document.getElementById('partner-availability-select');
  if (availSelect) {
    availSelect.addEventListener('change', function() {
      updatePartnerAvailability(this.value);
    });
  }
}

async function loadPartnerProfileForm() {
  try {
    const [profRes, catRes] = await Promise.all([
      ApiClient.get('/partner/profile'),
      ApiClient.get('/categories')
    ]);

    const user = profRes.data?.data || profRes.data;
    const categories = catRes.data || [];
    const profile = user.partner_profile || {};
    const primaryAddr = user.addresses?.find(a => a.is_primary) || user.addresses?.[0] || {};

    Auth.setUser(user);
    updatePartnerSidebarProfile(user);

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v ?? '';
    };

    setVal('partner-name-input', user.name);
    setVal('partner-phone-input', user.phone);
    setVal('partner-email-input', user.email);
    setVal('partner-exp-input', profile.years_experience || 0);
    setVal('partner-desc-input', profile.description || '');
    setVal('partner-city-input', primaryAddr.city || '');
    setVal('partner-district-input', primaryAddr.district || '');
    setVal('partner-address-input', primaryAddr.address || '');
    syncAvailabilityUI(profile.availability_status || 'online');

    const verifBadge = document.getElementById('partner-verification-badge');
    if (verifBadge) {
      const vs = profile.verification_status || 'pending';
      verifBadge.textContent = vs === 'verified' ? 'Terverifikasi' : (vs === 'rejected' ? 'Ditolak' : 'Menunggu Verifikasi');
      verifBadge.className = `badge ${vs === 'verified' ? 'bg-success-subtle text-success' : (vs === 'rejected' ? 'bg-danger-subtle text-danger' : 'bg-warning-subtle text-warning')} small px-3 py-1`;
    }

    const skillsBox = document.getElementById('partner-skills-checkboxes');
    if (skillsBox) {
      const ownedCatIds = (profile.skills || []).map(s => Number(s.category_id));
      skillsBox.innerHTML = categories.map(c => `
        <div class="col-6 col-sm-4">
          <div class="form-check">
            <input class="form-check-input" type="checkbox" name="partner_categories" value="${c.id}" id="p-cat-${c.id}" ${ownedCatIds.includes(Number(c.id)) ? 'checked' : ''}>
            <label class="form-check-label small text-dark" for="p-cat-${c.id}">${c.name}</label>
          </div>
        </div>
      `).join('');
    }
  } catch (err) {
    ApiClient.showToast('Gagal Memuat Profil', err.message, 'danger');
  }
}

async function savePartnerProfile(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-save-partner-profile');
  const original = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Menyimpan...';

  try {
    const selectedCats = Array.from(document.querySelectorAll('input[name="partner_categories"]:checked'))
      .map(cb => parseInt(cb.value, 10));

    const payload = {
      name: document.getElementById('partner-name-input').value.trim(),
      phone: document.getElementById('partner-phone-input').value.trim(),
      years_experience: parseInt(document.getElementById('partner-exp-input').value, 10) || 0,
      description: document.getElementById('partner-desc-input').value.trim(),
      city: document.getElementById('partner-city-input').value.trim(),
      district: document.getElementById('partner-district-input').value.trim(),
      address: document.getElementById('partner-address-input').value.trim(),
      availability_status: document.getElementById('partner-availability-select')?.value || 'online',
      category_ids: selectedCats
    };

    const res = await ApiClient.post('/partner/profile', payload);
    const updatedUser = res.data?.data || res.data;
    if (updatedUser && updatedUser.id) {
      Auth.setUser(updatedUser);
      updatePartnerSidebarProfile(updatedUser);
    }

    ApiClient.showToast('Profil Mitra Disimpan', 'Data pribadi, area layanan, dan keahlian berhasil diperbarui ke database.', 'success', 3500);
  } catch (err) {
    ApiClient.showToast('Gagal Menyimpan', err.message, 'danger');
  } finally {
    btn.disabled = false;
    btn.innerHTML = original;
  }
}

async function savePartnerPassword(e) {
  e.preventDefault();
  const currentPassword = document.getElementById('partner-current-password').value;
  const newPassword = document.getElementById('partner-new-password').value;
  const confirmPassword = document.getElementById('partner-confirm-password').value;

  if (newPassword.length < 8) {
    ApiClient.showToast('Password Lemah', 'Kata sandi baru minimal 8 karakter.', 'warning');
    return;
  }
  if (newPassword !== confirmPassword) {
    ApiClient.showToast('Konfirmasi Salah', 'Kata sandi baru dan konfirmasi tidak cocok.', 'warning');
    return;
  }

  const btn = document.getElementById('btn-save-partner-password');
  const orig = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Memperbarui...';

  try {
    await ApiClient.put('/auth/profile', {
      current_password: currentPassword,
      new_password: newPassword,
      new_password_confirmation: confirmPassword
    });
    e.target.reset();
    ApiClient.showToast('Kata Sandi Diubah', 'Kata sandi akun mitra berhasil diperbarui.', 'success');
  } catch (err) {
    ApiClient.showToast('Gagal Ubah Password', err.message, 'danger');
  } finally {
    btn.disabled = false;
    btn.innerHTML = orig;
  }
}

window.partnerAcceptOrder = partnerAcceptOrder;
window.partnerRejectOrder = partnerRejectOrder;
window.updateJobStatus = updateJobStatus;
window.completeJobModal = completeJobModal;
window.loadPartnerOrders = loadPartnerOrders;
window.loadPartnerEarnings = loadPartnerEarnings;
