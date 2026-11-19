export class MonthCalendarView {
  renderAllLegends(typesPositions) {
    const containers = [
      document.getElementById("planning-legend"),
      ...document.querySelectorAll(".tile-planning-legend")
    ].filter(Boolean);

    for (const legend of containers) {
      legend.innerHTML = "";
      for (const tp of typesPositions || []) {
        const badge = document.createElement("span");
        badge.className = "inline-flex items-center gap-1.5";
        badge.innerHTML = `<span class="w-3 h-3 rounded-sm inline-block" style="background:${tp.couleur_hex}"></span>${tp.libelle}`;
        legend.appendChild(badge);
      }
    }
  }

  renderAllCalendars(yearMonth, planning) {
    const [y, m] = yearMonth.split("-").map(Number);
    const firstDay = new Date(y, m - 1, 1);
    const lastDay = new Date(y, m, 0);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const labelText = firstDay.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

    const labels = [
      document.getElementById("current-month-label"),
      ...document.querySelectorAll(".tile-month-label")
    ].filter(Boolean);

    for (const labelEl of labels) {
      labelEl.textContent = labelText;
    }

    const grids = [
      document.getElementById("calendar-grid"),
      ...document.querySelectorAll(".tile-calendar-grid")
    ].filter(Boolean);

    for (const grid of grids) {
      grid.innerHTML = "";

      for (let i = 0; i < startOffset; i++) {
        const empty = document.createElement("div");
        empty.className = "h-12 bg-slate-50 rounded border border-slate-100";
        grid.appendChild(empty);
      }

      for (let day = 1; day <= lastDay.getDate(); day++) {
        const iso = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const matching = (planning || []).filter((p) => p.date_debut <= iso && p.date_fin >= iso);
        const activePos = matching[matching.length - 1];

        const cell = document.createElement("div");
        cell.className = "h-12 rounded border border-marianne-border p-1.5 flex flex-col justify-between";
        if (activePos) {
          cell.style.backgroundColor = `${activePos.couleur_hex}20`;
          cell.style.borderColor = activePos.couleur_hex;
        } else {
          cell.classList.add("bg-white");
        }

        cell.innerHTML = `
          <span class="font-semibold">${day}</span>
          <span class="truncate text-[10px]" style="color: ${activePos ? activePos.couleur_hex : "#575a66"}">
            ${activePos ? activePos.code_type : ""}
          </span>
        `;
        grid.appendChild(cell);
      }
    }
  }
}