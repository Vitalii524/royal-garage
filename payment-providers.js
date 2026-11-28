const { createHash, timingSafeEqual } = require("node:crypto");

function liqpaySignature(privateKey, data) {
    return createHash("sha3-256").update(privateKey + data + privateKey).digest("base64");
}

function readLiqPayCallback({ publicKey, privateKey }, data, signature) {
    if (!publicKey || !privateKey || typeof data !== "string" || typeof signature !== "string") {
        return null;
    }

    const expected = Buffer.from(liqpaySignature(privateKey, data));
    const received = Buffer.from(signature);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;

    try {
        const payment = JSON.parse(Buffer.from(data, "base64").toString("utf8"));
        return payment && payment.public_key === publicKey && payment.action === "pay" ? payment : null;
    } catch {
        return null;
    }
}

function isLiveLiqPaySuccess(publicKey, payment) {
    return Boolean(publicKey && !publicKey.startsWith("sandbox_") &&
        payment.status === "success" && !payment.sandbox);
}

function availablePaymentProviders(env) {
    return env.LIQPAY_CHECKOUT_ENABLED === "true" &&
        env.LIQPAY_PUBLIC_KEY && !env.LIQPAY_PUBLIC_KEY.startsWith("sandbox_") &&
        env.LIQPAY_PRIVATE_KEY && !env.LIQPAY_PRIVATE_KEY.startsWith("sandbox_")
        ? [{ id: "liqpay", name: "LiqPay" }]
        : [];
}

module.exports = { liqpaySignature, readLiqPayCallback, isLiveLiqPaySuccess, availablePaymentProviders };
