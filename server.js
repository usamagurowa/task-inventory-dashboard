/**
 * Task & Inventory Dashboard — Express Backend with JSON File Persistence
 * Routes:
 *   GET    /api/dashboard       -> tasks, inventory, and computed summary metrics
 *   GET    /api/tasks           -> list all tasks
 *   POST   /api/tasks           -> create a task
 *   PUT    /api/tasks/:id       -> update a task
 *   PATCH  /api/tasks/:id       -> partially update a task (e.g. toggle status)
 *   DELETE /api/tasks/:id       -> delete a task
 *
 *   GET    /api/inventory       -> list all inventory items
 *   POST   /api/inventory       -> add an inventory item
 *   PUT    /api/inventory/:id   -> update an inventory item
 *   PATCH  /api/inventory/:id   -> partially update an item (e.g. adjust stock quantity)
 *   DELETE /api/inventory/:id   -> delete an inventory item
 */

const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = Number(process.env.PORT) || 4000;
const DATA_DIR = path.join(__dirname, "data");
const STORE_PATH = path.join(DATA_DIR, "store.json");

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// ---------- Persistent JSON Store Helpers ----------
function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    fs.writeFileSync(
      STORE_PATH,
      JSON.stringify({ tasks: [], inventory: [] }, null, 2),
      "utf8"
    );
  }
}

function readStore() {
  ensureStore();
  try {
    const raw = fs.readFileSync(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return {
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
    };
  } catch (err) {
    console.error("Failed to parse store.json, resetting structure:", err);
    return { tasks: [], inventory: [] };
  }
}

function writeStore(data) {
  ensureStore();
  const tmpPath = STORE_PATH + ".tmp";
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, STORE_PATH);
}

function makeId(prefix) {
  return `${prefix}-${crypto.randomBytes(3).toString("hex")}`;
}

function computeStats(store) {
  const totalTasks = store.tasks.length;
  const completedTasks = store.tasks.filter((t) => t.status === "completed").length;
  const inProgressTasks = store.tasks.filter((t) => t.status === "in-progress").length;
  const highPriorityOpen = store.tasks.filter(
    (t) => t.priority === "high" && t.status !== "completed"
  ).length;

  const totalItems = store.inventory.length;
  const totalUnits = store.inventory.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const totalValue = store.inventory.reduce(
    (sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPrice || 0),
    0
  );
  const outOfStock = store.inventory.filter((item) => Number(item.quantity) <= 0).length;
  const lowStock = store.inventory.filter(
    (item) => Number(item.quantity) > 0 && Number(item.quantity) <= Number(item.minStock || 5)
  ).length;

  return {
    totalTasks,
    completedTasks,
    inProgressTasks,
    pendingTasks: totalTasks - completedTasks,
    completionRate: totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0,
    highPriorityOpen,
    totalItems,
    totalUnits,
    totalValue: Number(totalValue.toFixed(2)),
    lowStock,
    outOfStock,
  };
}

// ---------- Dashboard Summary ----------
app.get("/api/dashboard", (req, res) => {
  const store = readStore();
  res.json({
    tasks: store.tasks,
    inventory: store.inventory,
    stats: computeStats(store),
  });
});

// ---------- TASKS CRUD ----------
app.get("/api/tasks", (req, res) => {
  const store = readStore();
  res.json(store.tasks);
});

app.post("/api/tasks", (req, res) => {
  const { title, description = "", assignee = "Unassigned", priority = "medium", status = "todo", dueDate = "" } =
    req.body || {};

  if (!title || !String(title).trim()) {
    return res.status(400).json({ error: "Task title is required." });
  }

  const validPriorities = ["low", "medium", "high"];
  const validStatuses = ["todo", "in-progress", "completed"];

  const store = readStore();
  const newTask = {
    id: makeId("tsk"),
    title: String(title).trim(),
    description: String(description).trim(),
    assignee: String(assignee).trim() || "Unassigned",
    priority: validPriorities.includes(priority) ? priority : "medium",
    status: validStatuses.includes(status) ? status : "todo",
    dueDate: String(dueDate).trim(),
    createdAt: new Date().toISOString(),
  };

  store.tasks.unshift(newTask);
  writeStore(store);
  res.status(201).json({ task: newTask, stats: computeStats(store) });
});

function updateTaskHandler(req, res) {
  const store = readStore();
  const idx = store.tasks.findIndex((t) => t.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: "Task not found." });
  }

  const existing = store.tasks[idx];
  const body = req.body || {};
  const validPriorities = ["low", "medium", "high"];
  const validStatuses = ["todo", "in-progress", "completed"];

  const updated = {
    ...existing,
    title: body.title !== undefined ? String(body.title).trim() || existing.title : existing.title,
    description: body.description !== undefined ? String(body.description).trim() : existing.description,
    assignee: body.assignee !== undefined ? String(body.assignee).trim() || "Unassigned" : existing.assignee,
    priority: validPriorities.includes(body.priority) ? body.priority : existing.priority,
    status: validStatuses.includes(body.status) ? body.status : existing.status,
    dueDate: body.dueDate !== undefined ? String(body.dueDate).trim() : existing.dueDate,
    updatedAt: new Date().toISOString(),
  };

  store.tasks[idx] = updated;
  writeStore(store);
  res.json({ task: updated, stats: computeStats(store) });
}

app.put("/api/tasks/:id", updateTaskHandler);
app.patch("/api/tasks/:id", updateTaskHandler);

app.delete("/api/tasks/:id", (req, res) => {
  const store = readStore();
  const before = store.tasks.length;
  store.tasks = store.tasks.filter((t) => t.id !== req.params.id);
  if (store.tasks.length === before) {
    return res.status(404).json({ error: "Task not found." });
  }
  writeStore(store);
  res.json({ deleted: true, id: req.params.id, stats: computeStats(store) });
});

// ---------- INVENTORY CRUD ----------
app.get("/api/inventory", (req, res) => {
  const store = readStore();
  res.json(store.inventory);
});

app.post("/api/inventory", (req, res) => {
  const {
    sku = "",
    name,
    category = "General",
    quantity = 0,
    minStock = 5,
    unitPrice = 0,
    location = "Main Storage",
  } = req.body || {};

  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: "Item name is required." });
  }

  const parsedQty = Math.max(0, Number(quantity) || 0);
  const parsedMin = Math.max(0, Number(minStock) || 0);
  const parsedPrice = Math.max(0, Number(unitPrice) || 0);

  const store = readStore();
  const autoSku =
    String(sku).trim().toUpperCase() ||
    `${String(category).slice(0, 3).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;

  const newItem = {
    id: makeId("inv"),
    sku: autoSku,
    name: String(name).trim(),
    category: String(category).trim() || "General",
    quantity: parsedQty,
    minStock: parsedMin,
    unitPrice: Number(parsedPrice.toFixed(2)),
    location: String(location).trim() || "Main Storage",
    updatedAt: new Date().toISOString(),
  };

  store.inventory.unshift(newItem);
  writeStore(store);
  res.status(201).json({ item: newItem, stats: computeStats(store) });
});

function updateInventoryHandler(req, res) {
  const store = readStore();
  const idx = store.inventory.findIndex((item) => item.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: "Inventory item not found." });
  }

  const existing = store.inventory[idx];
  const body = req.body || {};

  // Allow relative quantity delta (e.g. { delta: 1 } or { delta: -1 }) or explicit quantity
  let nextQty = existing.quantity;
  if (body.delta !== undefined) {
    nextQty = Math.max(0, Number(existing.quantity) + Number(body.delta || 0));
  } else if (body.quantity !== undefined) {
    nextQty = Math.max(0, Number(body.quantity) || 0);
  }

  const updated = {
    ...existing,
    sku: body.sku !== undefined ? String(body.sku).trim().toUpperCase() || existing.sku : existing.sku,
    name: body.name !== undefined ? String(body.name).trim() || existing.name : existing.name,
    category: body.category !== undefined ? String(body.category).trim() || existing.category : existing.category,
    quantity: nextQty,
    minStock: body.minStock !== undefined ? Math.max(0, Number(body.minStock) || 0) : existing.minStock,
    unitPrice:
      body.unitPrice !== undefined
        ? Number(Math.max(0, Number(body.unitPrice) || 0).toFixed(2))
        : existing.unitPrice,
    location: body.location !== undefined ? String(body.location).trim() || existing.location : existing.location,
    updatedAt: new Date().toISOString(),
  };

  store.inventory[idx] = updated;
  writeStore(store);
  res.json({ item: updated, stats: computeStats(store) });
}

app.put("/api/inventory/:id", updateInventoryHandler);
app.patch("/api/inventory/:id", updateInventoryHandler);

app.delete("/api/inventory/:id", (req, res) => {
  const store = readStore();
  const before = store.inventory.length;
  store.inventory = store.inventory.filter((item) => item.id !== req.params.id);
  if (store.inventory.length === before) {
    return res.status(404).json({ error: "Inventory item not found." });
  }
  writeStore(store);
  res.json({ deleted: true, id: req.params.id, stats: computeStats(store) });
});

app.listen(PORT, () => {
  console.log(`Task & Inventory Dashboard running at http://localhost:${PORT}`);
});
