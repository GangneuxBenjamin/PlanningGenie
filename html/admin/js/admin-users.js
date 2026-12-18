const ADMIN_USERS_PAGE_SIZE = 10;

function renderRoleBadge(codeRole) {
  const code = String(codeRole || "AGENT").toUpperCase();
  if (code === "MANAGER") {
    return `<span class="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-semibold text-[11px]">Responsable N+1</span>`;
  }
  if (code === "SECRETARIAT") {
    return `<span class="px-2 py-0.5 rounded bg-purple-100 text-purple-800 font-semibold text-[11px]">Secrétariat</span>`;
  }
  if (code === "ADMIN") {
    return `<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold text-[11px]">Admin</span>`;
  }
  return `<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px]">Agent</span>`;
}

function formatAgentGradeLabel(agent) {
  if (!agent) return "—";
  const libelle = agent.libelle_grade || agent.grade?.libelle || "";
  const code = agent.code_grade || agent.grade?.code_grade || "";
  if (libelle && code) return `${libelle} (${code})`;
  return libelle || code || "—";
}

function getServiceId(service) {
  return Number(service?.id_service ?? service?.id);
}

function collectDescendantIds(services, rootId) {
  const blocked = new Set();
  if (!rootId) return blocked;
  const queue = [Number(rootId)];
  while (queue.length > 0) {
    const currentId = queue.shift();
    for (const s of services || []) {
      const sid = getServiceId(s);
      const parentId = s.id_service_parent != null ? Number(s.id_service_parent) : null;
      if (parentId === currentId && !blocked.has(sid)) {
        blocked.add(sid);
        queue.push(sid);
      }
    }
  }
  return blocked;
}

export function setupAdminUsers({
  adminState,
  escapeHtml,
  getAgentSectionCode,
  adminApiUrl,
  adminFetch,
  loadAdminData,
}) {
  const selectedChildrenSet = new Set();

  function ensureUsersControlsDom() {
    const usersSection = document.getElementById("sec-users");
    if (!usersSection) return;

    const pagers = Array.from(usersSection.querySelectorAll("#admin-users-pagination"));
    if (pagers.length > 1) {
      pagers.slice(1).forEach((el) => el.remove());
    }

    if (!document.getElementById("admin-user-section-filter")) {
      const headerBar = usersSection.querySelector("div.flex.flex-wrap");
      if (headerBar) {
        const select = document.createElement("select");
        select.id = "admin-user-section-filter";
        select.setAttribute("aria-label", "Filtrer par code section");
        select.className =
          "rounded border border-marianne-border bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 cursor-pointer";
        select.innerHTML = `<option value="">Toutes les sections</option>`;
        headerBar.appendChild(select);
      }
    }
  }

  function populateUserSectionFilter(agents) {
    ensureUsersControlsDom();
    const select = document.getElementById("admin-user-section-filter");
    if (!select) return;

    const codesFromServices = (adminState.services || [])
      .map((s) => String(s.code_section || "").trim())
      .filter(Boolean);
    const codesFromAgents = agents.map((a) => getAgentSectionCode(a)).filter(Boolean);
    const codes = Array.from(new Set([...codesFromServices, ...codesFromAgents])).sort((a, b) =>
      a.localeCompare(b, "fr", { numeric: true })
    );

    const currentVal = codes.includes(adminState.selectedSection)
      ? adminState.selectedSection
      : "";
    adminState.selectedSection = currentVal;

    select.innerHTML = `<option value="">Toutes les sections</option>`;
    for (const code of codes) {
      const opt = document.createElement("option");
      opt.value = code;
      opt.textContent = code;
      select.appendChild(opt);
    }
    select.value = currentVal;
  }

  function getFilteredAgents() {
    if (!adminState.selectedSection) return adminState.agents;
    return adminState.agents.filter(
      (a) => getAgentSectionCode(a) === adminState.selectedSection
    );
  }

  function populateAgentModalSelects(targetAgent) {
    const nomInput = document.getElementById("admin-agent-nom-input");
    const prenomInput = document.getElementById("admin-agent-prenom-input");
    const matriculeInput = document.getElementById("admin-agent-matricule-input");
    const emailInput = document.getElementById("admin-agent-email-input");
    const actifCb = document.getElementById("admin-agent-actif-cb");
    const gradeSel = document.getElementById("admin-agent-grade-select");
    const serviceSel = document.getElementById("admin-agent-service-select");
    const n1Sel = document.getElementById("admin-agent-n1-select");
    const roleSel = document.getElementById("admin-agent-role-select");

    if (nomInput) nomInput.value = targetAgent.nom || "";
    if (prenomInput) prenomInput.value = targetAgent.prenom || "";
    if (matriculeInput) matriculeInput.value = targetAgent.matricule || "";
    if (emailInput) emailInput.value = targetAgent.email || "";
    if (actifCb) actifCb.checked = Number(targetAgent.actif ?? 1) === 1;

    if (gradeSel) {
      gradeSel.innerHTML = `<option value="">— Non renseigné —</option>`;
      for (const g of adminState.grades || []) {
        const opt = document.createElement("option");
        opt.value = String(g.id_grade);
        opt.textContent = g.code_grade ? `${g.libelle} (${g.code_grade})` : g.libelle;
        gradeSel.appendChild(opt);
      }
      gradeSel.value = targetAgent.id_grade ? String(targetAgent.id_grade) : "";
    }

    if (serviceSel) {
      serviceSel.innerHTML = `<option value="">— Sans section —</option>`;
      for (const s of adminState.services || []) {
        const sid = getServiceId(s);
        const opt = document.createElement("option");
        opt.value = String(sid);
        opt.textContent = s.code_section
          ? `${s.nom_service} (${s.code_section})`
          : s.nom_service;
        serviceSel.appendChild(opt);
      }
      const currentSid = targetAgent.id_service ?? targetAgent.service_id ?? "";
      serviceSel.value = currentSid ? String(currentSid) : "";
    }

    if (n1Sel) {
      n1Sel.innerHTML = `<option value="">— Aucun N+1 —</option>`;
      for (const ag of adminState.agents || []) {
        if (Number(ag.id_agent) === Number(targetAgent.id_agent)) continue;
        const opt = document.createElement("option");
        opt.value = String(ag.id_agent);
        const gradeTag = ag.code_grade ? `[${ag.code_grade}] ` : "";
        opt.textContent = `${gradeTag}${ag.nom || ""} ${ag.prenom || ""}`.trim();
        n1Sel.appendChild(opt);
      }
      n1Sel.value = targetAgent.id_responsable_n1 ? String(targetAgent.id_responsable_n1) : "";
    }

    if (roleSel) {
      roleSel.value = String(targetAgent.code_role || "AGENT").toUpperCase();
    }
  }

  function resetAgentDeleteZone(show) {
    const zone = document.getElementById("admin-agent-delete-zone");
    const motifInput = document.getElementById("admin-agent-delete-motif");
    const feedbackEl = document.getElementById("admin-agent-delete-feedback");
    const deleteBtn = document.getElementById("btn-delete-agent");

    if (zone) zone.classList.toggle("hidden", !show);
    if (motifInput) motifInput.value = "";
    if (feedbackEl) feedbackEl.textContent = "";
    if (deleteBtn) deleteBtn.disabled = false;
  }

  function openEditAgentModal(target) {
    adminState.selectedAgentId = Number(target.id_agent);
    const modal = document.getElementById("admin-agent-modal");
    const nameEl = document.getElementById("admin-agent-target-name");
    const fb = document.getElementById("admin-agent-modal-feedback");

    if (fb) fb.textContent = "";
    if (nameEl) {
      nameEl.textContent = `${target.nom || ""} ${target.prenom || ""} (${target.login_windows || ""})`.trim();
    }
    populateAgentModalSelects(target);
    resetAgentDeleteZone(Boolean(target.id_agent));

    if (modal) {
      modal.classList.remove("hidden");
      modal.classList.add("flex");
    }
  }

  function renderUsersTable(agents) {
    ensureUsersControlsDom();
    const tbody = document.getElementById("admin-users-tbody");
    const pageIndicator = document.getElementById("admin-users-page-indicator");
    const totalInfo = document.getElementById("admin-users-total-info");
    const prevBtn = document.getElementById("admin-users-prev-page");
    const nextBtn = document.getElementById("admin-users-next-page");
    if (!tbody) return;

    const filtered = getFilteredAgents();
    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / ADMIN_USERS_PAGE_SIZE));

    if (adminState.usersPage > totalPages) adminState.usersPage = totalPages;
    if (adminState.usersPage < 1) adminState.usersPage = 1;

    if (pageIndicator) {
      pageIndicator.textContent = `${adminState.usersPage}/${totalPages}`;
    }
    if (totalInfo) {
      totalInfo.textContent = `${totalCount} agent(s)${
        adminState.selectedSection ? ` — Section ${adminState.selectedSection}` : ""
      }`;
    }
    if (prevBtn) {
      prevBtn.disabled = adminState.usersPage <= 1;
    }
    if (nextBtn) {
      nextBtn.disabled = adminState.usersPage >= totalPages;
    }

    if (!totalCount) {
      tbody.innerHTML = `<tr><td colspan="7" class="py-4 text-center text-slate-400">Aucun agent trouvé.</td></tr>`;
      return;
    }

    const startIdx = (adminState.usersPage - 1) * ADMIN_USERS_PAGE_SIZE;
    const pageItems = filtered.slice(startIdx, startIdx + ADMIN_USERS_PAGE_SIZE);

    tbody.innerHTML = pageItems
      .map((a) => {
        const fullName = `${a.nom || ""} ${a.prenom || ""}`.trim();
        const gradeLabel = formatAgentGradeLabel(a);
        const sectionCode = getAgentSectionCode(a) || "—";
        const inactiveBadge =
          Number(a.actif ?? 1) === 0
            ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px]">Inactif</span>`
            : "";
        return `
          <tr class="hover:bg-slate-50/70">
            <td class="py-2 pr-3 font-mono text-slate-700 whitespace-nowrap">${escapeHtml(a.login_windows || "—")}</td>
            <td class="py-2 pr-3 text-slate-700 whitespace-nowrap">${escapeHtml(gradeLabel)}</td>
            <td class="py-2 pr-3 font-medium text-slate-800 whitespace-nowrap">${escapeHtml(fullName)}${inactiveBadge}</td>
            <td class="py-2 pr-3 font-mono text-slate-600 whitespace-nowrap">${escapeHtml(sectionCode)}</td>
            <td class="py-2 pr-3 whitespace-nowrap">${renderRoleBadge(a.code_role)}</td>
            <td class="py-2 pr-3 text-slate-600">${escapeHtml(a.superieur_n1 || "—")}</td>
            <td class="py-2 text-right whitespace-nowrap">
              <button
                type="button"
                data-edit-agent-id="${a.id_agent}"
                class="pg-btn pg-btn--link btn-edit-agent"
              >
                Modifier
              </button>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll(".btn-edit-agent").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idAgent = Number(btn.dataset.editAgentId);
        const target = adminState.agents.find((x) => Number(x.id_agent) === idAgent);
        if (target) openEditAgentModal(target);
      });
    });
  }

  function bindUsersFilterAndPagination() {
    ensureUsersControlsDom();

    document.getElementById("admin-user-section-filter")?.addEventListener("change", (e) => {
      adminState.selectedSection = e.target.value || "";
      adminState.usersPage = 1;
      renderUsersTable(adminState.agents);
    });

    document.getElementById("admin-users-prev-page")?.addEventListener("click", () => {
      if (adminState.usersPage > 1) {
        adminState.usersPage -= 1;
        renderUsersTable(adminState.agents);
      }
    });

    document.getElementById("admin-users-next-page")?.addEventListener("click", () => {
      const totalPages = Math.max(1, Math.ceil(getFilteredAgents().length / ADMIN_USERS_PAGE_SIZE));
      if (adminState.usersPage < totalPages) {
        adminState.usersPage += 1;
        renderUsersTable(adminState.agents);
      }
    });
  }

  function bindAgentDeleteInModal(closeFn) {
    const deleteBtn = document.getElementById("btn-delete-agent");
    const motifInput = document.getElementById("admin-agent-delete-motif");
    const feedbackEl = document.getElementById("admin-agent-delete-feedback");
    if (!deleteBtn || !motifInput) return;

    const setDeleteFeedback = (msg, isError = true) => {
      if (!feedbackEl) return;
      feedbackEl.textContent = msg || "";
      feedbackEl.className = `text-[11px] font-medium ${isError ? "text-rose-700" : "text-emerald-700"}`;
    };

    let isDeleting = false;

    deleteBtn.addEventListener("click", async () => {
      if (isDeleting) return;
      const agentId = adminState.selectedAgentId;
      if (!agentId) {
        setDeleteFeedback("Aucun agent sélectionné.", true);
        return;
      }

      const motif = (motifInput.value || "").trim();
      if (motif.length < 3) {
        setDeleteFeedback("Renseignez un motif explicite (3 caractères minimum).", true);
        motifInput.focus();
        return;
      }

      const target = (adminState.agents || []).find((x) => Number(x.id_agent) === Number(agentId));
      const label = target
        ? `${target.nom || ""} ${target.prenom || ""}`.trim() || target.login_windows || `#${agentId}`
        : `#${agentId}`;

      const confirmed = window.confirm(
        `Confirmer la suppression de l'agent ${label} ?\nMotif : ${motif}`
      );
      if (!confirmed) return;

      isDeleting = true;
      deleteBtn.disabled = true;
      setDeleteFeedback("Suppression en cours...", false);

      try {
        const resp = await adminFetch(adminApiUrl(`/api/admin/agents/${agentId}`), {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ motif }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          setDeleteFeedback(
            typeof data.detail === "string"
              ? data.detail
              : `Erreur (${resp.status}) lors de la suppression.`,
            true
          );
          return;
        }

        closeFn();
        await loadAdminData();
        document.getElementById("sec-audit")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      } catch (err) {
        setDeleteFeedback(`Erreur réseau : ${err.message}`, true);
      } finally {
        isDeleting = false;
        deleteBtn.disabled = false;
      }
    });
  }

  function bindAgentModal() {
    const modal = document.getElementById("admin-agent-modal");
    const fb = document.getElementById("admin-agent-modal-feedback");

    const closeFn = () => {
      if (fb) fb.textContent = "";
      resetAgentDeleteZone(false);
      modal?.classList.add("hidden");
      modal?.classList.remove("flex");
      adminState.selectedAgentId = null;
    };

    document.getElementById("admin-agent-close")?.addEventListener("click", closeFn);
    document.getElementById("admin-agent-cancel")?.addEventListener("click", closeFn);

    bindAgentDeleteInModal(closeFn);

    document.getElementById("admin-agent-save")?.addEventListener("click", async () => {
      if (!adminState.selectedAgentId) return;
      if (fb) fb.textContent = "";

      const nom = (document.getElementById("admin-agent-nom-input")?.value || "").trim();
      const prenom = (document.getElementById("admin-agent-prenom-input")?.value || "").trim();
      const matricule = (document.getElementById("admin-agent-matricule-input")?.value || "").trim();
      const email = (document.getElementById("admin-agent-email-input")?.value || "").trim();
      const rawGrade = document.getElementById("admin-agent-grade-select")?.value;
      const rawService = document.getElementById("admin-agent-service-select")?.value;
      const rawN1 = document.getElementById("admin-agent-n1-select")?.value;
      const codeRole = document.getElementById("admin-agent-role-select")?.value || "AGENT";
      const actif = Boolean(document.getElementById("admin-agent-actif-cb")?.checked);

      if (!nom || !prenom) {
        if (fb) fb.textContent = "Le nom et le prénom sont obligatoires.";
        return;
      }

      const payload = {
        nom,
        prenom,
        matricule: matricule || null,
        email: email || null,
        id_grade: rawGrade ? Number(rawGrade) : null,
        id_service: rawService ? Number(rawService) : null,
        id_responsable_n1: rawN1 ? Number(rawN1) : null,
        code_role: codeRole,
        actif,
      };

      const resp = await adminFetch(adminApiUrl(`/api/admin/agents/${adminState.selectedAgentId}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        if (fb) {
          fb.textContent =
            typeof err.detail === "string"
              ? err.detail
              : `Erreur lors de la mise à jour de l'agent (${resp.status}).`;
        }
        return;
      }

      closeFn();
      await loadAdminData();
    });
  }

  function updateChildrenDropdownSummary() {
    const summaryEl = document.getElementById("admin-section-children-summary");
    if (!summaryEl) return;

    const allServices = adminState.services || [];
    const selectedLabels = allServices
      .filter((s) => selectedChildrenSet.has(getServiceId(s)))
      .map((s) => (s.code_section ? `${s.nom_service} (${s.code_section})` : s.nom_service));

    if (!selectedLabels.length) {
      summaryEl.textContent = "Aucun service enfant";
      summaryEl.className = "truncate text-slate-500";
    } else if (selectedLabels.length <= 2) {
      summaryEl.textContent = selectedLabels.join(", ");
      summaryEl.className = "truncate font-medium text-slate-800";
    } else {
      summaryEl.textContent = `${selectedLabels.length} services enfants sélectionnés`;
      summaryEl.className = "truncate font-medium text-slate-800";
    }
  }

  function populateSectionModal(selectedId = null) {
    const sel = document.getElementById("admin-section-select");
    const nomInput = document.getElementById("admin-section-nom");
    const codeInput = document.getElementById("admin-section-code");
    const parentSel = document.getElementById("admin-section-parent");
    const dropdownEl = document.getElementById("admin-section-children-dropdown");
    if (!sel || !nomInput || !codeInput) return;

    const allServices = adminState.services || [];
    const target = selectedId
      ? allServices.find((s) => getServiceId(s) === Number(selectedId))
      : null;
    const targetId = target ? getServiceId(target) : null;

    sel.innerHTML = `<option value="">+ Nouvelle section</option>`;
    for (const s of allServices) {
      const sid = getServiceId(s);
      const opt = document.createElement("option");
      opt.value = String(sid);
      opt.textContent = s.code_section
        ? `${s.nom_service} (${s.code_section})`
        : s.nom_service;
      sel.appendChild(opt);
    }

    if (parentSel) {
      parentSel.innerHTML = `<option value="">— Aucun service parent —</option>`;
      for (const s of allServices) {
        const sid = getServiceId(s);
        if (targetId !== null && sid === targetId) continue;
        const opt = document.createElement("option");
        opt.value = String(sid);
        opt.textContent = s.code_section
          ? `${s.nom_service} (${s.code_section})`
          : s.nom_service;
        parentSel.appendChild(opt);
      }
    }

    selectedChildrenSet.clear();
    if (dropdownEl) {
      const blockedDescendants = collectDescendantIds(allServices, targetId);
      dropdownEl.innerHTML = "";

      const candidates = allServices.filter(
        (s) =>
          targetId === null ||
          (getServiceId(s) !== targetId && !blockedDescendants.has(getServiceId(s)))
      );

      if (!candidates.length) {
        dropdownEl.innerHTML = `<p class="px-2 py-1 text-[11px] text-slate-400">Aucun service disponible.</p>`;
      } else {
        for (const s of candidates) {
          const sid = getServiceId(s);
          const isChild = targetId !== null && Number(s.id_service_parent) === targetId;
          if (isChild) selectedChildrenSet.add(sid);

          const label = document.createElement("label");
          label.className =
            "flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-100 text-xs text-slate-700 cursor-pointer";

          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.value = String(sid);
          checkbox.checked = isChild;
          checkbox.className = "rounded border-slate-300 text-marianne-blue focus:ring-0";

          checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
              selectedChildrenSet.add(sid);
            } else {
              selectedChildrenSet.delete(sid);
            }
            updateChildrenDropdownSummary();
          });

          const textSpan = document.createElement("span");
          textSpan.className = "truncate";
          textSpan.textContent = s.code_section
            ? `${s.nom_service} (${s.code_section})`
            : s.nom_service;

          label.appendChild(checkbox);
          label.appendChild(textSpan);
          dropdownEl.appendChild(label);
        }
      }
      updateChildrenDropdownSummary();
    }

    if (target) {
      sel.value = String(targetId);
      adminState.selectedSectionId = targetId;
      nomInput.value = target.nom_service || "";
      codeInput.value = target.code_section || "";
      if (parentSel) {
        parentSel.value = target.id_service_parent ? String(target.id_service_parent) : "";
      }
    } else {
      sel.value = "";
      adminState.selectedSectionId = null;
      nomInput.value = "";
      codeInput.value = "";
      if (parentSel) parentSel.value = "";
    }
  }

  function bindSectionModal() {
    const openBtn = document.getElementById("btn-manage-services");
    const modal = document.getElementById("admin-section-modal");
    const sel = document.getElementById("admin-section-select");
    const nomInput = document.getElementById("admin-section-nom");
    const codeInput = document.getElementById("admin-section-code");
    const parentSel = document.getElementById("admin-section-parent");
    const toggleBtn = document.getElementById("admin-section-children-toggle");
    const dropdownEl = document.getElementById("admin-section-children-dropdown");
    const fb = document.getElementById("admin-section-modal-feedback");

    if (!openBtn) {
      console.warn("[Admin] Bouton #btn-manage-services introuvable dans le DOM.");
    }
    if (!modal) {
      console.warn("[Admin] Modale #admin-section-modal introuvable dans le DOM.");
    }

    const closeChildrenDropdown = () => {
      dropdownEl?.classList.add("hidden");
      toggleBtn?.setAttribute("aria-expanded", "false");
    };

    const openFn = () => {
      if (fb) fb.textContent = "";
      closeChildrenDropdown();
      const currentFilterSection = adminState.selectedSection
        ? (adminState.services || []).find(
            (s) => String(s.code_section || "").trim() === adminState.selectedSection
          )
        : null;
      populateSectionModal(currentFilterSection?.id_service ?? currentFilterSection?.id ?? null);
      if (modal) {
        modal.classList.remove("hidden");
        modal.classList.add("flex");
      }
    };

    const closeFn = () => {
      if (fb) fb.textContent = "";
      closeChildrenDropdown();
      if (modal) {
        modal.classList.add("hidden");
        modal.classList.remove("flex");
      }
      adminState.selectedSectionId = null;
    };

    openBtn?.addEventListener("click", openFn);
    document.getElementById("admin-section-close")?.addEventListener("click", closeFn);
    document.getElementById("admin-section-cancel")?.addEventListener("click", closeFn);

    toggleBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      const isHidden = dropdownEl?.classList.contains("hidden");
      if (isHidden) {
        dropdownEl?.classList.remove("hidden");
        toggleBtn?.setAttribute("aria-expanded", "true");
      } else {
        closeChildrenDropdown();
      }
    });

    dropdownEl?.addEventListener("click", (e) => {
      e.stopPropagation();
    });

    document.addEventListener("click", closeChildrenDropdown);

    sel?.addEventListener("change", () => {
      closeChildrenDropdown();
      const val = sel.value ? Number(sel.value) : null;
      populateSectionModal(val);
    });

    document.getElementById("admin-section-save")?.addEventListener("click", async () => {
      if (fb) fb.textContent = "";
      const nomService = (nomInput?.value || "").trim();
      const codeSection = (codeInput?.value || "").trim().toUpperCase();
      const rawParent = parentSel?.value || "";
      const selectedChildIds = new Set(selectedChildrenSet);

      if (!nomService) {
        if (fb) fb.textContent = "Le nom de la section est obligatoire.";
        return;
      }

      const isUpdate = Boolean(adminState.selectedSectionId);
      const url = isUpdate
        ? adminApiUrl(`/api/admin/services/${adminState.selectedSectionId}`)
        : adminApiUrl("/api/admin/services");
      const method = isUpdate ? "PATCH" : "POST";

      const resp = await adminFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom_service: nomService,
          code_section: codeSection || null,
          id_service_parent: rawParent ? Number(rawParent) : null,
        }),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        if (fb) {
          fb.textContent =
            typeof err.detail === "string"
              ? err.detail
              : `Erreur lors de l'enregistrement de la section (${resp.status}).`;
        }
        return;
      }

      const savedSection = await resp.json().catch(() => ({}));
      const effectiveSectionId = Number(
        adminState.selectedSectionId || savedSection.id_service || savedSection.id
      );

      if (effectiveSectionId) {
        const childUpdates = [];
        for (const s of adminState.services || []) {
          const cid = getServiceId(s);
          if (cid === effectiveSectionId) continue;
          const currentParent = s.id_service_parent != null ? Number(s.id_service_parent) : null;
          const shouldBeChild = selectedChildIds.has(cid);

          if (shouldBeChild && currentParent !== effectiveSectionId) {
            childUpdates.push({ id: cid, parentId: effectiveSectionId });
          } else if (!shouldBeChild && currentParent === effectiveSectionId) {
            childUpdates.push({ id: cid, parentId: null });
          }
        }

        for (const upd of childUpdates) {
          const childResp = await adminFetch(adminApiUrl(`/api/admin/services/${upd.id}`), {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id_service_parent: upd.parentId }),
          });
          if (!childResp.ok) {
            const err = await childResp.json().catch(() => ({}));
            if (fb) {
              fb.textContent =
                typeof err.detail === "string"
                  ? err.detail
                  : `Erreur lors de la mise à jour d'un service enfant (${childResp.status}).`;
            }
            return;
          }
        }
      }

      closeFn();
      await loadAdminData();
    });
  }

  return {
    populateUserSectionFilter,
    renderUsersTable,
    bindUsersFilterAndPagination,
    bindAgentModal,
    bindSectionModal,
  };
}