export class PositionsTableView {
  constructor(tbodyId = "positions-tbody") {
    this.tbodyId = tbodyId;
  }

  isExceptionalAbsence(pos) {
    const raw = `${pos?.code_type || ""} ${pos?.categorie || ""} ${pos?.type_libelle || ""} ${pos?.libelle || ""}`
      .toUpperCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    return (
      String(pos?.code_type || "").toUpperCase() === "ABS_EXCEPTIONNELLE" ||
      raw.includes("ABS_EXCEPTIONNELLE") ||
      raw.includes("EXCEPTIONNEL")
    );
  }

  parseSlotAndMotif(motifText) {
    const raw = String(motifText || "").trim();
    const match = raw.match(/^\[(\d{2}:\d{2})-(\d{2}:\d{2})\]\s*(.*)$/);
    if (!match) {
      return {
        slotLabel: "—",
        durationLabel: "1h00",
        cleanMotif: raw || "—"
      };
    }

    const [, startTime, endTime, restMotif] = match;
    const [sh, sm] = startTime.split(":").map(Number);
    const [eh, em] = endTime.split(":").map(Number);
    const diffMinutes = Math.max(0, (eh * 60 + em) - (sh * 60 + sm));
    const hours = Math.floor(diffMinutes / 60);
    const mins = diffMinutes % 60;
    const durationLabel = `${hours}h${String(mins).padStart(2, "0")}`;

    return {
      slotLabel: `${startTime} – ${endTime}`,
      durationLabel,
      cleanMotif: restMotif.trim() || "—"
    };
  }

  render(positions) {
    const tbody = document.getElementById(this.tbodyId);
    if (!tbody) return;

    const filtered = (positions || []).filter((pos) => this.isExceptionalAbsence(pos));

    tbody.innerHTML = "";
    if (!filtered.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="py-3 px-3 text-marianne-muted text-xs">
            Aucune demande d'absence exceptionnelle enregistrée.
          </td>
        </tr>
      `;
      return;
    }

    for (const pos of filtered) {
      const { slotLabel, durationLabel, cleanMotif } = this.parseSlotAndMotif(pos.motif);
      const typeLabel = pos.type_libelle || pos.libelle || pos.code_type || "Absence exceptionnelle";
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td class="py-2 px-3 font-medium">${typeLabel}</td>
        <td class="py-2 px-3 font-mono text-xs">${pos.date_debut}</td>
        <td class="py-2 px-3 font-mono text-xs">${slotLabel}</td>
        <td class="py-2 px-3 font-mono text-xs font-semibold">${durationLabel}</td>
        <td class="py-2 px-3"><span class="px-2 py-0.5 rounded text-xs font-semibold bg-slate-100">${pos.statut_global}</span></td>
        <td class="py-2 px-3 text-marianne-muted">${cleanMotif}</td>
      `;
      tbody.appendChild(tr);
    }
  }
}