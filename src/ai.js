// 외부 AI(Claude)에게 다음 계획을 묻는다. 다른 AI로 바꾸려면 이 파일만 고치면 된다.
const MODEL = "claude-haiku-5-5";
const TIMEOUT = 45000;
const MAX_STEPS = 8; // AI가 지나치게 긴 계획을 만들 때를 위한 안전장치

// AI가 반드시 지켜야 하는 답변 모양. 위에서부터 차례로 채우므로
// 방금 온 답변을 검토하고(review), 이야기 위치(story)를 정한 다음 단계(steps)를 만든다.
const text = { type: "string" };
const object = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const PLAN_SCHEMA = object({
  review: object({
    happened: text, // 방금 답변에서 실제로 일어난 일
    now: text, // 답변이 끝난 순간 캐릭터의 장소, 하는 일, 기분
    mismatch: text, // 남은 단계 중 답변과 어긋나는 점
  }),
  story: object({
    event: text,
    position: { type: "string", enum: ["도입", "전개", "위기", "절정", "마무리"] },
    evidence: text,
    nextCondition: text,
  }),
  replyCheck: text, // 유저가 지금 대답할 수 있는지와 그 근거
  contact: { type: "string", enum: ["together", "reached", "none", "ended", "unreachable"] },
  goal: text,
  steps: { type: "array", items: object({ change: text, motive: text, label: text, line: text }) },
});

// 유저가 지금 대답할 수 있는 상태. 버튼을 띄울지는 AI가 아니라 코드가 이것으로 정한다.
const USER_CAN_REPLY = ["together", "reached"];

const REQUESTS = {
  check: "상황을 판단하세요. 유저가 지금 대답할 수 없다면 계획을 만들거나 이어 가세요.",
  afterLast: "계획의 마지막 단계까지 보냈습니다. 유저가 대답할 수 있게 됐는지 판단하세요. 아직 아니라면 새 계획을 만드세요.",
  start: "유저가 할 말이 없어 이야기를 흐름에 맡겼습니다. contact와 상관없이 계획을 만드세요.",
  another: "유저가 지금 계획 말고 다른 전개를 원합니다. contact와 상관없이 목표가 다른 계획을 새로 만드세요.",
};

function makePrompt({ request, room, screen, latest, plan, story, done }) {
  return [
    `# 작품\n${room?.title || "(알 수 없음)"}`,
    `# 캐릭터와 세계관\n${room?.profile || "(알 수 없음)"}`,
    `# 지난 대화 (오래된 순서, 일부가 빠졌을 수 있음)\n${room?.messages.slice(-20).join("\n\n") || "(없음)"}`,
    `# 지금 화면의 대화 (가장 정확함, 맨 아래가 최신)\n${screen || "(없음)"}`,
    `# 방금 온 답변 (가장 먼저 검토한다)\n${latest || "(없음)"}`,
    `# 직전에 판단한 이야기 위치\n${story ? JSON.stringify(story) : "(없음)"}`,
    `# 현재 계획 (남은 단계)\n${plan ? JSON.stringify(plan) : "(없음)"}`,
    `# 이미 보낸 단계 (다시 쓰지 않는다)\n${done?.length ? JSON.stringify(done) : "(없음)"}`,
    `# 할 일\n${REQUESTS[request]}`,
  ].join("\n\n");
}

function explainError(status, message) {
  if (status === 401 || status === 403) return "API 키를 확인해 주세요";
  if (status === 402 || message.includes("credit balance")) return "API 크레딧이 부족해요";
  if (status === 429) return "요청이 많아요. 잠시 뒤 다시 시도해 주세요";
  if (status >= 500) return "AI 서버가 바빠요. 잠시 뒤 다시 시도해 주세요";
  return `AI 요청이 거절됐어요 (${status})`;
}

async function readPrompt(name) {
  const response = await fetch(chrome.runtime.getURL(`prompts/${name}.md`));
  return response.text();
}

export async function askClaude(apiKey, input) {
  // 공통 지침은 항상 읽고, 표현 범위는 모드에 맞는 파일만 읽는다.
  const mode = input.room?.unlimited === true ? "unlimited" : "safe";
  const guide = `${await readPrompt("guide")}\n${await readPrompt(mode)}`;

  let response;
  try {
    response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT),
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2026-10-21",
        // 서버 없이 브라우저에서 직접 부를 때 필요한 표시. 키는 유저 본인의 것이다.
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 4000,
        system: guide,
        output_config: { effort: "low", format: { type: "json_schema", schema: PLAN_SCHEMA } },
        messages: [{ role: "user", content: makePrompt(input) }],
      }),
    });
  } catch {
    throw new Error("AI에 연결하지 못했어요");
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(explainError(response.status, data.error?.message || ""));
  if (data.stop_reason === "refusal") throw new Error("이 장면은 AI가 계획을 만들지 않았어요");
  if (data.stop_reason !== "end_turn") throw new Error("계획이 중간에 끊겼어요");

  // 답변 앞에 생각(thinking) 블록이 올 수 있어서 text 블록을 골라 읽는다.
  const answer = JSON.parse(data.content.findLast((block) => block.type === "text").text);
  const steps = answer.steps.filter((step) => step.label.trim() && step.line.trim()).slice(0, MAX_STEPS);
  const askedByUser = input.request === "start" || input.request === "another";
  const alone = (askedByUser || !USER_CAN_REPLY.includes(answer.contact)) && steps.length > 0;
  return { review: answer.review, story: answer.story, reason: answer.replyCheck || "", plan: alone ? { goal: answer.goal, steps } : null };
}
