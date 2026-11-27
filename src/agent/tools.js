export const TOOLS = [
  {
    type: "function",
    function: {
      name: "web_search",
      description: "Search the web (Keenable). Use this to find pages and sites. Returns titles, URLs and snippets.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query" },
          site: { type: "string", description: "Optional: restrict results to one site, e.g. example.com" },
          max_results: { type: "integer", description: "Optional: 1 to 10, default 5" }
        },
        required: ["query"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "read_page",
      description: "Read a public web page as clean text (Keenable). Fast and cheap. Use it to extract information. Use the browser tools only when you must interact with a page.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Absolute http(s) URL" },
          prompt: { type: "string", description: "Optional: what to extract, e.g. 'List the plans with monthly prices'" }
        },
        required: ["url"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "navigate",
      description: "Open a URL in the cloud browser (Solari).",
      parameters: {
        type: "object",
        properties: { url: { type: "string", description: "Absolute http(s) URL" } },
        required: ["url"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "snapshot",
      description: "List clickable and editable elements currently visible in the browser viewport with ref IDs, scroll position, and a compressed excerpt of visible page text.",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "scroll",
      description: "Scroll the browser page vertically, then take a new snapshot to see new elements.",
      parameters: {
        type: "object",
        properties: { dy: { type: "number", description: "Pixels to scroll. Positive scrolls down, negative up. Max 5000." } },
        required: ["dy"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "click",
      description: "Click an element on the page by its ref ID.",
      parameters: {
        type: "object",
        properties: { ref: { type: "string", description: "The ref ID from the latest snapshot" } },
        required: ["ref"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "type",
      description: "Type text into an input field.",
      parameters: {
        type: "object",
        properties: {
          ref: { type: "string", description: "The ref ID of the input field" },
          text: { type: "string", description: "The text to type" }
        },
        required: ["ref", "text"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "press_key",
      description: "Press a keyboard key in the browser (e.g., Enter, Escape, Tab, ArrowDown).",
      parameters: {
        type: "object",
        properties: {
          key: { type: "string", description: "Playwright key name, e.g. 'Enter' or 'Escape'" }
        },
        required: ["key"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "select_option",
      description: "Select an option from a <select> dropdown element by its ref ID.",
      parameters: {
        type: "object",
        properties: {
          ref: { type: "string", description: "The ref ID of the <select> element" },
          value: { type: "string", description: "Option value or visible label to select" }
        },
        required: ["ref", "value"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "request_approval",
      description: "Pause and ask the human for permission before doing something irreversible (like paying, submitting, or deleting).",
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
