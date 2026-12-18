import { adminApiUrl, adminFetch } from "./admin-api.js";
import { setupAdminTabsAndPreferences } from "./admin-preferences.js?v=4";
import { setupAdminUsers } from "./admin-users.js?v=3";
import { setupAdminPositions } from "./admin-positions.js";
import { setupAdminAudit } from "./admin-audit.js";
import { setupAdminPlaces } from "./admin-places.js?v=2";
import { setupAdminData } from "./admin-data.js";
import { setupAdminCsvImport } from "./admin-csv-import.js?v=2";
import { setupAdminRationnaireExchange } from "./admin-rationnaire.js?v=2";
import { setupAdminNotifications } from "./admin-notifications.js?v=4";

function escapeHtml(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function updateManagerSwitchButton(sessionPayload) {
  const btn = document.getElementById("btn-switch-manager");
  if (!btn) return;

  const user = sessionPayload?.user || {};
  const roleCode = String(user.role?.code_role || user.code_role || "").trim().toUpperCase();
  const canAccessManager =
    roleCode === "ADMIN" ||
    roleCode === "MANAGER" ||
    Boolean(user.acces_admin) ||
    Boolean(user.peut_valider);

  if (!canAccessManager) {
    btn.classList.add("hidden");
    btn.classList.remove("inline-flex");
  }
}

const adminState = {
  agents: [],
  grades: [],
  services: [],
  typesPositions: [],
  lieux: [],
  absenceRequests: [],
  audit: [],
  workflowNiveauxValidation: 2,
  selectedAgentId: null,
  selectedSectionId: null,
  tilesConfig: [],
  selectedSection: "",
  usersPage: 1,
};

function getAgentSectionCode(agent) {
  if (!agent) return "";

  const directCode =
    agent.code_section ??
    agent.section ??
    agent.section_code ??
    agent.service?.code_section ??
    agent.section?.code_section ??
    "";
  if (String(directCode).trim()) {
    return String(directCode).trim();
  }

  const idService = agent.id_service ?? agent.service_id ?? agent.service?.id_service;
  if (idService !== null && idService !== undefined && idService !== "") {
    const match = adminState.services.find(
      (s) => Number(s.id_service ?? s.id) === Number(idService)
    );
    if (match?.code_section) {
      return String(match.code_section).trim();
    }
  }

  return "";
}

let loadAdminData = async () => {};
const reloadAdminData = (...args) => loadAdminData(...args);

const adminUsers = setupAdminUsers({
  adminState,
  escapeHtml,
  getAgentSectionCode,
  adminApiUrl,
  adminFetch,
  loadAdminData: reloadAdminData,
});

const adminPositions = setupAdminPositions({
  adminApiUrl,
  adminFetch,
  setPosFeedback,
  loadAdminData: reloadAdminData,
});

function setCityFeedback(msg, isError = false) {
  const el = document.getElementById("admin-city-feedback");
  if (!el) return;
  el.textContent = msg || "";
  el.className = `text-xs font-medium min-h-[1rem] mb-2 ${
    isError ? "text-rose-700" : "text-emerald-700"
  }`;
}

function setPosFeedback(msg, isError = false) {
  const el = document.getElementById("admin-pos-feedback");
  if (!el) return;
  el.textContent = msg || "";
  el.className = `text-[11px] font-medium min-h-[1rem] ${
    isError ? "text-rose-700" : "text-emerald-700"
  }`;
}

function setPrefsFeedback(msg, isError = false) {
  const fb = document.getElementById("admin-prefs-feedback");
  if (!fb) return;
  fb.textContent = msg || "";
  fb.className = `text-xs font-medium ${isError ? "text-rose-700" : "text-emerald-700"}`;
}

const adminAudit = setupAdminAudit({ adminState, escapeHtml });
const adminPlaces = setupAdminPlaces({
  escapeHtml,
  adminApiUrl,
  adminFetch,
  setCityFeedback,
  loadAdminData: reloadAdminData,
});
const adminData = setupAdminData({
  adminState,
  adminApiUrl,
  adminFetch,
  escapeHtml,
  setCityFeedback,
  adminUsers,
  adminPositions,
  adminAudit,
  adminPlaces,
});
loadAdminData = adminData.loadAdminData;

const adminCsvImport = setupAdminCsvImport({
  adminApiUrl,
  adminFetch,
  loadAdminData: reloadAdminData,
});
const adminRationnaireExchange = setupAdminRationnaireExchange({
  adminApiUrl,
  adminFetch,
});
const adminNotifications = setupAdminNotifications({
  adminApiUrl,
  adminFetch,
  escapeHtml,
});

function bindWorkflowLevels() {
  const selectEl = document.getElementById("admin-workflow-levels");
  if (!selectEl) return;

  let fb = document.getElementById("admin-workflow-feedback");
  if (!fb) {
    fb = document.createElement("p");
    fb.id = "admin-workflow-feedback";
    fb.className = "text-[11px] font-medium min-h-[1rem] mt-1";
    selectEl.parentElement?.appendChild(fb);
  }

  const setFeedback = (msg, isError = false) => {
    fb.textContent = msg || "";
    fb.className = `text-[11px] font-medium min-h-[1rem] mt-1 ${
      isError ? "text-rose-700" : "text-emerald-700"
    }`;
  };

  let isSaving = false;

  selectEl.addEventListener("change", async () => {
    if (isSaving) return;
    const niveaux = Number(selectEl.value);
    if (![1, 2, 3].includes(niveaux)) {
      setFeedback("Nombre de niveaux invalide.", true);
      return;
    }

    isSaving = true;
    selectEl.disabled = true;
    setFeedback("Enregistrement...", false);

    try {
      const resp = await adminFetch(adminApiUrl("/api/admin/workflow/levels"), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ niveaux_validation: niveaux }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setFeedback(data.detail || `Erreur (${resp.status}) lors de l'enregistrement.`, true);
        return;
      }

      setFeedback(`Enregistré : ${niveaux} niveau(x) de validation.`, false);
      await loadAdminData();
    } catch (err) {
      setFeedback(`Erreur réseau : ${err.message}`, true);
    } finally {
      isSaving = false;
      selectEl.disabled = false;
    }
  });
}

function bindAddPositionTypeModal() {
  const openBtn = document.getElementById("btn-add-pos-type");
  const modal = document.getElementById("admin-pos-type-modal");
  const form = document.getElementById("admin-pos-type-form");
  const closeBtn = document.getElementById("admin-pos-type-close");
  const cancelBtn = document.getElementById("admin-pos-type-cancel");
  const saveBtn = document.getElementById("admin-pos-type-save");
  const fb = document.getElementById("admin-pos-type-feedback");

  const codeInput = document.getElementById("admin-pos-type-code");
  const libelleInput = document.getElementById("admin-pos-type-libelle");
  const categorieSelect = document.getElementById("admin-pos-type-categorie");
  const couleurInput = document.getElementById("admin-pos-type-couleur");
  const rationnaireCb = document.getElementById("admin-pos-type-rationnaire");
  const validationCb = document.getElementById("admin-pos-type-validation");

  if (!openBtn || !modal || !form) return;

  const setModalFeedback = (msg, isError = true) => {
    if (!fb) return;
    fb.textContent = msg || "";
    fb.className = `text-[11px] font-medium min-h-[1rem] ${
      isError ? "text-rose-700" : "text-emerald-700"
    }`;
  };

  const openModal = () => {
    form.reset();
    if (couleurInput) couleurInput.value = "#0369a1";
    if (validationCb) validationCb.checked = true;
    setModalFeedback("", false);
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    codeInput?.focus();
  };

  const closeModal = () => {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
    setModalFeedback("", false);
  };

  openBtn.addEventListener("click", openModal);
  closeBtn?.addEventListener("click", closeModal);
  cancelBtn?.addEventListener("click", closeModal);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const codeType = (codeInput?.value || "").trim().toUpperCase();
    const libelle = (libelleInput?.value || "").trim();
    const categorie = (categorieSelect?.value || "").trim();
    const couleurHex = (couleurInput?.value || "#0369a1").trim();
    const compteRationnaire = rationnaireCb?.checked ? 1 : 0;
    const necessiteValidation = validationCb?.checked ? 1 : 0;

    if (!codeType || !libelle || !categorie) {
      setModalFeedback("Renseignez le code, le libellé et la catégorie.", true);
      return;
    }

    if (saveBtn) saveBtn.disabled = true;
    setModalFeedback("", false);

    try {
      const resp = await adminFetch(adminApiUrl("/api/admin/types-positions"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code_type: codeType,
          libelle,
          categorie,
          couleur_hex: couleurHex,
          compte_rationnaire: compteRationnaire,
          necessite_validation: necessiteValidation,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setModalFeedback(data.detail || `Erreur (${resp.status}).`, true);
        return;
      }

      closeModal();
      setPosFeedback(`Type de position « ${libelle} » ajouté.`);
      await loadAdminData();
    } catch (err) {
      setModalFeedback(`Erreur réseau : ${err.message}`, true);
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });
}

let isInitialized = false;

async function initAdminPage() {
  if (isInitialized) return;
  isInitialized = true;

  const statusBadge = document.getElementById("admin-status-badge");
  const sessionLoginEl = document.getElementById("admin-session-login");
  const sessionRoleEl = document.getElementById("admin-session-role");

  setupAdminTabsAndPreferences({ adminState, escapeHtml, setPrefsFeedback });
  adminUsers.bindUsersFilterAndPagination();

  adminPositions.bindForcePositionForm();
  if (typeof adminPositions.bindAbsExcepHoursForm === "function") {
    adminPositions.bindAbsExcepHoursForm();
  }
  bindWorkflowLevels();
  bindAddPositionTypeModal();

  try {
    const resp = await adminFetch(adminApiUrl("/api/auth/session"));
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const data = await resp.json();
    const user = data.user || {};

    if (sessionLoginEl) {
      sessionLoginEl.textContent = `Session Windows : ${user.login_windows || "INCONNU"}`;
    }
    if (sessionRoleEl) {
      sessionRoleEl.textContent = `Profil : ${user.role?.libelle || user.role?.code_role || "Administrateur"}`;
    }
    updateManagerSwitchButton(data);
    if (statusBadge) {
      statusBadge.textContent = "Connecté";
    }
  } catch (err) {
    updateManagerSwitchButton(null);
    if (statusBadge) {
      statusBadge.textContent = "Session non vérifiée";
    }
    console.warn("Session admin non chargée :", err);
  }

  adminAudit.bindAuditFilter();

  adminCsvImport.bindImportAgentsCsv();
  adminCsvImport.bindExportAgentsCsv();
  adminRationnaireExchange.bind();
  adminNotifications.bind();
  adminUsers.bindAgentModal();
  adminUsers.bindSectionModal();

  await loadAdminData();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initAdminPage, { once: true });
} else {
  initAdminPage();
}