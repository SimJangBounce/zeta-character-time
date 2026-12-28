// [채팅창] 버튼을 그리고, 언제 무엇을 할지 정한다.
//
// 상태(mode)
//   idle     평소. 작은 "이야기 맡기기" 버튼만 보인다.
//   thinking AI가 계획을 세우는 중
//   ready    다음 단계 버튼이 떠 있음
//   playing  버튼을 눌러 제타가 답변을 쓰는 중
//   failed   AI가 실패함. "다시 시도"가 보인다.
(() => {
  // 제타 안에 있는 채팅창에서만 동작한다.
  if (!location.ancestorOrigins.contains("https://zeta-ai.io")) return;

  const MAX_SAVED_LINES = 300;

  let mode = "idle";
  let plan = null; // 현재 계획. 유저와 대화하는 동안에도 버리지 않고 들고 있는다.
  let story = null; // AI가 판단한 이야기 위치
  let roomId = null;
  let notice = ""; // 유저에게 보여 줄 짧은 안내
  let lastRequest = "check"; // "다시 시도"할 때 쓸 요청
  let ticket = 0; // AI에게 물을 때마다 1씩 늘린다. 늦게 온 옛 답을 버리는 데 쓴다.
  let sentLines = []; // 숨겨야 할 지문들
  let useNarrator = true; // 지문을 내레이터 글로 보낼지
  const check = { send: "아직", hide: "아직", ai: "아직" }; // 점검 결과

  // background.js에 부탁하고 결과를 받는다.
  async function ask(type, data = {}) {
    const answer = await chrome.runtime.sendMessage({ type, ...data });
    if (answer?.error) throw new Error(answer.error);
    return answer?.result;
  }
  const getRoomInfo = () => ask("getRoomInfo").catch(() => null);
  const saveRoom = () => roomId && ask("save", { key: `room:${roomId}`, value: { plan, story } });

  // ---------- 화면 ----------
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" }); // 제타의 디자인과 섞이지 않게 한다
  root.innerHTML = `
    <style>
      :host { position: fixed; left: 0; right: 0; z-index: 9999; pointer-events: none;
              font: 14px/1.5 Pretendard, system-ui, sans-serif; }
      .bar { display: flex; justify-content: center; gap: 6px; padding: 0 12px; margin-top: 6px; }
      button, .notice, .panel, .menu { pointer-events: auto; border-radius: 16px; background: #fff; color: #222;
              border: 1px solid #ddd; padding: 6px 14px; font: inherit; }
      button { cursor: pointer; }
      button:hover { background: #f4f0ff; }
      button:disabled { opacity: .6; cursor: default; }
      .main { background: #6728ff; border-color: #6728ff; color: #fff; }
      .main:hover { background: #5a1fe6; }
      .tag { margin-right: 6px; padding: 1px 6px; border-radius: 6px; background: #ffffff33; font-size: 11px; }
      .notice, .menu { width: fit-content; margin: 6px auto 0; }
      .menu { display: flex; gap: 4px; padding: 4px; }
      .menu button { border: 0; }
      .panel { margin: 0 auto 8px; max-width: 420px; font-size: 13px; white-space: pre-wrap;
               overflow-wrap: anywhere; max-height: 45vh; overflow: auto; }
      [hidden] { display: none !important; }
    </style>
    <div class="panel" hidden><div id="report"></div>
      <label><input type="checkbox" id="narrator" checked> 내레이터 글로 보내기</label></div>
    <div class="notice" hidden></div>
    <div class="menu" hidden>
      <button id="another">다른 전개</button>
      <button id="skip">바로 만나러 가기</button>
      <button id="check">점검</button>
    </div>
    <div class="bar">
      <button class="main" id="next"><span class="tag">예시</span><span id="label"></span></button>
      <button id="retry">다시 시도</button>
      <button id="start">이야기 맡기기</button>
      <button id="more" aria-label="더 보기">⋯</button>
    </div>`;
  const find = (selector) => root.querySelector(selector);

  function render() {
    const labels = {
      thinking: "다음을 떠올리는 중…",
      playing: "이야기가 이어지는 중…",
      ready: plan?.steps[0].label,
    };
    find("#label").textContent = labels[mode] || "";
    find(".tag").hidden = mode !== "ready" || !plan.demo;
    find("#next").hidden = !labels[mode];
    find("#next").disabled = mode !== "ready";
    find("#start").hidden = mode !== "idle";
    find("#retry").hidden = mode !== "failed";
    find("#another").hidden = mode !== "ready" || Boolean(plan.demo); // 예시는 하나뿐이다
    find("#skip").hidden = mode !== "ready" || Plan.isLastStep(plan);
    find(".notice").textContent = notice;
    find(".notice").hidden = !notice;
  }

  function setMode(newMode, newNotice = "") {
    mode = newMode;
    notice = newNotice;
    find(".menu").hidden = true;
    render();
  }

  // ---------- 계획 세우기 ----------
  // request: check(상황 판단) / start(유저가 맡김) / another(다른 전개)
  async function think(request) {
    const myTicket = ++ticket;
    lastRequest = request;
    setMode("thinking");

    try {
      const room = await getRoomInfo();
      let answer;
      if (await ask("hasAi")) {
        if (plan?.demo) plan = null; // 예시 계획은 이 이야기와 상관없으니 AI에 넘기지 않는다
        const screen = Zeta.readScreen().join("\n\n");
        answer = await ask("makePlan", { input: { request, room, screen, plan, story } });
        check.ai = "성공";
      } else {
        answer = { plan: Plan.makeDemo(room?.characters[0]), story: null };
      }
      if (myTicket !== ticket) return; // 그사이 상황이 바뀌었으면 버린다

      story = answer.story;
      // 유저 차례라고 판단해도 세워 둔 계획은 들고 있다가, 다시 혼자가 되면 고쳐 쓴다.
      if (answer.plan) plan = answer.plan;
      saveRoom();
      setMode(answer.plan ? "ready" : "idle");
    } catch (error) {
      if (myTicket !== ticket) return;
      check.ai = `실패 (${error.message})`;
      setMode("failed", error.message);
    }
  }

  // ---------- 버튼을 눌러 한 단계 진행 ----------
  async function play() {
    const { line } = plan.steps[0];
    const startedRoom = roomId;
    setMode("playing");

    try {
      // 보내기 전에 적어 둬야 화면에 나타나는 순간 바로 숨길 수 있다.
      sentLines = [...sentLines, line].slice(-MAX_SAVED_LINES);
      ask("save", { key: "sentLines", value: sentLines });

      await Zeta.send(useNarrator ? `@내레이터: ${line}` : `*${line}*`);
      check.send = "성공";
      await Zeta.waitForReply();
      check.hide = Zeta.hideLines([line]) > 0 ? "성공" : "숨길 지문을 화면에서 찾지 못함";
      Zeta.hideLines(sentLines);
    } catch (error) {
      // 실패한 단계는 완료로 치지 않는다. 다시 누를 수 있다.
      if (check.send !== "성공") check.send = `실패 (${error.message})`;
      if (roomId !== startedRoom) return;
      setMode("ready", error.message);
      return;
    }
    if (roomId !== startedRoom) return;

    // AI가 있으면 단계를 바로 지우지 않는다. 답변에서 정말 일어났는지 보고 AI가 뺀다.
    if (!Plan.isLastStep(plan) && (await ask("hasAi"))) {
      think("check");
      return;
    }
    plan = Plan.completeStep(plan);
    saveRoom();
    if (plan) setMode("ready");
    else setMode("idle", "이제 당신 차례예요");
  }

  // ---------- 유저가 직접 대화했을 때 ----------
  let wasWriting = false;

  function watchReplies() {
    if (mode === "playing") return; // 우리가 보낸 것은 play()가 처리한다
    const writing = Zeta.isWriting();
    if (writing && !wasWriting) onUserMessage();
    if (!writing && wasWriting) onReply();
    wasWriting = writing;
  }

  // 유저가 끼어들었다. 버튼을 치우고, 생각 중이던 계획도 무시한다.
  let interrupted = false;
  function onUserMessage() {
    interrupted = interrupted || ["ready", "thinking", "failed"].includes(mode);
    ticket += 1;
    setMode("idle");
  }

  async function onReply() {
    const wasInterrupted = interrupted;
    interrupted = false;
    if (!(await ask("hasAi"))) return; // 체험 모드에서는 직접 시작할 때만 움직인다

    // 계획에 끼어든 직후이거나, 혼자가 된 것 같은 단서가 있을 때만 AI를 부른다.
    const lastReply = Zeta.readScreen().at(-1) || "";
    const planTouched = wasInterrupted && !plan?.demo;
    if (mode === "idle" && (planTouched || Plan.mayBeAlone(lastReply))) think("check");
  }

  // ---------- 점검 창 ----------
  async function toggleReport() {
    find(".menu").hidden = true;
    const panel = find(".panel");
    panel.hidden = !panel.hidden;
    if (panel.hidden) return;

    const room = await getRoomInfo();
    const signals = await ask("getSignals").catch(() => ({}));
    const signalLines = Object.entries(signals).map(([api, values]) => {
      const pairs = Object.entries(values).map(([name, value]) => `${name} = ${value}`);
      return `  ${api}\n    ${pairs.join("\n    ")}`;
    });
    find("#report").textContent = [
      "1. 읽기",
      `  작품: ${room?.title || "못 읽음"}`,
      `  캐릭터: ${room?.characters.join(", ") || "못 읽음"}`,
      `  설명: ${room?.profile ? `${room.profile.length}자` : "못 읽음"}`,
      `  받은 대화: ${room?.messages.length || 0}개`,
      `  화면의 대화: ${Zeta.readScreen().length}개`,
      `  받은 항목: ${room?.plotFields.join(", ") || "없음"}`,
      `2. 클릭 전송: ${check.send}`,
      `3. 지문 숨기기: ${check.hide}`,
      `4. AI: ${(await ask("hasAi")) ? check.ai : "꺼짐 (예시 계획 사용)"}`,
      `  이야기 위치: ${story ? `${story.event} / ${story.position}` : "아직"}`,
      `  목표: ${plan?.goal || "없음"}`,
      `5. 표현 범위: ${room?.unlimited ? "언리밋" : "세이프"}`,
      ...signalLines,
    ].join("\n");
  }

  find("#more").addEventListener("click", () => (find(".menu").hidden = !find(".menu").hidden));
  find("#next").addEventListener("click", play);
  find("#start").addEventListener("click", () => think("start"));
  find("#another").addEventListener("click", () => think("another"));
  find("#retry").addEventListener("click", () => think(lastRequest));
  find("#skip").addEventListener("click", () => {
    plan = Plan.skipToLast(plan);
    setMode("ready");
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

  // 다른 대화방으로 옮기면 그 방의 계획을 불러온다.
  async function followRoom() {
    const newRoomId = await ask("getRoomId").catch(() => null);
    if (!newRoomId || newRoomId === roomId) return;
    roomId = newRoomId;
    ticket += 1;
    const saved = await ask("load", { key: `room:${newRoomId}` });
    if (roomId !== newRoomId) return;
    plan = saved?.plan || null;
    story = saved?.story || null;
    setMode("idle");
  }

  async function start() {
    sentLines = (await ask("load", { key: "sentLines" })) || [];
    document.body.append(host);
    render();
    place();
    await followRoom();
    setInterval(place, 500);
    setInterval(followRoom, 1000);
    setInterval(watchReplies, 300);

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
