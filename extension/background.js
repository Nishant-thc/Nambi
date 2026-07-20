let ws = null;

function connectWebSocket() {
  if (ws && ws.readyState !== WebSocket.CLOSED) return;

  console.log("Connecting to Antigravity server...");
  ws = new WebSocket("ws://localhost:3001/extension");

  ws.onopen = () => {
    console.log("Connected to Antigravity WebSocket.");
    setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "PONG" }));
      }
    }, 30000);
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === "SCRAPE_URL") {
        console.log("Received scrape request for:", msg.url);
        scrapeTab(msg);
      }
    } catch (e) {
      console.error("Failed to parse msg:", e);
    }
  };

  ws.onclose = () => {
    console.log("WebSocket disconnected. Reconnecting in 5s...");
    setTimeout(connectWebSocket, 5000);
  };
}

connectWebSocket();

async function scrapeTab(request) {
  const sendLog = (msg) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "EXTENSION_LOG", reqId: request.reqId, message: msg }));
    }
  };

  try {
    sendLog(`Opening new background tab for ${request.url}`);
    // Open a new tab in the background, EXCEPT for Myntra which requires a visible foreground tab to avoid immediate block.
    const isMyntra = request.url.includes('myntra.com');
    const tab = await chrome.tabs.create({ url: request.url, active: isMyntra });
    
    // Wait for the page to load initially (with 15 second strict timeout)
    await Promise.race([
      new Promise(resolve => {
        chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
          if (tabId === tab.id && info.status === "complete") {
            chrome.tabs.onUpdated.removeListener(listener);
            resolve();
          }
        });
      }),
      new Promise(resolve => setTimeout(resolve, 15000))
    ]);

    if (request.delay > 0) {
      await new Promise(r => setTimeout(r, request.delay));
    }

    // Poll for Cloudflare WAF bypass (up to 20 seconds)
    for (let i = 0; i < 10; i++) {
      const isWafResult = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          if (!document || !document.body) return false;
          const text = document.body.innerText ? document.body.innerText.toLowerCase() : "";
          const title = document.title ? document.title.toLowerCase() : "";
          return text.includes("verify you are human") || 
                 text.includes("cf-browser-verification") ||
                 title.includes("just a moment");
        }
      });

      if (isWafResult[0]?.result) {
         console.log("WAF detected, bringing tab to foreground to solve CAPTCHA...");
         sendLog("WAF or Cloudflare challenge detected! Elevating tab to foreground to solve CAPTCHA...");
         await chrome.tabs.update(tab.id, { active: true });
         await new Promise(r => setTimeout(r, 2000));
      } else {
         break;
      }
    }

    // Additional short delay just in case of React CSR after Cloudflare redirects
    await new Promise(r => setTimeout(r, 1500));

    // Auto-scroll to trigger lazy loading (crucial for Amazon/Flipkart)
    sendLog("Scrolling down to trigger lazy-loaded elements...");
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: async () => {
          await new Promise((resolve) => {
            if (!document || !document.body) return resolve();
            let totalHeight = 0;
            const distance = 800; // Scroll faster
            const startTime = Date.now();
            const timer = setInterval(() => {
              if (!document || !document.body || Date.now() - startTime > 5000) {
                clearInterval(timer);
                return resolve();
              }
              const scrollHeight = document.body.scrollHeight;
              window.scrollBy(0, distance);
              totalHeight += distance;
              // Stop if reached bottom or scrolled 10000px
              if (totalHeight >= scrollHeight - window.innerHeight || totalHeight > 10000) {
                clearInterval(timer);
                resolve();
              }
            }, 100);
          });
        }
      });
    } catch (e) {
      console.warn("Auto-scroll failed", e);
    }
    await new Promise(r => setTimeout(r, 1000));

    // Execute content script to grab HTML
    sendLog("Page loaded successfully, extracting HTML...");
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });

    const html = results[0]?.result || "";
    
    // Get cookies for the domain
    const urlObj = new URL(request.url);
    const cookies = await chrome.cookies.getAll({ domain: urlObj.hostname });
    
    const userAgent = navigator.userAgent;

    // Send back to server
    sendLog("HTML extracted successfully. Closing tab.");
    ws.send(JSON.stringify({
      type: "PAGE_CONTENT",
      reqId: request.reqId,
      url: request.url,
      html,
      cookies,
      userAgent,
      status: "success"
    }));

    // Close the tab so it does not pile up
    await chrome.tabs.remove(tab.id);

  } catch (err) {
    console.error("Scraping error:", err);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "EXTENSION_LOG", reqId: request.reqId, message: `Extension Error: ${err.message}` }));
      ws.send(JSON.stringify({
        type: "PAGE_CONTENT",
        reqId: request.reqId,
        url: request.url,
        status: "error",
        error: err.message
      }));
    }
  }
}
