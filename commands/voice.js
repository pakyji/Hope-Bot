// .voice — GAY answers in a voice note (ElevenLabs TTS).
// Usage: .voice <your question>   e.g. .voice how are you?
//
// Flow: question -> GAY reply via aiCombo (Meta first, NVIDIA fallback,
// same as .muse) -> reply text spoken by ElevenLabs -> sent as a WhatsApp
// voice note (ptt). Voice is ONLY on .voice, never on auto-reply, so the
// free ElevenLabs quota (~10,000 chars/month) is not burned by every
// group message.
//
// Env vars (Bot-Hosting env vars, never in code or chat):
//   ELEVENLABS_API_KEY   required — ElevenLabs API key (xi-api-key header)
//   ELEVENLABS_VOICE_ID  optional — voice to use; default Rachel
//                        (21m00Tcm4TlvDq8ikWAM). Pick any voice from the
//                        ElevenLabs library and paste its voice ID here.
//   ELEVENLABS_MODEL_ID  optional — default eleven_multilingual_v2
//                        (eleven_flash_v2_5 is the
//                        faster/cheaper alternative).
//
// Endpoint (ElevenLabs API): POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}
//   headers: xi-api-key, Content-Type: application/json
//   body: { text, model_id }   -> returns MP3 audio bytes.

const { chat } = require("../aiCombo");

const SYSTEM_PROMPT =
    "You are Hope Bot, a friendly AI assistant in a WhatsApp group. " +
    "Reply in English only, whatever language the user uses. " +
    "Keep replies short, natural and helpful — a couple of lines at most, unless the question needs more.";

// Free plan is ~10,000 chars/month. Cap each spoken reply so one .voice
// call can never eat a big chunk of the quota.
const MAX_SPEAK_CHARS = 400;

const DEFAULT_VOICE_ID = "21m00Tcm4TlvDq8ikWAM"; // Rachel (ElevenLabs default voice)
const DEFAULT_MODEL_ID = "eleven_multilingual_v2";

async function textToSpeech(text) {
    const apiKey = process.env.ELEVENLABS_API_KEY;
    const voiceId = process.env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE_ID;
    const modelId = process.env.ELEVENLABS_MODEL_ID || DEFAULT_MODEL_ID;

    const res = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`,
        {
            method: "POST",
            headers: {
                "xi-api-key": apiKey,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ text, model_id: modelId }),
            signal: AbortSignal.timeout(30000),
        }
    );

    if (!res.ok) {
        const err = new Error(`ElevenLabs HTTP ${res.status}`);
        err.status = res.status;
        throw err;
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) throw new Error("ElevenLabs returned empty audio");
    return buf;
}

module.exports = {
    name: "voice",
    description: "Ask Hope Bot and get a voice-note reply. Usage: .voice <your question>",
    async execute(sock, msg, sender, args) {
        if (!args.length) {
            return await sock.sendMessage(sender, {
                text: "Usage: .voice <your question>\nExample: .voice how are you?"
            }, { quoted: msg });
        }

        if (!process.env.ELEVENLABS_API_KEY) {
            return await sock.sendMessage(sender, {
                text: "Voice key is not set. Ask the owner to set ELEVENLABS_API_KEY, then .voice will work."
            }, { quoted: msg });
        }

        const prompt = args.join(" ");

        try {
            await sock.sendPresenceUpdate("recording", sender);

            const replyText = await chat([
                { role: "system", content: SYSTEM_PROMPT },
                { role: "user", content: prompt },
            ]);

            if (!replyText) {
                return await sock.sendMessage(sender, {
                    text: "No reply from the AI. Try again in a little while."
                }, { quoted: msg });
            }

            // Keep the spoken part short: protects the free quota and
            // keeps voice notes snappy. Send the full text too, so
            // nothing is lost when the reply is long.
            const speakText = replyText.length > MAX_SPEAK_CHARS
                ? replyText.slice(0, MAX_SPEAK_CHARS)
                : replyText;

            let audio;
            try {
                audio = await textToSpeech(speakText);
            } catch (e) {
                console.error("[voice] ElevenLabs error:", e.message);
                if (e.status === 401) {
                    return await sock.sendMessage(sender, {
                        text: "The ElevenLabs key is wrong. Ask the owner to check the key."
                    }, { quoted: msg });
                }
                if (e.status === 402 || e.status === 429) {
                    return await sock.sendMessage(sender, {
                        text: "Voice quota is used up (free plan limit). Try again later or next month."
                    }, { quoted: msg });
                }
                return await sock.sendMessage(sender, {
                    text: "Could not create the voice note. Sending the reply as text:\n\n" + replyText
                }, { quoted: msg });
            }

            await sock.sendMessage(sender, {
                audio,
                mimetype: "audio/mpeg",
                ptt: true,
            }, { quoted: msg });

            if (replyText.length > MAX_SPEAK_CHARS) {
                await sock.sendMessage(sender, {
                    text: "Full reply:\n\n" + replyText
                }, { quoted: msg });
            }
        } catch (error) {
            console.error("[voice] Error:", error);
            await sock.sendMessage(sender, {
                text: "Voice reply failed. Try again in a little while."
            }, { quoted: msg });
        }
    }
};
