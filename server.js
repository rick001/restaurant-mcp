#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import Database from "better-sqlite3";
import { z } from "zod";

const db = new Database("./db/restaurant.db");
const server = new McpServer({ name: "restaurant-mcp", version: "1.0.0" });

// Tool 1: Daily orders summary
server.tool(
  "get_orders_summary",
  "Get total orders count and revenue for a specific date (YYYY-MM-DD). Use today's date if not specified.",
  { date: z.string().describe("Date in YYYY-MM-DD format") },
  async ({ date }) => {
    const rows = db.prepare(`
      SELECT COUNT(*) as total_orders,
             SUM(total_price) as revenue,
             SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) as pending
      FROM orders WHERE DATE(created_at) = ?
    `).get(date);
    return {
      content: [{ type: "text", text: JSON.stringify(rows) }]
    };
  }
);

// Tool 2: Inventory status
server.tool(
  "get_inventory_status",
  "Get current stock levels for all inventory items",
  {},
  async () => {
    const rows = db.prepare("SELECT name, quantity, unit, reorder_threshold FROM inventory").all();
    return {
      content: [{ type: "text", text: JSON.stringify(rows) }]
    };
  }
);

// Tool 3: Low stock alert
server.tool(
  "check_low_stock",
  "Get inventory items that are below their reorder threshold and need restocking",
  {},
  async () => {
    const rows = db.prepare(`
      SELECT name, quantity, unit, reorder_threshold
      FROM inventory WHERE quantity < reorder_threshold
    `).all();
    const message = rows.length === 0
      ? "All items are sufficiently stocked."
      : JSON.stringify(rows);
    return { content: [{ type: "text", text: message }] };
  }
);

// Tool 4: Popular items
server.tool(
  "get_popular_items",
  "Get the best-selling menu items ranked by quantity sold",
  { limit: z.number().optional().describe("Number of top items to return, default 5") },
  async ({ limit = 5 }) => {
    const rows = db.prepare(`
      SELECT m.name, m.category, SUM(o.quantity) as total_sold, SUM(o.total_price) as revenue
      FROM orders o JOIN menu_items m ON o.item_id = m.id
      GROUP BY o.item_id ORDER BY total_sold DESC LIMIT ?
    `).all(limit);
    return { content: [{ type: "text", text: JSON.stringify(rows) }] };
  }
);

// Tool 5: Table status
server.tool(
  "get_table_status",
  "Get current status of all restaurant tables (occupied or free)",
  {},
  async () => {
    const rows = db.prepare("SELECT id as table_number, capacity, status FROM tables").all();
    const occupied = rows.filter(r => r.status === "occupied").length;
    return {
      content: [{
        type: "text",
        text: JSON.stringify({ tables: rows, summary: `${occupied}/${rows.length} tables occupied` })
      }]
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);