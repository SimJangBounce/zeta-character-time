// 외부 AI(Claude)에게 다음 계획을 묻는다. 다른 AI로 바꾸려면 이 파일만 고치면 된다.
const MODEL = "claude-haiku-5-5";
const TIMEOUT = 45000;
const MAX_STEPS = 8; // AI가 지나치게 긴 계획을 만들 때를 위한 안전장치

// AI가 반드시 지켜야 하는 답변 모양. 위에서부터 차례로 채우므로
// 방금 온 답변을 검토하고(review), 캐릭터의 마음(mind)과 이야기 위치(story)를 정한 다음,
// 거기서 나온 목표(goal)와 단계(steps)를 만든다.
const text = { type: "string" };
const object = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
// 1단계: 지금 유저 차례인지만 묻는다. 계획을 짜는 일과 섞으면 계획을 이어 가려고 잘못 답하는 일이 생긴다.
const JUDGE_SCHEMA = object({
  userRole: text, // 유저가 연기하는 인물
  ending: text, // 마지막에 일어난 일과 두 인물의 위치
  camera: { type: "string", enum: ["유저", "캐릭터"] }, // 마지막 장면의 시점
  contact: { type: "string", enum: ["함께 있음", "닿음", "떨어져 있음"] },
  evidence: text, // 그렇게 본 근거. 대화에 나온 문장을 그대로 옮긴 것
  unavailable: text, // 유저가 반응할 수 없다고 직접 쓴 글
});
// 2단계: 유저 차례가 아닐 때만 계획을 만든다.
const PLAN_SCHEMA = object({
  review: object({
    happened: text, // 방금 답변에서 실제로 일어난 일
    now: text, // 답변이 끝난 순간 캐릭터의 장소, 하는 일, 기분
    mismatch: text, // 남은 단계 중 답변과 어긋나는 점
  }),
  mind: object({
    nature: text, // 성향과 그 근거
    outer: text, // 겉으로 보이는 태도
    inner: text, // 속마음
    want: text, // 캐릭터가 지금 원하는 것
    evidence: text, // 유저와의 관계를 이어 갈 마음이 어떤지 보여 주는 근거
    will: { type: "string", enum: ["있음", "흔들림", "없음"] }, // 관계를 이어 갈 마음
  }),
  story: object({
    event: text,
    position: { type: "string", enum: ["도입", "전개", "위기", "절정", "마무리"] },
    evidence: text,
    nextCondition: text,
  }),
  goal: text,
  steps: { type: "array", items: object({ actor: text, change: text, needed: { type: "boolean" }, motive: text, label: text, line: text }) },
});

// AI가 증거로 든 문장이 정말 대화에 있는지 확인한다.
// 조금 다르게 옮길 수 있어서, 한 문장과 두 글자씩 70% 넘게 겹치면 맞는 것으로 본다.
function isInDialogue(quote, { room, screen, userWords }) {
  const clean = (value) => value.replace(/[^가-힣a-zA-Z0-9]/g, "");
  const cut = (value) => {
    const letters = [...clean(value)];
    return letters.slice(1).map((letter, i) => letters[i] + letter);
  };
  const pairs = cut(quote);
  if (pairs.length < 3) return false;
  const dialogue = [...(room?.messages.slice(-20) || []), screen || "", userWords || ""].join("\n");
  if (clean(dialogue).includes(clean(quote))) return true;
  return dialogue.split(/[.!?…\n]/).some((sentence) => {
    const found = new Set(cut(sentence));
    return pairs.filter((pair) => found.has(pair)).length / pairs.length > 0.7;
  });
}

// 유저가 지금 반응할 수 있는지. AI는 사실만 고르고, 버튼을 띄울지는 여기서 정한다.
// 반응할 수 있으면 버튼을 띄우지 않는다. 이 기능에서 가장 중요한 규칙이다.
function canUserReact({ camera, contact, evidence, unavailable }, input) {
  if (isUserQuote(unavailable, input.userWords)) return false; // 잠들었거나 휴대폰이 꺼졌다. 유저 시점이어도 마찬가지다
  // 버튼을 처음 띄울 때는 헤어졌다는 증거가 있어야 한다. 없으면 함께 있는 것으로 본다.
  if (!input.continuing && !isInDialogue(evidence, input)) return true;
  return camera === "유저" || contact !== "떨어져 있음";
}

// AI가 근거로 든 글을 정말 유저가 썼는지 확인한다. 소설이 대신 쓴 "읽씹" 등은 여기서 걸린다.
// AI가 조금 다르게 옮길 수 있어서, 두 글자씩 잘라 70% 넘게 들어 있으면 맞는 것으로 본다.
function isUserQuote(quote, userWords) {
  const clean = (value) => value.replace(/[^가-힣a-zA-Z0-9]/g, "");
  const letters = clean(quote).replace(/^유저/, "");
  const source = clean(userWords);
  const pairs = [...letters].slice(1).map((letter, i) => letters[i] + letter);
  return pairs.length > 0 && pairs.filter((pair) => source.includes(pair)).length / pairs.length > 0.7;
}

const REQUESTS = {
  check: "계획을 만들거나 이어 가세요.",
  afterLast: "계획의 마지막 단계까지 보냈지만 아직 유저에게 닿지 않았습니다. 새 계획을 만드세요.",
  start: "유저가 할 말이 없어 이야기를 흐름에 맡겼습니다. 유저가 반응할 수 있는지와 상관없이 계획을 만드세요.",
  another: "유저가 지금 계획 말고 다른 전개를 원합니다. 유저가 반응할 수 있는지와 상관없이 목표가 다른 계획을 새로 만드세요.",
};

function makePrompt({ request, room, screen, latest, plan, mind, story, done, maxSteps, userRole }) {
  return [
    `# 작품\n${room?.title || "(알 수 없음)"}`,
    `# 캐릭터와 세계관\n${room?.profile || "(알 수 없음)"}`,
    `# 유저가 연기하는 인물\n${userRole || "(알 수 없음)"}`,
    `# 지난 대화 (오래된 순서, 일부가 빠졌을 수 있음)\n${room?.messages.slice(-20).join("\n\n") || "(없음)"}`,
    `# 지금 화면의 대화 (가장 정확함, 맨 아래가 최신)\n${screen || "(없음)"}`,
    `# 방금 온 답변 (가장 먼저 검토한다)\n${latest || "(없음)"}`,
    `# 직전에 판단한 캐릭터의 마음\n${mind ? JSON.stringify(mind) : "(없음)"}`,
    `# 직전에 판단한 이야기 위치\n${story ? JSON.stringify(story) : "(없음)"}`,
    `# 현재 계획 (남은 단계)\n${plan ? JSON.stringify(plan) : "(없음)"}`,
    `# 이미 보낸 단계 (다시 쓰지 않는다)\n${done?.length ? JSON.stringify(done) : "(없음)"}`,
    `# 할 일\n${REQUESTS[request]}${maxSteps ? ` 단계는 최대 ${maxSteps}개까지만 쓴다. 이 안에 목표에 닿아야 한다. will이 직전과 달라졌을 때만 넘겨도 된다.` : ""}`,
  ].join("\n\n");
}

function makeJudgePrompt({ room, screen, userWords }) {
  return [
    `# 상대 캐릭터\n${room?.characters.join(", ") || "(알 수 없음)"}`,
    `# 유저가 마지막으로 직접 쓴 글\n${userWords.split("\n유저:").at(-1) || "(아직 없음)"}`,
    `# 지난 대화 (오래된 순서)\n${room?.messages.slice(-8).join("\n\n") || "(없음)"}`,
    `# 지금 화면의 대화 (가장 정확함, 맨 아래가 최신)\n${screen || "(없음)"}`,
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

// Claude에게 한 번 묻고, 정해 둔 모양의 답을 받는다. 쓴 토큰 수는 onUsage로 알린다.
async function request(apiKey, { system, schema, prompt, maxTokens }, onUsage) {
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
        max_tokens: maxTokens,
        system,
        output_config: { effort: "low", format: { type: "json_schema", schema } },
        messages: [{ role: "user", content: prompt }],
      }),
    });
  } catch {
    throw new Error("AI에 연결하지 못했어요");
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(explainError(response.status, data.error?.message || ""));
  if (data.usage) onUsage(data.usage); // 아래에서 실패로 처리하더라도 요금은 나온다
  if (data.stop_reason === "refusal") throw new Error("이 장면은 AI가 계획을 만들지 않았어요");
  if (data.stop_reason !== "end_turn") throw new Error("계획이 중간에 끊겼어요");
  // 답변 앞에 생각(thinking) 블록이 올 수 있어서 text 블록을 골라 읽는다.
  return JSON.parse(data.content.findLast((block) => block.type === "text").text);
}

// 같은 질문을 동시에 두 번 한다. 한 번이라도 유저 차례라고 나오면 버튼을 띄우지 않는다.
async function judge(apiKey, input, onUsage) {
  const question = { system: await readPrompt("judge"), schema: JUDGE_SCHEMA, prompt: makeJudgePrompt(input), maxTokens: 3000 };
  const answers = await Promise.all([request(apiKey, question, onUsage), request(apiKey, question, onUsage)]);
  const userTurn = answers.find((answer) => canUserReact(answer, input));
  const { userRole, ending, camera, contact, evidence, unavailable } = userTurn || answers[0];
  const facts = [
    `마지막 장면: ${camera} 시점`,
    `두 사람: ${contact}`,
    `근거: ${evidence ? `"${evidence}"${isInDialogue(evidence, input) ? "" : " (대화에서 찾지 못함)"}` : "없음"}`,
    `반응할 수 없다고 유저가 쓴 글: ${unavailable || "없음"}`,
  ].join(" / ");
  const isSplit = Boolean(userTurn) && !answers.every((answer) => canUserReact(answer, input));
  return { userRole, facts: isSplit ? `두 번의 판정이 갈림 / ${facts}` : facts, reason: ending, canReact: Boolean(userTurn) };
}

export async function askClaude(apiKey, input, onUsage) {
  const askedByUser = input.request === "start" || input.request === "another"; // 유저가 직접 골랐으니 차례를 따지지 않는다
  const { canReact, ...verdict } = askedByUser
    ? { userRole: input.userRole, facts: "유저가 직접 고름", reason: "", canReact: false }
    : await judge(apiKey, input, onUsage);
  if (canReact) return { ...verdict, mind: input.mind, story: input.story, showButton: false, plan: null };

  // 공통 지침은 항상 읽고, 표현 범위는 모드에 맞는 파일만 읽는다.
  const mode = input.room?.unlimited === true ? "unlimited" : "safe";
  const { review, mind, story, goal, steps: allSteps } = await request(apiKey, {
    system: `${await readPrompt("guide")}\n${await readPrompt(mode)}`,
    schema: PLAN_SCHEMA,
    prompt: makePrompt({ ...input, userRole: verdict.userRole }),
    maxTokens: 6000,
  }, onUsage);
  const steps = allSteps.filter((step) => step.label.trim() && step.line.trim()).slice(0, MAX_STEPS);
  if (steps.length === 0) throw new Error("AI가 다음 행동을 만들지 못했어요");
  // apart: 관계를 이어 갈 마음이 없어서, 유저와 상관없는 캐릭터만의 이야기가 이어진다.
  return { ...verdict, review, mind, story, showButton: true, plan: { goal, steps, apart: mind.will === "없음" } };
}
