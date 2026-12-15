export function formatDateFr(isoOrDateStr) {
  if (!isoOrDateStr) return "";
  const match = String(isoOrDateStr)
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}:\d{2}))?/);
  if (!match) return String(isoOrDateStr);
  const [, year, month, day, time] = match;
  return time ? `${day}/${month}/${year} ${time}` : `${day}/${month}/${year}`;
}

function formatHalfDayLabel(code) {
  const norm = String(code || "").trim().toUpperCase();
  if (norm === "MATIN") return "Matin";
  if (norm === "APRES_MIDI" || norm === "APRES-MIDI") return "Après-midi";
  return "";
}

export class MonthCalendarView {
  constructor(options = {}) {
    this.typesPositions = [];
    this.onPlanningUpdated =
      typeof options.onPlanningUpdated === "function" ? options.onPlanningUpdated : null;
  }

  setTypesPositions(typesPositions) {
    this.typesPositions = Array.isArray(typesPositions) ? typesPositions : [];
  }

  getOverrideLogin() {
    try {
      const storedSession = JSON.parse(sessionStorage.getItem("planning_genie_session") || "null");
      if (storedSession?.auth_mode === "override_dev") {
        return storedSession.user?.login_windows || storedSession.as_login || null;
      }
    } catch {
      // ignore
    }
    return null;
  }

  buildApiUrl(basePath) {
    const login = this.getOverrideLogin();
    if (!login) return basePath;
    const sep = basePath.includes("?") ? "&" : "?";
    return `${basePath}${sep}as_login=${encodeURIComponent(login)}`;
  }

  removeLogoutNavItems() {
    document
      .querySelectorAll('[data-action="logout"], [data-tab="logout"], #logout-btn, .logout-btn')
      .forEach((el) => el.remove());

    document.querySelectorAll("nav a, nav button, aside a, aside button").forEach((el) => {
      const txt = (el.textContent || "").trim().toLowerCase();
      if (txt === "deconnexion" || txt === "déconnexion") {
        el.remove();
      }
    });
  }

  isHiddenType(tp) {
    const raw = `${tp?.code_type || ""} ${tp?.categorie || ""} ${tp?.libelle || ""}`
      .toUpperCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    return raw.includes("A REVOIR") || raw.includes("A_REVOIR");
  }

  isExcludedStatus(statusRaw) {
    const status = String(statusRaw || "")
      .trim()
      .toUpperCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    if (!status) return false;
    if (["REFUSE", "REFUSEE", "ANNULE", "ANNULEE"].includes(status)) return true;
    return status.includes("A REVOIR") || status.includes("A_REVOIR");
  }

  isAbsencePosition(pos) {
    const raw = `${pos?.code_type || ""} ${pos?.categorie || ""} ${pos?.type_libelle || ""} ${pos?.libelle || ""}`
      .toUpperCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    return raw.includes("ABS");
  }

  isExceptionalType(item) {
    const rawType = `${item?.code_type || ""} ${item?.categorie || ""} ${item?.type_libelle || ""} ${item?.libelle || ""}`
      .toUpperCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return rawType.includes("EXCEP");
  }

  isValidatedExceptional(pos) {
    if (!this.isExceptionalType(pos)) {
      return true;
    }

    const status = String(pos?.statut_global || "")
      .trim()
      .toUpperCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    return status === "VALIDE" || status === "VALIDEE";
  }

  computeTemporalStatus(dateDebutStr, dateFinStr) {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
      now.getDate()
    ).padStart(2, "0")}`;

    const start = String(dateDebutStr || "").slice(0, 10);
    const end = String(dateFinStr || start || "").slice(0, 10);

    if (end && end < todayIso) {
      return "PASSÉ";
    }
    if (start && start > todayIso) {
      return "FUTUR";
    }
    return "EN COURS";
  }

  getSelectableTypes() {
    const baseTypes = Array.isArray(this.typesPositions) ? [...this.typesPositions] : [];
    const requiredTypes = [
      { code_type: "PRESENT", libelle: "Présent au poste", couleur_hex: "#16a34a" },
      { code_type: "MISSION", libelle: "Mission extérieure", couleur_hex: "#2563eb" },
      { code_type: "STAGE", libelle: "Stage", couleur_hex: "#0891b2" },
      { code_type: "CONGE", libelle: "Congé", couleur_hex: "#d97706" },
      { code_type: "ABSENCE", libelle: "Absence", couleur_hex: "#dc2626" },
    ];

    for (const reqType of requiredTypes) {
      const exists = baseTypes.some(
        (t) => String(t?.code_type || "").trim().toUpperCase() === reqType.code_type
      );
      if (!exists) {
        baseTypes.push(reqType);
      }
    }

    return baseTypes.filter((tp) => !this.isHiddenType(tp));
  }

  normalizeInitialMotif(rawMotif) {
    const trimmed = String(rawMotif || "").trim();
    if (!trimmed) return "";
    if (/^Position\s+/i.test(trimmed)) return "";
    if (/^Affectation initiale\s*\(/i.test(trimmed)) return "";
    if (/^\[\d{2}:\d{2}-\d{2}:\d{2}\]$/.test(trimmed)) return "";
    return trimmed;
  }

  positionCoversHalfDay(pos, dayIso, halfDay) {
    const start = String(pos?.date_debut || "").slice(0, 10);
    const end = String(pos?.date_fin || start).slice(0, 10);
    if (!start || dayIso < start || dayIso > end) return false;

    const halfStart = String(pos?.demi_journee_debut || "MATIN").toUpperCase();
    const halfEnd = String(pos?.demi_journee_fin || "APRES_MIDI").toUpperCase();

    if (dayIso === start && halfDay === "MATIN" && halfStart === "APRES_MIDI") {
      return false;
    }
    if (dayIso === end && halfDay === "APRES_MIDI" && halfEnd === "MATIN") {
      return false;
    }
    return true;
  }

  computeHalfDaysCount(dateDebut, halfStart, dateFin, halfEnd) {
    if (!dateDebut || !dateFin || dateFin < dateDebut) return 0;
    const d1 = new Date(`${dateDebut}T00:00:00`);
    const d2 = new Date(`${dateFin}T00:00:00`);
    const diffDays = Math.round((d2 - d1) / 86400000);
    let slots = (diffDays + 1) * 2;
    if (halfStart === "APRES_MIDI") slots -= 1;
    if (halfEnd === "MATIN") slots -= 1;
    return Math.max(0, slots * 0.5);
  }

  ensureHalfDaySelects(startInput, endInput) {
    let halfStartSelect = document.getElementById("agent-pos-half-start");
    let halfEndSelect = document.getElementById("agent-pos-half-end");

    const buildSelect = (id, ariaLabel) => {
      const sel = document.createElement("select");
      sel.id = id;
      sel.setAttribute("aria-label", ariaLabel);
      sel.className =
        "mt-1 w-full rounded border border-marianne-border bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-marianne-blue focus:outline-none";
      sel.innerHTML = `
        <option value="MATIN">Matin</option>
        <option value="APRES_MIDI">Après-midi</option>
      `;
      return sel;
    };

    if (!halfStartSelect && startInput?.parentElement) {
      halfStartSelect = buildSelect("agent-pos-half-start", "Demi-journée de début");
      startInput.parentElement.appendChild(halfStartSelect);
    }
    if (!halfEndSelect && endInput?.parentElement) {
      halfEndSelect = buildSelect("agent-pos-half-end", "Demi-journée de fin");
      endInput.parentElement.appendChild(halfEndSelect);
    }

    return { halfStartSelect, halfEndSelect };
  }

  openPlanningModal({ dayIso, halfDay = null, position = null }) {
    const modal = document.getElementById("agent-planning-modal");
    if (!modal) {
      console.warn("Modale #agent-planning-modal introuvable dans le DOM.");
      return;
    }

    const titleEl = document.getElementById("agent-planning-modal-title");
    const feedbackEl = document.getElementById("agent-planning-feedback");
    const typeSelect = document.getElementById("agent-pos-type");
    const startInput = document.getElementById("agent-pos-start");
    const endInput = document.getElementById("agent-pos-end");
    const intituleInput = document.getElementById("agent-pos-intitule");
    const empInput = document.getElementById("agent-pos-emplacement");
    const motifInput = document.getElementById("agent-pos-motif");
    const deleteBtn = document.getElementById("agent-pos-delete");
    const form = document.getElementById("agent-planning-form");

    const { halfStartSelect, halfEndSelect } = this.ensureHalfDaySelects(startInput, endInput);

    if (feedbackEl) {
      feedbackEl.classList.add("hidden");
      feedbackEl.textContent = "";
    }

    const availableTypes = this.getSelectableTypes();
    if (typeSelect) {
      typeSelect.innerHTML = "";
      for (const tp of availableTypes) {
        const opt = document.createElement("option");
        opt.value = tp.code_type;
        opt.textContent = tp.libelle || tp.code_type;
        typeSelect.appendChild(opt);
      }
    }

    const isEdit = Boolean(position && position.id_position);
    const refDateIso = dayIso || position?.date_debut || "";
    const halfSuffix = halfDay ? ` — ${formatHalfDayLabel(halfDay)}` : "";
    if (titleEl) {
      titleEl.textContent = isEdit
        ? `Modifier ma position (${formatDateFr(refDateIso)}${halfSuffix})`
        : `Définir ma position (${formatDateFr(dayIso || "")}${halfSuffix})`;
    }

    if (typeSelect) {
      const targetCode = String(
        position?.code_type || availableTypes[0]?.code_type || "PRESENT"
      ).toUpperCase();
      if (!Array.from(typeSelect.options).some((o) => o.value === targetCode)) {
        const opt = document.createElement("option");
        opt.value = targetCode;
        opt.textContent = position?.libelle || position?.type_libelle || targetCode;
        typeSelect.appendChild(opt);
      }
      typeSelect.value = targetCode;
    }

    const now = new Date();
    const fallbackDay = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
      now.getDate()
    ).padStart(2, "0")}`;

    if (startInput) startInput.value = position?.date_debut || dayIso || fallbackDay;
    if (endInput) endInput.value = position?.date_fin || dayIso || fallbackDay;

    if (halfStartSelect) {
      halfStartSelect.value = isEdit
        ? String(position?.demi_journee_debut || "MATIN").toUpperCase()
        : halfDay || "MATIN";
    }
    if (halfEndSelect) {
      halfEndSelect.value = isEdit
        ? String(position?.demi_journee_fin || "APRES_MIDI").toUpperCase()
        : halfDay || "APRES_MIDI";
    }

    if (intituleInput) intituleInput.value = position?.intitule || "";
    if (empInput) empInput.value = position?.emplacement || "";
    if (motifInput) {
      motifInput.value = isEdit ? this.normalizeInitialMotif(position?.motif) : "";
      motifInput.required = true;
    }

    const closeModal = () => {
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    };

    if (deleteBtn) {
      deleteBtn.classList.toggle("hidden", !isEdit);
      deleteBtn.onclick = async () => {
        if (!isEdit) return;
        const resp = await fetch(
          this.buildApiUrl(`/api/agent/planning/position/${position.id_position}`),
          { method: "DELETE" }
        );
        if (!resp.ok) {
          const err = await resp.json().catch(() => ({}));
          if (feedbackEl) {
            feedbackEl.className = "rounded border px-3 py-2 text-xs bg-red-50 border-red-300 text-red-800";
            feedbackEl.textContent = err.detail || `Erreur (${resp.status}) lors de la suppression.`;
            feedbackEl.classList.remove("hidden");
          }
          return;
        }
        closeModal();
        if (this.onPlanningUpdated) await this.onPlanningUpdated();
      };
    }

    const closeBtn = document.getElementById("agent-planning-modal-close");
    const cancelBtn = document.getElementById("agent-pos-cancel");
    if (closeBtn) closeBtn.onclick = closeModal;
    if (cancelBtn) cancelBtn.onclick = closeModal;

    if (form) {
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        const codeType = (typeSelect?.value || "PRESENT").toUpperCase();
        const dateDebut = startInput?.value || "";
        const dateFin = endInput?.value || "";
        const demiJourneeDebut = (halfStartSelect?.value || "MATIN").toUpperCase();
        const demiJourneeFin = (halfEndSelect?.value || "APRES_MIDI").toUpperCase();
        const intitule = (intituleInput?.value || "").trim();
        const emplacement = (empInput?.value || "").trim();
        const motif = (motifInput?.value || "").trim();

        if (!dateDebut || !dateFin || dateFin < dateDebut) {
          if (feedbackEl) {
            feedbackEl.className = "rounded border px-3 py-2 text-xs bg-red-50 border-red-300 text-red-800";
            feedbackEl.textContent = "La date de fin doit être postérieure ou égale à la date de début.";
            feedbackEl.classList.remove("hidden");
          }
          return;
        }

        if (dateDebut === dateFin && demiJourneeDebut === "APRES_MIDI" && demiJourneeFin === "MATIN") {
          if (feedbackEl) {
            feedbackEl.className = "rounded border px-3 py-2 text-xs bg-red-50 border-red-300 text-red-800";
            feedbackEl.textContent = "Sur une même journée, la fin ne peut pas être le matin si le début est l'après-midi.";
            feedbackEl.classList.remove("hidden");
          }
          return;
        }

        if (!motif) {
          if (feedbackEl) {
            feedbackEl.className = "rounded border px-3 py-2 text-xs bg-red-50 border-red-300 text-red-800";
            feedbackEl.textContent = "Le motif est obligatoire.";
            feedbackEl.classList.remove("hidden");
          }
          motifInput?.focus();
          return;
        }

        const dureeJours = this.computeHalfDaysCount(
          dateDebut,
          demiJourneeDebut,
          dateFin,
          demiJourneeFin
        );

        const url = isEdit
          ? this.buildApiUrl(`/api/agent/planning/position/${position.id_position}`)
          : this.buildApiUrl("/api/agent/planning/position");
        const method = isEdit ? "PATCH" : "POST";

        const body = {
          code_type: codeType,
          date_debut: dateDebut,
          date_fin: dateFin,
          demi_journee_debut: demiJourneeDebut,
          demi_journee_fin: demiJourneeFin,
          duree_heures: dureeJours,
          intitule: intitule || null,
          emplacement: emplacement || null,
          motif,
        };

        const resp = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });

        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          if (feedbackEl) {
            feedbackEl.className = "rounded border px-3 py-2 text-xs bg-red-50 border-red-300 text-red-800";
            feedbackEl.textContent =
              typeof data.detail === "string"
                ? data.detail
                : `Erreur (${resp.status}) lors de l'enregistrement.`;
            feedbackEl.classList.remove("hidden");
          }
          return;
        }

        closeModal();
        if (this.onPlanningUpdated) {
          await this.onPlanningUpdated();
        }
      };
    }

    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }

  renderAllLegends(typesPositions) {
    this.removeLogoutNavItems();
    this.setTypesPositions(typesPositions);

    const containers = [
      document.getElementById("planning-legend"),
      ...document.querySelectorAll(".tile-planning-legend"),
    ].filter(Boolean);

    const filteredTypes = (typesPositions || []).filter((tp) => !this.isHiddenType(tp));

    for (const legend of containers) {
      legend.innerHTML = "";
      for (const tp of filteredTypes) {
        const badge = document.createElement("span");
        badge.className = "inline-flex items-center gap-1.5";
        badge.innerHTML = `<span class="w-3 h-3 rounded-sm inline-block" style="background:${tp.couleur_hex}"></span>${tp.libelle}`;
        legend.appendChild(badge);
      }
    }
  }

  renderAllCalendars(yearMonth, planning) {
    this.removeLogoutNavItems();

    const [y, m] = yearMonth.split("-").map(Number);
    const firstDay = new Date(y, m - 1, 1);
    const lastDay = new Date(y, m, 0);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const labelText = firstDay.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

    const escapeHtml = (str) =>
      String(str ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");

    const visiblePlanning = (planning || []).filter((p) => {
      if (this.isHiddenType(p)) return false;
      if (this.isExcludedStatus(p?.statut_global)) return false;
      return this.isValidatedExceptional(p);
    });

    const labels = [
      document.getElementById("current-month-label"),
      ...document.querySelectorAll(".tile-month-label"),
    ].filter(Boolean);

    for (const labelEl of labels) {
      labelEl.textContent = labelText;
    }

    const grids = [
      document.getElementById("calendar-grid"),
      ...document.querySelectorAll(".tile-calendar-grid"),
    ].filter(Boolean);

    const buildTooltip = (pos, halfLabel) => {
      if (!pos) return `${halfLabel} : Cliquer pour définir une position`;
      const intitule = (pos.intitule || "").trim();
      const lieu = (pos.emplacement || "").trim();
      const posLabel = pos.libelle || pos.code_type || "";
      const motif = this.normalizeInitialMotif(pos.motif);
      const parts = [`${halfLabel} — ${posLabel}`];
      if (intitule) parts.push(`Intitulé : ${intitule}`);
      if (lieu) parts.push(`Lieu : ${lieu}`);
      if (motif) parts.push(`Motif : ${motif}`);
      parts.push("(Cliquer pour modifier)");
      return parts.join(" • ");
    };

    for (const grid of grids) {
      grid.innerHTML = "";

      for (let i = 0; i < startOffset; i++) {
        const empty = document.createElement("div");
        empty.className = "h-16 bg-slate-50 rounded border border-slate-100";
        grid.appendChild(empty);
      }

      for (let day = 1; day <= lastDay.getDate(); day++) {
        const iso = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

        const matinMatches = visiblePlanning.filter((p) =>
          this.positionCoversHalfDay(p, iso, "MATIN")
        );
        const apremMatches = visiblePlanning.filter((p) =>
          this.positionCoversHalfDay(p, iso, "APRES_MIDI")
        );

        const matinPos = matinMatches[matinMatches.length - 1] || null;
        const apremPos = apremMatches[apremMatches.length - 1] || null;

        const cell = document.createElement("div");
        cell.className =
          "h-16 rounded border border-marianne-border bg-white overflow-hidden flex flex-col";

        const isSameFullDayPos =
          matinPos &&
          apremPos &&
          matinPos.id_position &&
          matinPos.id_position === apremPos.id_position;

        if (isSameFullDayPos) {
          const displayLabel =
            (matinPos.intitule || "").trim() || matinPos.libelle || matinPos.code_type || "";
          cell.classList.add(
            "p-1.5",
            "justify-between",
            "cursor-pointer",
            "hover:ring-2",
            "hover:ring-marianne-blue/30",
            "transition"
          );
          cell.style.backgroundColor = `${matinPos.couleur_hex}20`;
          cell.style.borderColor = matinPos.couleur_hex;
          cell.title = buildTooltip(matinPos, "Journée");
          cell.innerHTML = `
            <span class="font-semibold text-xs">${day}</span>
            <span class="truncate text-[10px]" style="color: ${matinPos.couleur_hex}">
              ${escapeHtml(displayLabel)}
            </span>
          `;
          cell.addEventListener("click", () => {
            this.openPlanningModal({ dayIso: iso, position: matinPos });
          });
        } else {
          const matinSlot = document.createElement("div");
          matinSlot.className =
            "flex-1 px-1.5 py-0.5 flex items-center justify-between gap-1 border-b border-slate-200/80 cursor-pointer hover:brightness-95 transition";
          matinSlot.title = buildTooltip(matinPos, "Matin");

          if (matinPos) {
            const label =
              (matinPos.intitule || "").trim() || matinPos.libelle || matinPos.code_type || "";
            matinSlot.style.backgroundColor = `${matinPos.couleur_hex}22`;
            matinSlot.innerHTML = `
              <span class="font-semibold text-[11px] shrink-0">${day}</span>
              <span class="truncate text-[9px] font-medium" style="color: ${matinPos.couleur_hex}">
                AM · ${escapeHtml(label)}
              </span>
            `;
          } else {
            matinSlot.innerHTML = `
              <span class="font-semibold text-[11px] shrink-0">${day}</span>
              <span class="text-[9px] text-slate-400">Matin</span>
            `;
          }
          matinSlot.addEventListener("click", () => {
            this.openPlanningModal({ dayIso: iso, halfDay: "MATIN", position: matinPos });
          });

          const apremSlot = document.createElement("div");
          apremSlot.className =
            "flex-1 px-1.5 py-0.5 flex items-center justify-end gap-1 cursor-pointer hover:brightness-95 transition";
          apremSlot.title = buildTooltip(apremPos, "Après-midi");

          if (apremPos) {
            const label =
              (apremPos.intitule || "").trim() || apremPos.libelle || apremPos.code_type || "";
            apremSlot.style.backgroundColor = `${apremPos.couleur_hex}22`;
            apremSlot.innerHTML = `
              <span class="truncate text-[9px] font-medium" style="color: ${apremPos.couleur_hex}">
                PM · ${escapeHtml(label)}
              </span>
            `;
          } else {
            apremSlot.innerHTML = `<span class="text-[9px] text-slate-400">Après-midi</span>`;
          }
          apremSlot.addEventListener("click", () => {
            this.openPlanningModal({ dayIso: iso, halfDay: "APRES_MIDI", position: apremPos });
          });

          cell.append(matinSlot, apremSlot);
        }

        grid.appendChild(cell);
      }
    }
  }

  renderSituationTable(containerId, positions) {
    const tbody = document.getElementById(containerId);
    if (!tbody) return;

    const escapeHtml = (str) =>
      String(str ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");

    const rows = (positions || []).filter(
      (p) =>
        !this.isHiddenType(p) &&
        !this.isExcludedStatus(p?.statut_global) &&
        this.isValidatedExceptional(p)
    );

    tbody.innerHTML = "";
    if (!rows.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" class="py-3 px-4 text-slate-500 text-sm">Aucune position enregistrée.</td>
        </tr>
      `;
      return;
    }

    for (const item of rows) {
      const typeLabel = item.intitule || item.type_libelle || item.libelle || item.code_type || "";
      const temporalStatus = this.computeTemporalStatus(item.date_debut, item.date_fin);
      const halfStart = formatHalfDayLabel(item.demi_journee_debut);
      const halfEnd = formatHalfDayLabel(item.demi_journee_fin);

      const dateDebutDisplay = halfStart
        ? `${formatDateFr(item.date_debut)} (${halfStart})`
        : formatDateFr(item.date_debut);
      const dateFinDisplay = halfEnd
        ? `${formatDateFr(item.date_fin)} (${halfEnd})`
        : formatDateFr(item.date_fin);

      let badgeClass = "bg-emerald-50 text-emerald-700 border-emerald-200";
      if (temporalStatus === "PASSÉ") {
        badgeClass = "bg-slate-100 text-slate-600 border-slate-200";
      } else if (temporalStatus === "FUTUR") {
        badgeClass = "bg-blue-50 text-blue-700 border-blue-200";
      }

      const tr = document.createElement("tr");
      tr.className = "border-b border-slate-200 text-sm";
      tr.innerHTML = `
        <td class="py-2.5 px-4 font-medium text-slate-900">${escapeHtml(typeLabel)}</td>
        <td class="py-2.5 px-4 text-slate-700">${escapeHtml(dateDebutDisplay)}</td>
        <td class="py-2.5 px-4 text-slate-700">${escapeHtml(dateFinDisplay)}</td>
        <td class="py-2.5 px-4">
          <span class="inline-block px-2 py-0.5 rounded text-xs font-semibold border ${badgeClass}">
            ${escapeHtml(temporalStatus)}
          </span>
        </td>
      `;
      tbody.appendChild(tr);
    }
  }

  renderColorSettings(containerId, typesPositions, onColorUpdated) {
    const container = document.getElementById(containerId);
    const modal = document.getElementById("color-picker-modal");
    if (!container || !modal) return;

    const types = (Array.isArray(typesPositions) ? typesPositions : []).filter(
      (tp) => !this.isHiddenType(tp)
    );
    container.innerHTML = "";

    const basicGrid = modal.querySelector("#basic-colors-grid");
    const customGrid = modal.querySelector("#custom-colors-grid");
    const addCustomBtn = modal.querySelector("#btn-add-custom-color");
    const svPad = modal.querySelector("#color-sv-pad");
    const svCursor = modal.querySelector("#color-sv-cursor");
    const vBar = modal.querySelector("#color-v-bar");
    const vCursor = modal.querySelector("#color-v-cursor");
    const previewBox = modal.querySelector("#color-preview-box");
    const modalTitle = modal.querySelector("#color-modal-title");
    const feedbackEl = modal.querySelector("#color-save-feedback");
    const hInput = modal.querySelector("#input-hsv-h");
    const sInput = modal.querySelector("#input-hsv-s");
    const vInput = modal.querySelector("#input-hsv-v");
    const rInput = modal.querySelector("#input-rgb-r");
    const gInput = modal.querySelector("#input-rgb-g");
    const bInput = modal.querySelector("#input-rgb-b");
    const hexInput = modal.querySelector("#input-color-hex");
    const okBtn = modal.querySelector("#btn-color-ok");
    const cancelBtn = modal.querySelector("#btn-color-cancel");
    const closeBtn = modal.querySelector("#btn-color-modal-close");

    const basicPalette = [
      "#000000", "#800000", "#005500", "#804000", "#00aa00", "#808000", "#00ff00", "#80ff00",
      "#000080", "#800080", "#005580", "#804080", "#00aa80", "#808080", "#00ff80", "#80ff80",
      "#0000ff", "#8000ff", "#0055ff", "#8040ff", "#00aaff", "#8080ff", "#00ffff", "#80ffff",
      "#400000", "#ff0000", "#404000", "#ff5500", "#408000", "#ff8000", "#40ff00", "#ffff00",
      "#400080", "#ff0080", "#404080", "#ff5580", "#408080", "#ff8080", "#40ff80", "#ffff80",
      "#4000ff", "#ff00ff", "#4040ff", "#ff55ff", "#4080ff", "#ff80ff", "#40ffff", "#ffffff"
    ];

    const customStorageKey = "planning_genie_custom_colors_v1";
    let customColors = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(customStorageKey) || "[]");
      customColors = Array.isArray(parsed) ? parsed.slice(0, 16) : [];
    } catch {
      customColors = [];
    }
    while (customColors.length < 16) {
      customColors.push("#FFFFFF");
    }

    const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

    const hexToRgb = (hex) => {
      const clean = String(hex || "#000000").replace("#", "").trim();
      const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0").slice(0, 6);
      const num = Number.parseInt(full, 16);
      if (Number.isNaN(num)) return { r: 0, g: 0, b: 0 };
      return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
    };

    const rgbToHex = ({ r, g, b }) =>
      `#${[r, g, b]
        .map((n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()}`;

    const rgbToHsv255 = ({ r, g, b }) => {
      const rn = clamp(r, 0, 255) / 255;
      const gn = clamp(g, 0, 255) / 255;
      const bn = clamp(b, 0, 255) / 255;
      const max = Math.max(rn, gn, bn);
      const min = Math.min(rn, gn, bn);
      const d = max - min;

      let h = 0;
      if (d !== 0) {
        if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
        else if (max === gn) h = ((bn - rn) / d + 2) * 60;
        else h = ((rn - gn) / d + 4) * 60;
      }
      const s = max === 0 ? 0 : (d / max) * 255;
      const v = max * 255;

      return { h: Math.round(h), s: Math.round(s), v: Math.round(v) };
    };

    const hsv255ToRgb = ({ h, s, v }) => {
      const hn = ((Number(h) % 360) + 360) % 360;
      const sn = clamp(Number(s), 0, 255) / 255;
      const vn = clamp(Number(v), 0, 255) / 255;

      const c = vn * sn;
      const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
      const m = vn - c;

      let r1 = 0, g1 = 0, b1 = 0;
      if (hn < 60) { r1 = c; g1 = x; }
      else if (hn < 120) { r1 = x; g1 = c; }
      else if (hn < 180) { g1 = c; b1 = x; }
      else if (hn < 240) { g1 = x; b1 = c; }
      else if (hn < 300) { r1 = x; b1 = c; }
      else { r1 = c; b1 = x; }

      return {
        r: Math.round((r1 + m) * 255),
        g: Math.round((g1 + m) * 255),
        b: Math.round((b1 + m) * 255),
      };
    };

    let activeType = null;
    let activeSwatchEl = null;
    let activeSquareEl = null;
    let state = { h: 0, s: 0, v: 0, hex: "#000000" };

    const syncUiFromState = (updateInputs = true) => {
      const rgb = hsv255ToRgb(state);
      const hex = rgbToHex(rgb);
      state.hex = hex;

      const pureHueRgb = hsv255ToRgb({ h: state.h, s: 255, v: 255 });
      if (svPad) {
        svPad.style.background = `
          linear-gradient(to top, #000000, transparent),
          linear-gradient(to right, #ffffff, ${rgbToHex(pureHueRgb)})
        `;
      }

      const xPct = clamp(state.s / 255, 0, 1) * 100;
      const yPct = (1 - clamp(state.v / 255, 0, 1)) * 100;
      if (svCursor) {
        svCursor.style.left = `${xPct}%`;
        svCursor.style.top = `${yPct}%`;
      }
      if (vCursor) {
        vCursor.style.top = `${yPct}%`;
      }
      if (previewBox) {
        previewBox.style.backgroundColor = hex;
      }

      if (updateInputs && hInput) {
        hInput.value = String(state.h);
        sInput.value = String(state.s);
        vInput.value = String(state.v);
        rInput.value = String(rgb.r);
        gInput.value = String(rgb.g);
        bInput.value = String(rgb.b);
        hexInput.value = hex;
      }
    };

    const setFromHex = (hexStr) => {
      const clean = String(hexStr || "").trim();
      const normalized = /^#?[0-9A-Fa-f]{6}$/.test(clean)
        ? (clean.startsWith("#") ? clean : `#${clean}`).toUpperCase()
        : "#000000";
      const rgb = hexToRgb(normalized);
      state = { ...rgbToHsv255(rgb), hex: normalized };
      syncUiFromState(true);
    };

    const renderPaletteGrids = () => {
      if (basicGrid) {
        basicGrid.innerHTML = "";
        for (const col of basicPalette) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "h-5 w-full border border-slate-400 hover:scale-105 transition";
          btn.style.backgroundColor = col;
          btn.title = col;
          btn.addEventListener("click", () => setFromHex(col));
          basicGrid.appendChild(btn);
        }
      }

      if (customGrid) {
        customGrid.innerHTML = "";
        for (const col of customColors) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "h-5 w-full border border-slate-400 hover:scale-105 transition";
          btn.style.backgroundColor = col;
          btn.title = col;
          btn.addEventListener("click", () => setFromHex(col));
          customGrid.appendChild(btn);
        }
      }
    };

    const openModalForType = (tp, squareEl, swatchEl) => {
      activeType = tp;
      activeSquareEl = squareEl;
      activeSwatchEl = swatchEl;
      if (feedbackEl) feedbackEl.textContent = "";
      if (modalTitle) {
        modalTitle.textContent = `Couleur — ${tp.libelle || tp.code_type}`;
      }
      renderPaletteGrids();
      setFromHex((tp.couleur_hex || "#2563EB").toUpperCase());
      modal.classList.remove("hidden");
      modal.classList.add("flex");
    };

    const closeModal = () => {
      modal.classList.add("hidden");
      modal.classList.remove("flex");
      activeType = null;
      activeSquareEl = null;
      activeSwatchEl = null;
    };

    const attachDrag = (el, onMove) => {
      if (!el || el.dataset.dragBound === "1") return;
      el.dataset.dragBound = "1";
      const handlePointer = (clientX, clientY) => {
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const rx = clamp((clientX - rect.left) / rect.width, 0, 1);
        const ry = clamp((clientY - rect.top) / rect.height, 0, 1);
        onMove(rx, ry);
      };

      el.addEventListener("mousedown", (e) => {
        e.preventDefault();
        handlePointer(e.clientX, e.clientY);
        const onMouseMove = (ev) => handlePointer(ev.clientX, ev.clientY);
        const onMouseUp = () => {
          window.removeEventListener("mousemove", onMouseMove);
          window.removeEventListener("mouseup", onMouseUp);
        };
        window.addEventListener("mousemove", onMouseMove);
        window.addEventListener("mouseup", onMouseUp);
      });
    };

    attachDrag(svPad, (rx, ry) => {
      state.s = Math.round(rx * 255);
      state.v = Math.round((1 - ry) * 255);
      syncUiFromState(true);
    });

    attachDrag(vBar, (_rx, ry) => {
      state.v = Math.round((1 - ry) * 255);
      syncUiFromState(true);
    });

    if (modal.dataset.bound !== "1") {
      modal.dataset.bound = "1";

      const onHsvOrRgbInput = () => {
        if (document.activeElement === rInput || document.activeElement === gInput || document.activeElement === bInput) {
          const rgb = {
            r: clamp(Number(rInput.value) || 0, 0, 255),
            g: clamp(Number(gInput.value) || 0, 0, 255),
            b: clamp(Number(bInput.value) || 0, 0, 255),
          };
          state = { ...rgbToHsv255(rgb), hex: rgbToHex(rgb) };
          syncUiFromState(false);
          hInput.value = String(state.h);
          sInput.value = String(state.s);
          vInput.value = String(state.v);
          hexInput.value = state.hex;
          return;
        }

        state.h = clamp(Number(hInput.value) || 0, 0, 360);
        state.s = clamp(Number(sInput.value) || 0, 0, 255);
        state.v = clamp(Number(vInput.value) || 0, 0, 255);
        const rgb = hsv255ToRgb(state);
        state.hex = rgbToHex(rgb);
        syncUiFromState(false);
        rInput.value = String(rgb.r);
        gInput.value = String(rgb.g);
        bInput.value = String(rgb.b);
        hexInput.value = state.hex;
      };

      [hInput, sInput, vInput, rInput, gInput, bInput].forEach((inp) => {
        inp?.addEventListener("input", onHsvOrRgbInput);
      });

      hexInput?.addEventListener("change", () => setFromHex(hexInput.value));

      addCustomBtn?.addEventListener("click", () => {
        customColors = [state.hex, ...customColors.filter((c) => c !== state.hex)].slice(0, 16);
        localStorage.setItem(customStorageKey, JSON.stringify(customColors));
        renderPaletteGrids();
        if (feedbackEl) feedbackEl.textContent = `Ajoutée : ${state.hex}`;
      });

      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
      });
    }

    if (cancelBtn) cancelBtn.onclick = closeModal;
    if (closeBtn) closeBtn.onclick = closeModal;

    if (okBtn) {
      okBtn.onclick = async () => {
        if (!activeType) return;

        const url = this.buildApiUrl("/api/agent/settings/colors");
        const resp = await fetch(url, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id_type_position: activeType.id_type_position,
            couleur_hex: state.hex,
          }),
        });

        if (!resp.ok) {
          const errText = await resp.text();
          console.error("Erreur PATCH couleur:", resp.status, errText);
          if (feedbackEl) feedbackEl.textContent = `Erreur (${resp.status}) : ${errText}`;
          return;
        }

        const savedType = activeType;
        savedType.couleur_hex = state.hex;
        if (activeSquareEl) activeSquareEl.style.backgroundColor = state.hex;
        if (activeSwatchEl) activeSwatchEl.style.backgroundColor = state.hex;

        closeModal();

        if (typeof onColorUpdated === "function") {
          onColorUpdated(savedType.id_type_position, savedType.code_type, state.hex);
        }
      };
    }

    for (const tp of types) {
      const currentColor = (tp.couleur_hex || "#2563EB").toUpperCase();

      const card = document.createElement("div");
      card.className = "flex items-center justify-between gap-3 p-3 rounded border border-marianne-border bg-white";

      const left = document.createElement("div");
      left.className = "flex items-center gap-3 min-w-0";

      const square = document.createElement("span");
      square.className = "w-4 h-4 rounded-[2px] shrink-0 border border-black/15";
      square.style.backgroundColor = currentColor;

      const label = document.createElement("span");
      label.className = "text-sm font-medium truncate";
      label.textContent = tp.libelle || tp.code_type;

      left.append(square, label);

      const swatchBtn = document.createElement("button");
      swatchBtn.type = "button";
      swatchBtn.className =
        "w-16 h-7 rounded border border-marianne-border cursor-pointer shrink-0 hover:ring-2 hover:ring-marianne-blue/40 transition";
      swatchBtn.style.backgroundColor = currentColor;
      swatchBtn.title = `Modifier la couleur (${currentColor})`;
      swatchBtn.addEventListener("click", () => openModalForType(tp, square, swatchBtn));

      card.append(left, swatchBtn);
      container.appendChild(card);
    }
  }
}