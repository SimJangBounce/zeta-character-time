// [채팅창] 버튼을 그리고, 언제 무엇을 할지 정한다.
//
// 상태(mode)
//   idle     평소. 아무것도 보이지 않는다. (AI가 없을 때만 "이야기 맡기기"가 보인다)
//   thinking AI가 계획을 세우는 중. 아무것도 보이지 않는다.
//   ready    캐릭터가 혼자라서 다음 단계 버튼이 떠 있음
//   playing  버튼을 눌러 제타가 답변을 쓰는 중. 아무것도 보이지 않는다.
//   failed   AI가 실패함. "다시 시도"가 보인다.
//   stopped  익스텐션이 새로고침돼 연결이 끊김. 제타를 새로고침하라는 안내만 보인다.
(() => {
  // 제타 안에 있는 채팅창에서만 동작한다.
  if (!location.ancestorOrigins.contains("https://zeta-ai.io")) return;

  const MAX_SAVED_LINES = 300;
  // 버튼을 띄우는 규칙의 번호. 규칙을 바꾸면 1을 올린다. 옛 규칙으로 판단해 저장한 장면은 다시 판단한다.
  const RULES = 11;
  // 지문 뒤에 붙여 보내는 부탁. 유저의 말과 행동을 지어내는 것을 줄이고, 답변이 너무 짧지 않게 한다.
  // 지문과 함께 숨긴다. 문구를 바꾸면 아래 dropNote가 여전히 찾아내는지 확인한다.
  const NOTE = " (유저의 말, 행동, 생각, 연락은 쓰지 않는다. 지문에 없는 장소로 옮기지 않는다. 지문에서 장소가 바뀌면 이동하는 모습부터 쓴다. 각 행동을 충분히 자세히 쓴다.)";
  const OFFER_NOTICE = "여기서 이야기를 마쳐도 좋아요";

  let mode = "idle";
  let plan = null; // 현재 계획. 유저와 대화하는 동안에도 버리지 않고 들고 있는다.
  let accepted = false; // 관계가 끝난 것 같은데도 유저가 "남은 이야기 보기"를 골랐는지
  let userRole = ""; // 유저가 연기하는 인물
  let lastUserWords = ""; // 유저가 마지막으로 직접 쓴 글. 버튼을 여러 번 눌러 대화에서 밀려나도 기억한다
  let mind = null; // AI가 판단한 캐릭터의 마음
  let story = null; // AI가 판단한 이야기 위치
  let done = []; // 이 방에서 이미 보낸 단계들. 같은 버튼을 또 만들지 않는 데 쓴다.
  let roomId = null;
  let status = { roomId: null, writing: false, finished: 0, usesAi: false }; // 바깥에서 알려 주는 상태
  let notice = ""; // 유저에게 보여 줄 짧은 안내
  let lastRequest = ["check"]; // "다시 시도"할 때 쓸 요청
  let ticket = 0; // AI에게 물을 때마다 1씩 늘린다. 늦게 온 옛 답을 버리는 데 쓴다.
  let sentLines = []; // 숨겨야 할 지문들
  let log = []; // 최근 판단 기록
  let useNarrator = true; // 지문을 내레이터 글로 보낼지
  const check = { send: "아직", reply: "아직", hide: "아직", ai: "아직" }; // 점검 결과

  // background.js에 부탁하고 결과를 받는다.
  async function ask(type, data = {}) {
    const answer = await chrome.runtime.sendMessage({ type, ...data });
    if (answer?.error) throw new Error(answer.error);
    return answer?.result;
  }
  const isWriting = () => status.writing || Zeta.isWriting();
  const getRoomInfo = () => ask("getRoomInfo").catch(() => null);

  // 붙여 보낸 부탁은 이야기가 아니므로, 대화를 읽을 때 뺀다.
  const dropNote = (text) => text.replace(/ ?\(유저의 말, 행동, 생각, 연락은 쓰지 않는다\.[^)]*\)/g, "");
  const readScreen = () => Zeta.readScreen().map(dropNote);

  // 계획과 함께 "어떤 답변까지 보고 판단했는지(seen)", "버튼을 띄웠는지(waiting)"도 적는다.
  // 새로고침했을 때 AI를 또 부르지 않고 버튼을 되살리는 데 쓴다.
  async function saveRoom(waiting) {
    const id = roomId;
    const value = { plan, userRole, lastUserWords, accepted, mind, story, done, waiting, rules: RULES };
    // 체험 모드에서는 장면을 판단하지 않았으니 비워 둔다. 나중에 AI를 켜면 새로 확인한다.
    value.seen = status.usesAi ? await readLatest() : "";
    if (id && id === roomId) ask("save", { key: `room:${id}`, value });
  }

  // 가장 최근 답변을 읽는다.
  async function readLatest() {
    const room = await getRoomInfo();
    return dropNote(room?.messages.at(-1) || "") || readScreen().at(-1) || "";
  }

  // 버튼이 왜 뜨거나 안 떴는지 설정 화면에서 볼 수 있게 최근 판단을 남긴다.
  function addLog(text) {
    log = [{ time: Date.now(), text }, ...log].slice(0, 30);
    ask("save", { key: "log", value: log });
  }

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
      /* 유저와 상관없는 캐릭터만의 이야기는 속이 빈 버튼으로 구분한다 */
      .main.apart { background: #fff; color: #6728ff; }
      .main.apart:hover { background: #f4f0ff; }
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

  // 관계가 끝난 것 같으면 행동 버튼 대신, 더 볼지 묻는 버튼을 먼저 띄운다.
  const isOffer = () => Boolean(plan?.apart) && !accepted;
  const getTitle = () => (isOffer() ? Plan.makeOffer(plan.steps[0]) : Plan.makeTitle(plan.steps[0]));
  const showButton = () => setMode("ready", isOffer() ? OFFER_NOTICE : "");

  function render() {
    const canStart = mode === "idle" && !status.usesAi;
    find(".bar").hidden = isWriting() || !(canStart || mode === "ready" || mode === "failed");
    find("#label").textContent = mode === "ready" ? getTitle() : "";
    find("#next").classList.toggle("apart", Boolean(plan?.apart));
    find(".tag").hidden = mode !== "ready" || !plan.demo;
    find("#next").hidden = mode !== "ready";
    find("#start").hidden = !canStart;
    find("#retry").hidden = mode !== "failed";
    find("#another").hidden = mode !== "ready" || Boolean(plan.demo); // 예시는 하나뿐이다
    find("#skip").hidden = mode !== "ready" || Plan.isLastStep(plan) || Boolean(plan.apart); // 만나러 가는 이야기가 아니다
    find(".notice").textContent = notice;
    find(".notice").hidden = !notice;
  }

  function setMode(newMode, newNotice = "") {
    if (mode === "stopped") return; // 제타를 새로고침해야만 벗어날 수 있다
    mode = newMode;
    notice = newNotice;
    find(".menu").hidden = true;
    render();
  }

  // ---------- 계획 세우기 ----------
  // request: check(상황 판단) / afterLast(마지막 단계를 마친 뒤의 상황 판단) / start(유저가 맡김) / another(다른 전개)
  // maxSteps: 단계를 몇 개까지 만들 수 있는지. 버튼을 누를수록 목표에 가까워지게 한다. 없으면 AI가 정한다.
  // click: 버튼을 눌러서 생각하는 것이면 누른 시각. 버튼 한 번에 든 요금을 셀 때 쓴다.
  async function think(request, maxSteps = null, click = 0) {
    const myTicket = ++ticket;
    lastRequest = [request, maxSteps, click];
    setMode("thinking");

    try {
      const room = await getRoomInfo();
      let answer;
      if (status.usesAi) {
        if (plan?.demo) plan = null; // 예시 계획은 이 이야기와 상관없으니 AI에 넘기지 않는다
        const continuing = wasSentByUs(Zeta.readScreen()) ?? wasSentByUs(room?.messages || []) ?? false;
        if (room) room.messages = room.messages.map(markOurLine).map(dropNote);
        const turns = readScreen();
        const screen = turns.join("\n\n");
        const latest = turns.at(-1) || room?.messages.at(-1);
        const written = [...(room?.messages || []), ...turns].filter((turn) => turn.startsWith("유저:"));
        lastUserWords = written.at(-1) || lastUserWords;
        const userWords = written.join("\n") || lastUserWords;
        answer = await ask("makePlan", { input: { request, continuing, room, screen, latest, userWords, userRole, plan, mind, story, done, maxSteps, click } });
        check.ai = "성공";
        if (answer.plan) {
          // 새 단계가 하나도 없으면, 세워 둔 계획의 남은 단계를 그대로 쓴다.
          // 마음이 바뀌었으면 다른 이야기가 되므로 단계 수를 묶지 않는다.
          const limit = answer.mind.will === mind?.will ? maxSteps : null;
          const steps = Plan.limitSteps(Plan.dropUnneeded(Plan.dropDone(answer.plan.steps, done)), limit);
          answer.plan = steps.length > 0 ? { ...answer.plan, steps } : plan;
        }
      } else {
        answer = { plan: Plan.makeDemo(room?.characters[0]), story: null };
      }
      if (myTicket !== ticket) return; // 그사이 상황이 바뀌었으면 버린다

      userRole = answer.userRole || userRole;
      mind = answer.mind || null;
      story = answer.story;
      // 유저 차례라고 판단해도 세워 둔 계획은 들고 있다가, 다시 혼자가 되면 고쳐 쓴다.
      if (answer.plan) plan = Plan.fillActor(answer.plan, room?.characters[0]);
      if (request === "another") accepted = true; // 유저가 이야기를 더 보겠다고 고른 것이다
      saveRoom(Boolean(answer.plan));
      if (status.usesAi) {
        let result = "유저가 반응할 수 있는 장면 → 버튼 없음";
        if (answer.plan) result = "캐릭터가 혼자인 장면 → 버튼 표시";
        else if (answer.showButton) result = "이미 보낸 행동과 겹치는 것뿐 → 버튼 없음";
        if (answer.review) addLog(`답변 검토: ${answer.review.now} / 어긋난 점: ${answer.review.mismatch}`);
        if (answer.plan && mind) addLog(`캐릭터의 마음: 겉 - ${mind.outer} / 속 - ${mind.inner} / 원하는 것 - ${mind.want} / 관계를 이어 갈 마음 - ${mind.will} (${mind.evidence})`);
        addLog(`${result} / ${answer.facts}${answer.reason ? ` (${answer.reason})` : ""}`);
      }
      if (answer.plan) showButton();
      else setMode("idle", request === "afterLast" ? "이제 당신 차례예요" : "");
    } catch (error) {
      if (myTicket !== ticket) return;
      check.ai = `실패 (${error.message})`;
      addLog(`AI 실패: ${error.message}`);
      setMode("failed", error.message);
    }
  }

  // 마지막으로 보낸 글이 우리 버튼인지 본다. 그렇다면 헤어진 뒤 버튼으로 이어 온 장면이라서,
  // 헤어졌다는 증거를 다시 찾지 않는다. 새로고침해도 알 수 있게 대화에서 직접 확인한다.
  function wasSentByUs(messages) {
    const squeeze = (text) => text.replace(/\s/g, "");
    const lines = sentLines.map(squeeze);
    for (const message of [...messages].reverse()) {
      if (lines.some((line) => squeeze(message).includes(line))) return true;
      if (message.startsWith("유저:")) return false;
    }
    return null; // 보낸 글이 보이지 않아 알 수 없다
  }

  // 제타 데이터에는 우리가 보낸 지문이 유저의 말로 남는다. AI가 헷갈리지 않게 바로잡는다.
  function markOurLine(message) {
    const line = sentLines.find((sent) => message.includes(sent));
    return line && message.startsWith("유저:") ? `내레이터: ${line}` : message;
  }

  // ---------- 버튼을 눌러 한 단계 진행 ----------
  async function play() {
    const { label, line, motive } = plan.steps[0];
    const title = getTitle();
    const sent = line + NOTE;
    const startedRoom = roomId;
    const click = Date.now();
    const finishedBefore = status.finished;
    const isReplying = () => isWriting() || status.finished > finishedBefore;
    setMode("playing");

    try {
      // 보내기 전에 적어 둬야 화면에 나타나는 순간 바로 숨길 수 있다.
      // 저장하지 못하면 새로고침한 뒤 지문이 보이게 되므로 아예 보내지 않는다.
      sentLines = [...new Set([...sentLines, sent])].slice(-MAX_SAVED_LINES);
      await ask("save", { key: "sentLines", value: sentLines });
      await Zeta.send(useNarrator ? `@내레이터: ${sent}` : `*${sent}*`, isReplying);
      check.send = "성공";
      addLog(`버튼 누름: ${title} → 보낸 지문: ${sent}${motive ? ` (이유: ${motive})` : ""}`);
    } catch (error) {
      // 보내지 못한 단계는 그대로 둔다. 다시 누를 수 있다.
      if (check.send !== "성공") check.send = `실패 (${error.message})`;
      if (roomId === startedRoom) setMode("ready", error.message);
      return;
    }

    // 여기부터는 이미 보낸 것이다. 문제가 생겨도 같은 지문을 또 보내지 않는다.
    const started = await Zeta.waitUntil(isReplying, 20000);
    const ended = started && (await waitUntilQuiet(180000));
    check.reply = ended ? "성공" : started ? "끝을 확인하지 못함" : "시작을 확인하지 못함";
    check.hide = Zeta.hideLines([...sentLines]) > 0 ? "성공" : "숨길 지문을 화면에서 찾지 못함";
    if (roomId !== startedRoom) return;

    // 보낸 단계는 항상 뺀다. 답변에 덜 담겼더라도 같은 버튼을 또 띄우면 같은 답변이 반복된다.
    if (!plan.demo) done = [...done, { label, line }].slice(-10);
    // 캐릭터만의 이야기를 한 묶음 마칠 때마다, 더 볼지 다시 묻는다.
    const wasApart = Boolean(plan.apart);
    accepted = wasApart && !Plan.isLastStep(plan);
    plan = Plan.completeStep(plan);
    // AI가 있으면 방금 온 답변을 검토해 남은 단계를 고친다.
    // 마지막 단계 뒤에도 정말 유저 차례가 됐는지 확인한다. 아직 혼자라면 새 계획을 세운다.
    if (status.usesAi) {
      // 남은 단계는 하나씩 줄기만 한다. 마지막 단계까지 보냈는데도 유저에게 닿지 못했으면 두 단계만 더 준다.
      if (plan) think("check", plan.steps.length, click);
      else think("afterLast", wasApart ? null : 2, click);
      return;
    }
    saveRoom(Boolean(plan));
    if (plan) setMode("ready");
    else setMode("idle", "이제 당신 차례예요");
  }

  // 답변이 끝나고 잠깐(0.6초) 조용할 때까지 기다린다.
  function waitUntilQuiet(timeout) {
    let quietSince = null;
    return Zeta.waitUntil(() => {
      if (isWriting()) quietSince = null;
      else quietSince ??= Date.now();
      return quietSince !== null && Date.now() - quietSince > 600;
    }, timeout);
  }

  // ---------- 유저가 직접 대화했을 때 ----------
  let wasWriting = false;

  function watchReplies() {
    if (mode === "playing") return; // 우리가 보낸 것은 play()가 처리한다
    const writing = isWriting();
    if (writing && !wasWriting) onUserMessage();
    if (!writing && wasWriting) onReply();
    wasWriting = writing;
  }

  // 유저가 끼어들었다. 버튼을 치우고, 생각 중이던 계획도 무시한다.
  function onUserMessage() {
    ticket += 1;
    accepted = false;
    setMode("idle");
  }

  // 새 답변이 끝날 때마다 AI가 뜻을 읽고 판단한다. 단어로 거르면 장르와 표현에 따라 놓치기 때문이다.
  async function onReply() {
    if (!status.usesAi) return; // 체험 모드에서는 직접 시작할 때만 움직인다
    const myTicket = ticket;
    await waitUntilQuiet(10000); // 답변을 쓰다 잠깐 멈춘 것일 수 있다
    if (myTicket === ticket && mode === "idle" && !isWriting()) think("check");
  }

  // 대화방에 들어왔거나 AI를 막 켰을 때, 이미 캐릭터가 혼자인 장면인지 한 번 확인한다.
  async function checkOnEnter() {
    const myTicket = ticket;
    const saved = await ask("load", { key: `room:${roomId}` });
    let latest = "";
    for (let i = 0; i < 20 && !latest; i += 1) {
      latest = await readLatest();
      if (!latest) await Zeta.waitUntil(() => false, 500); // 대화를 불러오는 중이면 기다린다
    }
    if (myTicket !== ticket || mode !== "idle" || isWriting()) return;

    if (!latest) {
      addLog("대화를 읽지 못했어요");
    } else if (saved?.seen === latest && saved.rules === RULES) {
      // 이미 판단한 장면이다. AI를 다시 부르지 않는다.
      if (!saved.waiting || !plan) return;
      const room = await getRoomInfo();
      if (myTicket !== ticket) return;
      plan = Plan.fillActor(plan, room?.characters[0]); // 이름 없이 저장된 버튼에도 이름을 붙인다
      showButton();
    } else {
      think("check");
    }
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
      `  답변 끝 확인: ${check.reply}`,
      `3. 지문 숨기기: ${check.hide}`,
      ...Zeta.describe().map((text) => `  ${text}`),
      `4. AI: ${status.usesAi ? check.ai : "꺼짐 (예시 계획 사용)"}`,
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
  find("#retry").addEventListener("click", () => think(...lastRequest));
  find("#skip").addEventListener("click", () => {
    plan = Plan.skipToLast(plan);
    saveRoom(true);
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

  // 바깥 상태를 받아 온다. 다른 대화방으로 옮겼으면 그 방의 계획을 불러온다.
  let statusTimer = null;
  async function updateStatus() {
    // 익스텐션을 새로고침하면, 이미 열려 있던 탭의 코드는 연결이 끊겨 아무것도 부탁할 수 없다.
    if (!chrome.runtime?.id) {
      clearInterval(statusTimer);
      find(".panel").hidden = true;
      setMode("stopped", "익스텐션이 새로고침됐어요. 제타도 새로고침(F5)해 주세요");
      return;
    }
    const usedAi = status.usesAi;
    status = (await ask("getStatus").catch(() => null)) || status;
    watchReplies();
    render();
    // 대화방을 열어 둔 채 AI를 켰다. 예시 계획은 치우고 지금 장면을 확인한다.
    if (!usedAi && status.usesAi && roomId && roomId === status.roomId && mode !== "playing") {
      ticket += 1;
      if (plan?.demo) plan = null;
      setMode("idle");
      checkOnEnter();
    }

    const newRoomId = status.roomId;
    if (!newRoomId || newRoomId === roomId) return;
    roomId = newRoomId;
    ticket += 1;
    const saved = await ask("load", { key: `room:${newRoomId}` });
    if (roomId !== newRoomId) return;
    plan = saved?.plan || null;
    accepted = saved?.accepted || false;
    userRole = saved?.userRole || "";
    lastUserWords = saved?.lastUserWords || "";
    mind = saved?.mind || null;
    story = saved?.story || null;
    done = saved?.done || [];
    if (status.usesAi && plan?.demo) plan = null;
    setMode("idle");
    if (status.usesAi) checkOnEnter();
  }

  async function start() {
    sentLines = (await ask("load", { key: "sentLines" })) || [];
    log = (await ask("load", { key: "log" })) || [];
    document.body.append(host);
    render();
    place();
    await updateStatus();
    setInterval(place, 500);
    statusTimer = setInterval(updateStatus, 300);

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
