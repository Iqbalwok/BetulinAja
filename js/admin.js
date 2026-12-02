/**
 * BetulinAja — Admin Portal Script
 * Handles real platform analytics, Chart.js graphs, all-orders management,
 * partner manual force-assignment, partner verification approvals/rejections,
 * user moderation (filter/activate/suspend), and categories/services management.
 */

let ordersChartInstance = null;
let categoryChartInstance = null;
let allTechniciansCache = [];
let adminCategoriesCache = [];

document.addEventListener('DOMContentLoaded', function() {
  const isDashboard = document.getElementById('admin-dashboard-page');
  const isOrders = document.getElementById('admin-orders-page');

  if (isDashboard || isOrders) {
    if (!Auth.requireAuth(['admin'])) return;
  }

  if (isDashboard) {
    loadAdminDashboard();
    loadPendingVerifications();
    loadAdminUsers();
    loadAdminServicesAndCategories();
  }

  if (isOrders) {
    loadAdminOrders();
  }
});

function ensureAdminModals() {
  if (!document.getElementById('adminRejectPartnerModal')) {
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal fade" id="adminRejectPartnerModal" tabindex="-1" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content card-custom border-0 shadow-lg">
            <div class="modal-header border-bottom">
              <h6 class="modal-title fw-bold text-dark"><i class="bi bi-x-circle text-danger me-2"></i>Tolak Verifikasi Mitra</h6>
              <button type="button" class="btn-close shadow-none" data-bs-dismiss="modal"></button>
            </div>
            <form id="admin-reject-partner-form">
              <div class="modal-body p-4">
                <input type="hidden" id="admin-reject-partner-id">
                <label class="form-label small fw-semibold text-dark">Alasan / Catatan Penolakan (Min. 5 karakter)</label>
                <textarea id="admin-reject-partner-note" class="form-control" rows="3" minlength="5" required>Dokumen identitas atau sertifikat keahlian kurang lengkap.</textarea>
              </div>
              <div class="modal-footer border-top">
                <button type="button" class="btn btn-outline-custom btn-sm" data-bs-dismiss="modal">Batal</button>
                <button type="submit" id="btn-confirm-admin-reject" class="btn btn-danger btn-sm px-3 fw-semibold">Tolak Mitra</button>
              </div>
            </form>
          </div>
        </div>
      </div>
    `);

    document.getElementById('admin-reject-partner-form').addEventListener('submit', async function(e) {
      e.preventDefault();
      const partnerId = document.getElementById('admin-reject-partner-id').value;
      const note = document.getElementById('admin-reject-partner-note').value.trim();
      const btn = document.getElementById('btn-confirm-admin-reject');
      btn.disabled = true;

      try {
        await ApiClient.post(`/admin/partners/${partnerId}/reject`, { note });
        bootstrap.Modal.getInstance(document.getElementById('adminRejectPartnerModal'))?.hide();
        ApiClient.showToast('Mitra Ditolak', 'Permohonan mitra telah ditolak.', 'info');
        loadPendingVerifications();
        loadAdminDashboard();
      } catch (err) {
        ApiClient.showToast('Gagal Menolak', err.message, 'danger');
      } finally {
        btn.disabled = false;
      }
    });
  }

  if (!document.getElementById('adminCancelOrderModal')) {
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal fade" id="adminCancelOrderModal" tabindex="-1" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content card-custom border-0 shadow-lg">
            <div class="modal-header border-bottom">
              <h6 class="modal-title fw-bold text-dark"><i class="bi bi-x-octagon text-danger me-2"></i>Batalkan Pesanan (Admin)</h6>
              <button type="button" class="btn-close shadow-none" data-bs-dismiss="modal"></button>
            </div>
            <form id="admin-cancel-order-form">
              <div class="modal-body p-4">
                <input type="hidden" id="admin-cancel-order-id">
                <label class="form-label small fw-semibold text-dark">Alasan Pembatalan</label>
                <textarea id="admin-cancel-order-reason" class="form-control" rows="3" minlength="3" required>Dibatalkan oleh admin karena kendala operasional.</textarea>
              </div>
              <div class="modal-footer border-top">
                <button type="button" class="btn btn-outline-custom btn-sm" data-bs-dismiss="modal">Kembali</button>
                <button type="submit" id="btn-confirm-admin-cancel" class="btn btn-danger btn-sm px-3 fw-semibold">Batalkan Pesanan</button>
              </div>
            </form>
          </div>
        </div>
      </div>
    `);

    document.getElementById('admin-cancel-order-form').addEventListener('submit', async function(e) {
      e.preventDefault();
      const orderId = document.getElementById('admin-cancel-order-id').value;
      const reason = document.getElementById('admin-cancel-order-reason').value.trim();
      const btn = document.getElementById('btn-confirm-admin-cancel');
      btn.disabled = true;

      try {
        await ApiClient.post(`/admin/orders/${orderId}/cancel`, {
          cancellation_reason: reason
        });
        bootstrap.Modal.getInstance(document.getElementById('adminCancelOrderModal'))?.hide();
        ApiClient.showToast('Pesanan Dibatalkan', 'Pesanan berhasil dibatalkan oleh admin.', 'success');
        loadAdminOrders(document.getElementById('admin-status-filter')?.value || '');
      } catch (err) {
        ApiClient.showToast('Gagal Membatalkan', err.message, 'danger');
      } finally {
        btn.disabled = false;
      }
    });
  }
}

/**
 * 1. Admin Dashboard
 */
async function loadAdminDashboard() {
  try {
    const res = await ApiClient.get('/admin/dashboard');
    if (res.success && res.data) {
      const data = res.data;
      const users = data.users || {};
      const orders = data.orders || {};
      const financials = data.financials || {};

      const setTxt = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
      };

      setTxt('admin-total-orders-stat', orders.total ?? 0);
      setTxt('admin-active-orders-stat', orders.active ?? 0);
      setTxt('admin-total-revenue-stat', ApiClient.formatRupiah(financials.gross_revenue || 0));
      setTxt('admin-total-commission-stat', ApiClient.formatRupiah(financials.platform_commission || 0));
      setTxt('admin-partners-count-stat', users.verified_partners ?? users.partners ?? 0);
      setTxt('admin-customers-count-stat', users.customers ?? 0);

      renderAdminRecentOrders(data.recent_orders || []);
      renderAdminCharts(data.orders_last_7_days || [], data.category_distribution || []);
    }
  } catch (err) {
    console.error('Failed loading admin dashboard:', err);
    ApiClient.showToast('Gagal Memuat Data', err.message, 'danger');
  }
}

function renderAdminCharts(trendData, categoryData) {
  if (typeof Chart === 'undefined') return;

  const ordersCanvas = document.getElementById('adminOrdersChart');
  if (ordersCanvas && Array.isArray(trendData) && trendData.length > 0) {
    if (ordersChartInstance) ordersChartInstance.destroy();
    ordersChartInstance = new Chart(ordersCanvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: trendData.map(d => d.date),
        datasets: [
          {
            label: 'Pesanan Aktif / Sukses',
            data: trendData.map(d => d.completed),
            borderColor: '#2563EB',
            backgroundColor: 'rgba(37, 99, 235, 0.15)',
            tension: 0.35,
            fill: true
          },
          {
            label: 'Dibatalkan',
            data: trendData.map(d => d.cancelled),
            borderColor: '#EF4444',
            backgroundColor: 'rgba(239, 68, 68, 0.1)',
            tension: 0.35,
            fill: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom' } },
        scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } }
      }
    });
  }

  const catCanvas = document.getElementById('adminCategoryChart');
  if (catCanvas && Array.isArray(categoryData) && categoryData.length > 0) {
    if (categoryChartInstance) categoryChartInstance.destroy();
    categoryChartInstance = new Chart(catCanvas.getContext('2d'), {
      type: 'doughnut',
      data: {
        labels: categoryData.map(c => c.name),
        datasets: [{
          data: categoryData.map(c => Math.max(0, Number(c.orders_count || 0))),
          backgroundColor: ['#2563EB', '#10B981', '#F59E0B', '#0EA5E9', '#8B5CF6', '#EC4899']
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom' } }
      }
    });
  }
}

function renderAdminRecentOrders(orders) {
  const tbody = document.getElementById('admin-recent-orders-table-body');
  if (!tbody) return;

  if (!orders || orders.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center py-4 text-muted small">Belum ada pesanan terbaru.</td></tr>`;
    return;
  }

  tbody.innerHTML = orders.map(order => {
    let badgeClass = 'bg-secondary';
    if (order.status === 'completed') badgeClass = 'bg-success';
    else if (order.status === 'in_progress') badgeClass = 'bg-primary';
    else if (order.status === 'searching_technician' || order.status === 'pending') badgeClass = 'bg-warning text-dark';
    else if (order.status === 'assigned' || order.status === 'accepted') badgeClass = 'bg-info text-dark';
    else if (order.status === 'cancelled') badgeClass = 'bg-danger';

    return `
      <tr>
        <td>
          <a href="orders.html?search=${encodeURIComponent(order.order_number)}" class="fw-bold text-primary small text-decoration-none font-monospace">
            #${order.order_number}
          </a>
        </td>
        <td>
          <span class="d-block fw-semibold text-dark small">${order.customer?.name || '-'}</span>
          <span class="text-muted" style="font-size: 0.72rem;">${order.customer?.phone || ''}</span>
        </td>
        <td><span class="small text-secondary">${order.service?.name || '-'}</span></td>
        <td>
          <span class="small ${order.partner ? 'text-primary fw-semibold' : 'text-muted fst-italic'}">
            ${order.partner?.name || 'Belum Ditugaskan'}
          </span>
        </td>
        <td><strong class="small text-success">${ApiClient.formatRupiah(order.final_price || order.total_estimate || 0)}</strong></td>
        <td><span class="badge ${badgeClass} small rounded-pill px-2.5 py-1">${order.status}</span></td>
      </tr>
    `;
  }).join('');
}

/**
 * 2. Partner Verification Approvals
 */
async function loadPendingVerifications() {
  const container = document.getElementById('admin-pending-partners-container');
  const badge = document.getElementById('pending-partners-badge');
  if (!container) return;

  container.innerHTML = `
    <div class="text-center py-3">
      <div class="spinner-border spinner-border-sm text-primary"></div>
      <span class="ms-2 small text-secondary">Memuat antrean verifikasi...</span>
    </div>
  `;

  try {
    const res = await ApiClient.get('/admin/partners/verification', { status: 'pending' });
    const rawData = res.data?.data || res.data || [];
    const partners = Array.isArray(rawData) ? rawData : [];

    if (badge) badge.textContent = `${partners.length} Menunggu`;

    if (partners.length === 0) {
      container.innerHTML = `
        <div class="text-center py-4 text-muted">
          <i class="bi bi-patch-check fs-2 text-success opacity-75 d-block mb-1"></i>
          <span class="small fw-semibold text-dark">Tidak Ada Antrean Verifikasi</span>
          <p class="text-secondary small mb-0" style="font-size: 0.75rem;">Semua calon mitra teknisi telah ditinjau.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = partners.map(p => {
      const skills = (p.partner_profile?.skills || []).map(s => s.category?.name).filter(Boolean).join(', ') || 'Teknisi Umum';
      return `
        <div class="border rounded-3 p-3 mb-3 bg-light" id="partner-verify-card-${p.id}">
          <div class="d-flex align-items-center justify-content-between mb-2">
            <div class="d-flex align-items-center gap-2 min-w-0">
              <div class="rounded-circle bg-primary-subtle text-primary fw-bold d-flex align-items-center justify-content-center flex-shrink-0" style="width: 32px; height: 32px; font-size: 0.8rem;">
                ${(p.name || 'T').substring(0, 2).toUpperCase()}
              </div>
              <div class="min-w-0">
                <h6 class="fw-bold text-dark mb-0 small text-truncate">${p.name}</h6>
                <span class="text-muted small d-block">${p.phone || '-'}</span>
              </div>
            </div>
            <span class="badge bg-warning text-dark small py-1 px-2 flex-shrink-0" style="font-size: 0.68rem;">Pending</span>
          </div>
          <p class="text-secondary small mb-2" style="font-size: 0.78rem;">
            <strong>Keahlian:</strong> ${skills}<br>
            <span class="text-muted">${p.partner_profile?.description || 'Pengajuan verifikasi mitra baru.'}</span>
          </p>
          <div class="d-flex gap-2 pt-2 border-top">
            <button type="button" class="btn btn-sm btn-outline-danger flex-fill py-1 small" onclick="rejectPartnerVerification(${p.id})">
              <i class="bi bi-x-circle me-1"></i> Tolak
            </button>
            <button type="button" class="btn btn-sm btn-success flex-fill py-1 small fw-semibold" onclick="approvePartnerVerification(${p.id})">
              <i class="bi bi-check-circle me-1"></i> Setujui
            </button>
          </div>
        </div>
      `;
    }).join('');
  } catch (err) {
    container.innerHTML = `<div class="alert alert-danger small p-2">${err.message}</div>`;
  }
}

async function approvePartnerVerification(partnerId) {
  try {
    await ApiClient.post(`/admin/partners/${partnerId}/verify`, { note: 'Dokumen dan keahlian telah disetujui admin.' });
    ApiClient.showToast('Mitra Disetujui', 'Mitra teknisi telah aktif dan dapat menerima pesanan.', 'success');
    loadPendingVerifications();
    loadAdminDashboard();
    loadAdminUsers();
  } catch (err) {
    ApiClient.showToast('Gagal Menyetujui', err.message, 'danger');
  }
}

function rejectPartnerVerification(partnerId) {
  ensureAdminModals();
  document.getElementById('admin-reject-partner-id').value = partnerId;
  new bootstrap.Modal(document.getElementById('adminRejectPartnerModal')).show();
}

/**
 * 3. User Moderation (Filter Role, Activate / Suspend)
 */
async function loadAdminUsers(roleFilter = '') {
  const tbody = document.getElementById('admin-users-table-body');
  if (!tbody) return;

  tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border spinner-border-sm text-primary me-2"></div> <span class="small text-secondary">Memuat daftar pengguna...</span></td></tr>`;

  try {
    const params = roleFilter ? { role: roleFilter } : {};
    const res = await ApiClient.get('/admin/users', params);
    const rawData = res.data?.data || res.data || [];
    const users = Array.isArray(rawData) ? rawData : [];

    if (users.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4 text-muted small">Tidak ada data pengguna.</td></tr>`;
      return;
    }

    tbody.innerHTML = users.slice(0, 25).map(u => {
      const isSuspended = u.status === 'suspended';
      const roleBadge = u.role === 'admin' ? 'bg-danger' : (u.role === 'partner' ? 'bg-success' : 'bg-primary');

      return `
        <tr>
          <td>
            <div class="d-flex align-items-center gap-2">
              <div class="rounded-circle bg-primary-subtle text-primary fw-bold d-flex align-items-center justify-content-center flex-shrink-0" style="width: 30px; height: 30px; font-size: 0.75rem;">
                ${(u.name || 'U').substring(0, 2).toUpperCase()}
              </div>
              <div>
                <strong class="d-block text-dark small">${u.name}</strong>
                <span class="text-muted" style="font-size: 0.72rem;">${u.email}</span>
              </div>
            </div>
          </td>
          <td><span class="small text-secondary">${u.phone || '-'}</span></td>
          <td><span class="badge ${roleBadge} small text-uppercase" style="font-size: 0.68rem;">${u.role}</span></td>
          <td>
            <span class="badge ${isSuspended ? 'bg-danger' : 'bg-success-subtle text-success'} small">
              ${u.status}
            </span>
          </td>
          <td class="text-end">
            ${u.role !== 'admin' ? `
              <button type="button" class="btn btn-sm ${isSuspended ? 'btn-outline-success' : 'btn-outline-danger'} py-1 px-2.5 small" onclick="toggleUserStatus(${u.id}, '${isSuspended ? 'active' : 'suspended'}')">
                ${isSuspended ? '<i class="bi bi-unlock me-1"></i>Aktifkan' : '<i class="bi bi-lock me-1"></i>Suspend'}
              </button>
            ` : '<span class="text-muted small fst-italic">Sistem</span>'}
          </td>
        </tr>
      `;
    }).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4 text-danger small">${err.message}</td></tr>`;
  }
}

async function toggleUserStatus(userId, newStatus) {
  try {
    await ApiClient.patch(`/admin/users/${userId}/status`, { status: newStatus });
    ApiClient.showToast('Status Diperbarui', `Akun pengguna berhasil diubah ke: ${newStatus.toUpperCase()}`, 'success');
    const roleSelect = document.getElementById('admin-user-role-filter');
    loadAdminUsers(roleSelect ? roleSelect.value : '');
  } catch (err) {
    ApiClient.showToast('Gagal Mengubah Status', err.message, 'danger');
  }
}

/**
 * 4. Admin Categories & Services Management
 */
async function loadAdminServicesAndCategories() {
  const srvTbody = document.getElementById('admin-services-table-body');
  const catSelect = document.getElementById('new-service-category-id');
  if (!srvTbody && !catSelect) return;

  try {
    const [catRes, srvRes] = await Promise.all([
      ApiClient.get('/categories'),
      ApiClient.get('/services')
    ]);
    adminCategoriesCache = catRes.data || [];
    const services = srvRes.data || [];

    if (catSelect) {
      catSelect.innerHTML = adminCategoriesCache.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
    }

    if (srvTbody) {
      if (services.length === 0) {
        srvTbody.innerHTML = '<tr><td colspan="4" class="text-center py-4 text-muted small">Belum ada layanan terdaftar.</td></tr>';
        return;
      }

      srvTbody.innerHTML = services.map(s => `
        <tr>
          <td><strong class="text-dark small">${s.name}</strong></td>
          <td><span class="badge bg-primary-subtle text-primary small">${s.category?.name || 'Umum'}</span></td>
          <td><strong class="text-success small">${ApiClient.formatRupiah(s.base_price)}</strong></td>
          <td class="text-end">
            <button type="button" class="btn btn-sm btn-outline-danger py-1 px-2" onclick="deleteAdminService(${s.id})" title="Hapus Layanan">
              <i class="bi bi-trash"></i>
            </button>
          </td>
        </tr>
      `).join('');
    }
  } catch (err) {
    if (srvTbody) srvTbody.innerHTML = `<tr><td colspan="4" class="text-center text-danger small py-3">${err.message}</td></tr>`;
  }
}

async function createAdminCategory(e) {
  e.preventDefault();
  const name = document.getElementById('new-category-name').value.trim();
  const desc = document.getElementById('new-category-desc').value.trim();
  if (!name) return;

  try {
    await ApiClient.post('/admin/categories', { name, description: desc });
    bootstrap.Modal.getInstance(document.getElementById('addCategoryModal'))?.hide();
    e.target.reset();
    ApiClient.showToast('Kategori Ditambahkan', `Kategori "${name}" berhasil disimpan.`, 'success');
    loadAdminServicesAndCategories();
  } catch (err) {
    ApiClient.showToast('Gagal Tambah Kategori', err.message, 'danger');
  }
}

async function createAdminService(e) {
  e.preventDefault();
  const categoryId = parseInt(document.getElementById('new-service-category-id').value, 10);
  const name = document.getElementById('new-service-name').value.trim();
  const basePrice = parseFloat(document.getElementById('new-service-price').value);
  const desc = document.getElementById('new-service-desc').value.trim();

  try {
    await ApiClient.post('/admin/services', {
      category_id: categoryId,
      name,
      base_price: basePrice,
      description: desc
    });
    bootstrap.Modal.getInstance(document.getElementById('addServiceModal'))?.hide();
    e.target.reset();
    ApiClient.showToast('Layanan Ditambahkan', `Layanan "${name}" berhasil disimpan.`, 'success');
    loadAdminServicesAndCategories();
  } catch (err) {
    ApiClient.showToast('Gagal Tambah Layanan', err.message, 'danger');
  }
}

async function deleteAdminService(serviceId) {
  try {
    await ApiClient.delete(`/admin/services/${serviceId}`);
    ApiClient.showToast('Layanan Dihapus', 'Layanan berhasil dihapus dari katalog.', 'info');
    loadAdminServicesAndCategories();
  } catch (err) {
    ApiClient.showToast('Gagal Hapus Layanan', err.message, 'danger');
  }
}

/**
 * 5. Admin All Orders Management
 */
async function loadAdminOrders(statusFilter = '') {
  const tbody = document.getElementById('admin-orders-table-body');
  if (!tbody) return;

  tbody.innerHTML = `<tr><td colspan="7" class="text-center py-5"><div class="spinner-border spinner-border-sm text-primary"></div> <span class="ms-2 small text-secondary">Memuat seluruh pesanan...</span></td></tr>`;

  try {
    const params = { per_page: 50 };
    if (statusFilter) params.status = statusFilter;

    const searchInput = document.getElementById('admin-table-search');
    const urlParams = new URLSearchParams(window.location.search);
    const searchVal = (searchInput?.value.trim()) || urlParams.get('search') || '';
    if (searchVal) params.search = searchVal;

    const res = await ApiClient.get('/admin/orders', params);
    const orders = res.data?.data || res.data || [];

    if (allTechniciansCache.length === 0) {
      try {
        const techRes = await ApiClient.get('/technicians?per_page=50');
        const rawT = techRes.data?.data || techRes.data || [];
        allTechniciansCache = Array.isArray(rawT) ? rawT : [];
      } catch (e) {}
    }

    if (orders.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center py-5 text-muted small"><i class="bi bi-inbox fs-3 d-block mb-1 opacity-50"></i>Tidak ada pesanan ditemukan.</td></tr>`;
      return;
    }

    tbody.innerHTML = orders.map(order => {
      let badgeClass = 'bg-secondary';
      if (order.status === 'completed') badgeClass = 'bg-success';
      else if (order.status === 'in_progress') badgeClass = 'bg-primary';
      else if (order.status === 'searching_technician' || order.status === 'pending') badgeClass = 'bg-warning text-dark';
      else if (order.status === 'assigned' || order.status === 'accepted') badgeClass = 'bg-info text-dark';
      else if (order.status === 'cancelled') badgeClass = 'bg-danger';

      const canAssign = ['pending', 'searching_technician', 'assigned'].includes(order.status);
      const canCancel = !['completed', 'cancelled'].includes(order.status);

      return `
        <tr>
          <td><strong class="text-dark small font-monospace">#${order.order_number}</strong></td>
          <td>
            <span class="d-block fw-semibold text-dark small">${order.customer?.name || '-'}</span>
            <span class="text-muted" style="font-size: 0.72rem;">${order.customer?.phone || ''}</span>
          </td>
          <td><span class="small text-secondary">${order.service?.name || '-'}</span></td>
          <td>
            <span class="small ${order.partner ? 'text-primary fw-semibold' : 'text-muted fst-italic'}">
              ${order.partner?.name || 'Belum Ditugaskan'}
            </span>
          </td>
          <td><strong class="text-success small">${ApiClient.formatRupiah(order.final_price || order.total_estimate)}</strong></td>
          <td><span class="badge ${badgeClass} small rounded-pill px-2.5 py-1">${order.status}</span></td>
          <td class="text-end">
            <div class="dropdown">
              <button class="btn btn-sm btn-outline-custom dropdown-toggle py-1 px-2.5" type="button" data-bs-toggle="dropdown">
                Aksi
              </button>
              <ul class="dropdown-menu dropdown-menu-end shadow-sm border-0 small">
                ${canAssign ? `<li><button type="button" class="dropdown-item py-1.5" onclick="openAssignModal(${order.id}, '${order.order_number}')"><i class="bi bi-person-plus text-primary me-2"></i>Tugaskan Teknisi</button></li>` : ''}
                ${canCancel ? `<li><button type="button" class="dropdown-item py-1.5 text-danger" onclick="adminCancelOrder(${order.id})"><i class="bi bi-x-circle me-2"></i>Batalkan Pesanan</button></li>` : ''}
                ${!canAssign && !canCancel ? '<li><span class="dropdown-item text-muted small">Pesanan Selesai / Ditutup</span></li>' : ''}
              </ul>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center py-4 text-danger small">${err.message}</td></tr>`;
  }
}

function openAssignModal(orderId, orderNumber) {
  const select = document.getElementById('assign-technician-select');
  const orderNumDisplay = document.getElementById('assign-order-number-display');
  const hiddenInput = document.getElementById('assign-order-id-input');

  if (orderNumDisplay) orderNumDisplay.textContent = `#${orderNumber}`;
  if (hiddenInput) hiddenInput.value = orderId;

  if (select) {
    select.innerHTML = '<option value="">-- Pilih Mitra Teknisi --</option>' +
      allTechniciansCache.map(t => {
        const spec = t.partner_profile?.skills?.map(s => s.category?.name).join(', ') || 'Teknisi';
        const avail = t.partner_profile?.availability_status || 'online';
        return `<option value="${t.id}">${t.name} — ${spec} [${avail.toUpperCase()}] (Rating: ${t.partner_profile?.average_rating || 4.9})</option>`;
      }).join('');
  }

  const modalEl = document.getElementById('assignTechnicianModal');
  if (modalEl) {
    new bootstrap.Modal(modalEl).show();
  }
}

async function submitAssignPartner(orderId, partnerId) {
  if (!partnerId) {
    ApiClient.showToast('Pilih Teknisi', 'Silakan pilih mitra teknisi terlebih dahulu.', 'warning');
    return;
  }

  try {
    await ApiClient.post(`/admin/orders/${orderId}/assign`, { partner_id: partnerId });
    ApiClient.showToast('Penugasan Berhasil', 'Mitra teknisi berhasil ditugaskan ke pesanan ini.', 'success');
    bootstrap.Modal.getInstance(document.getElementById('assignTechnicianModal'))?.hide();
    loadAdminOrders(document.getElementById('admin-status-filter')?.value || '');
  } catch (err) {
    ApiClient.showToast('Gagal Menugaskan', err.message, 'danger');
  }
}

function adminCancelOrder(orderId) {
  ensureAdminModals();
  document.getElementById('admin-cancel-order-id').value = orderId;
  new bootstrap.Modal(document.getElementById('adminCancelOrderModal')).show();
}

window.loadAdminOrders = loadAdminOrders;
window.loadAdminDashboard = loadAdminDashboard;
window.loadPendingVerifications = loadPendingVerifications;
window.approvePartnerVerification = approvePartnerVerification;
window.rejectPartnerVerification = rejectPartnerVerification;
window.loadAdminUsers = loadAdminUsers;
window.toggleUserStatus = toggleUserStatus;
window.openAssignModal = openAssignModal;
window.submitAssignPartner = submitAssignPartner;
window.adminCancelOrder = adminCancelOrder;
window.createAdminCategory = createAdminCategory;
window.createAdminService = createAdminService;
window.deleteAdminService = deleteAdminService;
