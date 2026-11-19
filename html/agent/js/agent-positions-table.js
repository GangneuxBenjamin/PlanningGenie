export class PositionsTableView {
  constructor(tbodyId = "positions-tbody") {
    this.tbodyId = tbodyId;
  }

  render(positions) {
    const tbody = document.getElementById(this.tbodyId);
    if (!tbody) return;

    tbody.innerHTML = "";
    for (const pos of positions || []) {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td class="py-2 px-3 font-medium">${pos.type_libelle}</td>
        <td class="py-2 px-3 font-mono text-xs">${pos.date_debut}</td>
        <td class="py-2 px-3 font-mono text-xs">${pos.date_fin}</td>
        <td class="py-2 px-3"><span class="px-2 py-0.5 rounded text-xs font-semibold bg-slate-100">${pos.statut_global}</span></td>
        <td class="py-2 px-3 text-marianne-muted">${pos.motif || "—"}</td>
      `;
      tbody.appendChild(tr);
    }
  }
}