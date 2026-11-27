export const TOOLS = [
  {name: "snapshot", description: "Compressed AX tree", parameters: {}},
  {name: "click", description: "Click by ref", parameters: {ref: "string"}},
  {name: "type", description: "Type into ref", parameters: {ref: "string", text: "string"}},
  {name: "navigate", description: "Go to url", parameters: {url: "string"}},
  {name: "scroll", description: "Scroll by dy", parameters: {dy: "number"}},
  {name: "request_approval", description: "Pause for human", parameters: {summary: "string"}},
  {name: "finish", description: "End run", parameters: {summary: "string"}},
];
export async function dispatch() { throw new Error("not implemented"); }
