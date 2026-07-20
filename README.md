# Nambi Platform: Omni-Channel Brand Reputation Intelligence
Welcome to the **Nambi Platform**! This tool unifies customer feedback from marketplaces (Amazon, Flipkart, Myntra), local search profiles (Google My Business), corporate ratings (Trustpilot), and employee reviews (AmbitionBox, Glassdoor) alongside organic Reddit discussions into a single unified brand health dashboard.
To bypass anti-bot scrapers (like Cloudflare), the tool uses a custom Chrome Extension that runs in your local browser, making it highly reliable.
This guide will walk you through setting up the tool from scratch, installing the extension, and running your first analysis. Even if you've never used code before, you can follow this step-by-step!
---
## Prerequisites
Before starting, ensure you have **Node.js** installed on your computer.
1. Download it from the official site: [https://nodejs.org/](https://nodejs.org/) (Choose the LTS version).
2. Install it like any normal software.
---
## Step 1: Install & Start the Server
1. Open your terminal, command prompt (CMD), or PowerShell.
2. Navigate to the project folder where this project is saved:
   ```bash
   cd path/to/Antigravity
   ```
3. Install all the required packages:
   ```bash
   npm install
   ```
4. Start the server:
   ```bash
   npm start
   ```
   You should see a message saying: `[ExtensionServer] Chrome Extension connected!` or `Server running on http://localhost:3001`.
---
## Step 2: Install the Chrome Extension
Because platforms like Amazon block automated servers, Nambi runs the scraping through your actual browser window using a custom extension.
1. Open your **Google Chrome** browser.
2. In the URL bar, go to: `chrome://extensions/`
3. In the top-right corner of the Extensions page, turn **ON** the switch labeled **Developer mode**.
4. In the top-left corner, click the **Load unpacked** button.
5. In the file picker window, select the `extension` folder located inside this project directory (`Antigravity/extension`), then click **Select Folder**.
6. You will see a new card called **Antigravity Scraper Helper** appear. Make sure the toggle switch on the card is turned **ON**.
*Note: As long as the server is running, the extension will automatically connect to it via WebSockets in the background.*
---
## Step 3: Configure Your Google Gemini API Key
To get deep AI summaries, aspect mapping (Quality, Pricing, Delivery), and automated reports, you need to add a Google Gemini key.
### A. How to get a free API Key:
1. Go to [Google AI Studio](https://aistudio.google.com/).
2. Log in with your Google account.
3. Click the **Get API Key** button in the sidebar.
4. Click **Create API Key** and copy it to your clipboard.
### B. Configure it in the Dashboard:
1. Open your browser and navigate to the application dashboard: [http://localhost:3001](http://localhost:3001).
2. Click on **Settings** in the top bar.
3. Paste your Gemini API Key in the text input box.
4. Click **Save Settings**. (Your key is saved locally in your browser's memory).
---
## Step 4: Run Your First Scan
Now you're ready to run a scan. The platform guides you through a simple 3-Step workflow:
### Step 1: Scrape
1. Enter the target URLs you want to monitor (e.g., an Amazon product page link or a Trustpilot company page link).
2. For **Reddit**, enter your brand name and key tracking terms (e.g., Brand Name: `Just Herbs`, Keywords: `skin care`).
3. Click **Start Scraping**.
4. You will see a progress bar and live status logs showing the Chrome Extension opening tabs, solving security checkpoints, and extracting reviews.
### Step 2: Clean & Verify
1. Once scraping is complete, the tool redirects you to a data table containing all collected reviews.
2. Review the data. You can filter by platform, search keywords, or manually delete irrelevant reviews using the trash icon (this saves you AI credits by not analyzing junk data).
3. If you want, click **Export to CSV** to save this raw dataset to your computer.
### Step 3: Analyze
1. Click **Generate AI Analytics**.
2. The platform sends your cleaned reviews to Gemini in optimized batches.
3. The platform then generates:
   * **Net Sentiment Score (NSS):** A metric from -100% to +100% tracking overall favorability.
   * **Unified Brand Trust Score (UBTS):** A combined metric out of 10 mapping star ratings with AI sentiment.
   * **Platform Ratings:** Easy-to-read star performance metrics per platform.
   * **Deep AI Report:** An executive-level summary mapping positive/negative themes, marketplace analysis, GMB trends, workplace environment issues, and organic Reddit mentions.
---
## Troubleshooting
* **"Chrome Extension is not connected" Error:** Make sure you installed the extension in Developer Mode, turned it on, and that your server is running.
* **Scraper Fails due to WAF/CAPTCHAs:** Keep your Chrome browser visible on your screen. If the extension hits a Cloudflare WAF block, it will automatically pull the target tab to the foreground. If a visual CAPTCHA appears, solve it manually in that tab, and the scraper will resume automatically.
* **Task Manager memory warnings:** The task manager deletes data older than 24 hours automatically to keep server RAM footprint small. Always export your CSVs or save reports if you want to keep them long term.
