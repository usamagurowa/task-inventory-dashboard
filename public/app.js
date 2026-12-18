/**
 * OpsFlow — Task & Inventory Dashboard Frontend
 * Communicates with the Express REST API (/api/dashboard, /api/tasks, /api/inventory)
 */

(function () {
  const $ = (id) => document.getElementById(id);

  // ---------- Application State ----------
  const state = {
    view: "overview",
    tasks: [],
    inventory: [],
    stats: null,
    search: "",
    taskStatus: "all",
    taskPriority: "all",
    stockFilter: "all",
    categoryFilter: "all",
  };

  const VIEW_HEADERS = {
    overview: {
      title: "Operations Overview",
      subtitle: "Real-time task progress and stock health",
    },
    tasks: {
      title: "Task Workspace",
      subtitle: "Track priorities, assignments, and completion status",
    },
    inventory: {
      title: "Inventory Control",
      subtitle: "Monitor stock levels, shelf locations, and valuation",
    },
  };

  // ---------- Helpers ----------
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatMoney(num) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(Number(num) || 0);
  }

  function stockStatus(item) {
    const qty = Number(item.quantity) || 0;
    const min = Number(item.minStock) || 0;
    if (qty <= 0) return { key: "out", label: "Out of Stock", badge: "out" };
    if (qty <= min) return { key: "low", label: "Low Stock", badge: "low-stock" };
    return { key: "healthy", label: "In Stock", badge: "healthy" };
  }

  function formatStatusLabel(status) {
    if (status === "in-progress") return "In Progress";
    if (status === "completed") return "Completed";
    return "To Do";
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function setSyncState(online, message) {
    const pill = $("sync-pill");
    pill.classList.toggle("offline", !online);
    $("sync-label").textContent = message;
  }

  const API_BASE =
    window.location.protocol === "file:" ||
    (window.location.port && window.location.port !== "4000")
      ? "http://localhost:4000"
      : "";

  async function api(url, options = {}) {
    try {
      const res = await fetch(`${API_BASE}${url}`, {
        headers: { "Content-Type": "application/json" },
        ...options,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }
      setSyncState(true, "Express API Connected");
      return data;
    } catch (err) {
      if (err instanceof TypeError || /failed to fetch/i.test(err.message)) {
        setSyncState(false, "Server offline — run npm start");
        throw new Error('Backend server is not running. Run "npm start" and open http://localhost:4000');
      }
      throw err;
    }
  }

  // ---------- Load Data ----------
  async function loadDashboard() {
    try {
      const data = await api("/api/dashboard");
      state.tasks = data.tasks || [];
      state.inventory = data.inventory || [];
      state.stats = data.stats || null;
      setSyncState(true, "Express API Connected");
      renderAll();
    } catch (err) {
      setSyncState(false, "API Disconnected");
      showToast(err.message || "Could not load dashboard data");
    }
  }

  // ---------- Rendering ----------
  function renderKPIs() {
    const s = state.stats;
    if (!s) return;

    $("nav-tasks-count").textContent = s.pendingTasks;
    $("nav-inventory-count").textContent = s.totalItems;

    $("kpi-completion").textContent = `${s.completionRate}%`;
    $("kpi-completion-bar").style.width = `${s.completionRate}%`;
    $("kpi-tasks-meta").textContent = `${s.completedTasks} of ${s.totalTasks} tasks completed`;

    $("kpi-pending").textContent = s.pendingTasks;
    $("kpi-priority-meta").textContent = `${s.highPriorityOpen} high-priority open`;

    $("kpi-value").textContent = formatMoney(s.totalValue);
    $("kpi-units-meta").textContent = `${s.totalUnits} units across ${s.totalItems} SKUs`;

    const alerts = s.lowStock + s.outOfStock;
    $("kpi-alerts").textContent = alerts;
    $("kpi-alerts-meta").textContent = `${s.lowStock} low stock · ${s.outOfStock} out of stock`;
  }

  function matchesSearch(fields) {
    if (!state.search) return true;
    const q = state.search.toLowerCase();
    return fields.some((f) => String(f ?? "").toLowerCase().includes(q));
  }

  function renderTaskRow(task, compact = false) {
    const isDone = task.status === "completed";
    return `
      <article class="task-item ${isDone ? "completed" : ""}">
        <button
          type="button"
          class="check-btn"
          data-action="toggle-task"
          data-id="${esc(task.id)}"
          aria-label="Toggle task completion"
          title="${isDone ? "Mark as To Do" : "Mark as Completed"}"
        >
          ${isDone ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>` : ""}
        </button>

        <div>
          <h3 class="task-title">${esc(task.title)}</h3>
          ${!compact && task.description ? `<p class="task-desc">${esc(task.description)}</p>` : ""}
          <div class="task-meta">
            <span class="badge ${esc(task.priority)}">${esc(task.priority)}</span>
            <span class="badge ${esc(task.status)}">${formatStatusLabel(task.status)}</span>
            <span>${esc(task.assignee || "Unassigned")}</span>
            ${task.dueDate ? `<span>&middot; Due ${esc(task.dueDate)}</span>` : ""}
          </div>
        </div>

        <div class="row-actions">
          <button type="button" class="mini-btn" data-action="edit-task" data-id="${esc(task.id)}">Edit</button>
          <button type="button" class="mini-btn danger" data-action="delete-task" data-id="${esc(task.id)}">Delete</button>
        </div>
      </article>
    `;
  }

  function renderOverview() {
    // Priority tasks (open tasks sorted high -> medium -> low, then completed)
    const weight = { high: 0, medium: 1, low: 2 };
    const sortedTasks = [...state.tasks]
      .filter((t) => matchesSearch([t.title, t.description, t.assignee]))
      .sort((a, b) => {
        if ((a.status === "completed") !== (b.status === "completed")) {
          return a.status === "completed" ? 1 : -1;
        }
        return (weight[a.priority] ?? 1) - (weight[b.priority] ?? 1);
      })
      .slice(0, 5);

    $("overview-tasks-list").innerHTML = sortedTasks.length
      ? sortedTasks.map((t) => renderTaskRow(t, true)).join("")
      : `<div class="empty-state">No tasks match your filter. Click "+ New Task" to add one.</div>`;

    // Inventory alerts (out-of-stock & low-stock first)
    const alertItems = [...state.inventory]
      .filter((item) => matchesSearch([item.name, item.sku, item.category, item.location]))
      .sort((a, b) => Number(a.quantity) - Number(b.quantity))
      .slice(0, 5);

    $("overview-inventory-list").innerHTML = alertItems.length
      ? alertItems
          .map((item) => {
            const st = stockStatus(item);
            return `
              <div class="alert-row">
                <div class="alert-info">
                  <strong>${esc(item.name)}</strong>
                  <span>${esc(item.sku)} &middot; ${esc(item.location)} &middot; Min ${item.minStock}</span>
                </div>
                <div class="row-actions">
                  <span class="badge ${st.badge}">${st.label}</span>
                  <div class="qty-stepper">
                    <button type="button" class="qty-btn" data-action="qty-dec" data-id="${esc(item.id)}" aria-label="Decrease quantity">&minus;</button>
                    <span class="qty-num">${item.quantity}</span>
                    <button type="button" class="qty-btn" data-action="qty-inc" data-id="${esc(item.id)}" aria-label="Increase quantity">+</button>
                  </div>
                </div>
              </div>
            `;
          })
          .join("")
      : `<div class="empty-state">No inventory items yet. Click "+ Add Item" to stock your catalog.</div>`;
  }

  function renderTasks() {
    const filtered = state.tasks.filter((t) => {
      if (state.taskStatus !== "all" && t.status !== state.taskStatus) return false;
      if (state.taskPriority !== "all" && t.priority !== state.taskPriority) return false;
      return matchesSearch([t.title, t.description, t.assignee]);
    });

    $("tasks-list").innerHTML = filtered.length
      ? filtered.map((t) => renderTaskRow(t, false)).join("")
      : `<div class="empty-state">No tasks found for the selected filters.</div>`;
  }

  function renderCategoryOptions() {
    const select = $("inventory-category-filter");
    const categories = [...new Set(state.inventory.map((i) => i.category).filter(Boolean))].sort();
    const prev = state.categoryFilter;

    select.innerHTML =
      `<option value="all">All Categories</option>` +
      categories.map((cat) => `<option value="${esc(cat)}">${esc(cat)}</option>`).join("");

    if (categories.includes(prev)) {
      select.value = prev;
    } else {
      state.categoryFilter = "all";
      select.value = "all";
    }
  }

  function renderInventory() {
    renderCategoryOptions();

    const filtered = state.inventory.filter((item) => {
      const st = stockStatus(item);
      if (state.stockFilter !== "all" && st.key !== state.stockFilter) return false;
      if (state.categoryFilter !== "all" && item.category !== state.categoryFilter) return false;
      return matchesSearch([item.name, item.sku, item.category, item.location]);
    });

    const tbody = $("inventory-tbody");
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty-state">No inventory items match the selected filters.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((item) => {
        const st = stockStatus(item);
        const total = Number(item.quantity || 0) * Number(item.unitPrice || 0);
        return `
          <tr>
            <td class="item-name-cell">
              <strong>${esc(item.name)}</strong>
              <span class="item-sku">${esc(item.sku)}</span>
            </td>
            <td>${esc(item.category)}</td>
            <td>${esc(item.location)}</td>
            <td>
              <div class="qty-stepper">
                <button type="button" class="qty-btn" data-action="qty-dec" data-id="${esc(item.id)}" aria-label="Decrease quantity">&minus;</button>
                <span class="qty-num">${item.quantity}</span>
                <button type="button" class="qty-btn" data-action="qty-inc" data-id="${esc(item.id)}" aria-label="Increase quantity">+</button>
              </div>
            </td>
            <td><span class="badge ${st.badge}">${st.label}</span></td>
            <td class="mono">${formatMoney(item.unitPrice)}</td>
            <td class="mono"><strong>${formatMoney(total)}</strong></td>
            <td class="align-right">
              <div class="row-actions">
                <button type="button" class="mini-btn" data-action="edit-item" data-id="${esc(item.id)}">Edit</button>
                <button type="button" class="mini-btn danger" data-action="delete-item" data-id="${esc(item.id)}">Delete</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function renderAll() {
    renderKPIs();
    renderOverview();
    renderTasks();
    renderInventory();
  }

  // ---------- View Navigation ----------
  function switchView(view) {
    state.view = view;
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === view);
    });
    document.querySelectorAll(".view-section").forEach((sec) => {
      sec.classList.toggle("hidden", sec.id !== `view-${view}`);
    });
    const meta = VIEW_HEADERS[view] || VIEW_HEADERS.overview;
    $("page-title").textContent = meta.title;
    $("page-subtitle").textContent = meta.subtitle;
    closeMobileSidebar();
  }

  function closeMobileSidebar() {
    $("sidebar").classList.remove("open");
    $("sidebar-overlay").classList.add("hidden");
  }

  // ---------- Modals ----------
  function openModal(id) {
    $(id).classList.remove("hidden");
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
  }

  function openTaskModal(task = null) {
    $("task-id").value = task ? task.id : "";
    $("task-title").value = task ? task.title : "";
    $("task-desc").value = task ? task.description || "" : "";
    $("task-assignee").value = task ? task.assignee || "" : "";
    $("task-due").value = task ? task.dueDate || "" : "";
    $("task-priority").value = task ? task.priority : "medium";
    $("task-status").value = task ? task.status : "todo";
    $("task-modal-title").textContent = task ? "Edit Task" : "Create New Task";
    $("task-submit-btn").textContent = task ? "Update Task" : "Create Task";
    openModal("task-modal");
    $("task-title").focus();
  }

  function openInventoryModal(item = null) {
    $("item-id").value = item ? item.id : "";
    $("item-name").value = item ? item.name : "";
    $("item-sku").value = item ? item.sku : "";
    $("item-category").value = item ? item.category : "Electronics";
    $("item-location").value = item ? item.location : "";
    $("item-qty").value = item ? item.quantity : 10;
    $("item-min").value = item ? item.minStock : 5;
    $("item-price").value = item ? item.unitPrice : 0;
    $("inventory-modal-title").textContent = item ? "Edit Inventory Item" : "Add Inventory Item";
    $("item-submit-btn").textContent = item ? "Update Item" : "Add Item";
    openModal("inventory-modal");
    $("item-name").focus();
  }

  // ---------- CRUD Actions ----------
  async function saveTask(e) {
    e.preventDefault();
    const id = $("task-id").value;
    const payload = {
      title: $("task-title").value.trim(),
      description: $("task-desc").value.trim(),
      assignee: $("task-assignee").value.trim() || "Unassigned",
      dueDate: $("task-due").value,
      priority: $("task-priority").value,
      status: $("task-status").value,
    };

    try {
      if (id) {
        const res = await api(`/api/tasks/${encodeURIComponent(id)}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        state.tasks = state.tasks.map((t) => (t.id === id ? res.task : t));
        state.stats = res.stats;
        showToast("Task updated");
      } else {
        const res = await api("/api/tasks", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        state.tasks.unshift(res.task);
        state.stats = res.stats;
        showToast("Task created");
      }
      closeModal("task-modal");
      renderAll();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function toggleTask(id) {
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return;
    const nextStatus = task.status === "completed" ? "todo" : "completed";
    try {
      const res = await api(`/api/tasks/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      state.tasks = state.tasks.map((t) => (t.id === id ? res.task : t));
      state.stats = res.stats;
      renderAll();
      showToast(nextStatus === "completed" ? "Task completed!" : "Task reopened");
    } catch (err) {
      showToast(err.message);
    }
  }

  async function deleteTask(id) {
    try {
      const res = await api(`/api/tasks/${encodeURIComponent(id)}`, { method: "DELETE" });
      state.tasks = state.tasks.filter((t) => t.id !== id);
      state.stats = res.stats;
      renderAll();
      showToast("Task deleted");
    } catch (err) {
      showToast(err.message);
    }
  }

  async function saveInventoryItem(e) {
    e.preventDefault();
    const id = $("item-id").value;
    const payload = {
      name: $("item-name").value.trim(),
      sku: $("item-sku").value.trim(),
      category: $("item-category").value.trim() || "General",
      location: $("item-location").value.trim() || "Main Storage",
      quantity: Number($("item-qty").value) || 0,
      minStock: Number($("item-min").value) || 0,
      unitPrice: Number($("item-price").value) || 0,
    };

    try {
      if (id) {
        const res = await api(`/api/inventory/${encodeURIComponent(id)}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        state.inventory = state.inventory.map((i) => (i.id === id ? res.item : i));
        state.stats = res.stats;
        showToast("Inventory item updated");
      } else {
        const res = await api("/api/inventory", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        state.inventory.unshift(res.item);
        state.stats = res.stats;
        showToast("Inventory item added");
      }
      closeModal("inventory-modal");
      renderAll();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function adjustQuantity(id, delta) {
    try {
      const res = await api(`/api/inventory/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ delta }),
      });
      state.inventory = state.inventory.map((i) => (i.id === id ? res.item : i));
      state.stats = res.stats;
      renderAll();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function deleteInventoryItem(id) {
    try {
      const res = await api(`/api/inventory/${encodeURIComponent(id)}`, { method: "DELETE" });
      state.inventory = state.inventory.filter((i) => i.id !== id);
      state.stats = res.stats;
      renderAll();
      showToast("Inventory item deleted");
    } catch (err) {
      showToast(err.message);
    }
  }

  function exportInventoryCsv() {
    if (!state.inventory.length) {
      showToast("No inventory items to export");
      return;
    }
    const headers = ["SKU", "Name", "Category", "Location", "Quantity", "MinStock", "UnitPrice", "TotalValue"];
    const rows = state.inventory.map((i) => [
      i.sku,
      `"${String(i.name).replace(/"/g, '""')}"`,
      `"${String(i.category).replace(/"/g, '""')}"`,
      `"${String(i.location).replace(/"/g, '""')}"`,
      i.quantity,
      i.minStock,
      i.unitPrice,
      (Number(i.quantity) * Number(i.unitPrice)).toFixed(2),
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "opsflow-inventory.csv";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Exported inventory CSV");
  }

  // ---------- Event Wiring ----------
  function bindEvents() {
    // Sidebar & view jumps
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });
    document.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.jump));
    });

    // Mobile sidebar
    $("menu-toggle-btn").addEventListener("click", () => {
      $("sidebar").classList.toggle("open");
      $("sidebar-overlay").classList.toggle("hidden");
    });
    $("sidebar-overlay").addEventListener("click", closeMobileSidebar);

    // Theme toggle
    const savedTheme = localStorage.getItem("opsflow_theme");
    if (savedTheme === "light" || savedTheme === "dark") {
      document.documentElement.setAttribute("data-theme", savedTheme);
    }
    $("theme-toggle-btn").addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("opsflow_theme", next);
    });

    // Search
    $("global-search").addEventListener("input", (e) => {
      state.search = e.target.value.trim();
      renderOverview();
      renderTasks();
      renderInventory();
    });

    // Task filters
    $("task-status-filters").addEventListener("click", (e) => {
      const pill = e.target.closest(".pill");
      if (!pill) return;
      state.taskStatus = pill.dataset.status;
      $("task-status-filters")
        .querySelectorAll(".pill")
        .forEach((p) => p.classList.toggle("active", p === pill));
      renderTasks();
    });

    $("task-priority-filter").addEventListener("change", (e) => {
      state.taskPriority = e.target.value;
      renderTasks();
    });

    // Inventory filters
    $("inventory-status-filters").addEventListener("click", (e) => {
      const pill = e.target.closest(".pill");
      if (!pill) return;
      state.stockFilter = pill.dataset.stock;
      $("inventory-status-filters")
        .querySelectorAll(".pill")
        .forEach((p) => p.classList.toggle("active", p === pill));
      renderInventory();
    });

    $("inventory-category-filter").addEventListener("change", (e) => {
      state.categoryFilter = e.target.value;
      renderInventory();
    });

    // Modal launchers
    ["top-new-task-btn", "side-new-task-btn", "tasks-add-btn"].forEach((id) => {
      $(id).addEventListener("click", () => {
        closeMobileSidebar();
        openTaskModal();
      });
    });
    ["top-new-item-btn", "side-new-item-btn", "inventory-add-btn"].forEach((id) => {
      $(id).addEventListener("click", () => {
        closeMobileSidebar();
        openInventoryModal();
      });
    });

    $("export-csv-btn").addEventListener("click", exportInventoryCsv);

    // Modal closers
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    ["task-modal", "inventory-modal"].forEach((id) => {
      $(id).addEventListener("click", (e) => {
        if (e.target === $(id)) closeModal(id);
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeModal("task-modal");
        closeModal("inventory-modal");
      }
    });

    // Forms
    $("task-form").addEventListener("submit", saveTask);
    $("inventory-form").addEventListener("submit", saveInventoryItem);

    // Delegated row actions (tasks & inventory)
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const { action, id } = btn.dataset;

      if (action === "toggle-task") toggleTask(id);
      else if (action === "edit-task") {
        const task = state.tasks.find((t) => t.id === id);
        if (task) openTaskModal(task);
      } else if (action === "delete-task") deleteTask(id);
      else if (action === "qty-inc") adjustQuantity(id, 1);
      else if (action === "qty-dec") adjustQuantity(id, -1);
      else if (action === "edit-item") {
        const item = state.inventory.find((i) => i.id === id);
        if (item) openInventoryModal(item);
      } else if (action === "delete-item") deleteInventoryItem(id);
    });
  }

  bindEvents();
  loadDashboard();
})();
