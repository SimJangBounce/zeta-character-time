// [채팅창] 버튼을 그리고, 눌렀을 때 할 일을 연결한다.
(() => {
  // 제타 안에 있는 채팅창에서만 동작한다.
  if (!location.ancestorOrigins.contains("https://zeta-ai.io")) return;

  const MAX_SAVED_LINES = 300;

  let plan = null; // 진행 중인 계획 (없으면 null)
  let busy = false; // 전송하고 답변을 기다리는 중인지
  let notice = ""; // 유저에게 보여 줄 짧은 안내
  let sentLines = []; // 숨겨야 할 지문들
  let useNarrator = true; // 지문을 내레이터 글로 보낼지
  const check = { send: "아직", hide: "아직" }; // 점검 결과

  // ---------- 화면 만들기 ----------
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" }); // 제타의 디자인과 섞이지 않게 한다
  root.innerHTML = `
    <style>
      :host { position: fixed; left: 0; right: 0; z-index: 9999; pointer-events: none;
              font: 14px/1.5 Pretendard, system-ui, sans-serif; }
      .bar { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; padding: 0 12px; }
      button, .notice, .panel { pointer-events: auto; border-radius: 16px; background: #fff; color: #222;
              border: 1px solid #ddd; padding: 6px 14px; font: inherit; }
      button { cursor: pointer; }
      button:hover { background: #f4f0ff; }
      button:disabled { opacity: .6; cursor: default; }
      .main { background: #6728ff; border-color: #6728ff; color: #fff; }
      .main:hover { background: #5a1fe6; }
      .panel { margin: 0 auto 8px; max-width: 420px; font-size: 13px; white-space: pre-wrap;
               overflow-wrap: anywhere; max-height: 45vh; overflow: auto; }
      [hidden] { display: none !important; }
    </style>
    <div class="panel" hidden><div id="report"></div>
      <label><input type="checkbox" id="narrator" checked> 내레이터 글로 보내기</label></div>
    <div class="bar">
      <span class="notice" hidden></span>
      <button class="main" id="next"></button>
      <button id="skip">바로 만나러 가기</button>
      <button id="check">점검</button>
    </div>`;
  const find = (selector) => root.querySelector(selector);

  function render() {
    const step = plan && Plan.currentStep(plan);
    find("#next").textContent = busy ? "이야기가 이어지는 중…" : step ? step.label : "캐릭터의 시간 시작";
    find("#next").disabled = busy;
    find("#skip").hidden = busy || !step || Plan.isLastStep(plan);
    find(".notice").textContent = notice;
    find(".notice").hidden = !notice;
  }

  // ---------- 버튼을 눌렀을 때 ----------
  const getRoomInfo = () => chrome.runtime.sendMessage({ type: "getRoomInfo" }).catch(() => null);

  async function startPlan() {
    const room = await getRoomInfo();
    plan = Plan.makePlan(room?.characters[0]);
    notice = "";
    render();
  }

  async function runStep() {
    const { line } = Plan.currentStep(plan);
    busy = true;
    notice = "";
    render();

    try {
      // 보내기 전에 적어 둬야 화면에 나타나는 순간 바로 숨길 수 있다.
      sentLines = [...sentLines, line].slice(-MAX_SAVED_LINES);
      chrome.storage.local.set({ sentLines });

      await Zeta.send(useNarrator ? `@내레이터: ${line}` : `*${line}*`);
      check.send = "성공";
      await Zeta.waitForReply();
      check.hide = Zeta.hideLines([line]) > 0 ? "성공" : "숨길 지문을 화면에서 찾지 못함";
      Zeta.hideLines(sentLines);

      plan = Plan.completeStep(plan);
      if (!Plan.currentStep(plan)) {
        plan = null;
        notice = "이제 당신 차례예요";
      }
    } catch (error) {
      // 실패한 단계는 완료로 치지 않는다. 다시 누를 수 있다.
      notice = error.message;
      if (check.send !== "성공") check.send = `실패 (${error.message})`;
    }
    busy = false;
    render();
  }

  async function toggleReport() {
    const panel = find(".panel");
    panel.hidden = !panel.hidden;
    if (panel.hidden) return;

    const room = await getRoomInfo();
    const last = room?.messages.at(-1) || "";
    find("#report").textContent = [
      "1. 읽기",
      `  작품: ${room?.title || "못 읽음"}`,
      `  캐릭터: ${room?.characters.join(", ") || "못 읽음"}`,
      `  캐릭터 설명: ${room?.hasDescription ? "있음" : "못 읽음"}`,
      `  대화: ${room?.messages.length || 0}개`,
      `  마지막 글: ${last.slice(0, 40) || "없음"}`,
      `  받은 항목: ${room?.plotFields.join(", ") || "없음"}`,
      `2. 클릭 전송: ${check.send}`,
      `3. 지문 숨기기: ${check.hide}`,
    ].join("\n");
  }

  find("#next").addEventListener("click", () => (plan ? runStep() : startPlan()));
  find("#skip").addEventListener("click", () => {
    plan = Plan.skipToLast(plan);
    render();
  });
  find("#check").addEventListener("click", toggleReport);
  find("#narrator").addEventListener("change", (event) => (useNarrator = event.target.checked));

  // ---------- 시작 ----------
  // 버튼 줄을 입력창 바로 위에 둔다. 대화방이 아니면 숨긴다.
  function place() {
    const input = Zeta.getInput();
    host.hidden = !input;
    if (!input) return;
    const box = input.closest('[data-testid="composer-input-box"]') || input;
    host.style.bottom = `${innerHeight - box.getBoundingClientRect().top + 12}px`;
  }

  async function start() {
    const saved = await chrome.storage.local.get({ sentLines: [] });
    sentLines = saved.sentLines;
    document.body.append(host);
    render();
    place();
    setInterval(place, 500);

    // 대화가 새로 그려질 때마다 지문을 다시 숨긴다.
    new MutationObserver(() => Zeta.hideLines(sentLines)).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    Zeta.hideLines(sentLines);
  }
  start();
})();
