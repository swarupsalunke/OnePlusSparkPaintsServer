const calculateOrderItems = (items) => {
    if (!Array.isArray(items) || items.length === 0) {
        throw new Error("At least one product is required");
    }

    const calculated = items.map((item, index) => {
        const quantity = Number(item?.quantity);
        const rawPrice = item?.price;
        const priceMissing = rawPrice == null || (typeof rawPrice === "string" && rawPrice.trim() === "");
        const price = priceMissing ? null : Number(rawPrice);
        if (!item?.product || !Number.isInteger(quantity) || quantity < 1 ||
            (!priceMissing && ((typeof rawPrice !== "number" && typeof rawPrice !== "string") || !Number.isFinite(price) || price < 0))) {
            throw new Error(`Invalid product, quantity or rate for item ${index + 1}`);
        }
        const total = price === null ? null : quantity * price;
        if (total !== null && !Number.isFinite(total)) throw new Error(`Amount for item ${index + 1} is invalid`);
        return { product: item.product, quantity, price, total };
    });

    const totalAmount = calculated.some((item) => item.total === null)
        ? null
        : calculated.reduce((sum, item) => sum + item.total, 0);
    if (totalAmount !== null && !Number.isFinite(totalAmount)) throw new Error("Order amount is invalid");
    return { items: calculated, totalAmount };
};

module.exports = { calculateOrderItems };
