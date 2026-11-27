export const TOOLS = [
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
