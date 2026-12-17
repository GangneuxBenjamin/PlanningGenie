export function setupAdminPositions({ adminApiUrl, adminFetch, setPosFeedback, loadAdminData }) {
  function renderPositionSelects(agents, typesPositions) {
    const agentSel = document.getElementById("admin-pos-agent");
    const typeSel = document.getElementById("admin-pos-type");

    if (agentSel) {
      const prev = agentSel.value;
      agentSel.innerHTML = `<option value="">Sélectionner un agent...</option>`;
      for (const a of agents) {
        const opt = document.createElement("option");
        opt.value = String(a.id_agent);
        opt.textContent = `${a.nom || ""} ${a.prenom || ""}`.trim();
        agentSel.appendChild(opt);
      }
      if (prev) agentSel.value = prev;
    }

    if (typeSel) {
      const prev = typeSel.value;
      typeSel.innerHTML = `<option value="">Permission (Congé)</option>`;
      for (const tp of typesPositions) {
        const opt = document.createElement("option");
        opt.value = String(tp.id_type_position);
        opt.textContent = tp.libelle || tp.code_type;
        typeSel.appendChild(opt);
      }
      if (prev) typeSel.value = prev;
    }
  }

  function bindForcePositionForm() {
    const todayStr = new Date().toISOString().slice(0, 10);
    const startInput = document.getElementById("admin-pos-start");
    const endInput = document.getElementById("admin-pos-end");
    if (startInput && !startInput.value) startInput.value = todayStr;
    if (endInput && !endInput.value) endInput.value = todayStr;

    document.getElementById("admin-force-position-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const idAgent = Number(document.getElementById("admin-pos-agent")?.value || 0);
      const idType = Number(document.getElementById("admin-pos-type")?.value || 0);
      const dStart = document.getElementById("admin-pos-start")?.value;
      const dEnd = document.getElementById("admin-pos-end")?.value;

      if (!idAgent || !idType || !dStart || !dEnd) {
        setPosFeedback("Complétez l'agent, le type et les dates.", true);
        return;
      }

      const resp = await adminFetch(adminApiUrl("/api/admin/positions/force"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id_agent: idAgent,
          id_type_position: idType,
          date_debut: dStart,
          date_fin: dEnd,
          motif: "Saisie / forçage Administrateur",
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setPosFeedback(data.detail || `Erreur (${resp.status}).`, true);
        return;
      }
      setPosFeedback("Position enregistrée.");
      await loadAdminData();
    });
  }

  function setMaxAbsExcepHours(hours) {
    const input = document.getElementById("admin-max-abs-excep-heures");
    if (!input || hours === undefined || hours === null) return;
    const val = Number(hours);
    if (!Number.isNaN(val) && val > 0 && val <= 24) {
      input.value = String(val);
    }
  }

  function bindAbsExcepHoursForm() {
    const btn = document.getElementById("btn-save-abs-excep-hours");
    const input = document.getElementById("admin-max-abs-excep-heures");
    const fb = document.getElementById("admin-abs-excep-feedback");
    if (!btn || !input) return;

    const setFeedback = (msg, isError = false) => {
      if (!fb) return;
      fb.textContent = msg || "";
      fb.className = `text-[11px] font-medium min-h-[1rem] ${
        isError ? "text-rose-700" : "text-emerald-700"
      }`;
    };

    btn.addEventListener("click", async () => {
      const hours = Number(input.value);
      if (Number.isNaN(hours) || hours <= 0 || hours > 24) {
        setFeedback("Saisissez un nombre d'heures compris entre 0,5 et 24.", true);
        return;
      }

      btn.disabled = true;
      setFeedback("");
      try {
        const resp = await adminFetch(
          adminApiUrl("/api/admin/parametres/absence-exceptionnelle"),
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ max_heures_par_jour: hours }),
          }
        );
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          setFeedback(data.detail || `Erreur (${resp.status}).`, true);
          return;
        }
        setFeedback(`Limite enregistrée : ${hours} h / jour.`);
        await loadAdminData();
      } catch (err) {
        setFeedback(`Erreur réseau : ${err.message}`, true);
      } finally {
        btn.disabled = false;
      }
    });
  }

  return {
    renderPositionSelects,
    bindForcePositionForm,
    setMaxAbsExcepHours,
    bindAbsExcepHoursForm,
  };
}