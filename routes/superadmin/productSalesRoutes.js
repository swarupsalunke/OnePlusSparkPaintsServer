
const express = require("express");
const router = express.Router();
const axios = require("axios");
const Product = require("../../models/superadmin/Product");

// Temporary Tally JSON response for testing
// Actual Tally API connection will be added later.
const tallyResponse = {
    tallymessage: [
        {
            metadata: {
                type: "Voucher",
                vchtype: "GJ01 Sales",
                action: "Create"
            },
            vouchernumber: "20267000150",
            date: "20260731",
            partyname: "EQUIRUS CAPITAL PRIVATE LIMITED",
            partygstin: "27AABCE8020A1Z9",
            cmpgstin: "24AAFCE0297D1ZY",

            ledgerentries: [
                {
                    ledgername: "EQUIRUS CAPITAL PRIVATE LIMITED",
                    amount: "-116.82"
                },
                {
                    ledgername: "DP Income",
                    amount: "99.00"
                },
                {
                    ledgername: "IGST @ 18%",
                    amount: "17.82"
                }
            ],
            inventoryentries: [
                {
                    stockitemname: "Interior Emulsion",
                    qty: "10",
                    amount: "8500"
                },
                {
                    stockitemname: "Exterior Emulsion",
                    qty: "8",
                    amount: "7200"
                }
            ]
        }
    ]
};

// Fetch Product Sales Data
router.get("/", async (req, res) => {
    try {
        let source = tallyResponse;
        let tallyConnected = false;

        if (process.env.TALLY_API_URL) {
            try {
                const tallyResult = await axios.get(process.env.TALLY_API_URL, {
                    timeout: Number(process.env.TALLY_API_TIMEOUT_MS || 10000),
                });
                source = tallyResult.data || {};
                tallyConnected = true;
            } catch (error) {
                console.warn("Tally connection unavailable, using fallback data:", error.message);
            }
        }

        const tallyMessages = Array.isArray(source.tallymessage)
            ? source.tallymessage
            : Array.isArray(source)
                ? source
                : [];

        const vouchers = tallyMessages.map((voucher) => {

                const ledgerEntries = Array.isArray(voucher.ledgerentries)
                    ? voucher.ledgerentries.map((item) => ({
                        ledgerName: item.ledgername || "",
                        amount: Number(item.amount) || 0
                    }))
                    : [];

                return {
                    voucherNumber: voucher.vouchernumber || "",
                    voucherType: voucher.metadata?.vchtype || "",
                    date: voucher.date || "",
                    partyName: voucher.partyname || "",
                    partyGSTIN: voucher.partygstin || "",
                    companyGSTIN: voucher.cmpgstin || "",
                    ledgerEntries
                };
            });

        const productNames = await Product.find({}, "name category sellingPrice price");
        const productLookup = new Map(
            productNames.map((product) => [String(product.name).toLowerCase(), product])
        );

        const rateByProduct = new Map();
        tallyMessages.forEach((voucher) => {
            const inventoryEntries =
                voucher.inventoryentries ||
                voucher.allinventoryentries ||
                voucher.inventoryEntries ||
                [];

            inventoryEntries.forEach((entry) => {
                const name = entry.stockitemname || entry.productName || entry.ledgername || entry.name || "";
                const quantity = Number(entry.qty || entry.quantity || 0);
                const amount = Math.abs(Number(entry.amount || entry.value || 0));
                if (!name || quantity <= 0 || amount <= 0) return;

                const key = name.toLowerCase();
                const previous = rateByProduct.get(key) || { name, category: "Uncategorized", rates: [], totalQuantity: 0, totalAmount: 0 };
                const product = productLookup.get(key);
                if (product) previous.category = product.category || "Uncategorized";
                previous.rates.push(amount / quantity);
                previous.totalQuantity += quantity;
                previous.totalAmount += amount;
                rateByProduct.set(key, previous);
            });
        });

        const averageProductRates = Array.from(rateByProduct.values()).map((item) => ({
            productName: item.name,
            category: item.category,
            averageRate: item.rates.length
                ? item.totalAmount / item.totalQuantity
                : 0,
            totalQuantity: item.totalQuantity,
            totalAmount: item.totalAmount,
        })).sort((a, b) => a.productName.localeCompare(b.productName));

        const categoryRates = averageProductRates.reduce((groups, item) => {
            const existing = groups.find((group) => group.category === item.category);
            if (existing) {
                existing.totalAmount += item.totalAmount;
                existing.totalQuantity += item.totalQuantity;
                existing.products.push(item);
            } else {
                groups.push({
                    category: item.category,
                    totalAmount: item.totalAmount,
                    totalQuantity: item.totalQuantity,
                    averageRate: 0,
                    products: [item],
                });
            }
            return groups;
        }, []).map((group) => ({
            ...group,
            averageRate: group.totalQuantity > 0 ? group.totalAmount / group.totalQuantity : 0,
        }));

        res.status(200).json({
            success: true,
            message: "Product Sales data fetched successfully",
            totalVouchers: vouchers.length,
            tallyConnected,
            averageProductRates,
            categoryRates,
            data: vouchers
        });

    } catch (error) {
        console.error("Product Sales Error:", error);

        res.status(500).json({
            success: false,
            message: "Unable to fetch product sales data",
            error: error.message
        });
    }
});

// Check Tally Connection Status
router.get("/status", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Product Sales API is ready",
        tallyConnected: Boolean(process.env.TALLY_API_URL)
    });
});

module.exports = router;
