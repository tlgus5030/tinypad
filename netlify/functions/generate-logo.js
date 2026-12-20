// Netlify serverless function. Set OPENAI_API_KEY in Netlify environment variables.
// Uses the OpenAI Images API to generate a square, clean favicon-style brand mark.
exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  if (!process.env.OPENAI_API_KEY) return { statusCode: 503, body: JSON.stringify({ error: "Netlify 환경변수 OPENAI_API_KEY가 설정되지 않았습니다." }) };
  try {
    const { name, url } = JSON.parse(event.body || "{}");
    if (!name || !url) return { statusCode: 400, body: JSON.stringify({ error: "사이트 이름과 주소가 필요합니다." }) };
    const prompt = `Create a polished, original square app icon/logo for a personal website shortcut. Website or service name: "${String(name).slice(0,80)}". Website URL: "${String(url).slice(0,200)}". Make a minimal, premium, instantly recognizable abstract brand mark inspired by the site's general purpose, but do not copy an existing trademark or reproduce an official logo. Dark navy background, restrained electric blue and cyan accents, strong simple silhouette, centered composition, no tiny details, no text, no letters, no watermark. 1:1 icon suitable for a 64px browser shortcut.`;
    const response = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-image-1", prompt, size: "1024x1024", quality: "low", output_format: "png" })
    });
    const result = await response.json();
    if (!response.ok) return { statusCode: response.status, body: JSON.stringify({ error: result.error?.message || "이미지 생성 API 오류" }) };
    const b64 = result.data?.[0]?.b64_json;
    if (!b64) return { statusCode: 502, body: JSON.stringify({ error: "이미지 결과를 받지 못했습니다." }) };
    return { statusCode: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ imageUrl: `data:image/png;base64,${b64}` }) };
  } catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message || "서버 오류" }) };
  }
};
