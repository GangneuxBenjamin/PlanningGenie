export class TabNavigator {
  constructor(onTabChange = null) {
    this.onTabChange = onTabChange;
  }

  switchTo(tabName) {
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("hidden", panel.id !== `tab-${tabName}`);
    });

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle("bg-marianne-blue", active);
      btn.classList.toggle("text-white", active);
      btn.classList.toggle("text-marianne-text", !active);
      btn.classList.toggle("hover:bg-slate-100", !active);
    });

    if (typeof this.onTabChange === "function") {
      this.onTabChange(tabName);
    }
  }

  bind() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => this.switchTo(btn.dataset.tab));
    });

    document.querySelectorAll("[data-goto-tab]").forEach((btn) => {
      btn.addEventListener("click", () => this.switchTo(btn.dataset.gotoTab));
    });
  }
}