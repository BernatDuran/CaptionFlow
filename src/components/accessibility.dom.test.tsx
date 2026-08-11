import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { HistoryFilterCombobox } from "./history/HistoryFilterCombobox";
import { TruncatedPromptName, TruncatedVideoTitle } from "./history/HistoryTextBadges";
import { FavoriteModelSwitcher } from "./FavoriteModelSwitcher";
import { ModelCombobox } from "./ModelCombobox";
import { Tabs } from "./ui";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost" });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Node: dom.window.Node,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle,
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(callback, 0)
});
Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
Object.defineProperty(globalThis, "ResizeObserver", {
  configurable: true,
  value: class ResizeObserver {
    observe() {}
    disconnect() {}
  }
});
Object.defineProperty(dom.window.Element.prototype, "scrollIntoView", {
  configurable: true,
  value: () => undefined
});

const { render, cleanup, fireEvent, screen } = await import("@testing-library/react");
const userEvent = (await import("@testing-library/user-event")).default;
const axe = (await import("axe-core")).default;

test.afterEach(() => cleanup());

test("combobox exposes state and supports keyboard option navigation", async () => {
  const user = userEvent.setup({ document: dom.window.document });
  let selected = "";
  render(
    <HistoryFilterCombobox
      ariaLabel="Filtrar por canal"
      options={[{ value: "", label: "Todos", count: 2 }, { value: "Canal", label: "Canal", count: 1 }]}
      value=""
      searchPlaceholder="Buscar canal"
      onChange={(value) => { selected = value; }}
    />
  );
  const trigger = screen.getByRole("button", { name: "Filtrar por canal" });
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  await user.keyboard("{Tab}{ArrowDown}{ArrowDown}{Enter}");
  assert.equal(selected, "Canal");
});

test("tabs implement roving focus and rendered markup has no serious axe violations", async () => {
  const user = userEvent.setup({ document: dom.window.document });
  let active = "general";
  const view = render(
    <div id="fixture">
      <Tabs
        items={[{ id: "general", label: "General" }, { id: "models", label: "Modelos" }]}
        value={active}
        onChange={(value) => { active = value; }}
      />
      <div id="general-panel" role="tabpanel" aria-labelledby="general-tab">Contenido</div>
    </div>
  );
  await user.keyboard("{Tab}{ArrowRight}");
  assert.equal(active, "models");
  const results = await axe.run(view.container, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
  assert.deepEqual(results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact || "")), []);
});

test("truncated history labels expose the full text after a short hover delay", async () => {
  const longTitle = "Titulo de video suficientemente largo para quedar cortado en la fila";
  const view = render(
    <div>
      <TruncatedVideoTitle value={longTitle} />
      <TruncatedPromptName value="Prompt sin truncar" />
    </div>
  );
  const videoLabel = view.container.querySelector(".history-video-title") as HTMLElement;
  const videoText = videoLabel.querySelector("strong") as HTMLElement;
  const promptLabel = view.container.querySelector(".history-prompt-name") as HTMLElement;
  const promptText = promptLabel.querySelector("strong") as HTMLElement;

  Object.defineProperties(videoText, {
    clientWidth: { configurable: true, value: 80 },
    scrollWidth: { configurable: true, value: 260 }
  });
  Object.defineProperties(promptText, {
    clientWidth: { configurable: true, value: 180 },
    scrollWidth: { configurable: true, value: 180 }
  });

  fireEvent.mouseEnter(videoLabel);
  assert.equal(screen.queryByRole("tooltip"), null);
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(screen.getByRole("tooltip").textContent, longTitle);

  fireEvent.mouseLeave(videoLabel);
  assert.equal(screen.queryByRole("tooltip"), null);
  fireEvent.mouseEnter(promptLabel);
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(screen.queryByRole("tooltip"), null);
});

test("model favorites use independent accessible controls", async () => {
  const user = userEvent.setup({ document: dom.window.document });
  let toggled = "";
  const view = render(
    <ModelCombobox
      models={[{ id: "gpt-4.1-mini", label: "GPT-4.1 Mini", contextTokens: 128000 }]}
      value="gpt-4.1-mini"
      provider="openai"
      favoriteModels={[]}
      onChange={() => undefined}
      onToggleFavorite={(modelId) => { toggled = modelId; }}
    />
  );

  await user.click(screen.getByRole("button", { name: "Seleccionar modelo" }));
  const favorite = screen.getByRole("button", { name: "Añadir gpt-4.1-mini a favoritos" });
  assert.equal(favorite.getAttribute("aria-pressed"), "false");
  await user.click(favorite);
  assert.equal(toggled, "gpt-4.1-mini");

  const results = await axe.run(view.container, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
  assert.deepEqual(results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact || "")), []);
});

test("favorite switcher groups models and applies a quick selection", async () => {
  const user = userEvent.setup({ document: dom.window.document });
  const originalFetch = globalThis.fetch;
  let changedProvider = "";
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === "/api/favorite-models") {
      return new Response(JSON.stringify({
        favorites: [{
          provider: "google",
          modelId: "gemini-2.0-flash",
          providerName: "Google Gemini",
          modelLabel: "Gemini 2.0 Flash",
          configured: true,
          available: true,
          meetsMinimumContext: true,
          maxInputTokens: 1_000_000
        }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    assert.equal(url, "/api/settings/active-model");
    assert.equal(init?.method, "PUT");
    return new Response(JSON.stringify({ activeProvider: "google", selectedModels: { google: "gemini-2.0-flash" } }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };

  try {
    render(
      <FavoriteModelSwitcher
        activeProviderInfo={{
          providerId: "openai",
          providerName: "OpenAI",
          modelId: "gpt-4.1-mini",
          modelLabel: "gpt-4.1-mini",
          tokenSummary: "[128k tok]"
        }}
        onOpenSettings={() => undefined}
        onModelChanged={(model) => { changedProvider = model.provider; }}
      />
    );
    await user.click(screen.getByRole("button", { name: "Cambiar modelo. Actual: OpenAI, gpt-4.1-mini" }));
    const option = await screen.findByRole("button", { name: /Gemini 2\.0 Flash/ });
    await user.click(option);
    assert.equal(changedProvider, "google");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
