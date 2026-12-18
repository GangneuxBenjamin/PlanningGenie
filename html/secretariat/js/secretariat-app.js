import { authFetch, currentMonthStr } from "./secretariat-utils.js?v=1";
import { exportTabData } from "./secretariat-export.js?v=1";
import { closeAgentDrawer, renderAll, updateMonthLabel } from "./secretariat-render.js?v=1";

(() => {
  const state = {
    month: currentMonthStr(),
    serviceId: "",
    search: "",
    positionFilter: "",
    sortBy: "agent",
    sortDir: "asc",
    activeTab: "overview",
    data: null,
  };

  let initialized = false;

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll(".sec-panel").forEach((panel) => panel.classList.add("hidden"));
    document.getElementById(`sec-panel-${tabName}`)?.classList.remove("hidden");
    document.getElementById("sec-overview-kpis")?.classList.toggle("hidden", tabName !== "overview");
    document.querySelectorAll("[data-sec-tab]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.secTab === tabName);
    });
  }

  async function fetchOverview() {
    const params = new URLSearchParams();
    if (state.month) params.set("month", state.month);
    if (state.serviceId) params.set("service_id", state.serviceId);
    if (state.search.trim()) params.set("search", state.search.trim());
    const res = await authFetch(`/api/secretariat/overview?${params.toString()}`);
    if (res.status === 401) {
      window.location.assign("/");
      return;
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || `Erreur HTTP ${res.status}`);
    }
    state.data = await res.json();
    renderAll(state);
  }

  function shiftMonth(delta) {
    const [y, m] = state.month.split("-").map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    state.month = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
    const mp = document.getElementById("month-picker");
    if (mp) mp.value = state.month;
    updateMonthLabel(state.month);
    fetchOverview().catch(handleError);
  }

  function handleError(err) {
    console.error(err);
    alert(err.message || "Erreur lors du chargement de la vue Secrétariat.");
  }

  function init() {
    if (initialized) return;
    initialized = true;
    updateMonthLabel(state.month);

    document.querySelectorAll("[data-sec-tab]").forEach((btn) => {
      btn.addEventListener("click", () => btn.dataset.secTab && switchTab(btn.dataset.secTab));
    });

    document.querySelectorAll("[data-export-tab]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await exportTabData(state, btn.dataset.exportTab, btn.dataset.exportFmt || "csv");
        } catch (error) {
          handleError(error);
        }
      });
    });

    document.getElementById("sec-filter-position")?.addEventListener("change", (e) => {
      state.positionFilter = e.target.value || "";
      renderAll(state);
    });

    document.querySelectorAll("[data-quick-pos]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.positionFilter = btn.dataset.quickPos || "";
        renderAll(state);
      });
    });

    document.querySelectorAll("[data-sort]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.sort;
        if (!key) return;
        state.sortDir = state.sortBy === key && state.sortDir === "asc" ? "desc" : "asc";
        state.sortBy = key;
        renderAll(state);
      });
    });

    document.getElementById("sec-drawer-close")?.addEventListener("click", closeAgentDrawer);
    document.getElementById("sec-drawer-backdrop")?.addEventListener("click", closeAgentDrawer);

    document.getElementById("btn-logout")?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const response = await authFetch("/api/auth/logout", { method: "POST" });
        if (!response.ok) throw new Error(`Erreur HTTP ${response.status}`);
        window.location.assign("/");
      } catch (error) {
        button.disabled = false;
        handleError(error);
      }
    });

    const monthPicker = document.getElementById("month-picker");
    if (monthPicker) {
      monthPicker.value = state.month;
      monthPicker.addEventListener("change", () => {
        state.month = monthPicker.value || currentMonthStr();
        updateMonthLabel(state.month);
        fetchOverview().catch(handleError);
      });
    }

    (document.getElementById("sec-prev-month") || document.getElementById("btn-prev-month"))?.addEventListener("click", () => shiftMonth(-1));
    (document.getElementById("sec-next-month") || document.getElementById("btn-next-month"))?.addEventListener("click", () => shiftMonth(1));
    document.getElementById("sec-today-month")?.addEventListener("click", () => {
      state.month = currentMonthStr();
      const mp = document.getElementById("month-picker");
      if (mp) mp.value = state.month;
      updateMonthLabel(state.month);
      fetchOverview().catch(handleError);
    });

    (document.getElementById("sec-filter-service") || document.getElementById("service-filter"))?.addEventListener("change", (e) => {
      state.serviceId = e.target.value;
      fetchOverview().catch(handleError);
    });

    const searchInput = document.getElementById("sec-filter-search") || document.getElementById("search-input");
    if (searchInput) {
      let searchTimer = null;
      searchInput.addEventListener("input", (e) => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          state.search = e.target.value;
          fetchOverview().catch(handleError);
        }, 250);
      });
    }

    (document.getElementById("sec-btn-refresh") || document.getElementById("btn-refresh"))?.addEventListener("click", () => {
      fetchOverview().catch(handleError);
    });

    const closeModalBtn = document.getElementById("btn-close-modal");
    const detailModal = document.getElementById("detail-modal");
    if (closeModalBtn && detailModal) {
      closeModalBtn.addEventListener("click", () => detailModal.classList.add("hidden"));
      detailModal.addEventListener("click", (e) => {
        if (e.target === detailModal) detailModal.classList.add("hidden");
      });
    }

    fetchOverview().catch(handleError);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();