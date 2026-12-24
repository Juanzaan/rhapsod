import { createContext, runInContext } from "node:vm";

import { describe, expect, it } from "vitest";

import { renderDashboard } from "../src/panel/panel-templates.js";
import { panelScript } from "../src/panel/panel-scripts.js";

interface FakeButton {
  innerHTML: string;
  textContent: string;
  attributes: Map<string, string>;
  classes: Set<string>;
}

function setup(): {
  button: FakeButton;
  expire: () => void;
  run: (code: string) => unknown;
} {
  const make = (): FakeButton & Record<string, unknown> => {
    const attributes = new Map<string, string>();
    const classes = new Set<string>();
    let html = "";
    return {
      attributes,
      classes,
      classList: {
        add: (name: string) => classes.add(name),
        remove: (name: string) => classes.delete(name),
      },
      getAttribute: (name: string) => attributes.get(name) ?? null,
      get innerHTML() {
        return html;
      },
      set innerHTML(value: string) {
        html = value;
      },
      removeAttribute: (name: string) => attributes.delete(name),
      setAttribute: (name: string, value: string) =>
        attributes.set(name, value),
      get textContent() {
        return html;
      },
      set textContent(value: string) {
        html = value;
      },
    };
  };
  const button = make();
  button.innerHTML = "<svg></svg>";
  button.attributes.set("aria-label", "Detener");
  const toast = make();
  const timers: { delay: number; fn: () => void }[] = [];
  const context = createContext({
    button,
    clearTimeout: () => undefined,
    document: { getElementById: () => toast },
    window: { matchMedia: () => ({ matches: false }) },
    setTimeout: (fn: () => void, delay: number) => timers.push({ delay, fn }),
  });
  runInContext(panelScript("ambience"), context);
  return {
    button,
    expire: () => timers.find((timer) => timer.delay === 4000)?.fn(),
    run: (code) => runInContext(code, context) as unknown,
  };
}

const flush = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

describe("panel buttons", () => {
  it("asks on the button before going ahead", () => {
    const { button, run } = setup();
    expect(run("confirmed(button, '¿Detener?', 'Se vacía la cola.')")).toBe(
      false,
    );
    expect(button.textContent).toBe("¿Detener?");
    expect(button.classes.has("ask")).toBe(true);
    // The question has to be the accessible name while it is asked.
    expect(button.attributes.has("aria-label")).toBe(false);

    expect(run("confirmed(button, '¿Detener?', '')")).toBe(true);
    expect(button.innerHTML).toBe("<svg></svg>");
    expect(button.attributes.get("aria-label")).toBe("Detener");
  });

  it("asks again once the question expires", () => {
    const { button, expire, run } = setup();
    run("confirmed(button, '¿Detener?', '')");
    expire();
    expect(button.classes.has("ask")).toBe(false);
    expect(run("confirmed(button, '¿Detener?', '')")).toBe(false);
  });

  it.each(["resolve", "reject"])(
    "frees the button when the work ends (%s)",
    async (end) => {
      const { button, run } = setup();
      run(
        `var finish; working(button, new Promise(function (resolve, reject) { finish = { resolve: resolve, reject: reject }; })).catch(function () {})`,
      );
      expect(run("isBusy(button)")).toBe(true);
      run(`finish.${end}()`);
      await flush();
      expect(run("isBusy(button)")).toBe(false);
      expect(button.attributes.get("aria-busy")).toBe("false");
    },
  );

  it("offers only what makes sense while nothing plays", () => {
    const idle = renderDashboard({
      connected: true,
      queueLength: 0,
      version: "4.0.0",
    });
    expect(idle).toMatch(/id="skipBtn"[^>]* disabled/);
    expect(idle).toMatch(/id="stopBtn"[^>]* disabled/);
    expect(idle).toContain("Elegir música");

    const playing = renderDashboard({
      connected: true,
      currentTitle: "Kerala",
      playerState: "playing",
      queueLength: 2,
      version: "4.0.0",
    });
    expect(playing).not.toMatch(/id="(skip|stop)Btn"[^>]* disabled/);
    expect(playing).toContain("Pausar");
  });
});
