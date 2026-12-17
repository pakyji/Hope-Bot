// .weather — current weather for a city (Open-Meteo, met.no / wttr.in fallback).
// Example: .weather London  |  .weather Dubai  |  .weather New York
const { weather } = require("../tools");

module.exports = {
    name: "weather",
    description: "Current weather for a city. Usage: .weather <city>",
    async execute(sock, msg, sender, args) {
        if (!args.length) {
            return await sock.sendMessage(sender, {
                text: "Usage: .weather <city>\nExample: .weather London"
            }, { quoted: msg });
        }
        try {
            await sock.sendPresenceUpdate("composing", sender);
            const out = await weather({ place: args.join(" ") });
            return await sock.sendMessage(sender, {
                text: `🌤️ ${out}`
            }, { quoted: msg });
        } catch (error) {
            console.error("Weather command error:", error);
            await sock.sendMessage(sender, { text: "❌ Weather check failed. Try again in a bit." }, { quoted: msg });
        }
    }
};
