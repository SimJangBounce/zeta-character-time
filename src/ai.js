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
  replyCheck: text, // 유저와 캐릭터가 지금 각각 어디서 무엇을 하는지. 결론은 쓰지 않는다
  viewpoint: { type: "string", enum: ["유저", "캐릭터", "기타"] }, // 방금 답변의 마지막 장면이 누구의 시점인지
  partedQuote: text, // 유저와 캐릭터가 떨어져 있다는 증거. 대화에 나온 문장을 그대로 옮긴 것
  together: { type: "boolean" }, // 유저와 함께 있는지
  newContact: { type: "boolean" }, // 유저의 마지막 글 이후 캐릭터가 유저에게 연락했거나 초인종을 눌렀는지
  blockedQuote: text, // 유저가 반응할 수 없다는 근거. 유저가 직접 쓴 글을 그대로 옮긴 것
  goal: text,
  steps: { type: "array", items: object({ actor: text, change: text, needed: { type: "boolean" }, motive: text, label: text, line: text }) },
});

// AI가 증거로 든 문장이 정말 대화에 있는지 확인한다.
// 조금 다르게 옮길 수 있어서, 한 문장과 두 글자씩 70% 넘게 겹치면 맞는 것으로 본다.
function isInDialogue(quote, { room, screen }) {
  const clean = (value) => value.replace(/[^가-힣a-zA-Z0-9]/g, "");
  const cut = (value) => {
    const letters = [...clean(value)];
    return letters.slice(1).map((letter, i) => letters[i] + letter);
  };
  const pairs = cut(quote);
  if (pairs.length < 3) return false;
  const dialogue = [...(room?.messages.slice(-20) || []), screen || ""].join("\n");
  if (clean(dialogue).includes(clean(quote))) return true;
  return dialogue.split(/[.!?…\n]/).some((sentence) => {
    const found = new Set(cut(sentence));
    return pairs.filter((pair) => found.has(pair)).length / pairs.length > 0.7;
  });
}

// 유저가 지금 반응할 수 있는지. AI는 사실만 고르고, 버튼을 띄울지는 여기서 정한다.
// 반응할 수 있으면 버튼을 띄우지 않는다. 이 기능에서 가장 중요한 규칙이다.
function canUserReact({ viewpoint, partedQuote, together, newContact, blockedQuote }, input) {
  const { userWords, latest, continuing } = input;
  if (isUserQuote(blockedQuote, userWords)) return false; // 잠들었거나 휴대폰이 꺼졌다. 유저 시점이어도 마찬가지다
  // 버튼을 처음 띄울 때는 헤어졌다는 증거가 있어야 한다. 없으면 함께 있는 것으로 본다.
  if (!continuing && !isInDialogue(partedQuote, input)) return true;
  return viewpoint === "유저" || together || newContact || KNOCK.test(latest || "");
}

// 문 앞에 온 캐릭터에게 답할지는 유저가 정한다. AI가 놓쳐도 이 말이 답변에 나오면 버튼을 띄우지 않는다.
// 단어만 보므로 다른 사람이 캐릭터의 집 초인종을 눌러도 걸린다. 유저의 선택을 빼앗는 것보다는 낫다.
const KNOCK = /초인종|노크|인터폰|벨을 (누|눌)|문을 (똑똑|두드|두들)/;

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
  check: "상황에 대한 사실을 답하고, 계획을 만들거나 이어 가세요.",
  afterLast: "계획의 마지막 단계까지 보냈습니다. 상황에 대한 사실을 답하고, 새 계획을 만드세요.",
  start: "유저가 할 말이 없어 이야기를 흐름에 맡겼습니다. 유저가 반응할 수 있는지와 상관없이 계획을 만드세요.",
  another: "유저가 지금 계획 말고 다른 전개를 원합니다. 유저가 반응할 수 있는지와 상관없이 목표가 다른 계획을 새로 만드세요.",
};

function makePrompt({ request, room, screen, latest, plan, mind, story, done, maxSteps }) {
  return [
    `# 작품\n${room?.title || "(알 수 없음)"}`,
    `# 캐릭터와 세계관\n${room?.profile || "(알 수 없음)"}`,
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
        max_tokens: 6000,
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
  const showButton = askedByUser || !canUserReact(answer, input);
  if (showButton && steps.length === 0) throw new Error("AI가 다음 행동을 만들지 못했어요");
  const { review, mind, story, replyCheck, viewpoint, partedQuote, together, newContact, blockedQuote } = answer;
  const facts = [
    `마지막 장면: ${viewpoint} 시점`,
    `헤어졌다는 증거: ${partedQuote ? `"${partedQuote}"${isInDialogue(partedQuote, input) ? "" : " (대화에서 찾지 못함)"}` : "없음"}`,
    `함께 있음: ${together ? "예" : "아니요"}`,
    `유저의 마지막 글 뒤 연락: ${newContact ? "예" : "아니요"}`,
    `초인종이나 노크: ${KNOCK.test(input.latest || "") ? "있음" : "없음"}`,
    `반응할 수 없다고 유저가 쓴 글: ${blockedQuote || "없음"}`,
  ].join(" / ");
  // apart: 관계를 이어 갈 마음이 없어서, 유저와 상관없는 캐릭터만의 이야기가 이어진다.
  const plan = showButton ? { goal: answer.goal, steps, apart: mind.will === "없음" } : null;
  return { review, mind, story, facts, reason: replyCheck || "", showButton, plan };
}
