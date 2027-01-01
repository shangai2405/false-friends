// Starts this site's assistant on the browser runtime. The page works without it.
const status = document.getElementById("assistant-status");
const base = new URL("./", import.meta.url).href;
try {
  const { boot } = await import("./runtime/index.js");
  const { engine } = await boot("#agent-app", { originUrl: base, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", base).href });
  const needsKey = !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  status.textContent = needsKey ? "To chat, add your AI provider key in AI model settings below." : "The assistant is ready.";
} catch (error) {
  status.textContent = "The assistant could not load. The page still works.";
  console.error("Assistant startup failed", error);
}
