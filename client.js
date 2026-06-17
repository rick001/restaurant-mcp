import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import OpenAI from "openai";
import * as readline from "node:readline";
import { serverPath, version } from "./lib/paths.js";

if (!process.env.OPENROUTER_API_KEY) {
  console.error("Missing OPENROUTER_API_KEY. Copy .env.example to .env and add your key.");
  process.exit(1);
}

const model = process.env.OPENROUTER_MODEL;
if (!model) {
  console.error("Missing OPENROUTER_MODEL. Copy .env.example to .env and set a model.");
  process.exit(1);
}

const apiKey = process.env.OPENROUTER_API_KEY;
const MAX_HISTORY_TURNS = 20;

async function assertModelSupportsTools() {
  if (process.env.SKIP_MODEL_CHECK === "true") {
    return;
  }

  const url = new URL("https://openrouter.ai/api/v1/models");
  url.searchParams.set("supported_parameters", "tools");

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });

  if (!response.ok) {
    console.warn(`Could not verify tool support for "${model}" (${response.status}). Continuing anyway.`);
    return;
  }

  const { data } = await response.json();
  if (!data.some((entry) => entry.id === model)) {
    console.error(`Model "${model}" does not support tool/function calling on OpenRouter.`);
    console.error("This assistant needs tools to query the restaurant database.");
    console.error("Choose a model from: https://openrouter.ai/models?supported_parameters=tools");
    console.error("\nFree examples:");
    for (const id of [
      "meta-llama/llama-3.3-70b-instruct:free",
      "qwen/qwen3-coder:free",
      "openai/gpt-oss-20b:free",
    ]) {
      console.error(`  ${id}`);
    }
    process.exit(1);
  }
}

function trimHistory(messages) {
  const system = messages[0];
  const rest = messages.slice(1);
  if (rest.length <= MAX_HISTORY_TURNS * 2) {
    return messages;
  }
  return [system, ...rest.slice(-MAX_HISTORY_TURNS * 2)];
}

function rollbackLastUserMessage(messages) {
  if (messages.at(-1)?.role === "user") {
    messages.pop();
  }
}

await assertModelSupportsTools();

const transport = new StdioClientTransport({
  command: "node",
  args: [serverPath],
});
const mcpClient = new Client({ name: "restaurant-chat-client", version });
await mcpClient.connect(transport);

const { tools: mcpTools } = await mcpClient.listTools();
const openAiTools = mcpTools.map(tool => ({
  type: "function",
  function: {
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema,
  },
}));

const ai = new OpenAI({
  baseURL: "https://openrouter.ai/api/v1",
  apiKey,
});

const messages = [
  {
    role: "system",
    content: `You are a helpful restaurant management assistant for a restaurant called Spice Garden.
You have access to the restaurant's live database. Always use the available tools to fetch real data
before answering. Today's date is ${new Date().toISOString().split("T")[0]}.`,
  },
];

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise(resolve => rl.question(q, resolve));

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  rl.close();
  await mcpClient.close();
  process.exit(0);
}

process.on("SIGINT", () => {
  console.log("\n");
  void shutdown();
});

console.log(`\nSpice Garden Assistant ready (${model}). Type your question (or "exit" to quit)\n`);

while (!shuttingDown) {
  const userInput = await ask("You: ");
  if (userInput.toLowerCase() === "exit") {
    break;
  }

  messages.push({ role: "user", content: userInput });

  let turnFailed = false;

  while (!shuttingDown) {
    let response;
    try {
      response = await ai.chat.completions.create({
        model,
        messages: trimHistory(messages),
        tools: openAiTools,
        tool_choice: "auto",
      });
    } catch (error) {
      const message = error?.error?.message ?? error?.message ?? String(error);
      console.error(`\nAPI error: ${message}\n`);
      if (message.includes("tool use") || message.includes("tool calling")) {
        console.error("Try a model that supports tools: https://openrouter.ai/models?supported_parameters=tools\n");
      }
      turnFailed = true;
      break;
    }

    const message = response.choices[0]?.message;
    if (!message) {
      console.error("\nAssistant returned an empty response.\n");
      turnFailed = true;
      break;
    }

    messages.push(message);

    if (!message.tool_calls || message.tool_calls.length === 0) {
      console.log(`\nAssistant: ${message.content ?? "(no content)"}\n`);
      break;
    }

    for (const toolCall of message.tool_calls) {
      const toolName = toolCall.function.name;
      let toolArgs;
      try {
        toolArgs = JSON.parse(toolCall.function.arguments ?? "{}");
      } catch {
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: "Invalid tool arguments.",
        });
        continue;
      }

      console.log(`  [calling tool: ${toolName}]`);
      try {
        const result = await mcpClient.callTool({ name: toolName, arguments: toolArgs });
        const toolContent = result.content?.find((part) => part.type === "text")?.text
          ?? "Tool returned no text content.";

        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: toolContent,
        });
      } catch (error) {
        const toolError = error?.message ?? String(error);
        console.error(`  [tool error: ${toolName}] ${toolError}`);
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: `Tool call failed: ${toolError}`,
        });
      }
    }
  }

  if (turnFailed) {
    rollbackLastUserMessage(messages);
  }
}

await shutdown();
