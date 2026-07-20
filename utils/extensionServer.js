const { WebSocketServer } = require("ws");

let wss = null;
let activeExtension = null;
const pendingRequests = new Map();
let reqIdCounter = 1;

function initExtensionServer(server) {
  wss = new WebSocketServer({ server, path: "/extension" });

  wss.on("connection", (ws) => {
    console.log("[ExtensionServer] Chrome Extension connected!");
    activeExtension = ws;

    ws.on("message", (message) => {
      try {
        const data = JSON.parse(message);
        if (data.type === "PAGE_CONTENT") {
          const { reqId, url, html, cookies, userAgent, status, error } = data;
          if (pendingRequests.has(reqId)) {
            const { resolve, reject } = pendingRequests.get(reqId);
            pendingRequests.delete(reqId);
            
            if (status === "error") {
               reject(new Error(error || "Extension failed to load page"));
            } else {
               resolve({ html, cookies, userAgent });
            }
          }
        } else if (data.type === "EXTENSION_LOG") {
          const { reqId, message } = data;
          if (pendingRequests.has(reqId)) {
            const { logHandler } = pendingRequests.get(reqId);
            if (logHandler) {
              logHandler('INFO', message);
            }
          }
        }
      } catch (err) {
        console.error("[ExtensionServer] Failed to process message from extension:", err);
      }
    });

    ws.on("close", () => {
      console.log("[ExtensionServer] Chrome Extension disconnected!");
      if (activeExtension === ws) activeExtension = null;
    });
  });
}

function requestHtmlFromExtension(url, options = {}) {
  return new Promise((resolve, reject) => {
    if (!activeExtension || activeExtension.readyState !== 1) {
      return reject(new Error("Chrome Extension is not connected. Please make sure the Antigravity extension is installed and running in your browser."));
    }

    const reqId = reqIdCounter++;
    pendingRequests.set(reqId, { resolve, reject, logHandler: options.logHandler });

    setTimeout(() => {
      if (pendingRequests.has(reqId)) {
        pendingRequests.delete(reqId);
        reject(new Error(`Timeout waiting for extension to scrape: ${url}`));
      }
    }, options.timeout || 60000);

    const message = JSON.stringify({
      type: "SCRAPE_URL",
      reqId,
      url,
      delay: options.delay || 0
    });
    activeExtension.send(message);
  });
}

module.exports = { initExtensionServer, requestHtmlFromExtension };

