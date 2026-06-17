import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dbDir = dirname(fileURLToPath(import.meta.url));
mkdirSync(dbDir, { recursive: true });
const db = new Database(join(dbDir, "restaurant.db"));

db.exec(`
  CREATE TABLE IF NOT EXISTS menu_items (
    id INTEGER PRIMARY KEY,
    name TEXT,
    category TEXT,
    price REAL
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    table_id INTEGER,
    item_id INTEGER,
    quantity INTEGER,
    total_price REAL,
    status TEXT,
    created_at TEXT
  );

  CREATE TABLE IF NOT EXISTS inventory (
    id INTEGER PRIMARY KEY,
    name TEXT,
    quantity REAL,
    unit TEXT,
    reorder_threshold REAL
  );

  CREATE TABLE IF NOT EXISTS tables (
    id INTEGER PRIMARY KEY,
    capacity INTEGER,
    status TEXT
  );
`);

// Menu
db.exec(`DELETE FROM menu_items;`);
const menuItems = [
  [1, "Butter Chicken", "Main Course", 320],
  [2, "Paneer Tikka", "Starter", 220],
  [3, "Garlic Naan", "Bread", 60],
  [4, "Mango Lassi", "Drinks", 80],
  [5, "Biryani", "Main Course", 350],
  [6, "Gulab Jamun", "Dessert", 90],
];
const insertMenu = db.prepare("INSERT INTO menu_items VALUES (?,?,?,?)");
menuItems.forEach(item => insertMenu.run(...item));

// Tables
db.exec(`DELETE FROM tables;`);
const tableData = [
  [1, 4, "occupied"], [2, 2, "free"], [3, 6, "occupied"],
  [4, 4, "free"],     [5, 2, "occupied"], [6, 8, "free"],
];
const insertTable = db.prepare("INSERT INTO tables VALUES (?,?,?)");
tableData.forEach(t => insertTable.run(...t));

// Inventory
db.exec(`DELETE FROM inventory;`);
const inventoryData = [
  [1, "Chicken",       5.5,  "kg",     10],
  [2, "Paneer",        2,    "kg",     5],
  [3, "Rice",          8,    "kg",     10],
  [4, "Flour (Maida)", 3,    "kg",     5],
  [5, "Mango Pulp",    1,    "litre",  3],
  [6, "Milk",          4.5,  "litre",  5],
  [7, "Ghee",          0.8,  "kg",     2],
  [8, "Tomatoes",      12,   "kg",     8],
];
const insertInv = db.prepare("INSERT INTO inventory VALUES (?,?,?,?,?)");
inventoryData.forEach(i => insertInv.run(...i));

// Orders (today's date, varied times)
db.exec(`DELETE FROM orders;`);
const today = new Date().toISOString().split("T")[0];
const sampleOrders = [
  [1, 320], [2, 220], [3, 60], [1, 320], [5, 350],
  [4, 80],  [6, 90],  [2, 220],[1, 320], [3, 60],
  [5, 350], [5, 350], [4, 80], [6, 90],  [1, 320],
];
const insertOrder = db.prepare(
  "INSERT INTO orders (table_id, item_id, quantity, total_price, status, created_at) VALUES (?,?,?,?,?,?)"
);
sampleOrders.forEach(([item_id, price], i) => {
  insertOrder.run(
    (i % 6) + 1, item_id, 1, price,
    i % 5 === 0 ? "pending" : "completed",
    `${today}T${String(10 + (i % 12)).padStart(2,"0")}:${String(i * 3 % 60).padStart(2,"0")}:00`
  );
});

console.log("Database seeded successfully");
db.close();