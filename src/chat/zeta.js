// [채팅창] 제타 화면을 읽고 만지는 유일한 곳. 제타 화면이 바뀌면 이 파일을 고친다.
const Zeta = (() => {
  const INPUT = 'textarea[name="message"]';
  const SEND = '[data-testid="chat-send-button"]';
  const STREAMING = "[data-streaming-reply]"; // 답변을 쓰는 동안에만 있다
  const TURN = "[data-index][data-key]"; // 대화 목록의 한 칸
  const ROW = ".flex-row.items-start"; // 말풍선이나 지문 한 줄
  const HIDDEN = "data-character-time-hidden"; // 우리가 숨긴 줄에 붙이는 표시

  const getInput = () => document.querySelector(INPUT);
  // 답변을 쓰는 동안에는 전송 버튼이 사라진다.
  const isWriting = () =>
    document.querySelector(STREAMING) !== null || (getInput() !== null && !document.querySelector(SEND));
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // 조건이 참이 될 때까지 기다린다. 시간이 다 되면 false를 돌려준다.
  async function waitUntil(condition, timeout) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (condition()) return true;
      await wait(100);
    }
    return false;
  }

  // 제타 입력창은 React가 관리해서 value만 바꾸면 모른다. input 이벤트로 알려 준다.
  function write(text) {
    const input = getInput();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  // 지문 하나를 보낸다. 클릭 한 번에 한 번만 불린다. 실패하면 이유를 throw 한다.
  // isReplying: 답변이 시작됐는지 알려 주는 함수. 시작됐다면 전송은 성공한 것이다.
  async function send(text, isReplying) {
    const input = getInput();
    if (!input) throw new Error("입력창을 찾지 못했어요");
    if (isWriting()) throw new Error("답변이 끝난 뒤 눌러 주세요");
    if (input.value.trim()) throw new Error("입력창에 쓰던 글이 있어요");

    write(text);
    const canSend = () => {
      const button = document.querySelector(SEND);
      return button && !button.disabled;
    };
    if (!(await waitUntil(canSend, 1500))) {
      write("");
      throw new Error("전송 버튼을 찾지 못했어요");
    }
    document.querySelector(SEND).click();

    if (!(await waitUntil(() => !getInput()?.value || isReplying(), 3000))) {
      write("");
      throw new Error("전송되지 않았어요");
    }
  }

  // 지금 화면에 보이는 대화를 오래된 것부터 "이름: 글"로 읽는다. 숨긴 지문도 포함한다.
  // 다시 뽑은 답변은 옆으로 나란히 있어서, 화면 가운데에 걸친 것만 고른다.
  function readScreen() {
    const turns = [...document.querySelectorAll(TURN)];
    turns.sort((a, b) => a.dataset.index - b.dataset.index);
    return turns.map(readTurn).filter(Boolean);
  }

  function readTurn(turn) {
    const lines = [];
    for (const chat of turn.querySelectorAll(".chat")) {
      const row = chat.closest(ROW) || chat;
      const hidden = chat.closest(`[${HIDDEN}]`) !== null || row.querySelector(`[${HIDDEN}]`) !== null;
      const { left, right } = row.getBoundingClientRect();
      const middle = (left + right) / 2;
      if (!hidden && (middle < 0 || middle > innerWidth)) continue;

      const isUser = row.classList.contains("ml-auto") && !hidden;
      const name = row.querySelector("span.caption1")?.textContent.trim();
      lines.push(`${isUser ? "유저" : name || "내레이터"}: ${chat.textContent.trim()}`);
    }
    // 화면 구조가 바뀌어 하나도 못 읽었으면 칸의 글을 통째로 쓴다.
    if (lines.length > 0) return lines.join("\n");
    const text = turn.textContent.trim();
    return turn.querySelector(`[${HIDDEN}]`) ? `내레이터: ${text}` : text;
  }

  // 비교할 때 방해되는 화자 표시, 별표, 공백을 없앤다.
  const normalize = (text) => text.replace(/^\s*@[^:]*:/, "").replace(/[*\s]/g, "");

  // 우리가 보낸 지문을 찾아 숨긴다. 실제로 가리는 건 hide.css다.
  // 제타의 클래스 이름에 기대지 않고, "글이 지문과 똑같은 요소"를 찾는다.
  // 돌려주는 값은 지금 화면에서 숨긴 지문의 수.
  function hideLines(lines) {
    const targets = new Set(lines.map(normalize));
    for (const old of document.querySelectorAll(`[${HIDDEN}]`)) {
      if (!targets.has(normalize(old.textContent))) old.removeAttribute(HIDDEN);
    }

    const starts = new Set([...targets].map((target) => target.slice(0, 2)));
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = normalize(walker.currentNode.data);
      if (text.length < 2 || !starts.has(text.slice(0, 2))) continue;
      const parent = walker.currentNode.parentElement;
      if (parent.closest(`[${HIDDEN}]`)) continue; // 이미 숨긴 지문이다
      const found = findLineBox(parent, targets);
      if (found) found.setAttribute(HIDDEN, "");
    }
    return document.querySelectorAll(`[${HIDDEN}]`).length;
  }

  // 글자가 있는 곳에서 바깥으로 올라가며, 그 지문만 담고 있는 가장 큰 상자를 찾는다.
  function findLineBox(element, targets) {
    let box = null;
    for (let now = element; now && now !== document.body; now = now.parentElement) {
      if (now.matches(`${TURN}, [role="log"]`) || now.querySelector("textarea")) break;
      if (now.closest("textarea")) return null;
      if (targets.has(normalize(now.textContent))) box = now;
      else if (box) break;
    }
    return box;
  }

  // 점검용: 화면에서 기대하는 요소가 몇 개 있는지, 지문이 어떤 요소 안에 있는지. 글은 담지 않는다.
  function describe() {
    const count = (selector) => document.querySelectorAll(selector).length;
    const parents = [];
    let now = [...document.querySelectorAll(`[${HIDDEN}]`)].at(-1);
    for (; now && now !== document.body && parents.length < 6; now = now.parentElement) {
      parents.push(`${now.tagName.toLowerCase()}.${[...now.classList].slice(0, 5).join(".")}`);
    }
    return [
      `칸 ${count(TURN)}, 글 ${count(".chat")}, 줄 ${count(ROW)}, 목록 ${count('[role="log"]')}, 전송 버튼 ${count(SEND)}`,
      `지문 위치: ${parents.join(" < ") || "없음"}`,
    ];
  }

  return { getInput, isWriting, waitUntil, send, readScreen, hideLines, describe };
})();
