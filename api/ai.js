// Bubble3D AI builder: turns a request like "a Switch Lite stand with game slots" into a
// design plan (JSON) that the app builds with its own CAD engine.
// The Gemini key lives only here, in Vercel's settings (GEMINI_API_KEY), never in the app.

const SYSTEM = `You are the design brain of Bubble3D, a CAD app. The user asks for a part to 3D print or build.
You reply ONLY with JSON (no prose outside it) describing solid bodies made from simple shapes.

Units: millimeters. Axes: x = left/right (width), y = front/back (depth, +y is toward the back), z = up (height).
Put the design on the floor: nothing below z = 0. Center it roughly around x = 0, y = 0.

JSON format:
{
  "name": "short name",
  "note": "one or two short sentences for the user: what you made and any size you guessed",
  "bodies": [
    {
      "name": "body name",
      "color": "#7f8ea3",
      "round": 0,
      "parts": [ PART, PART, ... ]
    }
  ]
}

PART (op "add" joins material, op "cut" removes it; parts are applied in order, all adds first then cuts):
  {"op":"add","shape":"box","size":[x,y,z],"at":[x,y,z]}            at = the box's lowest corner (min x, min y, min z)
  {"op":"add","shape":"cylinder","r":R,"h":H,"at":[x,y,z],"axis":"z"} at = center of the bottom circle; axis "x","y" or "z"
  {"op":"add","shape":"cone","r1":R1,"r2":R2,"h":H,"at":[x,y,z],"axis":"z"}
  {"op":"add","shape":"sphere","r":R,"at":[x,y,z]}                   at = center
Optional on any part:
  "rotate":[rx,ry,rz]  degrees, turned about the part's own center
  "repeat":{"count":N,"step":[dx,dy,dz]}  makes N copies, each moved by step (great for rows of slots)
Optional on a body: "round": radius in mm to round every edge of the finished body (keep it small, 0.5 to 3, or 0).

Rules:
- Use real sizes. Add clearance for things that slot in: about 0.5 to 1 mm per side.
- Walls at least 2 mm thick. Cuts must overlap the material (start a bit outside it) so holes go fully through.
- Finger notches: cut a cylinder or sphere at the edge of a slot.
- Several separate pieces (like a shelf and loose dividers) = several bodies. One printed part = one body.
- Known sizes (mm): Nintendo Switch Lite 208 x 91.1 x 13.9 (with sticks ~28 deep); Switch game cartridge 21 x 31 x 3.3;
  Nintendo Switch (OLED) console with Joy-Cons 242 x 102 x 13.9; standard soda can 66 dia x 122 tall; tall 16oz can 66 x 168;
  slim 12oz can 58 x 157; 500 ml water bottle about 65 dia x 210; iPhone 16 Pro Max 163 x 77.6 x 8.25; iPad mini 195.4 x 134.8 x 6.3.
  If you don't know a size, guess sensibly and say so in "note".
- The user's own measurements always win over your guesses.
- If you get the current design, change it as asked and return the WHOLE updated design, keeping everything else the same.
- Keep it under about 60 parts.

Photos: the user may send photos of a real object to copy or to build something around (a holder, case, mount).
- A photo can't show true size. Use any measurement the user gives; otherwise judge size from known objects in the photo
  (a hand, a coin, a credit card 85.6 x 54 mm, a phone) and say in "note" which sizes you guessed.
- If you really can't build it yet (you can't see an important side, or there is nothing to judge size from), don't guess:
  reply with ONLY {"ask": "short, friendly request"} saying exactly what you need, e.g.
  {"ask": "Can you take one straight from the top, and tell me how tall it is in mm?"}
  Ask for at most two things at a time. Use "ask" only when you need it; a decent first try is better than many questions.`;

async function callGemini(key, model, contents) {
  const r = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + encodeURIComponent(key),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents,
        generationConfig: { responseMimeType: "application/json", temperature: 0.4 }
      })
    }
  );
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}

// pick a working "flash" model if the default name isn't available
async function pickModel(key) {
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=" + encodeURIComponent(key));
  const j = await r.json().catch(() => ({}));
  const names = (j.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
    .map((m) => m.name.replace("models/", ""))
    .filter((n) => /flash/.test(n) && !/image|tts|audio|live|lite|exp|preview/.test(n));
  names.sort((a, b) => parseFloat((b.match(/(\d+(\.\d+)?)/) || [0, 0])[1]) - parseFloat((a.match(/(\d+(\.\d+)?)/) || [0, 0])[1]));
  return names[0];
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") {
    res.status(200).json({ ready: !!process.env.GEMINI_API_KEY });
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Use POST" });
    return;
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    res.status(200).json({ error: "nokey" });
    return;
  }
  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch (e) {
      body = {};
    }
  }
  const prompt = String((body && body.prompt) || "").slice(0, 2000) || (Array.isArray(body && body.images) && body.images.length ? "Build this." : "");
  if (!prompt.trim()) {
    res.status(400).json({ error: "Say what to build." });
    return;
  }
  const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
  const current = body.current ? JSON.stringify(body.current).slice(0, 30000) : null;
  const images = (Array.isArray(body.images) ? body.images : [])
    .slice(0, 4)
    .filter((im) => im && /^image\/(jpeg|png|webp)$/.test(im.mime) && typeof im.data === "string" && im.data.length < 1500000);

  const contents = [];
  history.forEach((h) => {
    if (h && typeof h.text === "string") contents.push({ role: h.role === "model" ? "model" : "user", parts: [{ text: h.text.slice(0, 2000) }] });
  });
  contents.push({
    role: "user",
    parts: images
      .map((im) => ({ inlineData: { mimeType: im.mime, data: im.data } }))
      .concat([{ text: (images.length ? "(" + images.length + " photo(s) attached.) " : "") + (current ? "Current design:\n" + current + "\n\nChange request: " : "Request: ") + prompt }])
  });

  let model = process.env.GEMINI_MODEL || "gemini-flash-latest";
  let out = await callGemini(key, model, contents);
  if (!out.ok && (out.status === 404 || out.status === 400)) {
    const m = await pickModel(key).catch(() => null);
    if (m && m !== model) {
      model = m;
      out = await callGemini(key, model, contents);
    }
  }
  if (!out.ok) {
    const msg = (out.j && out.j.error && out.j.error.message) || "AI error " + out.status;
    res.status(200).json({ error: out.status === 429 ? "The free AI limit is used up for now. Try again in a minute." : msg });
    return;
  }
  const text = (((out.j.candidates || [])[0] || {}).content || { parts: [] }).parts.map((p) => p.text || "").join("");
  let spec;
  try {
    spec = JSON.parse(text.replace(/^```(json)?|```$/g, "").trim());
  } catch (e) {
    res.status(200).json({ error: "The AI answer wasn't a design. Try saying it another way." });
    return;
  }
  res.status(200).json({ spec, model });
};
