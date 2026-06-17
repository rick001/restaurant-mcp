import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import OpenAI from "openai";
import * as readline from "readline";

// Connect to MCP server
const transport = new StdioClientTransport({
  command: "node",
  args: ["./server.js"],
});
const mcpClient = new Client({ name: "restaurant-chat-client", version: "1.0.0" });
await mcpClient.connect(transport);

// Get tools from MCP server and convert to OpenAI format
const { tools: mcpTools } = await mcpClient.listTools();
const openAiTools = mcpTools.map(tool => ({
  type: "function",
  function: {
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema,
  },
}));

// OpenRouter client
const ai = new OpenAI({
  baseURL: "https://openrouter.ai/api/v1",
  apiKey: process.env.OPENROUTER_API_KEY,
});

const messages = [
  {
    role: "system",
    content: `You are a helpful restaurant management assistant for a restaurant called Spice Garden. 
You have access to the restaurant's live database. Always use the available tools to fetch real data 
before answering. Today's date is ${new Date().toISOString().split("T")[0]}.`,
  },
];

// Chat loop
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise(resolve => rl.question(q, resolve));

console.log('\n Spice Garden Assistant ready. Type your question (or "exit" to quit)\n');

while (true) {
  const userInput = await ask("You: ");
  if (userInput.toLowerCase() === "exit") break;

  messages.push({ role: "user", content: userInput });

  // Agentic loop — keep going until no more tool calls
  while (true) {
    const response = await ai.chat.completions.create({
      model: "deepseek/deepseek-chat-v3-0324:free",
      messages,
      tools: openAiTools,
      tool_choice: "auto",
    });

    const message = response.choices[0].message;
    messages.push(message);

    if (!message.tool_calls || message.tool_calls.length === 0) {
      console.log(`\nAssistant: ${message.content}\n`);
      break;
    }

    // Execute each tool call via MCP server
    for (const toolCall of message.tool_calls) {
      const toolName = toolCall.function.name;
      const toolArgs = JSON.parse(toolCall.function.arguments);

      console.log(`  [calling tool: ${toolName}]`);
      const result = await mcpClient.callTool({ name: toolName, arguments: toolArgs });

      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: result.content[0].text,
      });
    }
  }
}

rl.close();
await mcpClient.close();