// CRM v2 — Mi jornada, Leads (lista/tablero), ficha de lead, administración.
// Shared behavior for the CRM login and tabs in admin.html and crm.html.
(function () {
  const STATUSES = ['nuevo', 'contactado', 'llamada agendada', 'propuesta enviada', 'ganado', 'perdido'];
  const ACTION_LABELS = {
    llamar: 'Llamar',
    enviar_propuesta: 'Enviar propuesta',
    enviar_whatsapp: 'Enviar WhatsApp',
    reunion: 'Reunión',
    otro: 'Otro',
  };
  const ACTIVITY_LABELS = {
    llamada: 'Llamada',
    mensaje: 'Mensaje',
    reunion: 'Reunión',
    propuesta: 'Propuesta',
    nota: 'Nota',
    cambio_etapa: 'Cambio de etapa',
    no_asistio: 'No asistió',
  };

  let currentRole = 'closer';
  let currentView = 'list'; // leads tab: 'list' | 'board'
  let allUsers = []; // cached for owner filter + admin tab + reassign dropdowns
  let currentLeadId = null; // for the detail modal's activity form

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
  }

  function statusClass(status) {
    return 'pill-' + String(status).replace(/\s+/g, '-');
  }

  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function toLocalInputValue(iso) {
    // datetime-local inputs want "YYYY-MM-DDTHH:mm" in local time.
    const d = iso ? new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z') : new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fromLocalInputValue(value) {
    // value is local time "YYYY-MM-DDTHH:mm" — convert to UTC ISO for storage.
    if (!value) return null;
    const d = new Date(value);
    return d.toISOString().slice(0, 19).replace('T', ' ');
  }

  async function api(path, opts) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...opts,
    });
    if (res.status === 401) {
      alert('Tu sesión expiró. Vuelve a iniciar sesión.');
      window.location.reload();
      throw new Error('unauthorized');
    }
    return res.json();
  }

  function openModal(id) { document.getElementById(id).classList.add('open'); }
  function closeModal(id) { document.getElementById(id).classList.remove('open'); }

  document.addEventListener('click', (e) => {
    const closeId = e.target.getAttribute && e.target.getAttribute('data-close-modal');
    if (closeId) closeModal(closeId);
  });

  document.getElementById('change-password-btn').addEventListener('click', () => {
    document.getElementById('change-password-form').reset();
    document.getElementById('change-password-feedback').textContent = '';
    openModal('change-password-modal');
  });

  document.getElementById('change-password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = document.getElementById('change-password-feedback');
    const currentPassword = document.getElementById('cp-current').value;
    const newPassword = document.getElementById('cp-new').value;
    const confirmPassword = document.getElementById('cp-confirm').value;

    if (newPassword !== confirmPassword) {
      feedback.textContent = 'Las contraseñas nuevas no coinciden.';
      return;
    }

    const data = await api('/api/admin/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });

    if (data.ok) {
      feedback.textContent = 'Contraseña actualizada.';
      setTimeout(() => closeModal('change-password-modal'), 1000);
    } else {
      const ERROR_MESSAGES = {
        invalid_current_password: 'La contraseña actual no es correcta.',
        password_too_short: 'La nueva contraseña debe tener al menos 8 caracteres.',
        missing_fields: 'Completa todos los campos.',
      };
      feedback.textContent = ERROR_MESSAGES[data.error] || 'No se pudo cambiar la contraseña.';
    }
  });

  // ===================== Mi jornada =====================

  async function loadDay() {
    const container = document.getElementById('day-container');
    try {
      const [tasksRes, metricsRes] = await Promise.all([
        api('/api/admin/tasks'),
        api('/api/admin/metrics?days=30'),
      ]);
      renderSummary(metricsRes);
      renderDayTasks(tasksRes.tasks || []);
    } catch (e) {
      container.innerHTML = '<div class="empty-state">No se pudo cargar tu jornada.</div>';
    }
  }

  function renderSummary(m) {
    document.getElementById('summary-grid').innerHTML = `
      <div class="stat-card"><div class="num">${m.newUncontacted ?? 0}</div><div class="label">Leads nuevos sin contactar</div></div>
      <div class="stat-card"><div class="num">${m.proposalsSent ?? 0}</div><div class="label">Propuestas enviadas (30d)</div></div>
      <div class="stat-card"><div class="num">${m.won ?? 0}</div><div class="label">Ventas ganadas (30d)</div></div>
    `;
  }

  function renderDayTasks(tasks) {
    const now = Date.now();
    const todayStr = new Date().toDateString();
    const overdue = [];
    const today = [];
    const upcoming = [];

    tasks.forEach((t) => {
      const due = new Date(t.due_at.includes('T') ? t.due_at : t.due_at.replace(' ', 'T') + 'Z');
      if (due.getTime() < now && due.toDateString() !== todayStr) overdue.push(t);
      else if (due.toDateString() === todayStr) today.push(t);
      else upcoming.push(t);
    });

    function group(title, items, isOverdueGroup) {
      if (items.length === 0 && title !== 'Hoy') return '';
      const rows = items.length
        ? items.map((t) => taskItemHtml(t, isOverdueGroup)).join('')
        : '<div class="empty-state" style="padding:20px;">Nada pendiente.</div>';
      return `<div class="task-group"><h3>${title}<span class="count">${items.length}</span></h3>${rows}</div>`;
    }

    const container = document.getElementById('day-container');
    container.innerHTML = group('Vencidas', overdue, true) + group('Hoy', today, false) + group('Próximas', upcoming, false);
    if (!overdue.length && !today.length && !upcoming.length) {
      container.innerHTML = '<div class="empty-state">No tienes tareas pendientes. 🎉</div>';
    }
    wireTaskButtons(container);
  }

  function taskItemHtml(t, overdue) {
    return `
      <div class="task-item ${overdue ? 'overdue' : ''}" data-task-id="${t.id}" data-lead-id="${t.lead_id}">
        <div class="task-main">
          <div class="task-contact">${escapeHtml(t.lead_name)}${t.lead_organization ? ' · ' + escapeHtml(t.lead_organization) : ''}</div>
          <div class="task-action">${ACTION_LABELS[t.action_type] || t.action_type}</div>
          <div class="task-due">${fmtDateTime(t.due_at)}</div>
        </div>
        <div class="btn-row">
          <button class="btn btn-secondary btn-open-lead" data-lead-id="${t.lead_id}">Abrir ficha</button>
          <button class="btn btn-primary btn-complete-task" data-task-id="${t.id}">Completar</button>
          <button class="btn btn-secondary btn-reschedule-task" data-task-id="${t.id}">Reprogramar</button>
        </div>
      </div>
    `;
  }

  function wireTaskButtons(scope) {
    scope.querySelectorAll('.btn-open-lead').forEach((btn) => {
      btn.addEventListener('click', () => openLeadDetail(btn.dataset.leadId));
    });
    scope.querySelectorAll('.btn-complete-task').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        await api('/api/admin/tasks', { method: 'PATCH', body: JSON.stringify({ id: btn.dataset.taskId, action: 'complete' }) });
        loadDay();
        if (document.getElementById('leads-tab').classList.contains('active')) loadLeads();
      });
    });
    scope.querySelectorAll('.btn-reschedule-task').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('reschedule-form').dataset.taskId = btn.dataset.taskId;
        document.getElementById('resched-new-due').value = toLocalInputValue(null);
        document.getElementById('resched-no-show').checked = false;
        openModal('reschedule-modal');
      });
    });
  }

  document.getElementById('reschedule-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const taskId = e.target.dataset.taskId;
    const newDueAt = fromLocalInputValue(document.getElementById('resched-new-due').value);
    const noShow = document.getElementById('resched-no-show').checked;
    await api('/api/admin/tasks', {
      method: 'PATCH',
      body: JSON.stringify({ id: taskId, action: 'reschedule', newDueAt, noShow }),
    });
    closeModal('reschedule-modal');
    loadDay();
  });

  // ===================== Leads: list + board =====================

  let leadsCache = [];

  async function loadLeads() {
    const container = document.getElementById('leads-container');
    const params = new URLSearchParams();
    const q = document.getElementById('lead-search').value.trim();
    const status = document.getElementById('filter-status').value;
    const owner = document.getElementById('filter-owner').value;
    if (q) params.set('q', q);
    if (status) params.set('status', status);
    if (owner) params.set('owner', owner);

    try {
      const data = await api('/api/admin/leads?' + params.toString());
      leadsCache = data.leads || [];
      renderStatsRow(leadsCache);
      if (currentView === 'board') renderBoard(leadsCache);
      else renderList(leadsCache);
    } catch (e) {
      container.innerHTML = '<div class="empty-state">Error al cargar los leads.</div>';
    }
  }

  function renderStatsRow(leads) {
    const counts = {};
    STATUSES.forEach((s) => (counts[s] = 0));
    leads.forEach((l) => { if (counts[l.status] !== undefined) counts[l.status]++; });
    document.getElementById('stats-row').innerHTML = STATUSES.map((s) => `
      <div class="stat-card" data-status-filter="${s}" style="cursor:pointer;">
        <div class="num">${counts[s]}</div>
        <div class="label">${s}</div>
      </div>
    `).join('') + `<div class="stat-card"><div class="num">${leads.length}</div><div class="label">Total</div></div>`;

    document.querySelectorAll('[data-status-filter]').forEach((card) => {
      card.addEventListener('click', () => {
        document.getElementById('filter-status').value = card.dataset.statusFilter;
        loadLeads();
      });
    });
  }

  function renderList(leads) {
    const container = document.getElementById('leads-container');
    if (leads.length === 0) {
      container.innerHTML = `<div class="empty-state">Aún no hay leads registrados.<br><br><button class="btn btn-primary" id="first-lead-btn">Registrar mi primer lead</button></div>`;
      const btn = document.getElementById('first-lead-btn');
      if (btn) btn.addEventListener('click', () => openNewLeadModal());
      return;
    }

    const rows = leads.map((lead) => `
      <tr data-id="${lead.id}" style="cursor:pointer;">
        <td data-label="Fecha">${lead.created_at ? fmtDateTime(lead.created_at) : '—'}</td>
        <td data-label="Nombre"><strong>${escapeHtml(lead.name)}</strong></td>
        <td data-label="Institución">${escapeHtml(lead.organization || '—')}</td>
        <td data-label="Etapa"><span class="pill ${statusClass(lead.status)}">${escapeHtml(lead.status)}</span></td>
        <td data-label="Responsable">${escapeHtml(lead.owner_email || '—')}</td>
        <td data-label="Próximo seguimiento">${lead.next_follow_up_at ? fmtDateTime(lead.next_follow_up_at) : '—'}</td>
      </tr>
    `).join('');

    container.innerHTML = `
      <table>
        <thead><tr><th>Fecha</th><th>Nombre</th><th>Institución</th><th>Etapa</th><th>Responsable</th><th>Próximo seguimiento</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    `;

    container.querySelectorAll('tr[data-id]').forEach((row) => {
      row.addEventListener('click', () => openLeadDetail(row.dataset.id));
    });
  }

  function renderBoard(leads) {
    const container = document.getElementById('leads-container');
    const byStatus = {};
    STATUSES.forEach((s) => (byStatus[s] = []));
    leads.forEach((l) => { if (byStatus[l.status]) byStatus[l.status].push(l); });

    container.innerHTML = `
      <div class="board">
        ${STATUSES.map((s) => `
          <div class="board-col" data-status="${s}">
            <h4>${s}<span>${byStatus[s].length}</span></h4>
            <div class="board-col-body" data-status="${s}">
              ${byStatus[s].map((l) => `
                <div class="board-card" draggable="true" data-id="${l.id}">
                  <div class="name">${escapeHtml(l.name)}</div>
                  ${l.organization ? `<div class="org">${escapeHtml(l.organization)}</div>` : ''}
                  <div class="owner">${escapeHtml(l.owner_email || '')}</div>
                </div>
              `).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    `;

    container.querySelectorAll('.board-card').forEach((card) => {
      card.addEventListener('click', () => openLeadDetail(card.dataset.id));
      card.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', card.dataset.id);
      });
    });

    container.querySelectorAll('.board-col').forEach((col) => {
      col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('drag-over'); });
      col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
      col.addEventListener('drop', async (e) => {
        e.preventDefault();
        col.classList.remove('drag-over');
        const id = e.dataTransfer.getData('text/plain');
        const newStatus = col.dataset.status;
        await api('/api/admin/leads', { method: 'PATCH', body: JSON.stringify({ id, status: newStatus }) });
        loadLeads();
      });
    });
  }

  document.querySelectorAll('.view-toggle button').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.view-toggle button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentView = btn.dataset.view;
      loadLeads();
    });
  });

  let searchDebounce;
  document.getElementById('lead-search').addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(loadLeads, 300);
  });
  document.getElementById('filter-status').addEventListener('change', loadLeads);
  document.getElementById('filter-owner').addEventListener('change', loadLeads);

  // ===================== New lead modal =====================

  function openNewLeadModal() {
    document.getElementById('new-lead-form').reset();
    document.getElementById('duplicate-warning').style.display = 'none';
    document.getElementById('new-lead-feedback').textContent = '';
    document.getElementById('more-fields').style.display = 'none';
    document.getElementById('toggle-more-fields').textContent = '+ Completar más datos';
    openModal('new-lead-modal');
  }

  document.getElementById('new-lead-btn').addEventListener('click', openNewLeadModal);

  document.getElementById('toggle-more-fields').addEventListener('click', () => {
    const el = document.getElementById('more-fields');
    const open = el.style.display !== 'none';
    el.style.display = open ? 'none' : 'block';
    document.getElementById('toggle-more-fields').textContent = open ? '+ Completar más datos' : '− Ocultar datos adicionales';
  });

  document.getElementById('nl-type').addEventListener('change', (e) => {
    const isInstitution = e.target.value === 'institucion';
    document.getElementById('institution-fields').style.display = isInstitution ? 'grid' : 'none';
    document.getElementById('decision-maker-row').style.display = isInstitution ? 'grid' : 'none';
  });

  function collectNewLeadPayload(skipDuplicateCheck) {
    return {
      name: document.getElementById('nl-name').value.trim(),
      leadType: document.getElementById('nl-type').value,
      phone: document.getElementById('nl-phone').value.trim(),
      email: document.getElementById('nl-email').value.trim(),
      organization: document.getElementById('nl-org').value.trim(),
      contactTitle: document.getElementById('nl-title').value.trim(),
      decisionMaker: document.getElementById('nl-decision').value.trim(),
      country: document.getElementById('nl-country').value.trim(),
      interest: document.getElementById('nl-interest').value.trim(),
      source: document.getElementById('nl-source').value.trim(),
      notes: document.getElementById('nl-notes').value.trim(),
      nextFollowUpAt: fromLocalInputValue(document.getElementById('nl-followup').value),
      skipDuplicateCheck: !!skipDuplicateCheck,
    };
  }

  document.getElementById('new-lead-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = document.getElementById('new-lead-feedback');
    feedback.textContent = '';
    const payload = collectNewLeadPayload(false);

    if (!payload.name) { feedback.textContent = 'El nombre es obligatorio.'; return; }
    if (!payload.phone) { feedback.textContent = 'El teléfono es obligatorio.'; return; }

    const data = await api('/api/admin/leads', { method: 'POST', body: JSON.stringify(payload) });
    if (data.duplicate) {
      document.getElementById('duplicate-name').textContent = `${data.duplicate.name}${data.duplicate.organization ? ' — ' + data.duplicate.organization : ''}`;
      document.getElementById('duplicate-warning').dataset.duplicateId = data.duplicate.id;
      document.getElementById('duplicate-warning').style.display = 'block';
      return;
    }
    if (data.ok) {
      closeModal('new-lead-modal');
      loadLeads();
      loadDay();
    } else {
      feedback.textContent = 'No se pudo guardar el lead. Intenta de nuevo.';
    }
  });

  document.getElementById('duplicate-view-btn').addEventListener('click', () => {
    const id = document.getElementById('duplicate-warning').dataset.duplicateId;
    closeModal('new-lead-modal');
    openLeadDetail(id);
  });

  document.getElementById('duplicate-create-anyway-btn').addEventListener('click', async () => {
    const payload = collectNewLeadPayload(true);
    const data = await api('/api/admin/leads', { method: 'POST', body: JSON.stringify(payload) });
    if (data.ok) {
      closeModal('new-lead-modal');
      loadLeads();
      loadDay();
    }
  });

  // ===================== Lead detail modal =====================

  async function openLeadDetail(id) {
    currentLeadId = id;
    document.getElementById('ld-name').textContent = 'Cargando...';
    document.getElementById('ld-top-info').innerHTML = '';
    document.getElementById('ld-history').innerHTML = '';
    document.getElementById('ld-quick-actions').innerHTML = '';
    openModal('lead-detail-modal');

    const data = await api('/api/admin/lead-detail?id=' + id);
    if (!data.ok) {
      document.getElementById('ld-name').textContent = 'No se pudo cargar este lead.';
      return;
    }

    const lead = data.lead;
    document.getElementById('ld-name').textContent = lead.name + (lead.organization ? ' — ' + lead.organization : '');

    const pendingTask = (data.tasks || []).find((t) => t.status === 'pendiente');
    const lastActivity = (data.activities || [])[0];

    document.getElementById('ld-top-info').innerHTML = `
      <div><strong>Último contacto:</strong> ${lastActivity ? fmtDateTime(lastActivity.created_at) + ' — ' + (ACTIVITY_LABELS[lastActivity.type] || lastActivity.type) : 'Sin contacto aún'}</div>
      <div><strong>Próxima acción:</strong> ${pendingTask ? (ACTION_LABELS[pendingTask.action_type] || pendingTask.action_type) + ' — ' + fmtDateTime(pendingTask.due_at) : 'Ninguna programada'}</div>
      <div><strong>Responsable:</strong> ${escapeHtml(lead.owner_email || '—')}</div>
      <div><strong>Etapa:</strong> <span class="pill ${statusClass(lead.status)}">${escapeHtml(lead.status)}</span></div>
    `;

    document.getElementById('ld-form-data').innerHTML = `
      <div><strong>Institución:</strong> ${escapeHtml(lead.organization || '—')}</div>
      <div><strong>Email:</strong> ${escapeHtml(lead.email || '—')}</div>
      <div><strong>Teléfono:</strong> ${escapeHtml(lead.phone || '—')}</div>
      <div><strong>Tamaño del equipo:</strong> ${escapeHtml(lead.team_size || '—')}</div>
      <div><strong>Cargo del contacto:</strong> ${escapeHtml(lead.contact_title || '—')}</div>
      <div><strong>Quién decide la compra:</strong> ${escapeHtml(lead.decision_maker || '—')}</div>
      <div><strong>País:</strong> ${escapeHtml(lead.country || '—')}</div>
      <div><strong>Interés:</strong> ${escapeHtml(lead.interest || '—')}</div>
      <div><strong>Origen:</strong> ${escapeHtml(lead.source || '—')}</div>
      ${lead.notes ? `<div><strong>Notas:</strong> ${escapeHtml(lead.notes)}</div>` : ''}
    `;

    const quickActions = [];
    if (lead.phone) {
      const waPhone = lead.phone.replace(/[^\d]/g, '');
      quickActions.push(`<a class="btn btn-secondary" href="https://wa.me/${waPhone}" target="_blank" rel="noopener">WhatsApp</a>`);
      quickActions.push(`<a class="btn btn-secondary" href="tel:${escapeHtml(lead.phone)}">Llamar</a>`);
    }
    if (lead.email) {
      quickActions.push(`<a class="btn btn-secondary" href="mailto:${escapeHtml(lead.email)}">Correo</a>`);
    }
    document.getElementById('ld-quick-actions').innerHTML = quickActions.join('');

    const statusSelect = document.getElementById('act-status');
    statusSelect.innerHTML = STATUSES.map((s) => `<option value="${s}" ${s === lead.status ? 'selected' : ''}>${s}</option>`).join('');

    document.getElementById('ld-history').innerHTML = (data.activities || []).map((a) => `
      <div class="history-item">
        <div>${activityLine(a)}</div>
        <div class="meta">${fmtDateTime(a.created_at)} · ${escapeHtml(a.user_email || '')}</div>
      </div>
    `).join('') || '<div class="empty-state" style="padding:16px;">Sin historial todavía.</div>';

    const deleteBtn = document.getElementById('ld-delete-btn');
    deleteBtn.style.display = currentRole === 'admin' ? '' : 'none';
  }

  document.getElementById('ld-delete-btn').addEventListener('click', async () => {
    if (!currentLeadId) return;
    const name = document.getElementById('ld-name').textContent;
    if (!confirm(`¿Eliminar definitivamente "${name}"? Esta acción no se puede deshacer.`)) return;

    const res = await api('/api/admin/leads?id=' + currentLeadId, { method: 'DELETE' });
    if (res.ok) {
      closeModal('lead-detail-modal');
      loadLeads();
      loadDay();
    } else {
      alert('No se pudo eliminar el lead: ' + (res.error || 'error desconocido'));
    }
  });

  function activityLine(a) {
    if (a.type === 'cambio_etapa') return `Etapa cambiada de <strong>${escapeHtml(a.from_status)}</strong> a <strong>${escapeHtml(a.to_status)}</strong>.`;
    const label = ACTIVITY_LABELS[a.type] || a.type;
    return `<strong>${label}:</strong> ${escapeHtml(a.content || '(sin detalle)')}`;
  }

  document.getElementById('activity-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = document.getElementById('activity-feedback');
    feedback.textContent = 'Guardando...';

    const newStatus = document.getElementById('act-status').value;
    const payload = {
      leadId: currentLeadId,
      type: document.getElementById('act-type').value,
      content: document.getElementById('act-content').value.trim(),
      nextActionType: document.getElementById('act-next-type').value || undefined,
      nextDueAt: fromLocalInputValue(document.getElementById('act-next-due').value) || undefined,
    };

    await api('/api/admin/activities', { method: 'POST', body: JSON.stringify(payload) });
    await api('/api/admin/leads', { method: 'PATCH', body: JSON.stringify({ id: currentLeadId, status: newStatus }) });

    feedback.textContent = 'Guardado.';
    document.getElementById('act-content').value = '';
    document.getElementById('act-next-type').value = '';
    document.getElementById('act-next-due').value = '';
    openLeadDetail(currentLeadId);
    loadLeads();
    loadDay();
    setTimeout(() => { feedback.textContent = ''; }, 2000);
  });

  // ===================== Administración =====================

  async function loadUsers() {
    const data = await api('/api/admin/users');
    allUsers = data.users || [];
    renderUsersTable();
    renderOwnerFilter();
  }

  function renderOwnerFilter() {
    const sel = document.getElementById('filter-owner');
    if (currentRole !== 'admin') return;
    sel.style.display = '';
    sel.innerHTML = '<option value="">Todos los responsables</option>' +
      allUsers.map((u) => `<option value="${u.id}">${escapeHtml(u.email)}</option>`).join('');
  }

  function renderUsersTable() {
    const tbody = document.getElementById('users-table-body');
    tbody.innerHTML = allUsers.map((u) => `
      <tr data-user-id="${u.id}">
        <td>${escapeHtml(u.email)}</td>
        <td>
          <select class="role-select" data-user-id="${u.id}">
            <option value="closer" ${u.role === 'closer' ? 'selected' : ''}>Asesor comercial</option>
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Administrador</option>
          </select>
        </td>
        <td><span class="pill ${u.active ? 'pill-active' : 'pill-inactive'}">${u.active ? 'Activo' : 'Inactivo'}</span></td>
        <td>${fmtDateTime(u.created_at)}</td>
        <td>${u.last_login_at ? fmtDateTime(u.last_login_at) : '— nunca ha entrado —'}</td>
        <td class="btn-row">
          <button class="btn btn-secondary btn-toggle-active" data-user-id="${u.id}" data-active="${u.active}">${u.active ? 'Desactivar' : 'Activar'}</button>
          ${!u.active ? `
            <select class="reassign-select" data-user-id="${u.id}">
              <option value="">Reasignar a...</option>
              ${allUsers.filter((o) => o.id !== u.id).map((o) => `<option value="${o.id}">${escapeHtml(o.email)}</option>`).join('')}
            </select>
          ` : ''}
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('.role-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        await api('/api/admin/users', { method: 'PATCH', body: JSON.stringify({ id: sel.dataset.userId, role: sel.value }) });
      });
    });

    tbody.querySelectorAll('.btn-toggle-active').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nowActive = btn.dataset.active === '1' || btn.dataset.active === 'true';
        await api('/api/admin/users', { method: 'PATCH', body: JSON.stringify({ id: btn.dataset.userId, active: !nowActive }) });
        loadUsers();
      });
    });

    tbody.querySelectorAll('.reassign-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        if (!sel.value) return;
        if (!confirm('¿Reasignar todos los leads y tareas pendientes de este usuario?')) { sel.value = ''; return; }
        await api('/api/admin/users', { method: 'PATCH', body: JSON.stringify({ id: sel.dataset.userId, reassignTo: sel.value }) });
        alert('Reasignado.');
        loadLeads();
      });
    });
  }

  document.getElementById('invite-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = document.getElementById('invite-feedback');
    feedback.textContent = 'Invitando...';
    const payload = {
      email: document.getElementById('invite-email').value.trim(),
      password: document.getElementById('invite-password').value,
      role: document.getElementById('invite-role').value,
    };
    const data = await api('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) });
    if (data.ok) {
      feedback.textContent = 'Usuario invitado.';
      document.getElementById('invite-form').reset();
      loadUsers();
    } else {
      const ERROR_MESSAGES = {
        email_already_registered: 'Ese correo ya tiene cuenta.',
        password_too_short: 'La contraseña debe tener al menos 8 caracteres.',
        missing_fields: 'Falta el correo, la contraseña o el rol.',
        invalid_role: 'Rol inválido.',
        invalid_invite_code: 'Código de invitación inválido (revisa la configuración).',
      };
      feedback.textContent = ERROR_MESSAGES[data.error] || `No se pudo invitar (${data.error || 'error desconocido'}).`;
    }
  });

  const individualSalesForm = document.getElementById('individual-sales-form');
  const individualSalesStatus = document.getElementById('individual-sales-status');
  const individualSalesScript = document.getElementById('individual-sales-script');
  const individualSalesDeck = document.getElementById('individual-sales-deck');
  const presentationTwo = document.getElementById('presentation-two');
  const previewForm = document.getElementById('individual-preview-form');
  const previewFeedback = document.getElementById('individual-preview-feedback');
  const onlineLinks = [
    document.getElementById('presentation-two-online'),
    document.getElementById('presentation-two-preview'),
    document.getElementById('individual-sales-online'),
  ];
  const individualSalesFeedback = document.getElementById('individual-sales-feedback');
  const individualScriptInput = document.getElementById('individual-script-input');
  const individualSalesUrl = '/api/admin/individual-sales';
  const precallIndividualScript = document.getElementById('precall-individual-script');
  const defaultPrecall = precallIndividualScript.textContent;

  // Preserve the stored resource (and admin editor) while showing each script in its own tab.
  function splitIndividualScript(script) {
    const full = typeof script === 'string' ? script : '';
    const match = full.match(/^\s*(GUION DE PRECALL[^\n]*\n[\s\S]*?)\n\s*(?:[─—-]{3,}\s*\n\s*)?(GUION DE VENTAS[^\n]*[\s\S]*)$/i);
    return match ? { precall: match[1].trim(), sales: match[2].trim() } : { precall: defaultPrecall, sales: full };
  }

  async function loadIndividualSales() {
    individualSalesStatus.hidden = false;
    individualSalesStatus.textContent = 'Cargando recursos…';
    individualSalesScript.textContent = '';
    individualSalesDeck.hidden = true;
    presentationTwo.hidden = true;
    try {
      const response = await fetch(individualSalesUrl, { cache: 'no-store' });
      if (!response.ok) throw new Error('No se pudieron cargar los recursos.');
      const { script, hasPresentation, hasPreview } = await response.json();
      individualSalesStatus.hidden = hasPresentation;
      if (!hasPresentation) individualSalesStatus.textContent = 'Todavía no se han cargado los recursos.';
      individualSalesDeck.hidden = !hasPresentation;
      presentationTwo.hidden = !hasPresentation;
      for (const link of onlineLinks) link.hidden = !hasPreview;
      const { precall, sales } = splitIndividualScript(script);
      precallIndividualScript.textContent = precall;
      individualSalesScript.textContent = sales;
      if (!individualScriptInput.value) individualScriptInput.value = script;
    } catch {
      individualSalesStatus.textContent = 'No se pudieron cargar los recursos. Vuelve a abrir la pestaña.';
    }
  }

  individualSalesForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = individualSalesForm.querySelector('button');
    button.disabled = true;
    individualSalesFeedback.textContent = 'Guardando…';
    try {
      const response = await fetch(individualSalesUrl, {
        method: 'POST',
        body: new FormData(individualSalesForm),
      });
      if (response.status === 413) {
        individualSalesFeedback.textContent = 'La presentación debe pesar como máximo 4 MB.';
        return;
      }
      if (!response.ok) throw new Error('No se pudieron guardar los recursos.');
      individualSalesForm.reset();
      individualSalesFeedback.textContent = 'Recursos guardados.';
      await loadIndividualSales();
    } catch {
      individualSalesFeedback.textContent = 'Verifica que el archivo sea .pptx y que el guion tenga texto.';
    } finally {
      button.disabled = false;
    }
  });

  previewForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = previewForm.querySelector('button');
    button.disabled = true;
    previewFeedback.textContent = 'Guardando diapositivas…';
    try {
      const response = await fetch(individualSalesUrl, {
        method: 'POST',
        body: new FormData(previewForm),
      });
      if (!response.ok) throw new Error('No se pudo guardar la vista en línea.');
      previewForm.reset();
      previewFeedback.textContent = 'Vista en línea guardada.';
      await loadIndividualSales();
      document.querySelector('#presentation-two-preview iframe').src = '/presentacion-individual.html';
    } catch {
      previewFeedback.textContent = 'No se pudo guardar la vista en línea. Verifica el archivo .webp.';
    } finally {
      button.disabled = false;
    }
  });

  // ===================== Auto-refresh (leads tab) =====================
  // Leads can change server-side at any time (e.g. the GHL booking webhook
  // moving a lead to "llamada agendada"), and the admin page has no realtime
  // push, so a tab left open can silently show a stale status. Poll while the
  // leads tab is visible, and refresh immediately when the tab regains focus.

  const LEADS_REFRESH_MS = 30000;
  let leadsRefreshTimer = null;

  function isLeadsTabActive() {
    return document.getElementById('leads-tab').classList.contains('active');
  }

  function startLeadsAutoRefresh() {
    if (leadsRefreshTimer) return;
    leadsRefreshTimer = setInterval(() => {
      if (!document.hidden && isLeadsTabActive()) loadLeads();
    }, LEADS_REFRESH_MS);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && isLeadsTabActive()) loadLeads();
  });

  // ===================== Public API =====================

  window.CRM = {
    init(role) {
      currentRole = role;
      individualSalesForm.hidden = role !== 'admin';
      previewForm.hidden = role !== 'admin';
      const resourceTab = document.querySelector('#individual-sales-tab.active, #presentation-tab.active, #precall-individual-tab.active');
      if (resourceTab) loadIndividualSales();
      loadDay();
      loadLeads();
      startLeadsAutoRefresh();
      if (role === 'admin') {
        loadUsers();
      } else {
        document.getElementById('filter-owner').style.display = 'none';
      }
    },
    onTabShown(tabId) {
      if (tabId === 'day-tab') loadDay();
      if (tabId === 'leads-tab') loadLeads();
      if (tabId === 'admin-tab') loadUsers();
      if (tabId === 'individual-sales-tab' || tabId === 'presentation-tab' || tabId === 'precall-individual-tab') loadIndividualSales();
    },
    clearIndividualSales() {
      individualSalesForm.reset();
      precallIndividualScript.textContent = defaultPrecall;
      individualSalesForm.hidden = true;
      individualSalesScript.textContent = '';
      individualSalesDeck.hidden = true;
      individualSalesFeedback.textContent = '';
      previewForm.reset();
      previewForm.hidden = true;
      previewFeedback.textContent = '';
      for (const link of onlineLinks) link.hidden = true;
      presentationTwo.hidden = true;
    },
  };
})();
