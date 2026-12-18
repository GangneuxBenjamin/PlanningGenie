import {
  classifyAgentPosition,
  escapeHtml,
  formatDateFr,
  formatMonthFr,
  getOverviewBadge,
  getOverviewRows,
  todayIsoStr,
} from "./secretariat-utils.js?v=1";

export function updateMonthLabel(month) {
  const labelEl = document.getElementById("sec-month-label");
  if (labelEl) labelEl.textContent = formatMonthFr(month);
}

export function openAgentDrawer(state, row) {
  const drawer = document.getElementById("sec-agent-drawer");
  const backdrop = document.getElementById("sec-drawer-backdrop");
  const titleEl = document.getElementById("sec-drawer-title");
  const bodyEl = document.getElementById("sec-drawer-body");
  if (!drawer || !titleEl || !bodyEl) return;

  const ag = row.agent;
  titleEl.textContent = row.fullName;

  const positionsHtml = row.agPositions.length
    ? row.agPositions
        .map(
          (p) => `
            <div style="padding:8px 10px;border:1px solid #e2e8f0;border-radius:6px;background:#f8fafc;">
              <strong>${escapeHtml(p.type_libelle || p.code_type)}</strong>
              <div class="sec-muted">Du ${formatDateFr(p.date_debut)} au ${formatDateFr(p.date_fin)} · ${escapeHtml(p.statut_global || "—")}</div>
            </div>
          `
        )
        .join("")
    : `<p class="sec-muted">Aucune position enregistrée sur ce mois.</p>`;

  bodyEl.innerHTML = `
    <div>
      <div class="sec-drawer-row"><span class="sec-muted">Matricule</span><strong>${escapeHtml(ag.matricule || "—")}</strong></div>
      <div class="sec-drawer-row"><span class="sec-muted">Service</span><strong>${escapeHtml(row.serviceName)}</strong></div>
      <div class="sec-drawer-row"><span class="sec-muted">Responsable N+1</span><strong>${escapeHtml(row.n1Label || "Non renseigné")}</strong></div>
      <div class="sec-drawer-row"><span class="sec-muted">Position du jour</span>${getOverviewBadge(row.kind, row.todayLabel)}</div>
    </div>
    <div>
      <p class="sec-label" style="margin-bottom:8px;">Positions sur ${escapeHtml(formatMonthFr(state.month))}</p>
      <div style="display:flex;flex-direction:column;gap:8px;">${positionsHtml}</div>
    </div>
  `;

  drawer.classList.remove("hidden");
  backdrop?.classList.remove("hidden");
}

export function closeAgentDrawer() {
  document.getElementById("sec-agent-drawer")?.classList.add("hidden");
  document.getElementById("sec-drawer-backdrop")?.classList.add("hidden");
}

function syncFilterControls(state) {
  const posSelect = document.getElementById("sec-filter-position");
  if (posSelect && posSelect.value !== state.positionFilter) posSelect.value = state.positionFilter;

  document.querySelectorAll("[data-quick-pos]").forEach((btn) => {
    btn.classList.toggle("is-active", (btn.dataset.quickPos || "") === state.positionFilter);
  });

  document.querySelectorAll("[data-sort-arrow]").forEach((el) => {
    const key = el.dataset.sortArrow;
    el.textContent = key === state.sortBy ? (state.sortDir === "asc" ? "▲" : "▼") : "";
  });
}

function renderKPIs(d, allRows) {
  const total = allRows.length;
  const presents = allRows.filter((r) => r.kind === "PRESENT").length;
  const missions = allRows.filter((r) => r.kind === "MISSION").length;
  const absents = allRows.filter((r) => r.kind === "ABSENT").length;

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };

  setText("sec-kpi-total", total);
  setText("sec-kpi-present", presents);
  setText("sec-kpi-mission", missions);
  setText("sec-kpi-absent", absents);

  const rate = total > 0 ? Math.round((presents / total) * 100) : 0;
  setText("kpi-effectif", total);
  setText("kpi-presents", presents);
  setText("kpi-presents-rate", `${rate}% de l'effectif affiché`);
  setText("kpi-absents", missions + absents);
  setText("kpi-anomalies", (d.anomalies || []).length);
}

function renderOverviewTable(state, filteredRows) {
  const tbody = document.getElementById("sec-overview-tbody");
  const countEl = document.getElementById("sec-agents-count");
  const scopeEl = document.getElementById("sec-overview-scope");

  if (countEl) countEl.textContent = `${filteredRows.length} agent(s)`;

  if (scopeEl) {
    const serviceSelect = document.getElementById("sec-filter-service");
    const serviceLabel = serviceSelect?.selectedOptions?.[0]?.textContent || "Tous les services";
    const posLabel = state.positionFilter
      ? ` · ${state.positionFilter === "PRESENT" ? "Présents" : state.positionFilter === "MISSION" ? "En mission" : "Absents / Congés"}`
      : "";
    scopeEl.textContent = `Périmètre : ${serviceLabel}${posLabel} · ${formatMonthFr(state.month)}`;
  }

  if (!tbody) return;
  if (!filteredRows.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-cell">Aucun agent trouvé.</td></tr>`;
    return;
  }

  tbody.innerHTML = filteredRows.map((row, idx) => {
    const ag = row.agent;
    const codeTag = ag.matricule || ag.login_windows || "";
    const n1Html = row.n1Label
      ? escapeHtml(row.n1Label)
      : `<span style="color:#94a3b8;" title="Autorité hiérarchique ou supérieur N+1 non renseigné">—</span>`;
    const todayHtml = row.todayPos.length
      ? row.todayPos.map((p) => getOverviewBadge(classifyAgentPosition([p]), p.type_libelle || p.code_type)).join(" ")
      : getOverviewBadge("PRESENT", "Présent (défaut)");
    const monthHtml = row.agPositions.length
      ? `<span class="sec-muted">${row.agPositions.length} position(s)</span>`
      : `<span style="font-size:12px;color:#94a3b8;">Aucune</span>`;

    return `
      <tr data-agent-row="${idx}">
        <td title="${escapeHtml(row.fullName)}"><strong>${escapeHtml(row.fullName)}</strong> <span style="font-size:12px;color:#64748b;">${codeTag ? `(${escapeHtml(codeTag)})` : ""}</span></td>
        <td title="${escapeHtml(row.serviceName)}">${escapeHtml(row.serviceName)}</td>
        <td title="${escapeHtml(row.n1Label || "Non renseigné")}">${n1Html}</td>
        <td>${todayHtml}</td>
        <td>${monthHtml}</td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("tr[data-agent-row]").forEach((tr) => {
    tr.addEventListener("click", () => {
      const row = filteredRows[Number(tr.dataset.agentRow)];
      if (row) openAgentDrawer(state, row);
    });
  });
}

function renderPersonnelTable(personnel) {
  const tbody = document.getElementById("sec-personnel-tbody");
  const countEl = document.getElementById("sec-personnel-count");
  if (countEl) countEl.textContent = `${personnel.length} agent(s)`;
  if (!tbody) return;
  if (!personnel.length) {
    tbody.innerHTML = `<tr><td colspan="11" class="empty-cell">Aucun agent trouvé.</td></tr>`;
    return;
  }
  tbody.innerHTML = personnel.map((person) => {
    const gradeLabel = person.code_grade && person.code_grade !== "—" && person.grade !== person.code_grade ? `${person.grade} (${person.code_grade})` : person.grade || "—";
    const catLabel = person.categorie_spa && person.categorie_spa !== "—" && person.categorie !== person.categorie_spa ? `${person.categorie} (${person.categorie_spa})` : person.categorie || "—";
    return `
      <tr>
        <td>${escapeHtml(person.matricule || "—")}</td><td><strong>${escapeHtml(person.nom || "")}</strong></td>
        <td>${escapeHtml(person.prenom || "")}</td><td>${escapeHtml(gradeLabel)}</td>
        <td>${escapeHtml(catLabel)}</td><td>${escapeHtml(person.service || "—")}</td>
        <td>${escapeHtml(person.role || "—")}</td><td>${escapeHtml(person.responsable_n1 || "—")}</td>
        <td>${escapeHtml(person.login_windows || "—")}</td><td>${escapeHtml(person.email || "—")}</td>
        <td>${escapeHtml(person.statut || "—")}</td>
      </tr>
    `;
  }).join("");
}

function renderSuppleancesTable(suppleances) {
  const tbody = document.getElementById("sec-suppleances-tbody");
  const countEl = document.getElementById("sec-suppleances-count");
  if (countEl) countEl.textContent = `${suppleances.length} suppléance(s)`;
  if (!tbody) return;
  if (!suppleances.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Aucune suppléance trouvée.</td></tr>`;
    return;
  }
  tbody.innerHTML = suppleances.map((sp) => `
    <tr>
      <td><strong>${escapeHtml(sp.titulaire || "—")}</strong></td><td><strong>${escapeHtml(sp.suppleant || "—")}</strong></td>
      <td>${escapeHtml(sp.service || "—")}</td><td>${sp.date_debut ? formatDateFr(sp.date_debut) : "—"}</td>
      <td>${sp.date_fin ? formatDateFr(sp.date_fin) : "—"}</td><td>${escapeHtml(sp.statut || "—")}</td>
      <td>${escapeHtml(sp.motif || "—")}</td>
    </tr>
  `).join("");
}

function renderAbsencesTable(positions) {
  const tbody = document.getElementById("sec-absences-tbody");
  if (!tbody) return;
  const rows = (positions || []).filter((p) => (p.code_type || "").toUpperCase() !== "PRESENT");
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Aucune absence ou mission sur ce mois.</td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map((p) => `
    <tr>
      <td><strong>${escapeHtml(`${p.agent_prenom || ""} ${p.agent_nom || ""}`.trim())}</strong></td>
      <td>${escapeHtml(p.nom_service || "Non affecté")}</td><td>${escapeHtml(p.type_libelle || p.code_type)}</td>
      <td>${formatDateFr(p.date_debut)}</td><td>${formatDateFr(p.date_fin)}</td>
      <td>${escapeHtml(p.statut_global || "—")}</td>
    </tr>
  `).join("");
}

function renderRationnaires(rows) {
  const tbody = document.getElementById("sec-rationnaires-tbody") || document.getElementById("rationnaire-tbody");
  if (!tbody) return;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Aucune donnée S+1 disponible.</td></tr>`;
    return;
  }
  const rangeLabel = document.getElementById("s1-range-label");
  if (rangeLabel) rangeLabel.textContent = `${formatDateFr(rows[0].date)} → ${formatDateFr(rows[rows.length - 1].date)}`;
  tbody.innerHTML = rows.map((r) => {
    const rationnairesVal = r.repas_prevus ?? r.rationnaires ?? 0;
    const absentsVal = Math.max(0, (r.effectif_total ?? 0) - rationnairesVal - (r.non_mangeants ?? 0));
    return `
      <tr>
        <td><strong>${escapeHtml(r.jour || formatDateFr(r.date))}</strong></td><td>${r.effectif_total ?? 0}</td>
        <td><strong>${rationnairesVal}</strong></td><td>${r.non_mangeants ?? 0}</td><td>${absentsVal}</td>
      </tr>
    `;
  }).join("");
}

function renderAnomalies(anomalies) {
  const badge = document.getElementById("sec-anomalies-badge") || document.getElementById("anomalies-badge");
  const container = document.getElementById("sec-anomalies-list") || document.getElementById("anomalies-list");
  if (badge) {
    badge.textContent = String(anomalies.length);
    if (badge.classList.contains("badge-ok") || badge.classList.contains("badge-warn")) {
      badge.className = anomalies.length ? "badge-warn" : "badge-ok";
    }
  }
  if (!container) return;
  if (!anomalies.length) {
    container.innerHTML = `<p class="empty-state">Aucune anomalie détectée sur la période.</p>`;
    return;
  }
  container.innerHTML = anomalies.map((a) => `
    <div class="anomaly-item" style="padding:12px 16px;">
      <strong>${escapeHtml(a.agent)} (${escapeHtml(a.service)})</strong><div>${escapeHtml(a.detail)}</div>
    </div>
  `).join("");
}

function renderLegend(types) {
  const container = document.getElementById("legend-items");
  if (!container) return;
  container.innerHTML = types.map((t) => `
    <span class="legend-chip"><span class="legend-dot" style="background:${escapeHtml(t.couleur_hex || "#3b82f6")}"></span>${escapeHtml(t.libelle)} (${escapeHtml(t.code_type)})</span>
  `).join("");
}

function renderMatrix(d, onSelectPos) {
  const thead = document.getElementById("matrix-thead");
  const tbody = document.getElementById("matrix-tbody");
  if (!thead || !tbody) return;

  const [year, month] = d.month.split("-").map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const todayStr = todayIsoStr();
  const joursCourts = ["D", "L", "M", "M", "J", "V", "S"];

  const days = Array.from({ length: daysInMonth }, (_, i) => {
    const day = i + 1;
    const dt = new Date(year, month - 1, day);
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const dow = dt.getDay();
    return { day, iso, label: joursCourts[dow], isWeekend: dow === 0 || dow === 6, isToday: iso === todayStr };
  });

  thead.innerHTML = `<tr><th class="sticky-col">Agent / Service</th>${days.map((dy) => `<th class="day-col ${dy.isWeekend ? "is-weekend" : ""} ${dy.isToday ? "is-today" : ""}"><div>${dy.label}</div><div>${String(dy.day).padStart(2, "0")}</div></th>`).join("")}</tr>`;

  const agents = d.agents || [];
  const positions = d.positions || [];
  const countLabel = document.getElementById("planning-count-label");
  if (countLabel) countLabel.textContent = `${agents.length} agent${agents.length > 1 ? "s" : ""}`;
  if (!agents.length) {
    tbody.innerHTML = `<tr><td colspan="${days.length + 1}" class="empty-cell">Aucun agent trouvé pour ces critères.</td></tr>`;
    return;
  }

  tbody.innerHTML = agents.map((ag) => {
    const agPositions = positions.filter((p) => p.id_agent === ag.id_agent);
    const cells = days.map((dy) => {
      const matches = agPositions.filter((p) => p.date_debut <= dy.iso && p.date_fin >= dy.iso);
      const cls = `${dy.isWeekend ? "is-weekend" : ""} ${dy.isToday ? "is-today" : ""}`;
      if (!matches.length) return `<td class="day-col ${cls}"></td>`;
      const p = matches[matches.length - 1];
      const pendingCls = (p.statut_global || "").toUpperCase() === "EN_ATTENTE" ? "pending" : "";
      return `<td class="day-col ${cls}"><span class="pos-pill ${pendingCls}" style="background:${escapeHtml(p.couleur_hex || "#2563eb")}" data-pos-id="${p.id_position}" title="${escapeHtml(p.type_libelle)} (${escapeHtml(p.statut_global)})">${escapeHtml((p.code_type || "").slice(0, 4))}</span></td>`;
    }).join("");
    return `<tr><td class="sticky-col" title="${escapeHtml(ag.matricule || ag.login_windows)}"><strong>${escapeHtml(ag.nom)}</strong> ${escapeHtml(ag.prenom)}</td>${cells}</tr>`;
  }).join("");

  tbody.querySelectorAll(".pos-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      const pos = positions.find((item) => item.id_position === Number(pill.dataset.posId));
      if (pos) onSelectPos(pos);
    });
  });
}

export function openDetailModal(pos) {
  const modal = document.getElementById("detail-modal");
  const titleEl = document.getElementById("modal-title");
  const bodyEl = document.getElementById("modal-body");
  if (!modal || !titleEl || !bodyEl) return;
  titleEl.textContent = `${pos.agent_prenom || ""} ${pos.agent_nom || ""} — ${pos.type_libelle || pos.code_type}`;
  bodyEl.innerHTML = `<p><strong>Service :</strong> ${escapeHtml(pos.nom_service || "Non renseigné")}</p><p><strong>Période :</strong> Du ${formatDateFr(pos.date_debut)} au ${formatDateFr(pos.date_fin)}</p><p><strong>Statut :</strong> ${escapeHtml(pos.statut_global)}</p><p><strong>Motif :</strong> ${escapeHtml(pos.motif || "—")}</p>`;
  modal.classList.remove("hidden");
}

export function renderAll(state) {
  const d = state.data;
  if (!d) return;
  updateMonthLabel(state.month);

  const u = d.user || {};
  const role = (u.code_role || "").toUpperCase();
  const identityEl = document.getElementById("sec-identity");
  if (identityEl) identityEl.textContent = `${u.prenom || ""} ${u.nom || ""} — ${u.libelle_role || role || "Secrétariat"}`.trim();
  if (role === "ADMIN" || u.acces_admin) document.getElementById("btn-switch-admin")?.classList.remove("hidden");
  if (role === "ADMIN" || role === "MANAGER" || u.peut_valider) document.getElementById("btn-switch-manager")?.classList.remove("hidden");

  const serviceSelect = document.getElementById("sec-filter-service") || document.getElementById("service-filter");
  if (serviceSelect && serviceSelect.options.length <= 1 && Array.isArray(d.services)) {
    d.services.forEach((srv) => {
      const opt = document.createElement("option");
      opt.value = String(srv.id_service);
      opt.textContent = srv.nom_service;
      serviceSelect.appendChild(opt);
    });
  }

  const { allRows, filteredRows } = getOverviewRows(state);
  renderKPIs(d, allRows);
  renderOverviewTable(state, filteredRows);
  renderPersonnelTable(d.personnel || []);
  renderSuppleancesTable(d.suppleances || []);
  renderAbsencesTable(d.positions || []);
  renderRationnaires(d.rationnaire_s1 || []);
  renderAnomalies(d.anomalies || []);
  renderLegend(d.types_positions || []);
  renderMatrix(d, openDetailModal);
  syncFilterControls(state);
}