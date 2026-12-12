const axios = require("axios");
const cron = require("node-cron");
const Store = require("../models/superadmin/Store");

const syncIntervals = {
  "15_MINUTES": 15,
  "30_MINUTES": 30,
  HOURLY: 60,
  DAILY: 1440,
};

const escapeXml = (value) =>
  String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const tallyDate = (date) => {
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return `${day}-${month}-${date.getUTCFullYear()}`;
};

const buildStockSummaryRequest = (store, asOfDate = new Date()) => `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Data</TYPE>
    <ID>Stock Summary</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVCURRENTCOMPANY>${escapeXml(store.tallyIntegration.companyName)}</SVCURRENTCOMPANY>
        <SVCURRENTGODOWN>${escapeXml(store.tallyIntegration.godownLocation)}</SVCURRENTGODOWN>
        <SVTODATE>${tallyDate(asOfDate)}</SVTODATE>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
    </DESC>
  </BODY>
</ENVELOPE>`;

const readXmlTag = (xml, tagName) => {
  const match = xml.match(new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}\\s*>`, "i"));
  return match ? match[1].trim() : "";
};

const parseClosingStockValue = (xml) => {
  const errorMessage = readXmlTag(xml, "LINEERROR") || readXmlTag(xml, "DESC");
  if (readXmlTag(xml, "STATUS") === "0") {
    throw new Error(errorMessage || "Tally rejected the stock summary request");
  }
  const value = [
    "DSPCLTOTVALUE",
    "DSPCLTOTALVALUE",
  ].map((tag) => readXmlTag(xml, tag)).find(Boolean);
  if (!value) {
    throw new Error("Tally response did not contain a recognized closing stock value");
  }
  const normalized = value.replace(/,/g, "").replace(/[₹\s]/g, "");
  const negative = /^-/.test(normalized) || /^\(.*\)$/.test(normalized);
  const amount = Number(normalized.replace(/[()]/g, ""));
  if (!Number.isFinite(amount)) {
    throw new Error("Tally returned an invalid closing stock value");
  }
  return negative ? -Math.abs(amount) : Math.abs(amount);
};

const syncStoreTally = async (store) => {
  const tally = store.tallyIntegration;
  if (!tally?.enabled || !tally.companyName || !tally.godownLocation) {
    throw new Error("Tally store mapping is incomplete");
  }
  if (!process.env.TALLY_XML_URL) {
    throw new Error("TALLY_XML_URL is not configured");
  }

  const valuationDate = new Date();
  tally.lastAttemptedAt = valuationDate;
  await store.save();
  const response = await axios.post(
    process.env.TALLY_XML_URL,
    buildStockSummaryRequest(store, valuationDate),
    {
      headers: { "Content-Type": "application/xml; charset=utf-8" },
      timeout: Number(process.env.TALLY_XML_TIMEOUT_MS || 15000),
      responseType: "text",
    }
  );
  const xml = typeof response.data === "string" ? response.data : "";
  const closingStockValue = parseClosingStockValue(xml);

  tally.status = "CONNECTED";
  tally.closingStockValue = closingStockValue;
  tally.valuationDate = valuationDate;
  tally.lastSyncedAt = new Date();
  tally.lastAttemptedAt = new Date();
  await store.save();
  return store;
};

let syncInProgress = false;

const syncDueStores = async () => {
  if (syncInProgress || !process.env.TALLY_XML_URL) return;
  syncInProgress = true;
  try {
    const stores = await Store.find({ status: "ACTIVE", "tallyIntegration.enabled": true });
    const now = Date.now();
    for (const store of stores) {
      const interval = syncIntervals[store.tallyIntegration.syncFrequency] || 30;
      const lastAttempted = store.tallyIntegration.lastAttemptedAt?.getTime() ||
        store.tallyIntegration.lastSyncedAt?.getTime() || 0;
      if (now - lastAttempted < interval * 60 * 1000) continue;
      try {
        await syncStoreTally(store);
      } catch (error) {
        store.tallyIntegration.status = "SYNC_ERROR";
        store.tallyIntegration.lastAttemptedAt = new Date();
        await store.save();
        console.error("Store Tally sync failed:", store.storeId, error.code || "SYNC_ERROR");
      }
    }
  } catch (error) {
    console.error("Scheduled store Tally sync failed:", error.message);
  } finally {
    syncInProgress = false;
  }
};

const startStoreTallySync = () => {
  if (!process.env.TALLY_XML_URL) {
    console.warn("Store Tally sync is disabled because TALLY_XML_URL is not configured.");
    return;
  }
  cron.schedule("* * * * *", syncDueStores, { timezone: "Asia/Kolkata" });
  console.log("Store Tally XML sync service started.");
};

module.exports = {
  buildStockSummaryRequest,
  parseClosingStockValue,
  startStoreTallySync,
  syncStoreTally,
};
