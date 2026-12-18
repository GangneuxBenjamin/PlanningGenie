function formatApiDetail(detail, fallback) {
  if (!detail) return fallback;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => (typeof item === "string" ? item : item?.msg || JSON.stringify(item)))
      .join(" ; ");
  }
  if (typeof detail === "object") {
    return detail.message || JSON.stringify(detail);
  }
  return String(detail);
}

export function setupAdminRationnaireExchange({ adminApiUrl, adminFetch, loadAdminData } = {}) {
  function getFeedbackEl() {
    return document.getElementById("rationnaire-exchange-feedback");
  }

  function showFeedback(message, error = false) {
    const feedback = getFeedbackEl();
    if (!feedback) return;
    feedback.textContent = message || "";
    feedback.className = `w-full min-h-[1rem] text-[11px] ${
      error ? "text-rose-700 font-medium" : "text-emerald-700 font-medium"
    }`;
  }

  async function exportFile(format) {
    const response = await adminFetch(adminApiUrl(`/api/admin/rationnaire/export?format=${format}`));
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(formatApiDetail(body.detail, `Erreur d'export (${response.status}).`));
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `effectif-rationnaire.${format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function bind() {
    for (const format of ["csv", "xlsx"]) {
      document.getElementById(`btn-export-rationnaire-${format}`)?.addEventListener("click", async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        showFeedback("Préparation de l'export...");
        try {
          await exportFile(format);
          showFeedback(`Export rationnaire (${format.toUpperCase()}) téléchargé.`);
        } catch (error) {
          showFeedback(error.message, true);
        } finally {
          button.disabled = false;
        }
      });
    }

    const input = document.getElementById("admin-rationnaire-file-input");
    const importButton = document.getElementById("btn-import-rationnaire");

    importButton?.addEventListener("click", () => {
      if (input) {
        input.value = "";
        input.click();
      }
    });

    input?.addEventListener("change", async () => {
      const files = Array.from(input.files || []);
      if (!files.length) return;

      const form = new FormData();
      files.forEach((file) => form.append("file", file, file.name));

      if (importButton) importButton.disabled = true;
      showFeedback(`Validation et import atomique de ${files.length} fichier(s) en cours...`);

      try {
        const response = await adminFetch(adminApiUrl("/api/admin/rationnaire/import"), {
          method: "POST",
          body: form,
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(formatApiDetail(result.detail, `Erreur d'import (${response.status}).`));
        }

        showFeedback(
          `Import terminé (${files.length} fichier(s)) : ${result.agents_traites ?? 0} agent(s), ${
            result.exclusions_creees ?? 0
          } exclusion(s) créée(s), ${result.exclusions_retirees ?? 0} retirée(s).`,
        );

        if (typeof loadAdminData === "function") {
          await loadAdminData();
        }
      } catch (error) {
        showFeedback(`Import annulé : ${error.message}`, true);
      } finally {
        input.value = "";
        if (importButton) importButton.disabled = false;
      }
    });
  }

  return { bind };
}