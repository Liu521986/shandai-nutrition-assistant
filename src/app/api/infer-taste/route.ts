import { NextResponse } from "next/server";

export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const { foods } = await req.json();

    if (!foods || foods.length === 0) {
      return NextResponse.json({ inferred: "无明显偏好" });
    }

    const apiKey = process.env.ZHIPU_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "未配置 Key" }, { status: 500 });

    const payload = {
      model: "glm-4-flash",
      messages: [
        {
          role: "user",
          content: `用户喜欢吃这些菜：${foods.join("、")}。请作为营养师，用不超过15个字总结他可能喜欢的口味偏好（比如：偏好甜口、喜欢清淡、重油重辣、喜食海鲜等）。如果菜品包含清蒸、白灼等做法，请倾向于总结为“清淡/原味”。直接输出结果，不要说废话。`
        }
      ],
    };

    const response = await fetch("https://open.bigmodel.cn/api/paas/v4/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(payload),
    });

    const resData = await response.json();
    return NextResponse.json({ inferred: resData.choices[0].message.content.trim() });
  } catch {
    return NextResponse.json({ inferred: "偏好清淡" });
  }
}