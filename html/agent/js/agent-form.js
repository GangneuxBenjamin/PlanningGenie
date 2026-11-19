export class PositionFormController {
  constructor(apiClient, onSuccess) {
    this.apiClient = apiClient;
    this.onSuccess = onSuccess;
  }

  populateTypes(typesPositions) {
    const select = document.getElementById("type-position");
    if (!select) return;

    const currentVal = select.value;
    select.innerHTML = `<option value="">-- Choisir un type --</option>`;

    for (const tp of typesPositions || []) {
      const opt = document.createElement("option");
      opt.value = tp.code_type;
      opt.textContent = `${tp.libelle}${tp.necessite_validation ? " (Validation N+1/N+2)" : ""}`;
      select.appendChild(opt);
    }

    if (currentVal) select.value = currentVal;
  }

  showFeedback(type, msg) {
    const el = document.getElementById("form-feedback");
    if (!el) return;
    el.classList.remove(
      "hidden",
      "bg-red-50", "border-red-300", "text-red-800",
      "bg-emerald-50", "border-emerald-300", "text-emerald-800",
      "bg-amber-50", "border-amber-300", "text-amber-800"
    );
    if (type === "error") el.classList.add("bg-red-50", "border-red-300", "text-red-800");
    else if (type === "success") el.classList.add("bg-emerald-50", "border-emerald-300", "text-emerald-800");
    else el.classList.add("bg-amber-50", "border-amber-300", "text-amber-800");
    el.textContent = msg;
  }

  bind() {
    const form = document.getElementById("position-form");
    if (!form) return;

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        code_type: document.getElementById("type-position")?.value || "",
        date_debut: document.getElementById("date-debut")?.value || "",
        date_fin: document.getElementById("date-fin")?.value || "",
        motif: document.getElementById("motif")?.value.trim() || null
      };

      const { ok, data } = await this.apiClient.createPosition(payload);
      if (!ok) {
        this.showFeedback("error", data.detail || "Erreur lors de l'enregistrement.");
        return;
      }

      const extra = data.chevauchement_detecte ? " (Anomalie de chevauchement signalée)" : "";
      this.showFeedback("success", `Position enregistrée — Statut : ${data.statut_global}${extra}.`);

      const motifEl = document.getElementById("motif");
      if (motifEl) motifEl.value = "";

      if (typeof this.onSuccess === "function") {
        await this.onSuccess();
      }
    });
  }
}