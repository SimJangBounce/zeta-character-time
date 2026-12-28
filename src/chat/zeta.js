// [채팅창] 제타 화면을 읽고 만지는 유일한 곳. 제타 화면이 바뀌면 이 파일을 고친다.
const Zeta = (() => {
  const INPUT = 'textarea[name="message"]';
  const SEND = '[data-testid="chat-send-button"]';
  const STREAMING = "[data-streaming-reply]"; // 답변을 쓰는 동안에만 있다
  const TURN = "[data-index][data-key]"; // 대화 목록의 한 칸
  const ROW = ".flex-row.items-start"; // 말풍선이나 지문 한 줄
  const HIDDEN = "data-character-time-hidden"; // 우리가 숨긴 줄에 붙이는 표시

  const getInput = () => document.querySelector(INPUT);
  const isWriting = () => document.querySelector(STREAMING) !== null;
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
  async function send(text) {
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

    if (!(await waitUntil(() => !getInput()?.value, 3000))) {
      write("");
      throw new Error("전송되지 않았어요");
    }
  }

  // 답변이 시작됐다가 끝날 때까지 기다린다.
  async function waitForReply() {
    if (!(await waitUntil(isWriting, 20000))) throw new Error("답변 시작을 확인하지 못했어요");
    if (!(await waitUntil(() => !isWriting(), 180000))) throw new Error("답변이 끝나지 않았어요");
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
      const hidden = row.hasAttribute(HIDDEN);
      const { left, right } = row.getBoundingClientRect();
      const middle = (left + right) / 2;
      if (!hidden && (middle < 0 || middle > innerWidth)) continue;

      const isUser = row.classList.contains("ml-auto") && !hidden;
      const name = row.querySelector("span.caption1")?.textContent.trim();
      lines.push(`${isUser ? "유저" : name || "내레이터"}: ${chat.textContent.trim()}`);
    }
    return lines.join("\n");
  }

  // 비교할 때 방해되는 화자 표시, 별표, 공백을 없앤다.
  const normalize = (text) => text.replace(/^\s*@[^:]*:/, "").replace(/[*\s]/g, "");

  // 우리가 보낸 지문과 글이 똑같은 줄을 찾아 표시한다. 실제로 숨기는 건 hide.css다.
  // 돌려주는 값은 지금 화면에서 숨긴 줄의 수.
  function hideLines(lines) {
    const targets = new Set(lines.map(normalize));
    let count = 0;
    for (const chat of document.querySelectorAll(`${TURN} .chat`)) {
      const row = chat.closest(ROW) || chat;
      const isOurs = targets.has(normalize(chat.textContent));
      row.toggleAttribute(HIDDEN, isOurs);
      if (isOurs) count += 1;
    }
    return count;
  }

  return { getInput, isWriting, send, waitForReply, readScreen, hideLines };
})();
