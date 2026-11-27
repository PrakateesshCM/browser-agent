export const TOOLS = [
  {
    type: "function",
    function: {
      name: "keenable_search",
      description: "Search the web for information, products, or services.",
      parameters: {
        type: "object",
        properties: { query: { type: "string", description: "The search query" } },
        required: ["query"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "keenable_fetch",
      description: "Fetch a webpage and extract specific data using an LLM prompt.",
      parameters: {
        type: "object",
        properties: { 
          url: { type: "string", description: "The URL to fetch" },
          prompt: { type: "string", description: "What to extract from the page" }
        },
        required: ["url", "prompt"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "snapshot",
      description: "Get a compressed accessibility tree of the current page to see what is clickable.",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "click",
      description: "Click an element on the page by its ref ID.",
      parameters: {
        type: "object",
        properties: { ref: { type: "string", description: "The ref ID from the snapshot" } },
        required: ["ref"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "request_approval",
      description: "Pause and ask the human for permission before doing something irreversible.",
      parameters: {
        type: "object",
        properties: { 
          title: { type: "string", description: "Short title of the action" },
          detail: { type: "string", description: "Description of what is about to happen" }
        },
        required: ["title", "detail"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "finish",
      description: "End the task successfully.",
      parameters: {
        type: "object",
        properties: { summary: { type: "string", description: "Summary of what was accomplished" } },
        required: ["summary"]
      }
    }
  }
];
