import { describe, expect, it } from "vitest";
import {
  buildTradingViewWidgetConfig,
  getTradingViewInterval,
  getTradingViewSymbol,
  getTradingViewSymbolUrl,
  mountTradingViewEmbed,
  TRADINGVIEW_BOUNDARY_LABEL,
  TRADINGVIEW_EMBED_SCRIPT_URL,
  TRADINGVIEW_PARKING_ATTR,
  type TradingViewEmbedHost,
  type TradingViewEmbedStatus,
} from "../chart/tradingview";

class MiniElement {
  readonly tagName: string;
  className = "";
  attrs = new Map<string, string>();
  children: MiniElement[] = [];
  parentNode: MiniElement | null = null;
  textContent: string | null = null;
  src = "";
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private readonly rootConnected: boolean;

  constructor(tagName: string, isDocumentRoot = false) {
    this.tagName = tagName;
    this.rootConnected = isDocumentRoot;
  }

  get isConnected(): boolean {
    if (this.rootConnected) return true;
    return this.parentNode ? this.parentNode.isConnected : false;
  }

  appendChild(child: MiniElement): MiniElement {
    if (child.parentNode) {
      child.parentNode.children = child.parentNode.children.filter(
        (node) => node !== child,
      );
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  replaceChildren(...nodes: MiniElement[]): void {
    for (const existing of this.children) {
      existing.parentNode = null;
    }
    this.children = [];
    for (const node of nodes) {
      this.appendChild(node);
    }
  }

  remove(): void {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter(
      (node) => node !== this,
    );
    this.parentNode = null;
  }

  querySelector(selector: string): MiniElement | null {
    const classTarget = selector.startsWith(".") ? selector.slice(1) : null;
    for (const child of this.children) {
      if (classTarget && child.className.split(" ").includes(classTarget)) {
        return child;
      }
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }
}

/**
 * Mirrors TradingView's external `embed-widget-advanced-chart.js` evaluation:
 * accesses `currentScript.parentNode.querySelector(".tradingview-widget-container__widget")`
 * and injects the chart iframe into that sibling slot.
 */
function evaluateExternalTradingViewScript(scriptNode: MiniElement): MiniElement {
  const parent = scriptNode.parentNode;
  if (!parent) {
    throw new TypeError(
      "Cannot read properties of null (reading 'querySelector')",
    );
  }
  if (!parent.isConnected || !scriptNode.isConnected) {
    throw new Error(
      "TradingView script evaluated while its parent was disconnected from document",
    );
  }
  const widgetSlot = parent.querySelector(
    ".tradingview-widget-container__widget",
  );
  if (!widgetSlot) {
    throw new Error("Missing .tradingview-widget-container__widget sibling");
  }
  const iframe = new MiniElement("iframe");
  widgetSlot.appendChild(iframe);
  return iframe;
}

type SimulatedScriptHandle = {
  mountRoot: MiniElement;
  script: MiniElement;
  evaluateAndLoad: () => MiniElement;
  failLoad: () => void;
};

function createMiniDomHost(options?: { online?: boolean }) {
  let online = options?.online ?? true;
  let nextTimerId = 1;
  const timers = new Map<number, () => void>();

  const body = new MiniElement("body", true);
  const hostContainer = new MiniElement("div");
  hostContainer.className = "tradingview-widget-host";
  body.appendChild(hostContainer);

  const scripts: SimulatedScriptHandle[] = [];

  const getOrCreateParking = (): MiniElement => {
    const existing = body.children.find(
      (c) => c.attrs.get(TRADINGVIEW_PARKING_ATTR) === "true",
    );
    if (existing) return existing;
    const parking = new MiniElement("div");
    parking.attrs.set(TRADINGVIEW_PARKING_ATTR, "true");
    parking.attrs.set("aria-hidden", "true");
    body.appendChild(parking);
    return parking;
  };

  const pruneParkingIfEmpty = () => {
    const existing = body.children.find(
      (c) => c.attrs.get(TRADINGVIEW_PARKING_ATTR) === "true",
    );
    if (existing && existing.children.length === 0) {
      existing.remove();
    }
  };

  const host: TradingViewEmbedHost = {
    isOnline: () => online,
    createMount: ({ symbol, scriptUrl, configJson, onLoad, onError }) => {
      const mountRoot = new MiniElement("div");
      mountRoot.className = "tradingview-widget-container";

      const widget = new MiniElement("div");
      widget.className = "tradingview-widget-container__widget";

      const attribution = new MiniElement("div");
      attribution.className = "tradingview-widget-copyright";
      attribution.textContent = `${symbol} chart by TradingView`;

      const script = new MiniElement("script");
      script.src = scriptUrl;
      script.textContent = configJson;
      script.onload = () => onLoad();
      script.onerror = () => onError();

      mountRoot.appendChild(widget);
      mountRoot.appendChild(attribution);
      mountRoot.appendChild(script);

      scripts.push({
        mountRoot,
        script,
        evaluateAndLoad: () => {
          const iframe = evaluateExternalTradingViewScript(script);
          script.onload?.();
          return iframe;
        },
        failLoad: () => {
          script.onerror?.();
        },
      });

      return {
        attach: () => {
          hostContainer.appendChild(mountRoot);
        },
        park: () => {
          const parking = getOrCreateParking();
          parking.appendChild(mountRoot);
        },
        clearScriptHandlers: () => {
          script.onload = null;
          script.onerror = null;
        },
        destroy: () => {
          script.onload = null;
          script.onerror = null;
          mountRoot.replaceChildren();
          mountRoot.remove();
          pruneParkingIfEmpty();
        },
      };
    },
    setTimeout: (callback) => {
      const id = nextTimerId++;
      timers.set(id, callback);
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
  };

  return {
    body,
    hostContainer,
    host,
    scripts,
    timers,
    getParkingNode: () =>
      body.children.find(
        (c) => c.attrs.get(TRADINGVIEW_PARKING_ATTR) === "true",
      ) ?? null,
    setOnline: (value: boolean) => {
      online = value;
    },
    fireTimer: (id: number) => {
      const fn = timers.get(id);
      timers.delete(id);
      fn?.();
    },
  };
}

describe("TradingView display-only configuration", () => {
  it("maps the supported dashboard symbols to Binance symbols", () => {
    expect(getTradingViewSymbol("BTC/USDT")).toBe("BINANCE:BTCUSDT");
    expect(getTradingViewSymbol("ETH/USDT")).toBe("BINANCE:ETHUSDT");
    expect(getTradingViewSymbol("SOL/USDT")).toBeNull();
  });

  it("maps every Datanexis timeframe to its TradingView interval", () => {
    expect(getTradingViewInterval("5m")).toBe("5");
    expect(getTradingViewInterval("15m")).toBe("15");
    expect(getTradingViewInterval("1h")).toBe("60");
    expect(getTradingViewInterval("4h")).toBe("240");
    expect(getTradingViewInterval("1d")).toBe("D");
  });

  it("uses the official embed script URL and exact required boundary label", () => {
    expect(TRADINGVIEW_EMBED_SCRIPT_URL).toBe(
      "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js",
    );
    expect(TRADINGVIEW_BOUNDARY_LABEL).toBe(
      "TradingView chart for free exploration. Not part of the Datanexis evidence.",
    );
    expect(getTradingViewSymbolUrl("BINANCE:BTCUSDT")).toBe(
      "https://www.tradingview.com/symbols/BTCUSDT/?exchange=BINANCE",
    );
  });

  it("builds an isolated widget config with only symbol, interval, and theme from DATANEXIS", () => {
    const config = buildTradingViewWidgetConfig("ETH/USDT", "4h", "light");
    expect(config).toEqual({
      autosize: true,
      symbol: "BINANCE:ETHUSDT",
      interval: "240",
      timezone: "Etc/UTC",
      theme: "light",
      style: "1",
      locale: "en",
      allow_symbol_change: false,
      hide_side_toolbar: false,
      hide_top_toolbar: false,
      withdateranges: true,
      details: false,
      calendar: false,
    });

    const darkConfig = buildTradingViewWidgetConfig("BTC/USDT", "1d", "dark");
    expect(darkConfig?.symbol).toBe("BINANCE:BTCUSDT");
    expect(darkConfig?.interval).toBe("D");
    expect(darkConfig?.theme).toBe("dark");
    expect(darkConfig?.hide_side_toolbar).toBe(false);

    expect(buildTradingViewWidgetConfig("SOL/USDT", "1h", "dark")).toBeNull();
  });
});

describe("TradingView embed connected-parking lifecycle (null-parent race regression)", () => {
  it("keeps an in-flight script parent connected across unmount until script evaluates and settles", () => {
    const dom = createMiniDomHost();
    const statuses: TradingViewEmbedStatus[] = [];

    const dispose = mountTradingViewEmbed({
      symbol: "BTC/USDT",
      timeframe: "1h",
      colorScheme: "dark",
      host: dom.host,
      onStatusChange: (s) => statuses.push(s),
    });

    expect(statuses).toEqual(["loading"]);
    expect(dom.hostContainer.children).toHaveLength(1);
    const first = dom.scripts[0]!;
    expect(first.script.parentNode).toBe(first.mountRoot);
    expect(first.script.isConnected).toBe(true);

    // Simulate useLayoutEffect cleanup during the same React commit as host removal.
    // Cleanup parks the script before the browser can run another async script task.
    dispose();
    dom.hostContainer.remove();

    expect(dom.timers.size).toBe(0);
    expect(dom.hostContainer.children).toHaveLength(0);
    // Invariant: script + parent remain connected in the hidden parking node
    expect(dom.getParkingNode()?.children).toEqual([first.mountRoot]);
    expect(first.script.parentNode).toBe(first.mountRoot);
    expect(first.mountRoot.isConnected).toBe(true);
    expect(first.script.isConnected).toBe(true);

    // Late external async script evaluation must succeed with zero null-parent TypeError
    expect(() => first.evaluateAndLoad()).not.toThrow();

    // Once onload fires, the parked mount and empty parking node are cleaned up silently
    expect(first.mountRoot.isConnected).toBe(false);
    expect(first.mountRoot.children).toHaveLength(0);
    expect(dom.getParkingNode()).toBeNull();
    expect(statuses).toEqual(["loading"]);
  });

  it("parks on timeout so late script evaluation does not throw or overwrite unavailable/retry state", () => {
    const dom = createMiniDomHost();
    const statuses: TradingViewEmbedStatus[] = [];

    const disposeFirst = mountTradingViewEmbed({
      symbol: "BTC/USDT",
      timeframe: "15m",
      colorScheme: "dark",
      host: dom.host,
      onStatusChange: (s) => statuses.push(s),
    });

    const [firstTimer] = Array.from(dom.timers.keys());
    expect(firstTimer).toBeDefined();

    // Timeout triggers unavailable fallback and parks mount #1 instead of detaching script #1
    dom.fireTimer(firstTimer!);
    expect(statuses).toEqual(["loading", "unavailable"]);
    expect(dom.hostContainer.children).toHaveLength(0);
    expect(dom.scripts[0]!.script.isConnected).toBe(true);
    expect(dom.getParkingNode()?.children).toHaveLength(1);

    // User clicks Retry while script #1 is still in flight
    disposeFirst();
    const disposeSecond = mountTradingViewEmbed({
      symbol: "BTC/USDT",
      timeframe: "15m",
      colorScheme: "dark",
      host: dom.host,
      onStatusChange: (s) => statuses.push(s),
    });
    expect(statuses).toEqual(["loading", "unavailable", "loading"]);
    expect(dom.hostContainer.children).toEqual([dom.scripts[1]!.mountRoot]);

    // Slow script #1 finally arrives and evaluates inside parking without throwing or touching mount #2
    expect(() => dom.scripts[0]!.evaluateAndLoad()).not.toThrow();
    expect(dom.getParkingNode()).toBeNull();
    expect(dom.hostContainer.children).toEqual([dom.scripts[1]!.mountRoot]);
    expect(statuses).toEqual(["loading", "unavailable", "loading"]);

    // Script #2 arrives and transitions the retry mount to ready
    const iframe = dom.scripts[1]!.evaluateAndLoad();
    expect(iframe.isConnected).toBe(true);
    expect(statuses).toEqual(["loading", "unavailable", "loading", "ready"]);
    expect(dom.timers.size).toBe(0);

    // Unmounting after settlement destroys mount #2 immediately without parking
    disposeSecond();
    expect(dom.hostContainer.children).toHaveLength(0);
    expect(dom.getParkingNode()).toBeNull();
    expect(iframe.isConnected).toBe(false);
  });

  it("handles rapid symbol/timeframe remounts with out-of-order late load and error settlements", () => {
    const dom = createMiniDomHost();
    const statuses: TradingViewEmbedStatus[] = [];

    const dispose1 = mountTradingViewEmbed({
      symbol: "BTC/USDT",
      timeframe: "5m",
      colorScheme: "dark",
      host: dom.host,
      onStatusChange: (s) => statuses.push(s),
    });
    dispose1();

    const dispose2 = mountTradingViewEmbed({
      symbol: "ETH/USDT",
      timeframe: "1h",
      colorScheme: "light",
      host: dom.host,
      onStatusChange: (s) => statuses.push(s),
    });
    dispose2();

    const dispose3 = mountTradingViewEmbed({
      symbol: "BTC/USDT",
      timeframe: "4h",
      colorScheme: "dark",
      host: dom.host,
      onStatusChange: (s) => statuses.push(s),
    });

    expect(dom.getParkingNode()?.children).toHaveLength(2);
    expect(dom.hostContainer.children).toEqual([dom.scripts[2]!.mountRoot]);

    // Script #2 fails in parking; script #1 evaluates and loads in parking
    dom.scripts[1]!.failLoad();
    expect(dom.getParkingNode()?.children).toEqual([dom.scripts[0]!.mountRoot]);

    expect(() => dom.scripts[0]!.evaluateAndLoad()).not.toThrow();
    expect(dom.getParkingNode()).toBeNull();
    expect(dom.hostContainer.children).toEqual([dom.scripts[2]!.mountRoot]);
    expect(statuses).toEqual(["loading", "loading", "loading"]);

    // Active mount #3 loads cleanly
    dom.scripts[2]!.evaluateAndLoad();
    expect(statuses).toEqual(["loading", "loading", "loading", "ready"]);

    dispose3();
    expect(dom.hostContainer.children).toHaveLength(0);
    expect(dom.getParkingNode()).toBeNull();
  });

  it("handles offline startup and error fallback cleanly without leaking timers or parking nodes", () => {
    const dom = createMiniDomHost({ online: false });
    const statuses: TradingViewEmbedStatus[] = [];

    const disposeOffline = mountTradingViewEmbed({
      symbol: "BTC/USDT",
      timeframe: "1h",
      colorScheme: "dark",
      host: dom.host,
      onStatusChange: (s) => statuses.push(s),
    });

    expect(statuses).toEqual(["unavailable"]);
    expect(dom.scripts).toHaveLength(0);
    expect(dom.timers.size).toBe(0);
    expect(dom.getParkingNode()).toBeNull();
    disposeOffline();

    // Recover online and fail script via onerror before timeout
    dom.setOnline(true);
    const disposeOnline = mountTradingViewEmbed({
      symbol: "BTC/USDT",
      timeframe: "1h",
      colorScheme: "dark",
      host: dom.host,
      onStatusChange: (s) => statuses.push(s),
    });

    expect(dom.scripts).toHaveLength(1);
    expect(dom.timers.size).toBe(1);
    dom.scripts[0]!.failLoad();
    expect(statuses).toEqual(["unavailable", "loading", "unavailable"]);
    expect(dom.timers.size).toBe(0);
    expect(dom.hostContainer.children).toHaveLength(0);
    expect(dom.getParkingNode()).toBeNull();
    disposeOnline();
  });
});
