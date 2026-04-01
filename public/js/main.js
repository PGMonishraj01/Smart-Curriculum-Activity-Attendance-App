document.querySelectorAll("[data-toggle-password]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const targetId = btn.getAttribute("data-toggle-password");
    const input = document.getElementById(targetId);
    if (!input) return;
    const visible = input.type === "text";
    input.type = visible ? "password" : "text";
    const label = visible ? "Show password" : "Hide password";
    btn.setAttribute("aria-label", label);
    btn.setAttribute("title", label);
  });
});

document.querySelectorAll("[data-role-toggle]").forEach((select) => {
  const targetId = select.getAttribute("data-role-toggle");
  const container = document.getElementById(targetId);
  if (!container) return;

  const syncVisibility = () => {
    const selectedRole = select.value;
    container.querySelectorAll("[data-role-group]").forEach((group) => {
      const show = group.getAttribute("data-role-group") === selectedRole;
      group.classList.toggle("is-hidden", !show);
      group.querySelectorAll("input, select, textarea").forEach((field) => {
        if (field.type === "hidden") return;
        if (show) {
          if (field.dataset.originalRequired === "true") field.required = true;
        } else {
          field.dataset.originalRequired = field.required ? "true" : field.dataset.originalRequired || "false";
          field.required = false;
          if (field.tagName === "SELECT") {
            field.selectedIndex = 0;
          } else if (!field.readOnly) {
            field.value = "";
          }
        }
      });
    });
  };

  syncVisibility();
  select.addEventListener("change", syncVisibility);
});

function syncAssignmentRemoveButtons(list) {
  const rows = list.querySelectorAll("[data-assignment-row]");
  rows.forEach((row, index) => {
    const removeBtn = row.querySelector("[data-remove-assignment]");
    if (!removeBtn) return;
    removeBtn.classList.toggle("is-hidden", rows.length === 1 || index === 0);
  });
}

document.querySelectorAll("[data-add-assignment]").forEach((button) => {
  button.addEventListener("click", () => {
    const targetId = button.getAttribute("data-target");
    const list = document.getElementById(targetId);
    if (!list) return;

    const templateRow = list.querySelector("[data-assignment-row]");
    if (!templateRow) return;

    const clone = templateRow.cloneNode(true);
    clone.querySelectorAll("input, select").forEach((field) => {
      if (field.tagName === "SELECT") {
        field.selectedIndex = 0;
      } else {
        field.value = "";
      }
    });
    list.appendChild(clone);
    syncAssignmentRemoveButtons(list);
  });
});

document.querySelectorAll(".assignment-list").forEach((list) => {
  syncAssignmentRemoveButtons(list);
  list.addEventListener("click", (event) => {
    const removeBtn = event.target.closest("[data-remove-assignment]");
    if (!removeBtn) return;
    const row = removeBtn.closest("[data-assignment-row]");
    if (!row || list.querySelectorAll("[data-assignment-row]").length === 1) return;
    row.remove();
    syncAssignmentRemoveButtons(list);
  });
});
