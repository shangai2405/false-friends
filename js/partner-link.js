// Calls a shared action on another open agentic website from this page's own buttons,
// with no model. It speaks the reference runtime's action bridge protocol, so it works
// with any site whose bridge shares actions with this one.
// A read runs in a hidden frame on the other site. A change opens that site's own window,
// where the visitor confirms it.

const PROTOCOL = "nsdeploy-actions-v1";

export class PartnerLink {
  /** networkUrl: the folder that holds agent-manifest.json, then the network's name. */
  constructor(networkUrl) {
    this.network = new URL(networkUrl);
    this.base = new URL("./", this.network).href;
    this.host = this.network.host;
  }

  /** Read the site's public manifest and find its action bridge. */
  async bridge() {
    if (this.bridgeUrl) return this.bridgeUrl;
    const response = await fetch(new URL("agent-manifest.json", this.base), { credentials: "omit", cache: "no-store" });
    if (!response.ok) throw new Error(`${this.host} answered ${response.status} for its agent manifest.`);
    const manifest = await response.json();
    const name = decodeURIComponent(this.network.pathname.split("/").pop());
    if (!(manifest.networks || []).some((n) => n.name === name)) throw new Error(`${this.host} does not publish a network called ${name}.`);
    if (!manifest.actions?.bridge) throw new Error(`${this.host} shares no functions with other sites.`);
    const url = new URL(manifest.actions.bridge, this.base);
    if (url.origin !== this.network.origin) throw new Error("The bridge must belong to the same site.");
    this.bridgeUrl = url.href;
    return this.bridgeUrl;
  }

  /** Run reads in one hidden frame: [{name, args}]. Returns their results in order. */
  async read(calls) {
    const url = await this.bridge();
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.title = `Questions for ${this.host}`;
    frame.sandbox = "allow-scripts allow-same-origin";
    frame.src = url;
    const waiting = PartnerLink.handshake(() => frame.contentWindow, this.network.origin, 12000);
    document.body.append(frame);
    try {
      const port = await waiting;
      const results = [];
      for (const call of calls) results.push(await PartnerLink.execute(port, call, 15000));
      port.close();
      return results;
    } finally { frame.remove(); }
  }

  /** Make a change in the site's own window. Call it from a click, or the browser blocks it. */
  async change(call) {
    if (!this.bridgeUrl) throw new Error("Ask the site something first.");
    let opened = null;
    const waiting = PartnerLink.handshake(() => opened, this.network.origin, 60000);
    opened = window.open(this.bridgeUrl, "_blank", "popup,width=720,height=760");
    if (!opened) throw new Error("The browser blocked the window. Allow pop-ups for this page and try again.");
    let watch;
    try {
      const closed = new Promise((_, reject) => { watch = setInterval(() => { if (opened.closed) reject(new Error("The window was closed. Nothing was agreed.")); }, 400); });
      const port = await Promise.race([waiting, closed]);
      const result = await Promise.race([PartnerLink.execute(port, call, 170000), closed]);
      port.close();
      return result;
    } finally { clearInterval(watch); opened.close(); }
  }

  static handshake(peer, origin, ms) {
    return new Promise((resolve, reject) => {
      const done = () => { clearTimeout(timer); window.removeEventListener("message", receive); };
      const receive = (event) => {
        if (!peer() || event.source !== peer() || event.origin !== origin || event.data?.protocol !== PROTOCOL || event.data?.type !== "ready") return;
        const channel = new MessageChannel();
        peer().postMessage({ protocol: PROTOCOL, type: "connect" }, origin, [channel.port2]);
        done();
        resolve(channel.port1);
      };
      const timer = setTimeout(() => { done(); reject(new Error("The other site did not answer.")); }, ms);
      window.addEventListener("message", receive);
    });
  }

  static execute(port, { name, args }, ms) {
    const id = (PartnerLink.sequence = (PartnerLink.sequence || 0) + 1);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The other site took too long.")), ms);
      port.onmessage = ({ data }) => {
        if (data?.id !== id) return;
        clearTimeout(timer);
        if (data.ok) resolve(data.value); else reject(new Error(data.error || "The other site refused."));
      };
      port.postMessage({ id, type: "execute", name, args, requestId: `ff-${Date.now()}-${id}` });
    });
  }
}
