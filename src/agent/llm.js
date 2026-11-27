import OpenAI from 'openai';
import 'dotenv/config';

const isMock = process.env.MOCK_LLM === 'true' || (!process.env.OPENROUTER_API_KEY && !process.env.GEMINI_API_KEY);

const client = new OpenAI({
  apiKey: process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY || 'mock',
  baseURL: process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1',
});

export async function callLLM(messages, tools) {
  if (isMock) {
    await new Promise(r => setTimeout(r, 1500));
    
    // Simulate Agent Reasoning Steps
    if (messages.length === 2) {
      return { 
        role: 'assistant', 
        content: 'I need to find broadband plans. I will search the web using Keenable.',
        tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'keenable_search', arguments: JSON.stringify({ query: 'Airtel broadband plans India' }) } }]
      };
    } 
    if (messages.length === 4) {
      return { 
        role: 'assistant', 
        content: 'I found a page. I will fetch it and ask Keenable to extract the price.',
        tool_calls: [{ id: 'call_2', type: 'function', function: { name: 'keenable_fetch', arguments: JSON.stringify({ url: 'https://www.airtel.in/broadband', prompt: 'Extract the cheapest plan name and price' }) } }]
      };
    } 
    if (messages.length === 6) {
      return { 
        role: 'assistant', 
        content: 'I have the data. Now I will ask for approval to proceed with the purchase.',
        tool_calls: [{ id: 'call_3', type: 'function', function: { name: 'request_approval', arguments: JSON.stringify({ title: 'Submit broadband order', detail: 'Airtel Fiber 300 - ₹999' }) } }]
      };
    } 
    return { 
      role: 'assistant', 
      content: 'Task complete.',
      tool_calls: [{ id: 'call_4', type: 'function', function: { name: 'finish', arguments: JSON.stringify({ summary: 'Found broadband data and completed approval flow.' }) } }]
    };
  }

  const model = process.env.OPENROUTER_MODEL || process.env.GEMINI_MODEL || 'google/gemini-2.5-flash';
  const response = await client.chat.completions.create({
    model: model,
    messages: messages,
    tools: tools,
    tool_choice: "auto",
  });

  return response.choices[0].message;
}
