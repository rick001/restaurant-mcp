#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { openDatabase } from "./lib/db.js";
import { version } from "./lib/paths.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const db = openDatabase();
const server = new McpServer({ name: "restaurant-mcp", version });

server.registerTool("get_orders_summary", {
  description: "Get total orders count and revenue for a specific date (YYYY-MM-DD). Use today's date if not specified.",
  inputSchema: {
    date: z.string().optional().describe("Date in YYYY-MM-DD format; defaults to today"),
  },
}, async ({ date }) => {
  const targetDate = date ?? new Date().toISOString().split("T")[0];
  if (date && !DATE_RE.test(date)) {
    return {
      content: [{ type: "text", text: "Invalid date format. Use YYYY-MM-DD." }],
      isError: true,
    };
  }

  const rows = db.prepare(`
    SELECT COUNT(*) as total_orders,
           SUM(total_price) as revenue,
           SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) as pending
    FROM orders WHERE DATE(created_at) = ?
  `).get(targetDate);
  return {
    content: [{ type: "text", text: JSON.stringify(rows) }],
  };
});

server.registerTool("get_inventory_status", {
  description: "Get current stock levels for all inventory items",
}, async () => {
  const rows = db.prepare("SELECT name, quantity, unit, reorder_threshold FROM inventory").all();
  return {
    content: [{ type: "text", text: JSON.stringify(rows) }],
  };
});

server.registerTool("check_low_stock", {
  description: "Get inventory items that are below their reorder threshold and need restocking",
}, async () => {
  const rows = db.prepare(`
    SELECT name, quantity, unit, reorder_threshold
    FROM inventory WHERE quantity < reorder_threshold
  `).all();
  const message = rows.length === 0
    ? "All items are sufficiently stocked."
    : JSON.stringify(rows);
  return { content: [{ type: "text", text: message }] };
});

server.registerTool("get_popular_items", {
  description: "Get the best-selling menu items ranked by quantity sold",
  inputSchema: {
    limit: z.number().optional().describe("Number of top items to return, default 5"),
  },
}, async ({ limit = 5 }) => {
  const safeLimit = Math.min(Math.max(limit, 1), 50);
  const rows = db.prepare(`
    SELECT m.name, m.category, SUM(o.quantity) as total_sold, SUM(o.total_price) as revenue
    FROM orders o JOIN menu_items m ON o.item_id = m.id
    GROUP BY o.item_id ORDER BY total_sold DESC LIMIT ?
  `).all(safeLimit);
  return { content: [{ type: "text", text: JSON.stringify(rows) }] };
});

server.registerTool("get_table_status", {
  description: "Get current status of all restaurant tables (occupied or free)",
}, async () => {
  const rows = db.prepare("SELECT id as table_number, capacity, status FROM tables").all();
  const occupied = rows.filter(r => r.status === "occupied").length;
  return {
    content: [{
      type: "text",
      text: JSON.stringify({ tables: rows, summary: `${occupied}/${rows.length} tables occupied` }),
    }],
  };
});

const transport = new StdioServerTransport();
await server.connect(transport);
