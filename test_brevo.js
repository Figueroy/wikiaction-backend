require("dotenv").config();
const SibApiV3Sdk = require("sib-api-v3-sdk");
console.log("BREVO_API_KEY starts with:", process.env.BREVO_API_KEY?.substring(0, 10));
console.log("BREVO_API_KEY length:", process.env.BREVO_API_KEY?.length);
SibApiV3Sdk.ApiClient.instance.authentications["api-key"].apiKey = process.env.BREVO_API_KEY;
const api = new SibApiV3Sdk.TransactionalEmailsApi();
const email = {
    sender: { email: "andre.michelet@gmail.com", name: "Wikiaction" },
    to: [{ email: "andre.michelet@gmail.com" }],
    subject: "Test Wikiaction",
    htmlContent: "<p>Test courriel Wikiaction - si vous recevez ceci, Brevo fonctionne.</p>"
};
api.sendTransacEmail(email).then(r => {
    console.log("EMAIL SENT OK, messageId:", r.messageId);
}).catch(e => {
    console.log("EMAIL ERROR status:", e.status || e.statusCode);
    console.log("EMAIL ERROR body:", JSON.stringify(e.response?.body || e.message));
});
