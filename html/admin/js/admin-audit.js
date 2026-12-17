export function setupAdminAudit({ adminState, escapeHtml }) {
  function extractRefusalReason(entry) {
    if (!entry || typeof entry !== "object") return "";

    const raw =
      entry.motif_refus ??
      entry.raison_refus ??
      entry.commentaire_refus ??
      entry.commentaire_decision ??
      entry.motif_decision ??
      entry.commentaire ??
      entry.justification ??
      entry.detail_motif ??
      entry.raison ??
      "";

    return String(raw || "").trim();
  }

  function isRefusedEntry(entry) {
    const text = [
      entry?.statut,
      entry?.statut_global,
      entry?.decision,
      entry?.action,
      entry?.type_action,
      entry?.operation,
      entry?.details,
      entry?.etat,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return text.includes("refus") || text.includes("rejet");
  }

  function formatStatutBadge(statutRaw) {
    const s = String(statutRaw || "").trim().toUpperCase();
    if (s.startsWith("VALID")) {
      return {
        label: "Validé",
        cls: "bg-emerald-100 text-emerald-800 border border-emerald-200",
      };
    }
    if (s.startsWith("REFUS") || s.startsWith("REJET")) {
      return {
        label: "Refusé",
        cls: "bg-rose-100 text-rose-800 border border-rose-200",
      };
    }
    return {
      label: "En Attente",
      cls: "bg-amber-100 text-amber-800 border border-amber-200",
    };
  }

  function renderAuditTable(auditRows = [], absenceRequests = []) {
    const tbody = document.getElementById("admin-audit-tbody");
    if (!tbody) return;

    const rowsAudit = Array.isArray(auditRows) && auditRows.length
      ? auditRows
      : Array.isArray(adminState.audit)
      ? adminState.audit
      : [];

    const rowsAbsences = Array.isArray(absenceRequests) && absenceRequests.length
      ? absenceRequests
      : Array.isArray(adminState.absenceRequests)
      ? adminState.absenceRequests
      : [];

    const filterVal = (document.getElementById("admin-audit-filter")?.value || "")
      .trim()
      .toLowerCase();

    const absenceItems = rowsAbsences.map((req) => {
      const agentNom =
        `${req.agent_nom || req.nom || ""} ${req.agent_prenom || req.prenom || ""}`.trim() ||
        req.login_windows ||
        (req.id_agent ? `Agent #${req.id_agent}` : "Agent");

      const periode =
        req.date_debut && req.date_fin
          ? req.date_debut === req.date_fin
            ? req.date_debut
            : `${req.date_debut} → ${req.date_fin}`
          : "";

      const libellePos =
        req.type_libelle ||
        req.libelle_position ||
        req.type_position ||
        req.code_type ||
        "Absence";

      // req.motif reste bien le motif de la demande (dans la colonne Opération)
      const operation = `${libellePos}${periode ? ` (${periode})` : ""}${
        req.motif ? ` — ${req.motif}` : ""
      }`;

      const badge = formatStatutBadge(req.statut_global || req.statut);
      const valideur = `${req.valideur_prenom || ""} ${req.valideur_nom || req.valideur || ""}`.trim();
      const decisionText = valideur ? `${badge.label} (${valideur})` : badge.label;

      const refused = isRefusedEntry(req);
      const reason = extractRefusalReason(req);

      return {
        horodatage:
          req.date_derniere_modif ||
          req.date_saisie ||
          req.date_decision ||
          req.date_debut ||
          "—",
        agent: agentNom,
        operation,
        decisionText,
        badgeCls: badge.cls,
        isRefused: refused,
        reason,
        searchBlob: `${agentNom} ${operation} ${decisionText} ${reason} ${req.statut_global || ""}`.toLowerCase(),
      };
    });

    const auditItems = rowsAudit.map((r) => {
      const auteur =
        `${r.auteur_prenom || ""} ${r.auteur_nom || ""}`.trim() ||
        r.agent ||
        "Système";

      const operation =
        r.details ||
        r.operation ||
        r.action ||
        r.type_action ||
        "—";

      const actRaw = r.type_action || r.action || r.decision || "Modifié par Admin";
      const actUpper = String(actRaw).toUpperCase();

      let badgeCls = "bg-slate-100 text-slate-700 border border-slate-200";
      if (actUpper.includes("VALID")) {
        badgeCls = "bg-emerald-100 text-emerald-800 border border-emerald-200";
      } else if (actUpper.includes("REFUS") || actUpper.includes("REJET")) {
        badgeCls = "bg-rose-100 text-rose-800 border border-rose-200";
      } else if (actUpper.includes("ATTENTE")) {
        badgeCls = "bg-amber-100 text-amber-800 border border-amber-200";
      }

      const reason = extractRefusalReason(r);
      const refused = isRefusedEntry(r) || Boolean(reason);

      return {
        horodatage: r.date_action || r.horodatage || r.created_at || r.date || "—",
        agent: auteur,
        operation,
        decisionText: actRaw,
        badgeCls,
        isRefused: refused,
        reason,
        searchBlob: `${auteur} ${operation} ${actRaw} ${reason} ${r.date_action || ""}`.toLowerCase(),
      };
    });

    const combined = [...absenceItems, ...auditItems];
    const filtered = filterVal
      ? combined.filter((item) => item.searchBlob.includes(filterVal))
      : combined;

    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="4" class="py-4 text-center text-slate-400">Aucune demande d'absence ou entrée d'audit.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .slice(0, 15)
      .map((item) => {
        const reasonBlock = item.isRefused
          ? `<div class="mt-1 rounded bg-rose-50 border border-rose-200 px-2 py-1 text-[11px] text-rose-800 whitespace-normal">
               <span class="font-semibold">Raison du refus :</span> ${escapeHtml(
                 item.reason || "Non précisée"
               )}
             </div>`
          : "";

        return `
          <tr class="hover:bg-slate-50/70 align-top">
            <td class="py-2 pr-3 text-slate-500 whitespace-nowrap">${escapeHtml(item.horodatage)}</td>
            <td class="py-2 pr-3 font-medium text-slate-800 whitespace-nowrap">${escapeHtml(item.agent)}</td>
            <td class="py-2 pr-3 text-slate-700">${escapeHtml(item.operation)}</td>
            <td class="py-2">
              <span class="px-2 py-0.5 rounded font-semibold text-[11px] ${item.badgeCls}">
                ${escapeHtml(item.decisionText)}
              </span>
              ${reasonBlock}
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function bindAuditFilter() {
    document.getElementById("admin-audit-filter")?.addEventListener("input", () => {
      renderAuditTable(adminState.audit, adminState.absenceRequests);
    });
  }

  return { renderAuditTable, bindAuditFilter };
}